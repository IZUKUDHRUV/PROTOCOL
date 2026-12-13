import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { inspectImageProvenance } from './provenance.mjs';
import { getGeminiTextModel } from './studioGemini.mjs';
import { sanitizeUntrustedText, validateImageUpload } from './studioSecurity.mjs';

const KNOWN_STOCK_MARKERS = [
  { pattern: /\bshutterstock\b/i, provider: 'Shutterstock' },
  { pattern: /\badobe\s*stock\b|adobestock/i, provider: 'Adobe Stock' },
  { pattern: /\bgetty\s*images?\b|gettyimages/i, provider: 'Getty Images' },
  { pattern: /\bistockphoto\b|\bistock\b/i, provider: 'iStock' },
  { pattern: /\bunsplash\b/i, provider: 'Unsplash' },
  { pattern: /\bpexels\b/i, provider: 'Pexels' },
  { pattern: /\bdepositphotos\b/i, provider: 'Depositphotos' },
  { pattern: /\bdreamstime\b/i, provider: 'Dreamstime' },
  { pattern: /\balamy\b/i, provider: 'Alamy' },
];

const EDITING_SOFTWARE_PATTERN =
  /(adobe\s*photoshop|lightroom|gimp|affinity\s*photo|pixelmator|snapseed|canva|facetune|remini|picsart)/i;
const AI_GENERATOR_SOFTWARE_PATTERN =
  /(midjourney|dall-?e|stable\s*diffusion|automatic1111|comfyui|invokeai|imagen|firefly|ideogram|flux)/i;

function parsePngStructure(buffer) {
  if (buffer.length < 24) return null;
  if (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  const bitDepth = buffer[24];
  const colorType = buffer[25];
  const chunks = [];
  let offset = 8;
  while (offset + 8 <= buffer.length && chunks.length < 64) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    chunks.push(type);
    offset += 12 + length;
    if (length > buffer.length || type === 'IEND') break;
  }
  return { format: 'PNG', width, height, bitDepth, colorType, chunks };
}

function parseJpegStructure(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  let width = null;
  let height = null;
  let quantizationTables = 0;
  let hasApp1Exif = false;
  let hasApp13Iptc = false;

  while (offset + 4 < buffer.length) {
    if (buffer[offset] !== 0xff) break;
    const marker = buffer[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segLen = buffer.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buffer.length) break;
    if (marker === 0xdb) quantizationTables += 1;
    if (marker === 0xe1) hasApp1Exif = true;
    if (marker === 0xed) hasApp13Iptc = true;
    if (
      (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
      segLen >= 7 &&
      offset + 9 <= buffer.length
    ) {
      height = buffer.readUInt16BE(offset + 5);
      width = buffer.readUInt16BE(offset + 7);
    }
    offset += 2 + segLen;
  }
  return {
    format: 'JPEG',
    width,
    height,
    quantizationTables,
    hasApp1Exif,
    hasApp13Iptc,
  };
}

function parseWebpStructure(buffer) {
  if (buffer.length < 30) return null;
  if (
    buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return null;
  }
  const chunk = buffer.subarray(12, 16).toString('ascii');
  let width = null;
  let height = null;
  if (chunk === 'VP8X' && buffer.length >= 30) {
    width = 1 + buffer.readUIntLE(24, 3);
    height = 1 + buffer.readUIntLE(27, 3);
  }
  return { format: 'WEBP', codec: chunk, width, height };
}

/**
 * Computes byte-window Shannon entropy & structural byte signature cleanly in JS.
 * Uses a deterministic 64-bit byte-grid structural fingerprint for duplicate/stock comparison.
 */
function computeStructuralSignals(buffer) {
  const sample = buffer.subarray(0, Math.min(buffer.length, 256 * 1024));
  const counts = new Uint32Array(256);
  for (let i = 0; i < sample.length; i += 1) {
    counts[sample[i]] += 1;
  }
  let entropy = 0;
  const len = Math.max(1, sample.length);
  for (let i = 0; i < 256; i += 1) {
    if (counts[i] === 0) continue;
    const p = counts[i] / len;
    entropy -= p * Math.log2(p);
  }

  // 64-bit structural band hash derived from evenly sampled image payload buckets
  const payloadStart = Math.min(64, Math.floor(buffer.length * 0.1));
  const slice = buffer.subarray(payloadStart);
  const bucketMeans = [];
  const step = Math.max(1, Math.floor(slice.length / 65));
  let totalMean = 0;
  for (let b = 0; b < 64; b += 1) {
    const start = b * step;
    const end = Math.min(slice.length, start + step);
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j += 1) {
      sum += slice[j];
      count += 1;
    }
    const mean = count > 0 ? sum / count : 0;
    bucketMeans.push(mean);
    totalMean += mean;
  }
  const avg = totalMean / 64;
  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    let nibble = 0;
    for (let bit = 0; bit < 4; bit += 1) {
      if (bucketMeans[i + bit] >= avg) nibble |= 1 << (3 - bit);
    }
    hex += nibble.toString(16);
  }

  return {
    byteSize: buffer.length,
    shannonEntropy: Number(entropy.toFixed(3)),
    structuralHash: hex,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
  };
}

