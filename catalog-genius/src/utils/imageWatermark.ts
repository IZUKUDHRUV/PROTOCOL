import { ImageOriginType } from '../types/catalog';

const AI_FILENAME_PATTERNS =
  /(ai[-_ ]?gen|generated|midjourney|mj[-_]|dall[-_]?e|chatgpt|gpt[-_]?image|gemini|imagen|flux|sdxl|stable[-_ ]?diffusion|firefly|leonardo|ideogram|render|synthetic)/i;

export function heuristicClassifyImageOrigin(
  fileName: string,
  width?: number,
  height?: number
): { originType: ImageOriginType; confidence: string; reason: string } {
  if (AI_FILENAME_PATTERNS.test(fileName)) {
    return {
      originType: 'ai-generated',
      confidence: 'High (metadata/filename)',
      reason: `Filename "${fileName}" matches known AI image-generation naming patterns.`,
    };
  }

  if (
    width &&
    height &&
    ((width === 1024 && height === 1024) ||
      (width === 1024 && height === 1792) ||
      (width === 1792 && height === 1024) ||
      (width === 1536 && height === 1024) ||
      (width === 1024 && height === 1536))
  ) {
    return {
      originType: 'ai-generated',
      confidence: 'Medium (resolution)',
      reason: `Exact ${width}×${height} generation resolution matches standard AI image output dimensions.`,
    };
  }

  return {
    originType: 'original',
    confidence: 'Initial check',
    reason: 'No AI-generator filename or fixed-dimension signature detected.',
  };
}

export async function applyAiWatermarkToDataUrl(sourceUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.width || 800;
      const h = img.height || 600;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable'));
        return;
      }

      // Draw original image
      ctx.drawImage(img, 0, 0, w, h);

      // Subtle repeating diagonal watermark across image
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-Math.PI / 6);
      const fontSize = Math.max(16, Math.round(Math.min(w, h) * 0.045));
      ctx.font = `700 ${fontSize}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.strokeStyle = 'rgba(28, 25, 23, 0.28)';
      ctx.lineWidth = Math.max(1.5, fontSize * 0.08);
      const stepY = fontSize * 3.8;
      for (let y = -h; y <= h; y += stepY) {
        ctx.strokeText('AI GENERATED', 0, y);
        ctx.fillText('AI GENERATED', 0, y);
      }
      ctx.restore();

      // Clear bottom banner badge
      const badgeH = Math.max(28, Math.round(h * 0.075));
      const padX = Math.max(12, Math.round(w * 0.025));
      ctx.fillStyle = 'rgba(28, 25, 23, 0.82)';
      ctx.fillRect(0, h - badgeH, w, badgeH);

      const labelFontSize = Math.max(11, Math.round(badgeH * 0.44));
      ctx.font = `700 ${labelFontSize}px sans-serif`;
      ctx.fillStyle = '#FEF3C7';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('AI GENERATED IMAGE • NOT AN UNEDITED ORIGINAL PHOTO', padX, h - badgeH / 2);

      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Failed to load image for watermarking'));
    img.src = sourceUrl;
  });
}
