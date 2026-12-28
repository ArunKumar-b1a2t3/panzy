import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Camera,
  Check,
  FileText,
  Info,
  LockKeyhole,
  PenLine,
  Plus,
  Minus,
  RotateCcw,
  ShieldCheck,
  Upload,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type PointerEvent,
} from 'react'

import {
  calculateCrop,
  createImageSpec,
  DEFAULT_SETTINGS,
  validSettings,
  processPanImage,
  type OutputSettings,
  type CropRectangle,
  type ProcessedImage,
  type WorkflowMode,
} from '#/lib/image-processing'
import {
  drawPortrait,
  type PortraitBackground,
} from '@/lib/portrait-background'
import { PortraitBackgroundControls } from '@/components/portrait-background-controls'

type WorkflowStep = 'select' | 'adjust' | 'review'

interface WorkflowCardData {
  mode: WorkflowMode
  title: string
  description: string
  Icon: LucideIcon
  chips: string[]
}

interface ReadyFile extends ProcessedImage {
  id: number
  previewUrl: string
  pageNumber: number
  downloadName: string
  originalName: string
  dpi: number
}

const workflowCards: WorkflowCardData[] = [
  {
    mode: 'photo',
    title: 'Photograph',
    description:
      'Frame a clear, front-facing photo in the required portrait box.',
    Icon: UserRound,
    chips: ['25 × 35 mm', '200 DPI', 'JPEG · up to 20 KB'],
  },
  {
    mode: 'signature',
    title: 'Signature',
    description:
      'Crop your signature on a clean background and check its final size.',
    Icon: PenLine,
    chips: ['45 × 20 mm', '200 DPI', 'JPEG · up to 10 KB'],
  },
  {
    mode: 'document',
    title: 'Supporting documents',
    description:
      'Prepare each document page as a compact black-and-white JPEG.',
    Icon: FileText,
    chips: ['200 DPI', 'Grayscale', 'JPEG · up to 300 KB/page'],
  },
]

