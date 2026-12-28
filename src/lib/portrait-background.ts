import type { CropRectangle } from './image-processing'

export const BACKGROUND_COLORS = [
  { name: 'White', value: '#ffffff' },
  { name: 'Light gray', value: '#e8ebef' },
  { name: 'Light blue', value: '#dcecff' },
  { name: 'Cream', value: '#fff4df' },
] as const

export interface PortraitBackground {
  mask: HTMLCanvasElement
  color: string
  version: number
}

export function drawPortrait(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  crop: CropRectangle,
  width: number,
  height: number,
  background?: PortraitBackground | null,
) {
  context.save()
  context.clearRect(0, 0, width, height)
  context.drawImage(
    image,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    width,
    height,
  )
  if (background) {
    const { mask, color } = background
    const scaleX = mask.width / image.naturalWidth
    const scaleY = mask.height / image.naturalHeight
    context.globalCompositeOperation = 'destination-in'
    context.drawImage(
      mask,
      crop.x * scaleX,
      crop.y * scaleY,
      crop.width * scaleX,
      crop.height * scaleY,
      0,
      0,
      width,
      height,
    )
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = color
    context.fillRect(0, 0, width, height)
  }
  context.restore()
}

export function maskFromAlpha(
  width: number,
  height: number,
  alpha: Uint8ClampedArray,
) {
  if (width < 1 || height < 1 || alpha.length !== width * height) {
    throw new Error('The background mask is invalid.')
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  const pixels = context.createImageData(width, height)
  for (let i = 0; i < alpha.length; i++) {
    pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = 255
    pixels.data[i * 4 + 3] = alpha[i]
  }
  context.putImageData(pixels, 0, 0)
  return canvas
}

export function paintMask(
  mask: HTMLCanvasElement,
  x: number,
  y: number,
  radius: number,
  keep: boolean,
) {
  const context = mask.getContext('2d')
  if (!context) return
  const px = Math.max(0, Math.min(1, x)) * mask.width
  const py = Math.max(0, Math.min(1, y)) * mask.height
  const r = Math.max(1, radius * Math.min(mask.width, mask.height))
  context.save()
  context.globalCompositeOperation = keep ? 'source-over' : 'destination-out'
  const brush = context.createRadialGradient(px, py, r * 0.65, px, py, r)
  brush.addColorStop(0, 'rgba(255,255,255,1)')
  brush.addColorStop(1, 'rgba(255,255,255,0)')
  context.fillStyle = brush
  context.fillRect(px - r, py - r, r * 2, r * 2)
  context.restore()
}
