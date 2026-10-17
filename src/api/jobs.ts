export type Mode = 'mock' | 'tripo'

export type Session = {
  modelUrl: string
  mode: Mode
  jobId: string
}

export type JobView = {
  status: 'running' | 'success' | 'error' | 'cancelled'
  progress: number
  message: string
  mode: Mode
  modelUrl: string | null
  error: string | null
}

export async function getMode(): Promise<Mode> {
  const response = await fetch('/api/config')
  if (!response.ok) return 'mock'
  const data = (await response.json()) as { mode?: Mode }
  return data.mode === 'tripo' ? 'tripo' : 'mock'
}

export async function reconstruct(
  front: Blob,
  side: Blob,
  sideView: 'left' | 'right',
  signal: AbortSignal,
  onProgress: (job: JobView) => void,
  onJob?: (jobId: string) => void,
): Promise<Session> {
  const body = new FormData()
  body.set('front', front, 'front.jpg')
  body.set('side', side, 'side.jpg')
  body.set('sideView', sideView)
  const created = await fetch('/api/jobs', { method: 'POST', body, signal })
  const payload = (await created.json()) as { jobId?: string; mode?: Mode; error?: string }
  if (!created.ok || !payload.jobId) throw new Error(payload.error || '上传失败')

  const jobId = payload.jobId
  const mode: Mode = payload.mode === 'tripo' ? 'tripo' : 'mock'
  onJob?.(jobId)
  while (!signal.aborted) {
    await wait(700, signal)
    const response = await fetch(`/api/jobs/${jobId}`, { signal })
    const job = (await response.json()) as JobView & { error?: string }
    if (!response.ok) throw new Error(job.error || '查询进度失败')
    onProgress(job)
    if (job.status === 'success' && job.modelUrl) {
      return { modelUrl: job.modelUrl, mode, jobId }
    }
    if (job.status === 'error') throw new Error(job.error || job.message || '重建失败')
    if (job.status === 'cancelled') throw new Error('已取消')
  }
  throw new Error('已取消')
}

export function cancelJob(jobId: string) {
  void fetch(`/api/jobs/${jobId}/cancel`, { method: 'POST' })
}

export function releaseJob(jobId: string) {
  const url = `/api/jobs/${jobId}/release`
  if (navigator.sendBeacon?.(url)) return
  void fetch(url, { method: 'POST', keepalive: true })
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('已取消', 'AbortError'))
    }, { once: true })
  })
}
