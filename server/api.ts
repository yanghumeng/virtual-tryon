import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import Busboy from 'busboy'
import type { Plugin } from 'vite'

type Mode = 'mock' | 'tripo'

type Job = {
  id: string
  status: 'running' | 'success' | 'error' | 'cancelled'
  progress: number
  message: string
  mode: Mode
  modelUrl: string | null
  model: Buffer | null
  error: string | null
  timers: ReturnType<typeof setTimeout>[]
}

type Uploaded = {
  front: Buffer
  side: Buffer
  sideView: 'left' | 'right'
}

const jobs = new Map<string, Job>()
const MAX_JOBS = 3
const MODEL_TTL_MS = 30 * 60 * 1000

function send(res: ServerResponse, code: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.statusCode = code
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(payload)
}

function wipe(buffer: Buffer | null | undefined) {
  buffer?.fill(0)
}

function hasKey(env: Record<string, string>) {
  const key = env.TRIPO_API_KEY?.trim()
  return Boolean(key && key !== 'your_key_here')
}

function readMultipart(req: IncomingMessage): Promise<Uploaded> {
  return new Promise((resolve, reject) => {
    const busboy = Busboy({
      headers: req.headers,
      limits: { files: 2, fileSize: 12 * 1024 * 1024, fields: 4 },
    })
    const files = new Map<string, Buffer>()
    let sideView: 'left' | 'right' = 'left'
    let failed = false

    busboy.on('field', (name, value) => {
      if (name === 'sideView' && (value === 'left' || value === 'right')) sideView = value
    })
    busboy.on('file', (name, stream) => {
      const chunks: Buffer[] = []
      stream.on('data', (chunk: Buffer) => chunks.push(chunk))
      stream.on('limit', () => {
        failed = true
        reject(new Error('单张照片不能超过 12MB'))
      })
      stream.on('end', () => {
        if (!failed && (name === 'front' || name === 'side')) files.set(name, Buffer.concat(chunks))
      })
    })
    busboy.on('error', reject)
    busboy.on('finish', () => {
      const front = files.get('front')
      const side = files.get('side')
      if (!front?.length || !side?.length) {
        reject(new Error('需要同时上传正面和侧面全身照'))
        return
      }
      if (!isJpeg(front) || !isJpeg(side)) {
        wipe(front)
        wipe(side)
        reject(new Error('照片需要是 JPEG'))
        return
      }
      resolve({ front, side, sideView })
    })
    req.pipe(busboy)
  })
}

function isJpeg(buffer: Buffer) {
  return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8
}

function runningCount() {
  let n = 0
  for (const job of jobs.values()) if (job.status === 'running') n++
  return n
}

function scheduleCleanup(job: Job) {
  const timer = setTimeout(() => {
    wipe(job.model)
    jobs.delete(job.id)
  }, MODEL_TTL_MS)
  job.timers.push(timer)
}

function cancel(job: Job) {
  job.status = 'cancelled'
  job.message = '已取消'
  for (const timer of job.timers) clearTimeout(timer)
  wipe(job.model)
  job.model = null
}

function startMock(job: Job) {
  const steps: Array<[number, number, string]> = [
    [280, 18, '正在读取照片'],
    [700, 46, '正在整理全身轮廓'],
    [1200, 78, '正在生成轻量人体'],
    [1650, 100, '人台已就绪'],
  ]
  for (const [delay, progress, message] of steps) {
    job.timers.push(setTimeout(() => {
      if (job.status !== 'running') return
      job.progress = progress
      job.message = message
      if (progress === 100) {
        job.status = 'success'
        job.modelUrl = '/models/body.glb'
        scheduleCleanup(job)
      }
    }, delay))
  }
}