export const Route = createFileRoute('/')({
  head: () => ({
    meta: [
      { title: 'Panzy — photos, signatures, documents ready' },
      {
        name: 'description',
        content:
          'Prepare PAN correction photos, signatures, and document pages locally on your device.',
      },
      {
        property: 'og:title',
        content: 'Panzy — photos, signatures, documents ready',
      },
      {
        property: 'og:description',
        content:
          'Prepare PAN correction files on your device before you submit them.',
      },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: Index,
})

function Index() {
  const [mode, setMode] = useState<WorkflowMode | null>(null)
  const [settings, setSettings] = useState<OutputSettings>(
    DEFAULT_SETTINGS.photo,
  )
  const [step, setStep] = useState<WorkflowStep>('select')
  const [sourceImage, setSourceImage] = useState<HTMLImageElement | null>(null)
  const [sourceUrl, setSourceUrl] = useState<string | null>(null)
  const [sourceName, setSourceName] = useState('')
  const [background, setBackground] = useState<PortraitBackground | null>(null)
  const [backgroundWorking, setBackgroundWorking] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [panX, setPanX] = useState(50)
  const [panY, setPanY] = useState(50)
  const [processed, setProcessed] = useState<ReadyFile | null>(null)
  const [documentPages, setDocumentPages] = useState<ReadyFile[]>([])
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const localUrls = useRef<string[]>([])
  const imageInput = useRef<HTMLInputElement | null>(null)
  const cameraInput = useRef<HTMLInputElement | null>(null)
  const nextId = useRef(1)
  const generation = useRef(0)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const drag = useRef<{
    x: number
    y: number
    panX: number
    panY: number
    width: number
    height: number
    maxX: number
    maxY: number
  } | null>(null)

  useEffect(() => {
    return () => {
      for (const url of localUrls.current) URL.revokeObjectURL(url)
    }
  }, [])

  const selectedCard = workflowCards.find((card) => card.mode === mode)
  const settingsValid = mode ? validSettings(mode, settings) : false
  const specs = mode
    ? createImageSpec(mode, settingsValid ? settings : DEFAULT_SETTINGS[mode])
    : null
  const crop =
    mode && sourceImage && specs
      ? calculateCrop(
          sourceImage.naturalWidth,
          sourceImage.naturalHeight,
          mode,
          zoom,
          panX,
          panY,
          specs,
        )
      : null
  const previewRatio =
    mode === 'document' && sourceImage
      ? sourceImage.naturalWidth / sourceImage.naturalHeight
      : (specs?.ratio ?? 1)

  function makeLocalUrl(blob: Blob) {
    const url = URL.createObjectURL(blob)
    localUrls.current.push(url)
    return url
  }

  function releaseUrl(url: string | null) {
    if (!url) return
    URL.revokeObjectURL(url)
    localUrls.current = localUrls.current.filter((item) => item !== url)
  }

  function clearWorkflow() {
    generation.current += 1
    setBusy(false)
    for (const url of localUrls.current) URL.revokeObjectURL(url)
    localUrls.current = []
    setMode(null)
    setStep('select')
    setSourceImage(null)
    setSourceUrl(null)
    setSourceName('')
    setBackground(null)
    setBackgroundWorking(false)
    pointers.current.clear()
    pinch.current = null
    setZoom(1)
    setPanX(50)
    setPanY(50)
    setProcessed(null)
    setDocumentPages([])
    setErrorMessage(null)
  }

  function chooseWorkflow(nextMode: WorkflowMode) {
    clearWorkflow()
    setSettings({ ...DEFAULT_SETTINGS[nextMode] })
    setMode(nextMode)
  }

  async function handleImageSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || !mode || !settingsValid) return

    setErrorMessage(null)
    setProcessed(null)
    const request = ++generation.current
    let url: string | null = null
    try {
      if (!file.type.startsWith('image/')) {
        throw new Error('Choose a photo or image file to continue.')
      }
      url = makeLocalUrl(file)
      const image = new Image()
      image.decoding = 'async'
      image.src = url
      await image.decode()
      if (request !== generation.current) {
        releaseUrl(url)
        return
      }
      setSourceImage(image)
      setSourceUrl(url)
      setSourceName(file.name)
      setZoom(1)
      setPanX(50)
      setPanY(50)
      setStep('adjust')
    } catch {
      releaseUrl(url)
      if (request !== generation.current) return
      setErrorMessage(
        "We couldn't open that image. Try a JPG or PNG file, then choose it again.",
      )
    }
  }

  async function prepareImage() {
    if (!sourceImage || !mode || !specs) return
    setBusy(true)
    const request = generation.current
    setErrorMessage(null)
    try {
      const result = await processPanImage(
        sourceImage,
        mode,
        zoom,
        panX,
        panY,
        specs,
        mode === 'photo' ? background : null,
      )
      if (request !== generation.current) return
      const id = nextId.current
      nextId.current += 1
      const pageNumber = mode === 'document' ? documentPages.length + 1 : 0
      const downloadName =
        mode === 'document'
          ? `pan-document-page-${pageNumber}.jpg`
          : `pan-${mode}.jpg`
      const readyFile: ReadyFile = {
        ...result,
        id,
        pageNumber,
        downloadName,
        originalName: sourceName,
        dpi: specs.dpi,
        previewUrl: makeLocalUrl(result.blob),
      }
      setProcessed(readyFile)
      if (mode === 'document' && readyFile.withinLimit) {
        setDocumentPages((pages) => [...pages, readyFile])
      }
      setStep('review')
      if (!readyFile.withinLimit) {
        setErrorMessage(
          `This image is still over ${specs.maxSize} at the required dimensions. Try zooming in to remove unused background, then check it again. The image will not be stretched or silently resized.`,
        )
      }
    } catch (error) {
      if (request !== generation.current) return
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "We couldn't prepare this image. Try a different file.",
      )
    } finally {
      if (request === generation.current) setBusy(false)
    }
  }

  function returnToCrop() {
    if (mode === 'document' && processed?.withinLimit) {
      setDocumentPages((pages) =>
        pages.filter((page) => page.id !== processed.id),
      )
    }
    releaseUrl(processed?.previewUrl ?? null)
    setProcessed(null)
    setErrorMessage(null)
    setStep('adjust')
  }

  function addAnotherDocumentPage() {
    releaseUrl(sourceUrl)
    if (processed && !processed.withinLimit) releaseUrl(processed.previewUrl)
    setSourceImage(null)
    setSourceUrl(null)
    setSourceName('')
    setProcessed(null)
    setErrorMessage(null)
    setZoom(1)
    setPanX(50)
    setPanY(50)
    setStep('select')
  }

  function chooseAnotherImage() {
    generation.current += 1
    releaseUrl(sourceUrl)
    setBusy(false)
    setSourceImage(null)
    setSourceUrl(null)
    setSourceName('')
    setBackground(null)
    setBackgroundWorking(false)
    setErrorMessage(null)
    setStep('select')
  }

  function formatKilobytes(size: number) {
    return `${(size / 1000).toFixed(1)} KB`
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!crop || !sourceImage || event.button !== 0) return
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    })
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      pinch.current = {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom,
      }
      drag.current = null
      return
    }
    if (pointers.current.size > 2) return
    const bounds = event.currentTarget.getBoundingClientRect()
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      panX,
      panY,
      width: bounds.width,
      height: bounds.height,
      maxX: sourceImage.naturalWidth / crop.width - 1,
      maxY: sourceImage.naturalHeight / crop.height - 1,
    }
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    })
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      setZoom(
        Math.min(
          3,
          Math.max(1, (pinch.current.zoom * distance) / pinch.current.distance),
        ),
      )
      return
    }
    const start = drag.current
    if (!start) return
    const clamp = (value: number) => Math.min(100, Math.max(0, value))
    if (start.maxX > 0 && start.width > 0) {
      setPanX(
        clamp(
          start.panX -
            ((event.clientX - start.x) / start.width / start.maxX) * 100,
        ),
      )
    }
    if (start.maxY > 0 && start.height > 0) {
      setPanY(
        clamp(
          start.panY -
            ((event.clientY - start.y) / start.height / start.maxY) * 100,
        ),
      )
    }
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
    pinch.current = null
    drag.current = null
    // Releasing one finger ends the gesture. The next touch starts a fresh drag.
    if (pointers.current.size) pointers.current.clear()
  }

  function resetFrame() {
    setZoom(1)
    setPanX(50)
    setPanY(50)
    pointers.current.clear()
    pinch.current = null
    drag.current = null
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link
          to="/"
          className="brand-wordmark"
          onClick={clearWorkflow}
          aria-label="Panzy home"
        >
          <img src="/panzy-mark.svg" width="36" height="36" alt="" />
          Panzy <span>Tools</span>
        </Link>
        <div className="privacy-pill">
          <LockKeyhole size={14} aria-hidden="true" />
          Files stay on this device
        </div>
      </header>

      <main className="page-wrap">
        {mode && selectedCard && specs ? (
          <section className="workspace" aria-labelledby="workspace-title">
            <div className="workspace-topline">
              <button className="workflow-back" onClick={clearWorkflow}>
                <ArrowLeft size={15} aria-hidden="true" /> All file types
              </button>
              <span className="eyebrow">PAN correction tools</span>
            </div>
            <div className="workspace-heading">
              <span className="eyebrow">{selectedCard.title}</span>
              <h1 id="workspace-title">
                {step === 'select'
                  ? `Let's prepare your ${mode === 'document' ? 'document page' : mode}.`
                  : step === 'adjust'
                    ? 'Frame it just right.'
                    : 'Check your finished file.'}
              </h1>
              <p>
                {step === 'select'
                  ? 'Check the requirements first, then take a fresh picture or choose one from your device.'
                  : step === 'adjust'
                    ? "Move and zoom the image inside the guide. The area inside the frame is what you'll save."
                    : 'Review every requirement before you download. Your original stays unchanged.'}
              </p>
            </div>

            <ol className="progress-steps" aria-label="Preparation steps">
              {[
                ['select', 'Choose image'],
                ['adjust', 'Frame image'],
                ['review', 'Check & save'],
              ].map(([stepName, title], index) => (
                <li
                  className={`progress-step ${['select', 'adjust', 'review'].indexOf(step) > index ? 'is-done' : ''}`}
                  aria-current={step === stepName ? 'step' : undefined}
                  key={stepName}
                >
                  <span className="progress-step-number">{index + 1}</span>
                  {title}
                </li>
              ))}
            </ol>

            {step === 'select' && (
              <>
                <div className="spec-banner">
                  <Info size={19} aria-hidden="true" />
                  <div>
                    <strong>
                      Before you capture, here are the requirements
                    </strong>
                    <p>
                      {specs.dimensions} · {specs.dpi} DPI · {specs.color} ·{' '}
                      {specs.format} · up to {specs.maxSize}
                      {mode === 'document' ? ' per page' : ''}
                    </p>
                  </div>
                </div>

                {errorMessage && <Notice message={errorMessage} />}

                <OutputSettingsPanel
                  mode={mode}
                  settings={settings}
                  onChange={setSettings}
                  valid={settingsValid}
                  hasPages={documentPages.length > 0}
                />

                {mode === 'document' && documentPages.length > 0 && (
                  <div
                    className="page-list-panel"
                    aria-label="Prepared document pages"
                  >
                    <h2>
                      {documentPages.length} page
                      {documentPages.length === 1 ? '' : 's'} ready
                    </h2>
                    {documentPages.map((page) => (
                      <DocumentPageRow key={page.id} page={page} />
                    ))}
                  </div>
                )}

                <div className="source-grid">
                  <article className="source-option">
                    <div className="source-option-icon">
                      <Camera size={21} aria-hidden="true" />
                    </div>
                    <h2>Use your camera</h2>
                    <p>
                      On supported phones and tablets, open the camera to
                      capture an image.
                    </p>
                    <input
                      ref={cameraInput}
                      className="hidden-file-input"
                      type="file"
                      accept="image/*"
                      capture={mode === 'photo' ? 'user' : 'environment'}
                      aria-label="Take an image with your camera"
                      onChange={handleImageSelection}
                    />
                    <button
                      className="secondary-action camera-button"
                      disabled={!settingsValid}
                      onClick={() => cameraInput.current?.click()}
                    >
                      <Camera size={16} aria-hidden="true" /> Take a picture
                    </button>
                  </article>
                  <article className="source-option">
                    <div className="source-option-icon">
                      <Upload size={21} aria-hidden="true" />
                    </div>
                    <h2>Upload an image</h2>
                    <p>
                      Choose an existing JPG or PNG. It is processed here in
                      your browser.
                    </p>
                    <input
                      ref={imageInput}
                      className="hidden-file-input"
                      type="file"
                      accept="image/*"
                      aria-label="Upload an image"
                      onChange={handleImageSelection}
                    />
                    <button
                      className="secondary-action"
                      disabled={!settingsValid}
                      onClick={() => imageInput.current?.click()}
                    >
                      <Upload size={16} aria-hidden="true" /> Choose a file
                    </button>
                  </article>
                </div>

                {mode === 'photo' && (
                  <div className="privacy-banner">
                    <Info size={17} aria-hidden="true" />
                    Use a clear, front-facing photo with even light. Avoid
                    shadows and keep your face centered.
                  </div>
                )}
                {mode === 'signature' && (
                  <div className="privacy-banner">
                    <Info size={17} aria-hidden="true" />
                    Sign on clean, light paper using dark ink. Keep the whole
                    signature inside the crop guide.
                  </div>
                )}
                {mode === 'document' && (
                  <div className="privacy-banner">
                    <Info size={17} aria-hidden="true" />
                    Place one page on a flat surface with all edges visible. Add
                    document pages one at a time.
                  </div>
                )}
              </>
            )}

            {step === 'adjust' && sourceImage && sourceUrl && crop && (
              <>
                <div className="adjust-grid">
                  <section
                    className="crop-panel"
                    aria-label="Image crop preview"
                  >
                    <div className="panel-heading">
                      <div>
                        <h2>Position inside the guide</h2>
                        <p>{sourceName}</p>
                      </div>
                      <span className="file-note">
                        <ShieldCheck size={15} aria-hidden="true" /> On this
                        device
                      </span>
                    </div>
                    <div className="crop-area">
                      <div
                        className="crop-frame"
                        style={
                          { '--crop-ratio': previewRatio } as CSSProperties
                        }
                        onPointerDown={startDrag}
                        onPointerMove={moveDrag}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        onLostPointerCapture={endDrag}
                        tabIndex={0}
                        role="group"
                        aria-label="Crop frame. Use arrow keys to move and plus or minus to zoom."
                        onKeyDown={(event) => {
                          const keys: Record<string, () => void> = {
                            ArrowLeft: () => setPanX((n) => Math.max(0, n - 2)),
                            ArrowRight: () =>
                              setPanX((n) => Math.min(100, n + 2)),
                            ArrowUp: () => setPanY((n) => Math.max(0, n - 2)),
                            ArrowDown: () =>
                              setPanY((n) => Math.min(100, n + 2)),
                            '+': () => setZoom((n) => Math.min(3, n + 0.1)),
                            '-': () => setZoom((n) => Math.max(1, n - 0.1)),
                            Home: resetFrame,
                          }
                          if (keys[event.key]) {
                            event.preventDefault()
                            keys[event.key]()
                          }
                        }}
                      >
                        {mode === 'photo' && background ? (
                          <PortraitPreview
                            image={sourceImage}
                            crop={crop}
                            background={background}
                          />
                        ) : (
                          <img
                            className="crop-image"
                            src={sourceUrl}
                            alt="Selected image inside the crop guide"
                            draggable={false}
                            style={{
                              width: `${(sourceImage.naturalWidth / crop.width) * 100}%`,
                              height: `${(sourceImage.naturalHeight / crop.height) * 100}%`,
                              left: `${(-crop.x / crop.width) * 100}%`,
                              top: `${(-crop.y / crop.height) * 100}%`,
                            }}
                          />
                        )}
                      </div>
                    </div>
                    <p className="crop-caption">
                      {mode === 'document'
                        ? 'The page keeps its natural shape; zoom in to leave out extra background.'
                        : `Final image: ${specs.pixels} · ${specs.dimensions}`}
                    </p>
                    <p className="crop-caption">
                      Drag to position. Pinch with two fingers to zoom, or use
                      the zoom buttons.
                    </p>
                  </section>

                  <section
                    className="controls-panel"
                    aria-label="Crop controls"
                  >
                    <h2>Small adjustments</h2>
                    <p>
                      Nothing is stretched. Adjust the frame until the subject
                      is placed comfortably.
                    </p>
                    <div className="gesture-actions">
                      <button
                        className="icon-action"
                        aria-label="Zoom out"
                        title="Zoom out"
                        disabled={zoom <= 1}
                        onClick={() => setZoom((n) => Math.max(1, n - 0.15))}
                      >
                        <Minus size={18} />
                      </button>
                      <span aria-live="polite">{zoom.toFixed(1)}×</span>
                      <button
                        className="icon-action"
                        aria-label="Zoom in"
                        title="Zoom in"
                        disabled={zoom >= 3}
                        onClick={() => setZoom((n) => Math.min(3, n + 0.15))}
                      >
                        <Plus size={18} />
                      </button>
                      <button
                        className="icon-action"
                        aria-label="Reset framing"
                        title="Reset framing"
                        onClick={resetFrame}
                      >
                        <RotateCcw size={18} />
                      </button>
                    </div>
                    {mode === 'photo' && (
                      <PortraitBackgroundControls
                        image={sourceImage}
                        background={background}
                        onChange={setBackground}
                        onWorkingChange={setBackgroundWorking}
                      />
                    )}
                    <div className="target-size">
                      <strong>Output requirements</strong>
                      {specs.dimensions} · {specs.dpi} DPI · JPEG · maximum{' '}
                      {specs.maxSize}
                      {mode === 'document' ? ' per page' : ''}
                    </div>
                    <div className="panel-actions">
                      <button
                        className="secondary-action"
                        onClick={chooseAnotherImage}
                      >
                        Choose another
                      </button>
                      <button
                        className="primary-action"
                        onClick={prepareImage}
                        disabled={busy || backgroundWorking}
                      >
                        {busy ? 'Preparing…' : 'Prepare file'}
                        {!busy && <ArrowRight size={16} aria-hidden="true" />}
                      </button>
                    </div>
                    {errorMessage && <Notice message={errorMessage} />}
                  </section>
                </div>
                <div className="privacy-banner">
                  <LockKeyhole size={16} aria-hidden="true" />
                  Your image is resized and compressed only to meet these
                  specifications. It is never stretched to force a match.
                </div>
              </>
            )}

            {step === 'review' && processed && (
              <>
                <div className="review-grid">
                  <section
                    className="review-panel"
                    aria-label="Prepared file preview"
                  >
                    <div className="panel-heading">
                      <div>
                        <h2>Preview</h2>
                        <p>{processed.originalName}</p>
                      </div>
                      <span className="file-note">
                        <BadgeCheck size={15} aria-hidden="true" /> JPEG
                      </span>
                    </div>
                    <div className="review-image-wrap">
                      <img
                        className={`review-image ${mode}`}
                        src={processed.previewUrl}
                        alt={`Prepared ${selectedCard.title.toLowerCase()} preview`}
                      />
                    </div>
                    {processed.withinLimit ? (
                      <div className="success-banner" role="status">
                        <Check size={18} aria-hidden="true" />
                        <span>
                          All listed checks passed. Your original file was left
                          unchanged.
                        </span>
                      </div>
                    ) : (
                      <Notice
                        message={
                          errorMessage ??
                          `This image exceeds ${specs.maxSize}. Try a closer crop.`
                        }
                      />
                    )}
                    <div className="review-actions">
                      {processed.withinLimit ? (
                        <a
                          className="download-action"
                          href={processed.previewUrl}
                          download={processed.downloadName}
                        >
                          <Upload size={16} aria-hidden="true" /> Download JPEG
                        </a>
                      ) : (
                        <button
                          className="download-action"
                          disabled
                          aria-disabled="true"
                        >
                          <Upload size={16} aria-hidden="true" /> Download not
                          ready
                        </button>
                      )}
                      <button
                        className="secondary-action"
                        onClick={returnToCrop}
                      >
                        Adjust crop
                      </button>
                    </div>
                  </section>

                  <section
                    className="review-panel"
                    aria-label="Validation results"
                  >
                    <div className="panel-heading">
                      <div>
                        <h2>Requirements check</h2>
                        <p>Checked on this device before download</p>
                      </div>
                      <ShieldCheck size={19} aria-hidden="true" />
                    </div>
                    <ul className="validation-list">
                      <ValidationRow
                        label="Dimensions"
                        value={
                          mode === 'document'
                            ? `${processed.width} × ${processed.height} px`
                            : (specs.pixels ?? 'Not specified')
                        }
                      />
                      <ValidationRow
                        label="Resolution"
                        value={`${specs.dpi} DPI`}
                      />
                      <ValidationRow label="Color" value={specs.color} />
                      <ValidationRow label="File type" value="JPEG" />
                      <li className="validation-row">
                        <span>File size</span>
                        <strong
                          className={
                            processed.withinLimit
                              ? 'validation-pass'
                              : 'validation-fail'
                          }
                        >
                          {formatKilobytes(processed.size)} / {specs.maxSize}
                        </strong>
                      </li>
                    </ul>
                    <div className="privacy-banner">
                      <LockKeyhole size={16} aria-hidden="true" />
                      Nothing was uploaded or saved to an account. Download the
                      file to keep a copy.
                    </div>
                  </section>
                </div>

                {mode === 'document' && documentPages.length > 0 && (
                  <section
                    className="page-list-panel"
                    aria-label="Prepared document pages"
                  >
                    <h2>Prepared pages</h2>
                    {documentPages.map((page) => (
                      <DocumentPageRow key={page.id} page={page} />
                    ))}
                  </section>
                )}

                <div className="panel-actions">
                  {mode === 'document' ? (
                    <button
                      className="primary-action"
                      onClick={addAnotherDocumentPage}
                    >
                      <Camera size={16} aria-hidden="true" /> Add another page
                    </button>
                  ) : null}
                  <button className="secondary-action" onClick={clearWorkflow}>
                    Prepare a different file
                  </button>
                </div>
              </>
            )}
          </section>
        ) : (
          <>
            <section className="landing-hero">
              <div>
                <span className="eyebrow">A simpler way to get ready</span>
                <h1>
                  Your PAN files,
                  <br />
                  <em>ready to go.</em>
                </h1>
                <p className="hero-description">
                  Prepare the right-sized photo, signature, and supporting pages
                  before you submit your PAN correction application.
                </p>
              </div>
              <aside className="privacy-note">
                <div className="privacy-note-icon">
                  <LockKeyhole size={19} aria-hidden="true" />
                </div>
                <strong>Your documents stay yours</strong>
                <p>
                  Photos and documents are prepared in this browser. Nothing is
                  sent to a server.
                </p>
              </aside>
            </section>

            <section aria-labelledby="workflow-title">
              <div className="section-heading">
                <div>
                  <h2 id="workflow-title">What are you preparing?</h2>
                  <p>
                    Choose a file type to see its requirements and get started.
                  </p>
                </div>
              </div>
              <div className="workflow-grid">
                {workflowCards.map(
                  ({ mode: cardMode, title, description, Icon, chips }) => (
                    <article className="workflow-card" key={cardMode}>
                      <div className="workflow-icon">
                        <Icon size={22} aria-hidden="true" />
                      </div>
                      <h3>{title}</h3>
                      <p>{description}</p>
                      <div
                        className="spec-list"
                        aria-label={`${title} requirements`}
                      >
                        {chips.map((chip) => (
                          <span className="spec-chip" key={chip}>
                            {chip}
                          </span>
                        ))}
                      </div>
                      <button
                        className="primary-action"
                        onClick={() => chooseWorkflow(cardMode)}
                      >
                        Prepare {title.toLowerCase()}{' '}
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </article>
                  ),
                )}
              </div>
            </section>

            <div className="steps-strip" aria-label="Three simple steps">
              <span className="step-number">01</span>
              <strong>Choose what you need</strong>
              <span className="step-divider" />
              <span className="step-number">02</span>
              <strong>Capture or upload</strong>
              <span className="step-divider" />
              <span className="step-number">03</span>
              <strong>Check and download</strong>
            </div>
          </>
        )}
      </main>

      <footer className="page-wrap footer-note">
        Panzy is a file-preparation aid, not a government application portal.
        Confirm the latest requirements with the destination portal before
        submitting.
      </footer>
    </div>
  )
}

