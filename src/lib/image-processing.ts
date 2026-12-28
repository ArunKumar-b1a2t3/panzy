import { drawPortrait, type PortraitBackground } from './portrait-background.ts'

export type WorkflowMode = 'photo' | 'signature' | 'document'

export interface OutputSettings {
  widthMm: number
  heightMm: number
  dpi: number
  maxKb: number
}

export const DEFAULT_SETTINGS: Record<WorkflowMode, OutputSettings> = {
  photo: { widthMm: 25, heightMm: 35, dpi: 200, maxKb: 20 },
  signature: { widthMm: 45, heightMm: 20, dpi: 200, maxKb: 10 },
  document: { widthMm: 0, heightMm: 0, dpi: 200, maxKb: 300 },
}

export interface ImageSpec {
  title: string
  dimensions: string
  pixels: string | null
  targetWidth: number | null
  targetHeight: number | null
  ratio: number | null
  color: string
  format: 'JPEG'
  dpi: number
  maxBytes: number
  maxSize: string
}

export function validSettings(
  mode: WorkflowMode,
  settings: OutputSettings,
): boolean {
  const { widthMm, heightMm, dpi, maxKb } = settings
  return (
    Number.isInteger(dpi) &&
    dpi >= 72 &&
    dpi <= 600 &&
    Number.isInteger(maxKb) &&
    maxKb >= 1 &&
    maxKb <= 10240 &&
    (mode === 'document' ||
      [widthMm, heightMm].every(
        (n) => Number.isFinite(n) && n >= 5 && n <= 300,
      ))
  )
}

export function createImageSpec(
  mode: WorkflowMode,
  settings: OutputSettings,
): ImageSpec {
  const { widthMm, heightMm, dpi, maxKb } = settings
  const isDocument = mode === 'document'
  const targetWidth = isDocument
    ? null
    : Math.max(1, Math.round((widthMm / 25.4) * dpi))
  const targetHeight = isDocument
    ? null
    : Math.max(1, Math.round((heightMm / 25.4) * dpi))
  return {
    title: {
      photo: 'Photograph',
      signature: 'Signature',
      document: 'Supporting document',
    }[mode],
    dimensions: isDocument
      ? 'Original page proportions'
      : `${widthMm} × ${heightMm} mm (W × H)`,
    pixels: isDocument ? null : `${targetWidth} × ${targetHeight} px`,
    targetWidth,
    targetHeight,
    ratio: isDocument ? null : widthMm / heightMm,
    color: isDocument ? 'Grayscale' : 'Color',
    format: 'JPEG',
    dpi,
    maxBytes: maxKb * 1000,
    maxSize: `${maxKb} KB`,
  }
}

export const PAN_IMAGE_SPECS: Record<WorkflowMode, ImageSpec> = {
  photo: createImageSpec('photo', DEFAULT_SETTINGS.photo),
  signature: createImageSpec('signature', DEFAULT_SETTINGS.signature),
  document: createImageSpec('document', DEFAULT_SETTINGS.document),
}

export interface CropRectangle {
  x: number
  y: number
  width: number
  height: number
}

export interface ProcessedImage {
  blob: Blob
  width: number
  height: number
  size: number
  quality: number
  withinLimit: boolean
}

export function calculateCrop(
  imageWidth: number,
  imageHeight: number,
  mode: WorkflowMode,
  zoom: number,
  panX: number,
  panY: number,
  spec: ImageSpec = PAN_IMAGE_SPECS[mode],
): CropRectangle {
  if (
    !Number.isFinite(imageWidth) ||
    !Number.isFinite(imageHeight) ||
    imageWidth <= 0 ||
    imageHeight <= 0
  ) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  const aspect = mode === 'document' ? imageWidth / imageHeight : spec.ratio

  if (aspect === null || !Number.isFinite(aspect) || aspect <= 0) {
    return { x: 0, y: 0, width: imageWidth, height: imageHeight }
  }

  const baseWidth = Math.min(imageWidth, imageHeight * aspect)
  const baseHeight = baseWidth / aspect
  const safeZoom = Number.isFinite(zoom) ? Math.max(1, zoom) : 1
  const width = baseWidth / safeZoom
  const height = baseHeight / safeZoom
  const maxX = Math.max(0, imageWidth - width)
  const maxY = Math.max(0, imageHeight - height)

  return {
    x:
      (maxX * Math.min(100, Math.max(0, Number.isFinite(panX) ? panX : 50))) /
      100,
    y:
      (maxY * Math.min(100, Math.max(0, Number.isFinite(panY) ? panY : 50))) /
      100,
    width,
    height,
  }
}

