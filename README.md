# Panzy

Browser-based tools for preparing PAN correction photographs, signatures, and supporting document pages. Images are processed on the user's device and downloaded as JPEGs. Panzy is an independent preparation aid and does not submit applications.

## Image processing

Choose a workflow, adjust its output settings to match the destination portal, and select an image. Drag or pinch the crop frame, or use the keyboard and zoom buttons. Portrait background removal downloads the [MODNet model](https://huggingface.co/Xenova/modnet) from Hugging Face on first use and runs inference in a browser worker. The model is distributed under Apache 2.0. The photo remains on the device. The model download requires an internet connection and browser support for WebAssembly and OffscreenCanvas.

White is the default replacement color. Use the edge brush to correct the mask and inspect the result before downloading. Automated removal can miss fine hair or clothing. Check the destination portal's current rules before submitting, particularly for edited photos. Default dimensions and size limits are adjustable presets.# panzy
