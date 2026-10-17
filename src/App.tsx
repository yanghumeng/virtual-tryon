import { useRef, useState } from 'react'
import { cancelJob, reconstruct } from './api/jobs'
import { Landing } from './components/Landing'
import { Studio } from './components/Studio'
import { UploadStep } from './components/UploadStep'
import type { Session } from './api/jobs'

type Phase = 'intro' | 'upload' | 'studio'

export function App() {
  const [phase, setPhase] = useState<Phase>('intro')
  const [session, setSession] = useState<Session | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [message, setMessage] = useState('')
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const jobRef = useRef<string | null>(null)

  function restart() {
    abortRef.current?.abort()
    if (jobRef.current) cancelJob(jobRef.current)
    setSession(null)
    setBusy(false)
    setProgress(0)
    setMessage('')
    setError(null)
    setPhase('intro')
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <b>ATELIER</b>
          <span>三维试衣</span>
        </div>
        {phase !== 'intro' && (
          <button type="button" className="text-button" onClick={restart}>重新开始</button>
        )}
      </header>
      {phase === 'intro' && <Landing onStart={() => setPhase('upload')} />}
      {phase === 'upload' && (
        <UploadStep
          busy={busy}
          progress={progress}
          message={message}
          error={error}
          onBack={restart}
          onSubmit={(input) => {
            const controller = new AbortController()
            abortRef.current = controller
            setBusy(true)
            setError(null)
            setProgress(6)
            setMessage('正在处理照片')
            void run(input, controller)
          }}
        />
      )}
      {phase === 'studio' && session && (
        <Studio
          modelUrl={session.modelUrl}
          mode={session.mode}
          jobId={session.jobId}
          onRestart={restart}
        />
      )}
    </div>
  )

  async function run(
    input: { front: File; side: File; sideView: 'left' | 'right' },
    controller: AbortController,
  ) {
    try {
      const [front, side] = await Promise.all([
        compressPhoto(input.front),
        compressPhoto(input.side),
      ])
            const next = await reconstruct(
              front,
              side,
              input.sideView,
              controller.signal,
              (job) => {
                setProgress(job.progress)
                setMessage(job.message)
              },
              (jobId) => {
                jobRef.current = jobId
              },
            )
      setSession(next)
      setPhase('studio')
    } catch (reason) {
      if (controller.signal.aborted) return
      setError(reason instanceof Error ? reason.message : '生成失败')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
}

async function compressPhoto(file: File) {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('这张照片无法读取，请换成 JPG 或 PNG')
  }
  const maxEdge = 1280
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法处理照片')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86))
  if (!blob) throw new Error('无法处理照片')
  return blob
}