async function tripo(env: Record<string, string>, job: Job, photos: Uploaded) {
  const key = env.TRIPO_API_KEY.trim()
  const faceLimit = clampInt(env.TRIPO_FACE_LIMIT, 8000, 20000, 16000)
  try {
    if (job.status !== 'running') return
    job.message = '正在上传照片'
    job.progress = 8
    const frontToken = await uploadFile(key, photos.front)
    const sideToken = await uploadFile(key, photos.side)
    wipe(photos.front)
    wipe(photos.side)
    photos.front = Buffer.alloc(0)
    photos.side = Buffer.alloc(0)
    if (job.status !== 'running') return

    job.message = '正在重建人体'
    job.progress = 20
    const taskId = await createTask(key, frontToken, sideToken, photos.sideView, faceLimit)
    const modelUrl = await pollTask(key, taskId, job)
    if (job.status !== 'running') return

    job.message = '正在下载轻量模型'
    assertAssetUrl(modelUrl)
    const response = await fetch(modelUrl)
    if (!response.ok) throw new Error(`模型下载失败（${response.status}）`)
    const model = Buffer.from(await response.arrayBuffer())
    if (model.length < 20 || model.toString('utf8', 0, 4) !== 'glTF') {
      throw new Error('重建服务返回的不是 GLB')
    }
    if (job.status !== 'running') {
      wipe(model)
      return
    }
    job.model = model
    job.modelUrl = `/api/models/${job.id}`
    job.progress = 100
    job.status = 'success'
    job.message = '人体已就绪'
    scheduleCleanup(job)
  } catch (error) {
    if (job.status === 'cancelled') return
    job.status = 'error'
    job.error = error instanceof Error ? error.message : '重建失败'
    job.message = job.error
  } finally {
    wipe(photos.front)
    wipe(photos.side)
  }
}

function clampInt(raw: string | undefined, min: number, max: number, fallback: number) {
  const value = Number(raw)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

async function uploadFile(key: string, buffer: Buffer) {
  const body = new FormData()
  body.set('file', new Blob([buffer], { type: 'image/jpeg' }), 'photo.jpg')
  const response = await fetch('https://openapi.tripo3d.ai/v3/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body,
  })
  const payload = await readJson(response)
  const token = payload.data?.file_token
  if (!response.ok || payload.code !== 0 || typeof token !== 'string') {
    throw new Error(tripoError('照片上传失败', payload))
  }
  return token
}

async function createTask(
  key: string,
  front: string,
  side: string,
  sideView: 'left' | 'right',
  faceLimit: number,
) {
  const response = await fetch('https://openapi.tripo3d.ai/v3/generation/multiview-to-model', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      inputs: [{ front }, { [sideView]: side }],
      model: 'v3.1-20260211',
      texture: true,
      pbr: false,
      texture_quality: 'standard',
      geometry_quality: 'standard',
      face_limit: faceLimit,
      smart_low_poly: false,
    }),
  })
  const payload = await readJson(response)
  const taskId = payload.data?.task_id
  if (!response.ok || payload.code !== 0 || typeof taskId !== 'string') {
    throw new Error(tripoError('重建任务创建失败', payload))
  }
  return taskId
}

async function pollTask(key: string, taskId: string, job: Job) {
  const started = Date.now()
  while (Date.now() - started < 4 * 60 * 1000) {
    if (job.status !== 'running') throw new Error('已取消')
    await delay(2500)
    const response = await fetch(`https://openapi.tripo3d.ai/v3/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${key}` },
    })
    const payload = await readJson(response)
    if (!response.ok || payload.code !== 0) throw new Error(tripoError('查询重建进度失败', payload))
    const data = payload.data
    const status = data?.status
    const progress = typeof data?.progress === 'number' ? data.progress : job.progress
    job.progress = Math.max(job.progress, Math.min(96, 20 + progress * 0.7))
    job.message = '正在重建人体'
    if (status === 'success') {
      const modelUrl = data?.output?.model_url
      if (typeof modelUrl !== 'string') throw new Error('重建完成但没有模型地址')
      return modelUrl
    }
    if (status === 'failed' || status === 'cancelled' || status === 'banned' || status === 'expired') {
      throw new Error(typeof data?.error === 'string' ? data.error : '人体重建失败')
    }
  }
  throw new Error('重建超时，请换一组更清晰的全身照再试')
}

