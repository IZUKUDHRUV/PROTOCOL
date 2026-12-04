import path from 'node:path';

export const ALLOWED_REFERENCE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_OUTPUT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_REFERENCE_FILE_BYTES = 7 * 1024 * 1024; // 7 MB
export const MAX_GENERATED_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_OUTPUTS_PER_REQUEST = 4;

const RATE_WINDOW_MS = Number(process.env.STUDIO_RATE_LIMIT_WINDOW_MS || 60_000);
const RATE_MAX_REQUESTS = Number(process.env.STUDIO_RATE_LIMIT_MAX || 18);
const rateBuckets = new Map();

export function normalizeMimeType(mimeType) {
  const clean = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg') return 'image/jpeg';
  return clean;
}

export function detectMagicMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

export function mimeToExtension(mimeType) {
  switch (normalizeMimeType(mimeType)) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
    default:
      return 'jpg';
  }
}

export function validateImageUpload({ dataUrl, mimeType, fileName, maxBytes = MAX_REFERENCE_FILE_BYTES }) {
  const raw = String(dataUrl || '').trim();
  let declaredMime = normalizeMimeType(mimeType);
  let base64Body = raw;

  const dataUrlMatch = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw);
  if (dataUrlMatch) {
    declaredMime = normalizeMimeType(dataUrlMatch[1]) || declaredMime;
    base64Body = dataUrlMatch[2].replace(/\s+/g, '');
  } else if (!raw || !/^[A-Za-z0-9+/=\s]+$/.test(raw)) {
    throw Object.assign(new Error('Invalid image payload. Expected a base64 JPEG, PNG, or WEBP file.'), {
      statusCode: 400,
    });
  }

  if (declaredMime && !ALLOWED_REFERENCE_MIME_TYPES.has(declaredMime)) {
    throw Object.assign(
      new Error(`Unsupported file type "${declaredMime}". Allowed types: JPEG, JPG, PNG, WEBP.`),
      { statusCode: 400 }
    );
  }

  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) {
    throw Object.assign(new Error('Uploaded image file is empty.'), { statusCode: 400 });
  }
  if (buffer.length > maxBytes) {
    throw Object.assign(
      new Error(
        `Image file exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB maximum limit.`
      ),
      { statusCode: 413 }
    );
  }

  const detectedMime = detectMagicMimeType(buffer);
  if (!detectedMime || !ALLOWED_REFERENCE_MIME_TYPES.has(detectedMime)) {
    throw Object.assign(
      new Error('Image content signature is invalid. Upload a genuine JPEG, PNG, or WEBP image.'),
      { statusCode: 400 }
    );
  }

  if (declaredMime && detectedMime !== declaredMime) {
    throw Object.assign(
      new Error(
        `File signature (${detectedMime}) does not match declared MIME type (${declaredMime}).`
      ),
      { statusCode: 400 }
    );
  }

  return {
    buffer,
    mimeType: detectedMime,
    byteSize: buffer.length,
    safeFileName: sanitizeFilename(fileName, mimeToExtension(detectedMime)),
  };
}

export function validateGeneratedImageBuffer(buffer, declaredMimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw Object.assign(new Error('Generated image buffer is empty.'), { statusCode: 502 });
  }
  if (buffer.length > MAX_GENERATED_FILE_BYTES) {
    throw Object.assign(
      new Error('Generated image exceeds the 15 MB output limit.'),
      { statusCode: 502 }
    );
  }
  const detected = detectMagicMimeType(buffer);
  const declared = normalizeMimeType(declaredMimeType);
  const effectiveMime = detected || (ALLOWED_OUTPUT_MIME_TYPES.has(declared) ? declared : null);
  if (!effectiveMime || !ALLOWED_OUTPUT_MIME_TYPES.has(effectiveMime)) {
    throw Object.assign(
      new Error('Gemini returned an unsupported image output format.'),
      { statusCode: 502 }
    );
  }
  return {
    buffer,
    mimeType: effectiveMime,
    byteSize: buffer.length,
  };
}

export function sanitizeFilename(rawName, fallbackExt = 'png') {
  const base = path.basename(String(rawName || 'product-image')).replace(/[\u0000-\u001F\u007F]/g, '');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^_+/, '').slice(0, 80);
  if (!cleaned) return `image.${fallbackExt}`;
  return cleaned;
}

export function sanitizeUntrustedText(value, maxLength = 2000) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/<\/?[A-Z_]+>/g, '')
    .trim()
    .slice(0, maxLength);
}

export function formatDelimitedBlock(tag, fields) {
  const safeTag = String(tag).replace(/[^A-Z0-9_]/g, '');
  const lines = [];
  for (const [k, v] of Object.entries(fields)) {
    const cleanVal = sanitizeUntrustedText(v, 1500);
    if (cleanVal) {
      lines.push(`${k}: ${cleanVal}`);
    }
  }
  return `<${safeTag}>\n${lines.join('\n')}\n</${safeTag}>`;
}

export function checkStudioRateLimit(userId, bucket = 'studio_generate') {
  const key = `${bucket}:${userId}`;
  const now = Date.now();
  const windowStart = now - RATE_WINDOW_MS;
  const timestamps = (rateBuckets.get(key) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= RATE_MAX_REQUESTS) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec, remaining: 0 };
  }

  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, RATE_MAX_REQUESTS - timestamps.length),
  };
}

export function resetStudioRateLimitsForTest() {
  rateBuckets.clear();
}
