import { useEffect, useState } from 'react'
import { getMode, type Mode } from '../api/jobs'

type Slot = 'front' | 'side'

export function UploadStep({
  onBack,
  onSubmit,
  busy,
  progress,
  message,
  error,
}: {
  onBack: () => void
  onSubmit: (input: { front: File; side: File; sideView: 'left' | 'right' }) => void
  busy: boolean
  progress: number
  message: string
  error: string | null
}) {
  const [front, setFront] = useState<File | null>(null)
  const [side, setSide] = useState<File | null>(null)
  const frontUrl = usePreview(front)
  const sideUrl = usePreview(side)
  const [sideView, setSideView] = useState<'left' | 'right'>('left')
  const [mode, setMode] = useState<Mode | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getMode().then((next) => {
      if (alive) setMode(next)
    }).catch(() => {
      if (alive) setMode('mock')
    })
    return () => {
      alive = false
    }
  }, [])

  function assign(slot: Slot, file: File | null) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setLocalError('请上传图片文件')
      return
    }
    setLocalError(null)
    if (slot === 'front') setFront(file)
    else setSide(file)
  }

  const shownError = error || localError

  return (
    <section className="sheet">
      <header className="sheet-head">
        <p className="kicker">02 / 照片</p>
        <h1>正面一张，侧面一张。</h1>
        <p className="lede">
          全身入镜，双臂微微离开身体，背景尽量干净。照片只在这一次里使用，关掉页面后不会保存，发送前也会去掉定位信息。
        </p>
      </header>

      <div className="shots">
        <Shot label="正面全身" url={frontUrl} onFile={(file) => assign('front', file)} />
        <Shot label="侧面全身" url={sideUrl} onFile={(file) => assign('side', file)} />
      </div>

      <div className="side-view" role="group" aria-label="侧面朝向">
        <span>侧面朝向</span>
        <button type="button" aria-pressed={sideView === 'left'} onClick={() => setSideView('left')}>左侧</button>
        <button type="button" aria-pressed={sideView === 'right'} onClick={() => setSideView('right')}>右侧</button>
      </div>

      {mode && (
        <p className="note">
          {mode === 'tripo'
            ? '已配置重建服务。上传后会把两张照片发给 Tripo，取回轻量 GLB，原图不落盘。'
            : '还没有 API Key，这次会用内置人台走完试穿。把密钥写进 .env 后即可换成照片重建。'}
        </p>
      )}

      {busy && (
        <div className="progress" role="status">
          <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
          <p>{message || '正在处理'}</p>
        </div>
      )}
      {shownError && <p className="error" role="alert">{shownError}</p>}

      <div className="actions">
        <button type="button" className="text-button" onClick={onBack} disabled={busy}>返回</button>
        <button
          type="button"
          className="primary"
          disabled={!front || !side || busy}
          onClick={() => {
            if (!front || !side) return
            onSubmit({ front, side, sideView })
          }}
        >
          {busy ? '生成中' : '生成数字分身'}
        </button>
      </div>
    </section>
  )
}

function usePreview(file: File | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!file) {
      setUrl(null)
      return
    }
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url
}

function Shot({
  label,
  url,
  onFile,
}: {
  label: string
  url: string | null
  onFile: (file: File | null) => void
}) {
  return (
    <label
      className={url ? 'shot has-photo' : 'shot'}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        onFile(event.dataTransfer.files?.[0] ?? null)
      }}
    >
      {url && <img src={url} alt="" />}
      <span>{url ? '更换' : label}</span>
      <input
        type="file"
        accept="image/*"
        onChange={(event) => {
          onFile(event.target.files?.[0] ?? null)
          event.target.value = ''
        }}
      />
    </label>
  )
}
