import { useEffect, useMemo, useRef, useState } from 'react'
import { releaseJob, type Mode } from '../api/jobs'
import { DISCLAIMER, GARMENTS } from '../garments'
import { preloadGarments, Stage, type StageHandle } from '../three/Stage'

const REFERENCE_WIDTH = 0.6978

export function Studio({
  modelUrl,
  mode,
  jobId,
  onRestart,
}: {
  modelUrl: string
  mode: Mode
  jobId: string
  onRestart: () => void
}) {
  const handleRef = useRef<StageHandle | null>(null)
  const [garmentId, setGarmentId] = useState<string | null>(null)
  const [color, setColor] = useState(GARMENTS[0].colors[0].hex)
  const [shoulder, setShoulder] = useState(1)
  const [waist, setWaist] = useState(1)
  const [height, setHeight] = useState(1)
  const [bodyWidth, setBodyWidth] = useState(REFERENCE_WIDTH)
  const [triangles, setTriangles] = useState(0)
  const [hint, setHint] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const garment = GARMENTS.find((item) => item.id === garmentId) ?? null
  const bulk = useMemo(() => clamp(bodyWidth / REFERENCE_WIDTH, 0.86, 1.16), [bodyWidth])

  useEffect(() => {
    preloadGarments(GARMENTS.map((item) => item.url))
    const leave = () => releaseJob(jobId)
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      releaseJob(jobId)
    }
  }, [jobId])

  useEffect(() => {
    if (!garment) return
    if (!garment.colors.some((swatch) => swatch.hex === color)) {
      setColor(garment.colors[0].hex)
    }
  }, [color, garment])

  return (
    <section className="studio">
      <div
        className="stage"
        onPointerDown={() => setHint(false)}
      >
        <Stage
          bodyUrl={modelUrl}
          garmentUrl={garment?.url ?? null}
          color={color}
          shoulder={shoulder}
          waist={waist}
          height={height}
          bulk={bulk}
          handleRef={handleRef}
          onBody={(info) => {
            setBodyWidth(info.width)
            setTriangles(info.triangles)
          }}
          onError={setError}
        />
        <p className="disclaimer">{DISCLAIMER}</p>
        {hint && <p className="hint">拖动旋转，双指或按钮缩放</p>}
        <div className="zoom">
          <button type="button" onClick={() => handleRef.current?.zoom(1)} aria-label="放大">+</button>
          <button type="button" onClick={() => handleRef.current?.zoom(-1)} aria-label="缩小">−</button>
        </div>
        {triangles > 40000 && <p className="heavy">模型面数较高，若手机卡顿可换一组照片重试。</p>}
        {error && <p className="stage-error">{error}</p>}
      </div>

      <aside className="dock">
        <div className="dock-top">
          <p className="kicker">{mode === 'tripo' ? '照片重建' : '内置人台'}</p>
          <button type="button" className="text-button" onClick={onRestart}>重新上传</button>
        </div>
        <h2>一键上身</h2>
        <div className="garments">
          <button
            type="button"
            className={garmentId === null ? 'garment on' : 'garment'}
            onClick={() => setGarmentId(null)}
          >
            <b>人台</b>
            <small>不穿</small>
          </button>
          {GARMENTS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={garmentId === item.id ? 'garment on' : 'garment'}
              onClick={() => setGarmentId(item.id)}
            >
              <b>{item.name}</b>
              <small>{item.note}</small>
            </button>
          ))}
        </div>

        {garment && (
          <div className="swatches" role="listbox" aria-label="服装配色">
            {garment.colors.map((swatch) => (
              <button
                key={swatch.hex}
                type="button"
                role="option"
                aria-selected={color === swatch.hex}
                aria-label={swatch.name}
                className={color === swatch.hex ? 'swatch on' : 'swatch'}
                style={{ background: swatch.hex }}
                onClick={() => setColor(swatch.hex)}
              />
            ))}
          </div>
        )}

        <div className="sliders">
          <Slider label="肩宽" value={shoulder} min={0.88} max={1.14} low="偏窄" high="偏宽" onChange={setShoulder} />
          <Slider label="腰围" value={waist} min={0.84} max={1.18} low="偏细" high="偏宽" onChange={setWaist} />
          <Slider label="身高" value={height} min={0.92} max={1.08} low="偏矮" high="偏高" onChange={setHeight} />
        </div>
        <button
          type="button"
          className="text-button reset"
          onClick={() => {
            setShoulder(1)
            setWaist(1)
            setHeight(1)
          }}
        >
          体型回到标准
        </button>
        <button
          type="button"
          className="primary"
          disabled={saving}
          onClick={() => {
            const capture = handleRef.current?.capture
            if (!capture) return
            setSaving(true)
            capture().catch((reason: unknown) => {
              setError(reason instanceof Error ? reason.message : '保存失败')
            }).finally(() => setSaving(false))
          }}
        >
          {saving ? '正在保存' : '保存试穿效果'}
        </button>
      </aside>
    </section>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  low,
  high,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  low: string
  high: string
  onChange: (value: number) => void
}) {
  const caption = value < 0.985 ? low : value > 1.015 ? high : '标准'
  return (
    <label className="slider">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <em>{caption}</em>
    </label>
  )
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
