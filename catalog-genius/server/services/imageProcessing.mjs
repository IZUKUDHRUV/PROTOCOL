import sharp from 'sharp';

/** Pixel work that never redraws the product: measuring, comparing, tone, padding and size. */
const MAX_PIXELS = 50_000_000;
const MIN_SIDE = 1000;
const open = (buffer) => sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: 'error' });

export async function inspectImage(buffer) {
  const { width, height, format } = await open(buffer).metadata();
  const { channels } = await open(buffer).stats();
  // A real photo varies; an all-but-uniform image is a failed render.
  const blank = channels.slice(0, 3).every((c) => c.stdev < 2);
  return { width, height, format, blank };
}

/** 64-bit difference hash, as 16 hex digits. */
export async function differenceHash(buffer) {
  const px = await open(buffer).flatten({ background: '#fff' }).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      bits = (bits << 1n) | (px[y * 9 + x] > px[y * 9 + x + 1] ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

export function hashDistance(a, b) {
  let diff = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  for (; diff; diff &= diff - 1n) count++;
  return count;
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : 100));

/**
 * Applies the suggested adjustments within narrow limits, so the product's real
 * colours stay recognisable. Returns null when nothing would change.
 */
export async function enhanceImage(buffer, suggested = {}) {
  const meta = await open(buffer).metadata();
  const brightness = clamp(suggested.brightness, 92, 112);
  const contrast = clamp(suggested.contrast, 92, 112);
  const saturation = clamp(suggested.saturation, 96, 106);
  const pad = Boolean(suggested.padToSquareWhite) && meta.width !== meta.height;
  const shortSide = Math.min(meta.width, meta.height);
  const scale = shortSide < MIN_SIDE ? Math.min(2, MIN_SIDE / shortSide) : 1;

  const changes = [];
  let img = open(buffer).rotate();
  if (brightness !== 100 || saturation !== 100) {
    img = img.modulate({ brightness: brightness / 100, saturation: saturation / 100 });
    if (brightness !== 100) changes.push(`Brightness ${brightness}%`);
    if (saturation !== 100) changes.push(`Saturation ${saturation}%`);
  }
  if (contrast !== 100) {
    img = img.linear(contrast / 100, 128 * (1 - contrast / 100));
    changes.push(`Contrast ${contrast}%`);
  }
  if (scale > 1 || pad) {
    const width = Math.round(meta.width * scale);
    const height = Math.round(meta.height * scale);
    const side = Math.max(width, height);
    img = pad
      ? img.resize(side, side, { fit: 'contain', background: '#ffffff', kernel: 'lanczos3' })
      : img.resize(width, height, { kernel: 'lanczos3' });
    if (scale > 1) changes.push(`Resized to ${pad ? side : width} px wide (adds no new detail)`);
    if (pad) changes.push('Padded to a square on white');
  }
  if (changes.length === 0) return null;

  const format = ['jpeg', 'png', 'webp'].includes(meta.format) ? meta.format : 'png';
  const out = await img.toFormat(format, format === 'png' ? {} : { quality: 92 }).toBuffer();
  return { buffer: out, mimeType: `image/${format}`, changes };
}

/** Reference photos can arrive as AVIF, GIF or very large files; the image model takes JPEG, PNG or WebP. */
export async function toModelInput(buffer) {
  const { width, height, format } = await open(buffer).metadata();
  if (['jpeg', 'png', 'webp'].includes(format) && Math.max(width, height) <= 2048) {
    return { buffer, mimeType: `image/${format}`, width, height };
  }
  const out = await open(buffer)
    .rotate()
    .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true });
  return { buffer: out.data, mimeType: 'image/jpeg', width: out.info.width, height: out.info.height };
}

/** A small copy for visual checks that do not need full resolution. */
export async function previewJpeg(buffer) {
  const out = await open(buffer)
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 85 })
    .toBuffer();
  return { buffer: out, mimeType: 'image/jpeg' };
}

/** The same picture at full size as a high-quality JPEG (WebP when it has transparency). Null when that saves nothing. */
export async function compactImage(buffer) {
  try {
    const { format } = await open(buffer).metadata();
    if (format !== 'png') return null;
    const { isOpaque } = await open(buffer).stats();
    const out = isOpaque
      ? await open(buffer).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer()
      : await open(buffer).webp({ quality: 92 }).toBuffer();
    if (out.length >= buffer.length) return null;
    return { buffer: out, mimeType: isOpaque ? 'image/jpeg' : 'image/webp' };
  } catch {
    return null; // Unreadable data is stored as it came; validation reports it.
  }
}