function PortraitPreview({
  image,
  crop,
  background,
}: {
  image: HTMLImageElement
  crop: CropRectangle
  background: PortraitBackground
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const scale = 800 / Math.max(crop.width, crop.height)
    canvas.width = Math.max(1, Math.round(crop.width * scale))
    canvas.height = Math.max(1, Math.round(crop.height * scale))
    const context = canvas.getContext('2d')
    if (context)
      drawPortrait(
        context,
        image,
        crop,
        canvas.width,
        canvas.height,
        background,
      )
  }, [image, crop, background])
  return (
    <canvas
      ref={ref}
      className="portrait-preview"
      role="img"
      aria-label="Portrait with replacement background"
    />
  )
}

function Notice({ message }: { message: string }) {
  return (
    <div className="notice-banner" role="alert">
      <Info size={18} aria-hidden="true" />
      <span>{message}</span>
    </div>
  )
}

function OutputSettingsPanel({
  mode,
  settings,
  onChange,
  valid,
  hasPages,
}: {
  mode: WorkflowMode
  settings: OutputSettings
  onChange: (settings: OutputSettings) => void
  valid: boolean
  hasPages: boolean
}) {
  const fields: {
    key: keyof OutputSettings
    label: string
    min: number
    max: number
    step: number
  }[] = [
    ...(mode === 'document'
      ? []
      : [
          {
            key: 'widthMm' as const,
            label: 'Width (mm)',
            min: 5,
            max: 300,
            step: 0.1,
          },
          {
            key: 'heightMm' as const,
            label: 'Height (mm)',
            min: 5,
            max: 300,
            step: 0.1,
          },
        ]),
    { key: 'dpi', label: 'Resolution (DPI)', min: 72, max: 600, step: 1 },
    { key: 'maxKb', label: 'Maximum size (KB)', min: 1, max: 10240, step: 1 },
  ]
  return (
    <details className="settings-panel">
      <summary>Output settings</summary>
      <p>
        Use the defaults or enter the values requested by your submission
        portal. Dimensions are width × height.
      </p>
      <p>
        {mode === 'document'
          ? 'Document DPI is written to the JPEG metadata. Pixel dimensions follow the crop.'
          : 'Physical dimensions and DPI determine the output pixel dimensions.'}
      </p>
      <p>Width and height 5–300 mm · 72–600 DPI · 1–10,240 KB</p>
      <fieldset disabled={hasPages} className="settings-fields">
        <legend className="sr-only">Output requirements</legend>
        {fields.map(({ key, label, min, max, step }) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min={min}
              max={max}
              step={step}
              value={Number.isFinite(settings[key]) ? settings[key] : ''}
              onChange={(event) =>
                onChange({
                  ...settings,
                  [key]: event.currentTarget.valueAsNumber,
                })
              }
            />
          </label>
        ))}
      </fieldset>
      {hasPages && (
        <p>Settings are held fixed while this document has prepared pages.</p>
      )}
      {!valid && (
        <Notice message="Enter values within the ranges shown by the fields." />
      )}
      <button
        className="secondary-action"
        disabled={hasPages}
        onClick={() => onChange({ ...DEFAULT_SETTINGS[mode] })}
      >
        Restore defaults
      </button>
    </details>
  )
}

function ValidationRow({ label, value }: { label: string; value: string }) {
  return (
    <li className="validation-row">
      <span>{label}</span>
      <strong className="validation-pass">{value}</strong>
    </li>
  )
}

function DocumentPageRow({ page }: { page: ReadyFile }) {
  return (
    <div className="document-page-row">
      <div>
        <strong>
          Page {page.pageNumber} · {page.originalName}
        </strong>
        <span>
          {page.dpi} DPI · Grayscale · {`${(page.size / 1000).toFixed(1)} KB`}
        </span>
      </div>
      <a
        className="download-action"
        href={page.previewUrl}
        download={page.downloadName}
      >
        <Upload size={14} aria-hidden="true" /> Download
      </a>
    </div>
  )
}
