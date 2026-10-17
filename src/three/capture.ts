import type { Camera, Scene, WebGLRenderer } from 'three'
import { DISCLAIMER } from '../garments'

export async function saveFrame(gl: WebGLRenderer, scene: Scene, camera: Camera) {
  gl.render(scene, camera)
  const source = gl.domElement
  const maxWidth = 1600
  const scale = Math.min(1, maxWidth / source.width)
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('无法导出图片')
  context.drawImage(source, 0, 0, width, height)

  const bar = Math.round(Math.max(44, height * 0.07))
  context.fillStyle = 'rgba(28, 25, 21, 0.78)'
  context.fillRect(0, height - bar, width, bar)
  context.fillStyle = '#f6f3ed'
  context.textBaseline = 'middle'
  context.font = `500 ${Math.round(bar * 0.34)}px "PingFang SC", "Noto Sans SC", sans-serif`
  context.fillText(DISCLAIMER, Math.round(width * 0.04), height - bar / 2)
  context.textAlign = 'right'
  context.font = `560 ${Math.round(bar * 0.32)}px Palatino, "Songti SC", serif`
  context.fillText('ATELIER', width - Math.round(width * 0.04), height - bar / 2)

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('无法导出图片')
  const file = new File([blob], `atelier-tryon.png`, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: DISCLAIMER })
      return
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}