export async function processPanImage(
  image: HTMLImageElement,
  mode: WorkflowMode,
  zoom: number,
  panX: number,
  panY: number,
  spec: ImageSpec = PAN_IMAGE_SPECS[mode],
  background?: PortraitBackground | null,
): Promise<ProcessedImage> {
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error('The selected image has no usable dimensions.')
  }
  const crop = calculateCrop(
    image.naturalWidth,
    image.naturalHeight,
    mode,
    zoom,
    panX,
    panY,
    spec,
  )
  const width = spec.targetWidth ?? Math.max(1, Math.round(crop.width))
  const height = spec.targetHeight ?? Math.max(1, Math.round(crop.height))
  const canvas = document.createElement('canvas')
  if (width > 8192 || height > 8192 || width * height > 24_000_000) {
    throw new Error(
      'This image is too large to prepare in one page. Crop closer or choose a smaller image.',
    )
  }
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')

  if (!context) throw new Error('This browser could not prepare the image.')

  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  if (mode === 'photo' && background) {
    drawPortrait(context, image, crop, width, height, background)
  } else {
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
  }
  if (mode === 'document') {
    const pixels = context.getImageData(0, 0, width, height)
    const data = pixels.data
    for (let i = 0; i < data.length; i += 4) {
      const gray = Math.round(
        0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2],
      )
      const tone = Math.max(0, Math.min(255, (gray - 128) * 1.2 + 128))
      data[i] = data[i + 1] = data[i + 2] = tone
    }
    context.putImageData(pixels, 0, 0)
  }

  let finalBlob: Blob | null = null
  let finalQuality = 0.3
  const qualities = [0.92, 0.84, 0.76, 0.68, 0.6, 0.52, 0.44, 0.36, 0.3]

  for (const quality of qualities) {
    const rawJpeg = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob)
          else reject(new Error('The image could not be saved as a JPEG.'))
        },
        'image/jpeg',
        quality,
      )
    })
    finalBlob = await withJfifDpi(rawJpeg, spec.dpi)
    finalQuality = quality
    if (finalBlob.size <= spec.maxBytes) break
  }

  if (!finalBlob) throw new Error('The image could not be prepared.')

  return {
    blob: finalBlob,
    width,
    height,
    size: finalBlob.size,
    quality: finalQuality,
    withinLimit: finalBlob.size <= spec.maxBytes,
  }
}

async function withJfifDpi(blob: Blob, dpi: number): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let offset = 2

  while (offset + 4 < bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1] ?? 0
    if (marker === 0xda || marker === 0xd9) break

    const segmentLength =
      ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0)
    if (segmentLength < 2) break

    if (
      marker === 0xe0 &&
      bytes[offset + 4] === 0x4a &&
      bytes[offset + 5] === 0x46 &&
      bytes[offset + 6] === 0x49 &&
      bytes[offset + 7] === 0x46 &&
      bytes[offset + 8] === 0
    ) {
      bytes[offset + 11] = 1
      bytes[offset + 12] = (dpi >> 8) & 0xff
      bytes[offset + 13] = dpi & 0xff
      bytes[offset + 14] = (dpi >> 8) & 0xff
      bytes[offset + 15] = dpi & 0xff
      return new Blob([bytes.buffer as ArrayBuffer], { type: 'image/jpeg' })
    }

    const isStandalone =
      marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)
    offset += isStandalone ? 2 : 2 + segmentLength
  }

  const jfif = new Uint8Array([
    0xff,
    0xe0,
    0x00,
    0x10,
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x01,
    (dpi >> 8) & 0xff,
    dpi & 0xff,
    (dpi >> 8) & 0xff,
    dpi & 0xff,
    0x00,
    0x00,
  ])
  const result = new Uint8Array(bytes.length + jfif.length)
  result.set(bytes.subarray(0, 2), 0)
  result.set(jfif, 2)
  result.set(bytes.subarray(2), 2 + jfif.length)
  return new Blob([result.buffer as ArrayBuffer], { type: 'image/jpeg' })
}
