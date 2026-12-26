import { analyzeImageForensics } from './imageForensics.mjs';

const AI_NAME_PATTERN =
  /(ai[-_ ]?gen|generated|midjourney|mj[-_]|dall[-_]?e|chatgpt|gpt[-_]?image|gemini|imagen|flux|sdxl|stable[-_ ]?diffusion|firefly|leonardo|ideogram|synthetic)/i;

function svgCompatibilityFallback(fileName, dataUrl) {
  if (AI_NAME_PATTERN.test(String(fileName || ''))) {
    return {
      originType: 'ai-generated',
      confidence: 'Medium',
      reason: `Vector SVG placeholder labeled "${fileName}" — no raster pixels to analyze.`,
      method: 'svg-metadata-compatibility',
    };
  }
  if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/svg+xml')) {
    return {
      originType: 'original',
      confidence: 'Low',
      reason: 'Vector SVG asset (pixel-level photographic forensics not applicable).',
      method: 'svg-metadata-compatibility',
    };
  }
  return {
    originType: 'original',
    confidence: 'Low',
    reason: 'Inconclusive non-raster asset.',
    method: 'svg-metadata-compatibility',
  };
}

export async function classifyImageOrigin({ dataUrl, fileName = '' }) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw Object.assign(new Error('Image dataUrl is required.'), { statusCode: 400 });
  }

  const rasterMatch = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    dataUrl.trim()
  );

  if (!rasterMatch) {
    return svgCompatibilityFallback(fileName, dataUrl);
  }

  const forensics = await analyzeImageForensics({ dataUrl, fileName });
  const isAi =
    forensics.classification === 'Likely AI-generated image' ||
    forensics.classification === 'Potentially manipulated or partially AI-edited image';
  const confidence =
    forensics.confidencePercent >= 80
      ? 'High'
      : forensics.confidencePercent >= 62
      ? 'Medium'
      : 'Low';

  return {
    originType: isAi ? 'ai-generated' : 'original',
    confidence,
    reason: forensics.humanExplanation,
    method: forensics.technicalEvidence.modelsUsed.join(' + '),
    forensics,
  };
}