function assertAssetUrl(raw: string) {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('模型地址无效')
  }
  if (url.protocol !== 'https:') throw new Error('模型地址无效')
  const host = url.hostname
  const allowed = host.endsWith('tripo3d.ai')
    || host.endsWith('tripo3d.com')
    || host.endsWith('amazonaws.com')
    || host.endsWith('cloudfront.net')
  if (!allowed) throw new Error(`模型下载被拒绝（域名 ${host}）`)
}

async function readJson(response: Response): Promise<TripoPayload> {
  try {
    return await response.json() as TripoPayload
  } catch {
    return {}
  }
}

function tripoError(prefix: string, payload: TripoPayload) {
  const detail = payload.message || payload.msg || ''
  return detail ? `${prefix}：${String(detail).slice(0, 160)}` : prefix
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

type TripoPayload = {
  code?: number
  message?: string
  msg?: string
  data?: {
    file_token?: string
    task_id?: string
    status?: string
    progress?: number
    error?: string
    output?: { model_url?: string }
  }
}

export function reconstructApi(env: Record<string, string>): Plugin {
  return {
    name: 'reconstruct-api',
    configureServer(server) {
      server.middlewares.use(gate(env))
    },
    configurePreviewServer(server) {
      server.middlewares.use(gate(env))
    },
  }
}

function gate(env: Record<string, string>) {
  return (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
    const url = new URL(req.url || '/', 'http://local')
    if (!url.pathname.startsWith('/api/')) {
      next()
      return
    }
    void handle(env, req, res, url).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : '请求失败'
      if (!res.headersSent) send(res, 400, { error: message })
    })
  }
}

async function handle(env: Record<string, string>, req: IncomingMessage, res: ServerResponse, url: URL) {
  if (req.method === 'GET' && url.pathname === '/api/config') {
    send(res, 200, { mode: hasKey(env) ? 'tripo' : 'mock' })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/jobs') {
    if (runningCount() >= MAX_JOBS) {
      send(res, 429, { error: '已有重建在进行，请稍后再试' })
      return
    }
    const photos = await readMultipart(req)
    const mode: Mode = hasKey(env) ? 'tripo' : 'mock'
    const job: Job = {
      id: randomUUID(),
      status: 'running',
      progress: 4,
      message: mode === 'tripo' ? '正在准备重建' : '未配置 API Key，使用内置人台',
      mode,
      modelUrl: null,
      model: null,
      error: null,
      timers: [],
    }
    jobs.set(job.id, job)
    if (mode === 'mock') {
      wipe(photos.front)
      wipe(photos.side)
      startMock(job)
    } else {
      void tripo(env, job, photos)
    }
    send(res, 202, { jobId: job.id, mode })
    return
  }

  const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)$/)
  if (req.method === 'GET' && jobMatch) {
    const job = jobs.get(jobMatch[1])
    if (!job) {
      send(res, 404, { error: '任务不存在或已过期' })
      return
    }
    send(res, 200, {
      status: job.status,
      progress: job.progress,
      message: job.message,
      mode: job.mode,
      modelUrl: job.status === 'success' ? job.modelUrl : null,
      error: job.error,
    })
    return
  }

  const cancelMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/cancel$/)
  if (req.method === 'POST' && cancelMatch) {
    const job = jobs.get(cancelMatch[1])
    if (job) cancel(job)
    send(res, 200, { ok: true })
    return
  }

  const releaseMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/release$/)
  if (req.method === 'POST' && releaseMatch) {
    const job = jobs.get(releaseMatch[1])
    if (job) {
      for (const timer of job.timers) clearTimeout(timer)
      wipe(job.model)
      job.model = null
      jobs.delete(job.id)
    }
    res.statusCode = 204
    res.end()
    return
  }

  const modelMatch = url.pathname.match(/^\/api\/models\/([^/]+)$/)
  if (req.method === 'GET' && modelMatch) {
    const job = jobs.get(modelMatch[1])
    if (!job?.model) {
      send(res, 404, { error: '模型不存在或已清除' })
      return
    }
    res.statusCode = 200
    res.setHeader('content-type', 'model/gltf-binary')
    res.setHeader('cache-control', 'no-store')
    res.end(job.model)
    return
  }

  send(res, 404, { error: '未知接口' })
}
