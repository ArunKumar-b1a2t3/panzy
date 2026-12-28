import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import { Eraser, RotateCcw, Sparkles } from 'lucide-react'
import {
  BACKGROUND_COLORS,
  maskFromAlpha,
  paintMask,
  type PortraitBackground,
} from '@/lib/portrait-background'

interface Props {
  image: HTMLImageElement
  background: PortraitBackground | null
  onChange: (background: PortraitBackground | null) => void
  onWorkingChange: (working: boolean) => void
}

export function PortraitBackgroundControls({
  image,
  background,
  onChange,
  onWorkingChange,
}: Props) {
  const worker = useRef<Worker | null>(null)
  const request = useRef(0)
  const [status, setStatus] = useState<'idle' | 'loading' | 'processing'>(
    'idle',
  )
  const [error, setError] = useState('')
  const [percent, setPercent] = useState<number | null>(null)
  const [refining, setRefining] = useState(false)
  const [brush, setBrush] = useState<'keep' | 'remove'>('keep')
  const [radius, setRadius] = useState(0.035)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<{ x: number; y: number } | null>(null)
  const current = useRef(background)
  current.current = background

  useEffect(
    () => () => {
      request.current++
      worker.current?.terminate()
    },
    [],
  )

  function stop() {
    request.current++
    worker.current?.terminate()
    worker.current = null
    setStatus('idle')
    onWorkingChange(false)
  }

  async function remove() {
    const id = ++request.current
    onWorkingChange(true)
    setError('')
    setPercent(null)
    setStatus('loading')
    try {
      const scale = Math.min(
        1,
        1600 / Math.max(image.naturalWidth, image.naturalHeight),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas is unavailable.')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (value) =>
            value
              ? resolve(value)
              : reject(new Error('Could not read the image.')),
          'image/png',
        ),
      )
      if (id !== request.current) return
      // The worker is created before inference and is terminated on leaving this screen.
      const instance = new Worker(
        new URL('../lib/background-worker.ts', import.meta.url),
        { type: 'module' },
      )
      worker.current = instance
      instance.onmessage = (
        event: MessageEvent<
          | { type: 'processing' }
          | { type: 'download'; percent: number }
          | {
              type: 'mask'
              width: number
              height: number
              alpha: Uint8ClampedArray
            }
          | { type: 'error'; message: string }
        >,
      ) => {
        const message = event.data
        if (message.type === 'download') {
          setPercent(message.percent)
          return
        }
        if (message.type === 'processing') {
          setStatus('processing')
          return
        }
        try {
          if (message.type === 'error') throw new Error(message.message)
          onChange({
            mask: maskFromAlpha(message.width, message.height, message.alpha),
            color: '#ffffff',
            version: 0,
          })
          setRefining(false)
        } catch {
          setError(
            'Background removal could not finish. Check your connection and try again.',
          )
        }
        stop()
      }
      instance.onerror = () => {
        setError(
          'Background removal is unavailable in this browser. Please try again.',
        )
        stop()
      }
      instance.postMessage(blob)
    } catch {
      if (id !== request.current) return
      setError('Background removal could not start. Please try again.')
      stop()
    }
  }

  const drawEditor = useCallback(() => {
    const canvas = canvasRef.current
    const bg = current.current
    if (!canvas || !bg) return
    const context = canvas.getContext('2d')
    if (!context) return
    const scale = Math.min(
      1,
      720 / image.naturalWidth,
      560 / image.naturalHeight,
    )
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    context.clearRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    const overlay = document.createElement('canvas')
    overlay.width = width
    overlay.height = height
    const tint = overlay.getContext('2d')
    if (!tint) return
    tint.fillStyle = 'rgba(239, 65, 90, .45)'
    tint.fillRect(0, 0, width, height)
    tint.globalCompositeOperation = 'destination-out'
    tint.drawImage(bg.mask, 0, 0, width, height)
    context.drawImage(overlay, 0, 0)
  }, [image])

  useEffect(() => {
    if (refining) drawEditor()
  }, [refining, background, drawEditor])

  function paint(event: PointerEvent<HTMLCanvasElement>, begin: boolean) {
    const bg = current.current
    if (!bg) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = Math.max(
      0,
      Math.min(1, (event.clientX - bounds.left) / bounds.width),
    )
    const y = Math.max(
      0,
      Math.min(1, (event.clientY - bounds.top) / bounds.height),
    )
    if (begin) {
      event.currentTarget.setPointerCapture(event.pointerId)
      stroke.current = { x, y }
    }
    const last = stroke.current
    if (!last) return
    const distance = Math.hypot(
      (x - last.x) * bg.mask.width,
      (y - last.y) * bg.mask.height,
    )
    const steps = Math.max(
      1,
      Math.ceil(
        distance / (radius * Math.min(bg.mask.width, bg.mask.height) * 0.3),
      ),
    )
    for (let i = 1; i <= steps; i++) {
      paintMask(
        bg.mask,
        last.x + ((x - last.x) * i) / steps,
        last.y + ((y - last.y) * i) / steps,
        radius,
        brush === 'keep',
      )
    }
    stroke.current = { x, y }
    drawEditor()
  }

  function finishStroke() {
    if (!stroke.current) return
    stroke.current = null
    const bg = current.current
    if (bg) onChange({ ...bg, version: bg.version + 1 })
  }

  return (
    <section className="background-controls" aria-label="Portrait background">
      <h2>Background</h2>
      {!background ? (
        <>
          <p>
            Remove the portrait background and replace it with white. The first
            use downloads the portrait model. Your photo stays on this device.
          </p>
          <button
            className="secondary-action"
            onClick={remove}
            disabled={status !== 'idle'}
          >
            <Sparkles size={16} aria-hidden="true" /> Remove background
          </button>
          {status !== 'idle' && (
            <div role="status">
              {status === 'loading'
                ? `Loading portrait model…${percent === null ? '' : ` ${percent}% of current file`}`
                : 'Removing background…'}{' '}
              <button className="workflow-back" onClick={stop}>
                Cancel
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="color-options" aria-label="Replacement color">
            {BACKGROUND_COLORS.map(({ name, value }) => (
              <button
                key={value}
                className="color-option"
                aria-pressed={background.color === value}
                onClick={() => onChange({ ...background, color: value })}
              >
                <span style={{ backgroundColor: value }} aria-hidden="true" />
                {name}
              </button>
            ))}
          </div>
          <div className="background-actions">
            <button
              className="secondary-action"
              onClick={() => setRefining(!refining)}
            >
              <Eraser size={16} aria-hidden="true" />{' '}
              {refining ? 'Finish refining' : 'Refine edges'}
            </button>
            <button
              className="icon-action"
              aria-label="Restore original background"
              title="Restore original background"
              onClick={() => {
                setRefining(false)
                onChange(null)
              }}
            >
              <RotateCcw size={18} aria-hidden="true" />
            </button>
          </div>
          {refining && (
            <div className="mask-editor">
              <p>
                Paint over the image to keep or remove areas. Pink marks the
                removed background.
              </p>
              <div className="background-actions">
                <button
                  className="color-option"
                  aria-pressed={brush === 'keep'}
                  onClick={() => setBrush('keep')}
                >
                  Keep
                </button>
                <button
                  className="color-option"
                  aria-pressed={brush === 'remove'}
                  onClick={() => setBrush('remove')}
                >
                  Remove
                </button>
                <button
                  className="color-option"
                  onClick={() => setRadius(Math.max(0.01, radius / 1.5))}
                >
                  Smaller brush
                </button>
                <button
                  className="color-option"
                  onClick={() => setRadius(Math.min(0.15, radius * 1.5))}
                >
                  Larger brush
                </button>
              </div>
              <canvas
                ref={canvasRef}
                aria-label="Paint background mask"
                onPointerDown={(e) => paint(e, true)}
                onPointerMove={(e) => paint(e, false)}
                onPointerUp={finishStroke}
                onPointerCancel={finishStroke}
                onLostPointerCapture={finishStroke}
              />
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="notice-banner">
          {error}
        </p>
      )}
    </section>
  )
}