export function extractExifAndSoftwareMetadata(buffer, mimeType = '') {
  const metaSlice = buffer.subarray(0, Math.min(buffer.length, 512 * 1024));
  const ascii = metaSlice.toString('latin1');
  const structure =
    parsePngStructure(buffer) ||
    parseJpegStructure(buffer) ||
    parseWebpStructure(buffer) || { format: mimeType || 'UNKNOWN', width: null, height: null };

  const softwareMatch =
    /(?:Software|CreatorTool|ProcessingSoftware)["'=:\s\0>]+([A-Za-z0-9 .,_/()-]{2,80})/i.exec(
      ascii
    );
  const cameraMakeMatch =
    /(Apple|Canon|NIKON CORPORATION|SONY|FUJIFILM|SAMSUNG|Google|OnePlus|Xiaomi|OPPO|LEICA|OM Digital|Panasonic|Hasselblad)\b/i.exec(
      ascii
    );
  const dateMatch = /(20\d{2}[:\-]\d{2}[:\-]\d{2}\s+\d{2}:\d{2}:\d{2})/.exec(ascii);
  const copyrightMatch = /(?:Copyright|Artist|Creator|Credit)["'=:\s\0>]+([A-Za-z0-9 .,©@_/-]{2,100})/i.exec(
    ascii
  );
  const hasSdParams = /\bSteps:\s*\d+.*?Sampler:/i.test(ascii) || ascii.includes('tEXtparameters');

  const stockMarkers = [];
  for (const entry of KNOWN_STOCK_MARKERS) {
    if (entry.pattern.test(ascii)) {
      stockMarkers.push(entry.provider);
    }
  }

  const software = softwareMatch ? softwareMatch[1].trim() : null;
  return {
    structure,
    hasExif: Boolean(
      structure?.hasApp1Exif || ascii.includes('Exif\u0000\u0000') || ascii.includes('eXIf')
    ),
    cameraMake: cameraMakeMatch ? cameraMakeMatch[1] : null,
    software,
    captureTimestamp: dateMatch ? dateMatch[1] : null,
    copyrightNotice: copyrightMatch ? copyrightMatch[1].trim() : null,
    hasEditingSoftwareMarker: Boolean(software && EDITING_SOFTWARE_PATTERN.test(software)),
    hasAiGeneratorChunk: Boolean(
      hasSdParams || (software && AI_GENERATOR_SOFTWARE_PATTERN.test(software))
    ),
    embeddedStockCredits: stockMarkers,
  };
}

