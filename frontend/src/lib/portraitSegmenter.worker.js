import { ImageSegmenter } from '@mediapipe/tasks-vision';
import loader from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url&no-inline';
import binary from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url&no-inline';
import model from '../assets/portrait/selfie-segmenter.tflite?url&no-inline';
import { PORTRAIT_SIZE } from './portraitSize.js';

self.onmessage = async ({ data }) => {
  let bitmap, segmenter;
  try {
    bitmap = await createImageBitmap(data);
    const output = new OffscreenCanvas(PORTRAIT_SIZE, PORTRAIT_SIZE);
    const ctx = output.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    segmenter = await ImageSegmenter.createFromOptions({ wasmLoaderPath: loader, wasmBinaryPath: binary }, {
      baseOptions: { modelAssetPath: model, delegate: 'CPU' },
      canvas: new OffscreenCanvas(PORTRAIT_SIZE, PORTRAIT_SIZE),
      outputCategoryMask: false,
      outputConfidenceMasks: true,
    });
    let foundSubject = false;
    segmenter.segment(bitmap, ({ confidenceMasks }) => {
      const mask = confidenceMasks[1] ?? confidenceMasks[0];
      const confidence = mask.getAsFloat32Array();
      const matte = new OffscreenCanvas(mask.width, mask.height);
      const matteCtx = matte.getContext('2d');
      const pixels = matteCtx.createImageData(mask.width, mask.height);
      let subjectPixels = 0;
      let backgroundPixels = 0;
      for (let i = 0; i < confidence.length; i++) {
        if (confidence[i] >= 0.6) subjectPixels += 1;
        if (confidence[i] <= 0.2) backgroundPixels += 1;
        pixels.data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, (confidence[i] - 0.2) / 0.6));
      }
      if (Math.min(subjectPixels, backgroundPixels) < confidence.length * 0.01) return;
      foundSubject = true;
      matteCtx.putImageData(pixels, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(matte, 0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);
    });
    if (!foundSubject) throw new Error('No clear subject');
    self.postMessage(await output.convertToBlob({ type: 'image/png' }));
  } catch {
    self.postMessage(null);
  } finally {
    segmenter?.close();
    bitmap?.close();
  }
};
