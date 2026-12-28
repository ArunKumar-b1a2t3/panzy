import { pipeline } from '@huggingface/transformers'

// The worker receives a resized local image. Only model assets are fetched.
self.addEventListener('message', async (event: MessageEvent<Blob>) => {
  try {
    const segmenter = await pipeline('background-removal', 'Xenova/modnet', {
      device: 'wasm',
      dtype: 'fp32',
      progress_callback: (progress) => {
        if (progress.status === 'progress' && progress.total > 0) {
          self.postMessage({
            type: 'download',
            percent: Math.round((progress.loaded / progress.total) * 100),
          })
        }
      },
    })
    self.postMessage({ type: 'processing' })
    const result = await segmenter(event.data)
    if (result.channels !== 4)
      throw new Error('The model returned an invalid mask.')
    const alpha = new Uint8ClampedArray(result.width * result.height)
    for (let i = 0; i < alpha.length; i++) alpha[i] = result.data[i * 4 + 3]
    self.postMessage(
      { type: 'mask', width: result.width, height: result.height, alpha },
      { transfer: [alpha.buffer] },
    )
    await segmenter.dispose()
  } catch (error) {
    self.postMessage({
      type: 'error',
      message:
        error instanceof Error ? error.message : 'Background removal failed.',
    })
  }
})