export function computeHammingDistanceHex(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i += 1) {
    let x = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    while (x) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

export async function runVisualForensicsAnalysis({
  dataUrl,
  buffer: rawBuffer,
  mimeType: rawMimeType = '',
  imageUrl = '',
  fileName = 'uploaded-image.png',
  existingReports = [],
  clientFactory = null,
} = {}) {
  let buffer = Buffer.isBuffer(rawBuffer) ? rawBuffer : null;
  let mimeType = String(rawMimeType || '').toLowerCase();

  if (!buffer && typeof dataUrl === 'string' && /^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(dataUrl)) {
    const validated = validateImageUpload({
      dataUrl,
      mimeType,
      fileName: sanitizeUntrustedText(fileName, 120) || 'image.png',
    });
    buffer = validated.buffer;
    mimeType = validated.mimeType;
  }

  if (!buffer) {
    throw Object.assign(
      new Error(
        'Binary raster image (JPEG, PNG, or WEBP) is required for authentic forensic analysis.'
      ),
      { statusCode: 400 }
    );
  }

  const cleanName = sanitizeUntrustedText(fileName, 120) || 'image.png';
  const signals = computeStructuralSignals(buffer);
  const exif = extractExifAndSoftwareMetadata(buffer, mimeType);
  const provenance = inspectImageProvenance({
    buffer,
    mimeType,
    fileName: cleanName,
  });

  // Assessment B: Separate Stock / Source assessment
  let stockStatus = 'No known stock match';
  let stockDetail =
    'No embedded stock-agency IPTC/XMP metadata or known catalog duplicate was detected. Note: absence of an external reverse-image database match does not prove original photography.';
  const matchedSources = [...exif.embeddedStockCredits];

  const externalStockUrl = String(process.env.STOCK_MATCH_API_URL || '').trim();
  let stockServiceAvailable = false;
  if (matchedSources.length > 0) {
    stockStatus = 'Known stock image match';
    stockDetail = `Embedded XMP/IPTC credit metadata references: ${matchedSources.join(', ')}.`;
  } else {
    // Compare perceptual structural hash against previously analysed catalog records
    const nearMatch = (Array.isArray(existingReports) ? existingReports : []).find(
      (rep) =>
        rep.perceptualHash &&
        rep.imageName !== cleanName &&
        computeHammingDistanceHex(rep.perceptualHash, signals.structuralHash) <= 6
    );
    if (nearMatch) {
      stockStatus = 'Possible stock image match';
      stockDetail = `Structural hash is within close distance of previously indexed image "${nearMatch.imageName}".`;
    } else if (!externalStockUrl) {
      stockStatus = 'No verified stock match found';
      stockDetail =
        'Checked local structural hash and embedded IPTC/XMP metadata. External reverse-image search API (STOCK_MATCH_API_URL) is not configured, so web-wide stock distribution cannot be verified.';
    }
  }

  // Gemini multimodal visual forensics analysis (if API key configured)
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const canRunModel = Boolean(apiKey || typeof clientFactory === 'function');
  const modelName = getGeminiTextModel();
  let modelForensics = null;
  let modelError = null;

  if (canRunModel) {
    try {
      const ai =
        typeof clientFactory === 'function' ? clientFactory() : new GoogleGenAI({ apiKey });
      const res = await ai.models.generateContent({
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType || 'image/png',
                  data: buffer.toString('base64'),
                },
              },
              {
                text: `Perform an objective e-commerce image forensics inspection on this image.
Metadata context already extracted from binary (informational only; missing metadata does not imply AI):
- Format/Dimensions: ${exif.structure.format} ${exif.structure.width || '?'}x${exif.structure.height || '?'}
- EXIF camera make: ${exif.cameraMake || 'None'}
- Software tag: ${exif.software || 'None'}
- C2PA status: ${provenance.status}

Return strict JSON:
{
  "originCategory": "likely_camera" | "likely_ai" | "likely_manipulated" | "inconclusive",
  "aiConfidence": 0.0,
  "manipulationRisk": "low" | "medium" | "high" | "inconclusive",
  "visualEvidence": ["bullet 1", "bullet 2"],
  "suspiciousRegions": ["region description if visible, or empty"],
  "explanation": "Concise 2-sentence factual summary citing visual features and stating probabilistic limitations."
}`,
              },
            ],
          },
        ],
        config: {
          systemInstruction:
            'You are a digital image forensics analyst. Assess spatial artifacts, unnatural lighting/reflections, surface regularity, text/logo distortion, and compositing boundaries honestly. Do NOT infer AI solely from missing EXIF or filename.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'object',
            properties: {
              originCategory: {
                type: 'string',
                enum: ['likely_camera', 'likely_ai', 'likely_manipulated', 'inconclusive'],
              },
              aiConfidence: { type: 'number' },
              manipulationRisk: {
                type: 'string',
                enum: ['low', 'medium', 'high', 'inconclusive'],
              },
              visualEvidence: { type: 'array', items: { type: 'string' } },
              suspiciousRegions: { type: 'array', items: { type: 'string' } },
              explanation: { type: 'string' },
            },
            required: [
              'originCategory',
              'aiConfidence',
              'manipulationRisk',
              'visualEvidence',
              'suspiciousRegions',
              'explanation',
            ],
          },
        },
      });
      modelForensics = JSON.parse(String(res?.text || '{}').trim());
    } catch (err) {
      modelError = err instanceof Error ? err.message : 'Model inspection failed.';
    }
  }

  // Synthesize Assessment A: Image origin honestly without ever fabricating certainty
  let originStatus = 'Inconclusive';
  let confidenceScore = null;
  const evidence = [];

  if (provenance.status === 'c2pa_verified_ai' || exif.hasAiGeneratorChunk) {
    originStatus = 'Likely AI-generated';
    confidenceScore = 0.92;
    evidence.push(
      provenance.status === 'c2pa_verified_ai'
        ? provenance.notes
        : 'Embedded Stable Diffusion / AI generator generation parameters found in image metadata chunks.'
    );
  } else if (provenance.status === 'c2pa_verified_edit' || provenance.status === 'c2pa_invalid_signature') {
    originStatus = 'Possible manipulation';
    confidenceScore = 0.78;
    evidence.push(provenance.notes);
  } else if (modelForensics) {
    const score = Math.max(0, Math.min(1, Number(modelForensics.aiConfidence) || 0.5));
    confidenceScore = Number(score.toFixed(2));
    if (modelForensics.originCategory === 'likely_ai' && score >= 0.65) {
      originStatus = 'Likely AI-generated';
    } else if (modelForensics.originCategory === 'likely_manipulated' || modelForensics.manipulationRisk === 'high') {
      originStatus = 'Possible manipulation';
    } else if (modelForensics.originCategory === 'likely_camera' && score <= 0.35) {
      originStatus = exif.hasEditingSoftwareMarker ? 'Possible manipulation' : 'Likely authentic photograph';
    } else {
      originStatus = 'Inconclusive';
    }
    if (Array.isArray(modelForensics.visualEvidence)) {
      evidence.push(...modelForensics.visualEvidence.slice(0, 4).map((e) => sanitizeUntrustedText(e, 200)));
    }
  } else {
    originStatus = exif.hasEditingSoftwareMarker ? 'Possible manipulation' : 'Inconclusive';
    evidence.push(
      modelError
        ? `Vision forensics model unavailable (${modelError}); relying on structural binary/EXIF/C2PA inspection only.`
        : 'Vision forensics model skipped (GEMINI_API_KEY not configured); binary metadata & C2PA inspection only.'
    );
  }

  if (exif.cameraMake) {
    evidence.push(`EXIF camera metadata records manufacturer: ${exif.cameraMake} (note: EXIF can be stripped or edited).`);
  }
  if (exif.hasEditingSoftwareMarker) {
    evidence.push(`Image editing software tag present: ${exif.software}.`);
  }

  const disclaimer =
    'Automated image forensics, perceptual hashing, and metadata checks provide probabilistic indicators only and cannot guarantee real-world photographic authenticity.';

  const overallStatus =
    originStatus === 'Likely AI-generated'
      ? 'Likely AI-generated'
      : originStatus === 'Possible manipulation'
      ? 'Possible manipulation'
      : stockStatus === 'Known stock image match'
      ? 'Known stock match'
      : originStatus === 'Likely authentic photograph'
      ? 'Likely authentic photograph'
      : 'Inconclusive';

  return {
    id: `rep-${crypto.randomBytes(6).toString('hex')}`,
    imageName: cleanName,
    imageUrl: imageUrl || '',
    perceptualHash: signals.structuralHash,
    sha256: signals.sha256,
    overallStatus,
    confidenceScore,
    modelUsed: modelForensics ? modelName : null,
    originAssessment: {
      classification: originStatus,
      confidenceScore,
      manipulationRisk:
        modelForensics?.manipulationRisk ||
        (exif.hasEditingSoftwareMarker ? 'medium' : 'inconclusive'),
      visualEvidence: evidence,
      suspiciousRegions: Array.isArray(modelForensics?.suspiciousRegions)
        ? modelForensics.suspiciousRegions.slice(0, 5).map((r) => sanitizeUntrustedText(r, 180))
        : [],
      explanation:
        sanitizeUntrustedText(modelForensics?.explanation, 500) ||
        `${originStatus}: analyzed ${exif.structure.format} binary (${exif.structure.width || '?'}×${exif.structure.height || '?'}, entropy ${signals.shannonEntropy} bits/byte) and provenance metadata.`,
      limitations: disclaimer,
    },
    stockAssessment: {
      status: stockStatus,
      matchedProviders: matchedSources,
      externalLookupConfigured: stockServiceAvailable,
      detail: stockDetail,
    },
    provenance,
    exif: {
      ...exif,
      byteSize: signals.byteSize,
      shannonEntropy: signals.shannonEntropy,
      structuralHash: signals.structuralHash,
    },
    disclaimer,
    createdAt: new Date().toISOString(),
  };
}
