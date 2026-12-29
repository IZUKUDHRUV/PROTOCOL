import { evaluateImageQuality } from '../platformEngine.mjs';
import { judgeImage } from './fidelityCheck.mjs';
import { inspectImage } from './imageProcessing.mjs';

/** Checks one image against the product details and reference photos. Used by the studio agent and the public API. */
export async function validateProductImage({
  image,
  loadReferences,
  geminiService,
  productInfo,
  viewType = 'custom',
  aspectRatio = null,
  padded = false,
  requestedLook = '',
}) {
  const { width, height, format, blank } = await inspectImage(image.buffer);
  const fileIssues = evaluateImageQuality({ dataUrl: `data:image/${format};base64,`, width, height }).issues;
  if (aspectRatio && !padded) {
    const [w, h] = aspectRatio.split(':').map(Number);
    if (Math.abs(width / height / (w / h) - 1) > 0.05) {
      fileIssues.push(`The image is ${width}x${height}, not the requested ${aspectRatio} shape.`);
    }
  }
  const references = blank ? [] : await loadReferences();
  const review = blank
    ? null
    : await geminiService.reviewProductFidelity({
        referenceBuffers: references,
        generatedBuffer: image.buffer,
        generatedMimeType: image.mimeType,
        productInfo,
        viewType,
        requestedLook,
        allowWithoutReferences: true,
      });
  const noReference = 'There was no reference photo to compare with. Check the shape, colour and logo yourself.';
  return {
    ...judgeImage({ fileIssues, blank, review, hasReferences: references.length > 0 }),
    width,
    height,
    format,
    explanation: [review?.explanation, !references.length && !blank && noReference].filter(Boolean).join(' ') || 'The image is blank.',
    checkedAt: new Date().toISOString(),
  };
}
