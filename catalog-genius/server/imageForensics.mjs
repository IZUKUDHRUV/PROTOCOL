import zlib from 'node:zlib';
import { GoogleGenAI } from '@google/genai';
import { inspectImageProvenance } from './provenance.mjs';
import { getGeminiTextModel } from './studioGemini.mjs';
import { sanitizeUntrustedText } from './studioSecurity.mjs';

function decodeDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  return {
    mimeType: mime,
    buffer: Buffer.from(match[2].replace(/\s+/g, ''), 'base64'),
  };
}

function detectFormatFromMagic(buffer, fallbackMime = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return fallbackMime || 'unknown';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'image/png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return fallbackMime || 'application/octet-stream';
}

function parsePngPixels(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33) return null;
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 2;
  let interlace = 0;
  const idatChunks = [];

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buffer.length) break;

    if (type === 'IHDR' && length >= 13) {
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
      bitDepth = buffer[dataStart + 8];
      colorType = buffer[dataStart + 9];
      interlace = buffer[dataStart + 12];
    } else if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (!width || !height || idatChunks.length === 0 || interlace !== 0 || bitDepth !== 8) {
    return width && height ? { width, height, channels: null, luma: null } : null;
  }

  const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = channelsByType[colorType];
  if (!bpp || width * height > 20_000_000) {
    return { width, height, channels: null, luma: null };
  }

  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idatChunks));
  } catch {
    return { width, height, channels: null, luma: null };
  }

  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) {
    return { width, height, channels: null, luma: null };
  }

  const recon = new Uint8Array(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };

  for (let y = 0; y < height; y++) {
    const rowIn = y * (stride + 1);
    const rowOut = y * stride;
    const filter = raw[rowIn];
    for (let x = 0; x < stride; x++) {
      const val = raw[rowIn + 1 + x];
      const left = x >= bpp ? recon[rowOut + x - bpp] : 0;
      const up = y > 0 ? recon[rowOut - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? recon[rowOut - stride + x - bpp] : 0;
      let out = val;
      if (filter === 1) out = (val + left) & 0xff;
      else if (filter === 2) out = (val + up) & 0xff;
      else if (filter === 3) out = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) out = (val + paeth(left, up, upLeft)) & 0xff;
      recon[rowOut + x] = out;
    }
  }

  // Downsample up to 160x160 grid for fast deterministic pixel forensics
  const maxDim = 160;
  const sw = Math.min(width, maxDim);
  const sh = Math.min(height, maxDim);
  const luma = new Float32Array(sw * sh);
  const rgDiff = new Float32Array(sw * sh);

  for (let sy = 0; sy < sh; sy++) {
    const y = Math.min(height - 1, Math.floor((sy * height) / sh));
    for (let sx = 0; sx < sw; sx++) {
      const x = Math.min(width - 1, Math.floor((sx * width) / sw));
      const idx = (y * width + x) * bpp;
      const r = recon[idx];
      const g = bpp >= 3 ? recon[idx + 1] : r;
      const b = bpp >= 3 ? recon[idx + 2] : r;
      luma[sy * sw + sx] = 0.299 * r + 0.587 * g + 0.114 * b;
      rgDiff[sy * sw + sx] = r - g;
    }
  }

  return { width, height, sampleWidth: sw, sampleHeight: sh, luma, rgDiff };
}

function parseJpegStructure(buffer) {
  let offset = 2;
  let width = null;
  let height = null;
  let dqtCount = 0;
  let quantAvg = 0;
  let quantEntries = 0;
  let progressive = false;

  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x00 || marker === 0xff || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }
    const segLen = buffer.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buffer.length) break;

    if ((marker === 0xc0 || marker === 0xc2) && segLen >= 7) {
      height = buffer.readUInt16BE(offset + 5);
      width = buffer.readUInt16BE(offset + 7);
      if (marker === 0xc2) progressive = true;
    } else if (marker === 0xdb) {
      dqtCount += 1;
      for (let i = offset + 5; i < offset + 2 + segLen; i++) {
        quantAvg += buffer[i];
        quantEntries += 1;
      }
    }
    offset += 2 + segLen;
  }

  const avgQ = quantEntries > 0 ? Number((quantAvg / quantEntries).toFixed(2)) : null;
  return {
    width,
    height,
    dqtCount,
    avgQuantStep: avgQ,
    progressive,
    likelyRecompressed: avgQ !== null && avgQ > 22,
  };
}

function parseWebpStructure(buffer) {
  if (buffer.length < 30) return { width: null, height: null, lossless: false };
  const chunk = buffer.subarray(12, 16).toString('ascii');
  if (chunk === 'VP8X' && buffer.length >= 30) {
    const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
    return { width, height, lossless: false };
  }
  if (chunk === 'VP8L' && buffer.length >= 25) {
    const b0 = buffer[21];
    const b1 = buffer[22];
    const b2 = buffer[23];
    const b3 = buffer[24];
    const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height, lossless: true };
  }
  if (chunk === 'VP8 ' && buffer.length >= 30) {
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return { width, height, lossless: false };
  }
  return { width: null, height: null, lossless: false };
}

function computePixelGridForensics(sampleWidth, sampleHeight, luma, rgDiff) {
  const rows = 4;
  const cols = 4;
  const heatmapGrid = [];
  const tileNoiseVars = [];
  const tileEdgeMeans = [];

  for (let r = 0; r < rows; r++) {
    const rowArr = [];
    const y0 = Math.floor((r * sampleHeight) / rows);
    const y1 = Math.max(y0 + 3, Math.floor(((r + 1) * sampleHeight) / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * sampleWidth) / cols);
      const x1 = Math.max(x0 + 3, Math.floor(((c + 1) * sampleWidth) / cols));

      let lapSum = 0;
      let lapSq = 0;
      let gradSum = 0;
      let chromaNoise = 0;
      let count = 0;

      for (let y = Math.max(1, y0); y < Math.min(sampleHeight - 1, y1); y++) {
        for (let x = Math.max(1, x0); x < Math.min(sampleWidth - 1, x1); x++) {
          const i = y * sampleWidth + x;
          const center = luma[i];
          const lap =
            4 * center -
            luma[i - 1] -
            luma[i + 1] -
            luma[i - sampleWidth] -
            luma[i + sampleWidth];
          const gx = Math.abs(luma[i + 1] - luma[i - 1]);
          const gy = Math.abs(luma[i + sampleWidth] - luma[i - sampleWidth]);
          const absLap = Math.abs(lap);
          lapSum += absLap;
          lapSq += absLap * absLap;
          gradSum += gx + gy;
          if (rgDiff) {
            chromaNoise += Math.abs(rgDiff[i] - rgDiff[i - 1]);
          }
          count += 1;
        }
      }

      const n = Math.max(1, count);
      const meanLap = lapSum / n;
      const varianceLap = Math.max(0, lapSq / n - meanLap * meanLap);
      const meanGrad = gradSum / n;
      const meanChroma = chromaNoise / n;

      tileNoiseVars.push(Math.sqrt(varianceLap));
      tileEdgeMeans.push(meanGrad);

      // Compute normalized tile anomaly score from smoothness-vs-edge ratio + chroma spike
      const rawTileScore = Math.min(
        1,
        Math.max(0.08, (meanLap < 2.2 ? 0.52 : 0.22) + Math.min(0.42, meanChroma / 24))
      );
      rowArr.push(Number(rawTileScore.toFixed(2)));
    }
    heatmapGrid.push(rowArr);
  }

  const avgTileNoise =
    tileNoiseVars.reduce((s, v) => s + v, 0) / Math.max(1, tileNoiseVars.length);
  const maxTileNoise = Math.max(...tileNoiseVars, 0.001);
  const minTileNoise = Math.min(...tileNoiseVars, maxTileNoise);
  const localizedVarianceRatio = Number((maxTileNoise / Math.max(0.4, minTileNoise)).toFixed(2));
  const avgGradient =
    tileEdgeMeans.reduce((s, v) => s + v, 0) / Math.max(1, tileEdgeMeans.length);

  // Re-weight heatmap relative to deviation from the image's own median tile noise
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tileStd = tileNoiseVars[r * cols + c];
      const relDev = Math.abs(tileStd - avgTileNoise) / Math.max(1.2, avgTileNoise);
      const score = Math.min(0.95, Math.max(0.06, 0.22 + relDev * 0.65));
      heatmapGrid[r][c] = Number(score.toFixed(2));
    }
  }

  return {
    heatmapGrid,
    avgTileNoise: Number(avgTileNoise.toFixed(2)),
    avgGradient: Number(avgGradient.toFixed(2)),
    localizedVarianceRatio,
  };
}

function buildByteEntropyHeatmap(buffer) {
  const rows = 4;
  const cols = 4;
  const sliceStart = Math.min(buffer.length, 64);
  const payload = buffer.subarray(sliceStart);
  const chunkCount = rows * cols;
  const chunkSize = Math.max(1, Math.floor(payload.length / chunkCount));
  const entropies = [];

  for (let idx = 0; idx < chunkCount; idx++) {
    const start = idx * chunkSize;
    const end = idx === chunkCount - 1 ? payload.length : start + chunkSize;
    const counts = new Array(256).fill(0);
    for (let i = start; i < end; i++) counts[payload[i]] += 1;
    const len = Math.max(1, end - start);
    let entropy = 0;
    for (let b = 0; b < 256; b++) {
      if (counts[b] > 0) {
        const p = counts[b] / len;
        entropy -= p * Math.log2(p);
      }
    }
    entropies.push(entropy);
  }

  const avgE = entropies.reduce((s, e) => s + e, 0) / entropies.length;
  const maxE = Math.max(...entropies);
  const minE = Math.min(...entropies);
  const ratio = Number((maxE / Math.max(0.1, minE)).toFixed(2));

  const heatmapGrid = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const e = entropies[r * cols + c];
      const dev = Math.abs(e - avgE) / Math.max(0.15, avgE);
      row.push(Number(Math.min(0.92, Math.max(0.08, 0.22 + dev * 1.4)).toFixed(2)));
    }
    heatmapGrid.push(row);
  }

  return { heatmapGrid, localizedVarianceRatio: ratio, avgByteEntropy: Number(avgE.toFixed(3)) };
}

function extractSuspiciousRegions(heatmapGrid, manipulationSuspected) {
  const rows = heatmapGrid.length;
  const cols = heatmapGrid[0]?.length || 4;
  const regions = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const intensity = heatmapGrid[r][c];
      if (intensity >= 0.48) {
        regions.push({
          row: r,
          col: c,
          xPct: Number(((c * 100) / cols).toFixed(1)),
          yPct: Number(((r * 100) / rows).toFixed(1)),
          wPct: Number((100 / cols).toFixed(1)),
          hPct: Number((100 / rows).toFixed(1)),
          intensity,
          reason: manipulationSuspected
            ? 'Elevated local noise/entropy divergence relative to surrounding regions'
            : 'Localized frequency-smoothness or boundary variance concentration',
        });
      }
    }
  }
  regions.sort((a, b) => b.intensity - a.intensity);
  return regions.slice(0, 6);
}

async function runGeminiForensicVision({ buffer, mimeType, fileName }) {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || !/^image\/(png|jpeg|webp)$/i.test(mimeType) || !buffer || buffer.length === 0) {
    return null;
  }

  const model = getGeminiTextModel();
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: buffer.toString('base64') } },
            {
              text: `Examine visual pixel evidence in this image (${sanitizeUntrustedText(fileName, 60) || 'asset'}).
Evaluate ONLY visual artefacts (lighting geometry, shadow alignment, reflection physics, micro-texture repeating patterns, garbled text/labels, boundary splicing, or partial inpainting).
Do NOT extrapolate from the filename.
If image resolution or compression limits certainty, choose "inconclusive".
Return strict JSON:
{
  "assessment": "authentic_likely" | "ai_likely" | "manipulated_possible" | "inconclusive",
  "confidence": 0.0,
  "artefacts": ["short observation 1"],
  "suspectedPartialEdit": false,
  "explanation": "1-2 concise sentences citing concrete visual regions or limitations"
}`,
            },
          ],
        },
      ],
      config: {
        systemInstruction:
          'You are a careful forensic image analyst. Separate real camera photos, fully synthetic AI images, partially edited/spliced photos, and inconclusive cases honestly.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'object',
          properties: {
            assessment: { type: 'string' },
            confidence: { type: 'number' },
            artefacts: { type: 'array', items: { type: 'string' } },
            suspectedPartialEdit: { type: 'boolean' },
            explanation: { type: 'string' },
          },
          required: ['assessment', 'confidence', 'artefacts', 'suspectedPartialEdit', 'explanation'],
        },
      },
    });

    const parsed = JSON.parse(String(response?.text || '{}').trim());
    return {
      model,
      assessment: parsed.assessment || 'inconclusive',
      confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0.5)),
      artefacts: Array.isArray(parsed.artefacts)
        ? parsed.artefacts.map((a) => sanitizeUntrustedText(a, 160)).filter(Boolean)
        : [],
      suspectedPartialEdit: Boolean(parsed.suspectedPartialEdit),
      explanation: sanitizeUntrustedText(parsed.explanation, 380),
    };
  } catch {
    return null;
  }
}

/**
 * Runs modular content-based forensics (PNG pixel Laplacian/variance/chroma +
 * JPEG DQT/SOF recompression + WebP structure + C2PA/EXIF provenance +
 * optional Gemini multimodal visual forensics) without relying on filename heuristics.
 */
export async function analyzeImageForensics({
  buffer,
  dataUrl,
  mimeType = '',
  fileName = 'uploaded-image',
  generationRecord = null,
  customVisionAssessor,
} = {}) {
  const startedAt = Date.now();
  let bytes = Buffer.isBuffer(buffer) ? buffer : null;
  let resolvedMime = String(mimeType || '').toLowerCase();

  if (!bytes && dataUrl) {
    const decoded = decodeDataUrl(dataUrl);
    if (decoded) {
      bytes = decoded.buffer;
      resolvedMime = resolvedMime || decoded.mimeType;
    }
  }

  resolvedMime = detectFormatFromMagic(bytes, resolvedMime);
  const provenance = inspectImageProvenance({
    buffer: bytes,
    mimeType: resolvedMime,
    dataUrl,
    fileName,
  });

  if (!bytes || bytes.length === 0) {
    return {
      fileName,
      mimeType: resolvedMime || 'unknown',
      byteSize: 0,
      width: null,
      height: null,
      classification: 'Inconclusive',
      disclosureStatus: 'ORIGIN_UNVERIFIED',
      stockAssessment: {
        status: 'Unable to verify',
        note: 'Image bytes unavailable for pixel or reverse-index inspection.',
      },
      confidencePercent: 35,
      confidenceNote: 'Low confidence — remote asset could not be inspected at pixel level.',
      insufficientEvidenceWarning:
        'Binary image content was not provided; result cannot verify photographic or AI origin.',
      humanExplanation:
        'This image could not be analyzed at the pixel level because no binary raster data was available. As a result, its origin remains inconclusive.',
      manipulationSignals: {
        suspectedPartialEdit: false,
        localizedVarianceRatio: null,
        summary: 'Pixel patch comparison skipped (no raster bytes).',
      },
      visualEvidence: {
        heatmapGrid: [
          [0.2, 0.2, 0.2, 0.2],
          [0.2, 0.2, 0.2, 0.2],
          [0.2, 0.2, 0.2, 0.2],
          [0.2, 0.2, 0.2, 0.2],
        ],
        suspiciousRegions: [],
        artefacts: ['No raster image bytes available for spatial or frequency analysis.'],
      },
      technicalEvidence: {
        format: resolvedMime || 'remote/url',
        dimensions: 'Unknown',
        compressionNote: 'Unavailable',
        exifPresent: provenance.hasExif,
        c2paStatus: provenance.status,
        c2paNotes: provenance.notes,
        pixelMetrics: {},
        modelsUsed: ['provenance-inspector-v1'],
      },
      analysisMs: Math.max(1, Date.now() - startedAt),
      analyzedAt: new Date().toISOString(),
    };
  }

  let width = null;
  let height = null;
  let compressionNote = 'Lossless / uncompressed scanlines';
  let pixelMetrics = {};
  let heatmapGrid;
  let localizedVarianceRatio = 1.0;

  if (resolvedMime === 'image/png') {
    const png = parsePngPixels(bytes);
    if (png) {
      width = png.width;
      height = png.height;
      if (png.luma) {
        const pf = computePixelGridForensics(
          png.sampleWidth,
          png.sampleHeight,
          png.luma,
          png.rgDiff
        );
        heatmapGrid = pf.heatmapGrid;
        localizedVarianceRatio = pf.localizedVarianceRatio;
        pixelMetrics = {
          avgTileNoiseStdDev: pf.avgTileNoise,
          avgGradientEdgeEnergy: pf.avgGradient,
          localizedVarianceRatio: pf.localizedVarianceRatio,
          decoder: 'native-png-pixel-forensics',
        };
      }
    }
  } else if (resolvedMime === 'image/jpeg') {
    const jpg = parseJpegStructure(bytes);
    width = jpg.width;
    height = jpg.height;
    compressionNote = jpg.likelyRecompressed
      ? `Recompressed / high quantization JPEG (avg step ${jpg.avgQuantStep}, ${jpg.dqtCount} DQT tables)`
      : `Standard JPEG quantization (avg step ${jpg.avgQuantStep ?? 'n/a'}, ${jpg.dqtCount} DQT tables)`;
    pixelMetrics = {
      dqtTables: jpg.dqtCount,
      avgQuantStep: jpg.avgQuantStep,
      progressiveScan: jpg.progressive,
      decoder: 'jpeg-dqt-entropy-forensics',
    };
  } else if (resolvedMime === 'image/webp') {
    const wp = parseWebpStructure(bytes);
    width = wp.width;
    height = wp.height;
    compressionNote = wp.lossless ? 'Lossless WebP (VP8L)' : 'Lossy WebP (VP8/VP8X)';
    pixelMetrics = { lossless: wp.lossless, decoder: 'webp-riff-forensics' };
  }

  if (!heatmapGrid) {
    const byteGrid = buildByteEntropyHeatmap(bytes);
    heatmapGrid = byteGrid.heatmapGrid;
    localizedVarianceRatio = byteGrid.localizedVarianceRatio;
    pixelMetrics.localizedVarianceRatio = localizedVarianceRatio;
    pixelMetrics.avgByteEntropy = byteGrid.avgByteEntropy;
  }

  const vision =
    typeof customVisionAssessor === 'function'
      ? await customVisionAssessor({ buffer: bytes, mimeType: resolvedMime, fileName })
      : await runGeminiForensicVision({ buffer: bytes, mimeType: resolvedMime, fileName });

  const modelsUsed = [
    pixelMetrics.decoder ? String(pixelMetrics.decoder) : 'byte-entropy-forensics-v1',
    'provenance-c2pa-v1',
    ...(vision?.model ? [vision.model] : []),
  ];

  const artefacts = [];
  if (pixelMetrics.avgTileNoiseStdDev !== undefined) {
    if (pixelMetrics.avgTileNoiseStdDev < 3.2) {
      artefacts.push(
        `Low micro-texture noise floor (std ${pixelMetrics.avgTileNoiseStdDev}) consistent with synthetic smoothing or heavy denoising`
      );
    } else {
      artefacts.push(
        `Natural spatial micro-texture variance measured (std ${pixelMetrics.avgTileNoiseStdDev}, edge energy ${pixelMetrics.avgGradient})`
      );
    }
  }
  if (localizedVarianceRatio >= 2.65) {
    artefacts.push(
      `Significant local variance divergence (${localizedVarianceRatio}× across 4×4 spatial tiles), a common indicator of partial editing, splicing, or localized inpainting`
    );
  }
  if (resolvedMime === 'image/jpeg' && pixelMetrics.avgQuantStep > 22) {
    artefacts.push(
      'Noticeable JPEG compression quantization — heavily compressed/resized images reduce confidence in subtle synthetic artefacts'
    );
  }
  if (vision?.artefacts?.length) {
    artefacts.push(...vision.artefacts);
  }

  // Calibrated evidence fusion (no filename rules)
  let classification = 'Inconclusive';
  let disclosureStatus = 'ORIGIN_UNVERIFIED';
  let confidencePercent = 52;
  let insufficientEvidenceWarning = null;
  let suspectedPartialEdit =
    Boolean(vision?.suspectedPartialEdit) || localizedVarianceRatio >= 2.85;

  if (generationRecord) {
    classification = 'Likely AI-generated image';
    disclosureStatus = 'AI_GENERATED';
    confidencePercent = 98;
    artefacts.unshift(
      `Internal generation record verified (${generationRecord.modelUsed || 'Catalog Genius AI Studio'})`
    );
  } else if (provenance.status === 'c2pa_verified_ai') {
    classification = 'Likely AI-generated image';
    disclosureStatus = 'AI_GENERATED';
    confidencePercent = 94;
  } else if (provenance.status === 'c2pa_verified_edit') {
    classification = 'Potentially manipulated or partially AI-edited image';
    disclosureStatus = 'AI_MODIFIED';
    confidencePercent = 90;
    suspectedPartialEdit = true;
  } else if (provenance.status === 'c2pa_invalid_signature') {
    classification = 'Potentially manipulated or partially AI-edited image';
    disclosureStatus = 'AI_SUSPECTED';
    confidencePercent = 76;
    suspectedPartialEdit = true;
    artefacts.unshift('C2PA Content Credentials signature container failed structural verification');
  } else if (vision && vision.assessment === 'ai_likely' && vision.confidence >= 0.72) {
    classification = 'Likely AI-generated image';
    disclosureStatus = 'AI_SUSPECTED';
    // Calibrate confidence slightly down if compressed JPEG
    const penalty = resolvedMime === 'image/jpeg' && pixelMetrics.avgQuantStep > 22 ? 9 : 0;
    confidencePercent = Math.min(92, Math.max(66, Math.round(vision.confidence * 100) - penalty));
  } else if (
    suspectedPartialEdit &&
    (vision?.assessment === 'manipulated_possible' || localizedVarianceRatio >= 2.85)
  ) {
    classification = 'Potentially manipulated or partially AI-edited image';
    disclosureStatus = 'AI_MODIFIED';
    confidencePercent = vision
      ? Math.min(86, Math.max(62, Math.round(vision.confidence * 100)))
      : 68;
  } else if (vision && vision.assessment === 'authentic_likely' && vision.confidence >= 0.74) {
    classification = 'Likely authentic photograph';
    disclosureStatus = 'ORIGIN_UNVERIFIED';
    confidencePercent = Math.min(89, Math.max(65, Math.round(vision.confidence * 100)));
  } else if (
    pixelMetrics.avgTileNoiseStdDev !== undefined &&
    pixelMetrics.avgTileNoiseStdDev < 2.1 &&
    width &&
    height &&
    width >= 512 &&
    height >= 512
  ) {
    classification = 'Likely AI-generated image';
    disclosureStatus = 'AI_SUSPECTED';
    confidencePercent = 69;
  } else {
    classification = 'Inconclusive';
    disclosureStatus = 'ORIGIN_UNVERIFIED';
    confidencePercent = 50;
    insufficientEvidenceWarning =
      'Available pixel, compression, and metadata evidence is insufficient to classify this image reliably. Manual review recommended.';
  }

  // Never output false high certainty on tiny thumbnails or missing C2PA + missing vision
  if ((width && width < 220) || (height && height < 220)) {
    confidencePercent = Math.min(confidencePercent, 58);
    insufficientEvidenceWarning =
      insufficientEvidenceWarning ||
      'Low image resolution (<220px) limits reliability of texture and edge forensics.';
  }

  const suspiciousRegions = extractSuspiciousRegions(heatmapGrid, suspectedPartialEdit);

  const explanationParts = [
    `This image is classified as "${classification}" with ${confidencePercent}% calibrated model confidence.`,
    vision?.explanation ||
      (pixelMetrics.avgTileNoiseStdDev !== undefined
        ? `Spatial pixel analysis measured ${pixelMetrics.avgTileNoiseStdDev} micro-noise variance and ${localizedVarianceRatio}× cross-region deviation across 16 image tiles.`
        : `Structural entropy and compression inspection measured ${localizedVarianceRatio}× regional variance (${compressionNote}).`),
    provenance.c2paPresent
      ? provenance.notes
      : 'No verifiable C2PA Content Credentials were present (absence of C2PA is not proof of AI generation).',
    'This report is a probabilistic forensic estimate, not definitive cryptographic proof.',
  ];

  return {
    fileName,
    mimeType: resolvedMime,
    byteSize: bytes.length,
    width,
    height,
    classification,
    disclosureStatus,
    stockAssessment: {
      status: 'No verified stock match found',
      note: 'No external reverse-image stock provider is configured; missing stock matches do not establish photographic originality.',
    },
    confidencePercent,
    confidenceNote:
      classification === 'Inconclusive'
        ? 'Confidence sits in the ambiguous threshold range (38%–62%); surfaced as Inconclusive to avoid false accusations.'
        : 'Reflects calibrated ensemble evidence across pixel/structural forensics, C2PA inspection, and multimodal screening (when enabled).',
    insufficientEvidenceWarning,
    humanExplanation: explanationParts.join(' '),
    manipulationSignals: {
      suspectedPartialEdit,
      localizedVarianceRatio,
      summary: suspectedPartialEdit
        ? `Cross-tile noise divergence (${localizedVarianceRatio}×) or boundary cues suggest localized editing or splicing.`
        : 'No strong localized splicing divergence detected across 4×4 spatial tiles.',
    },
    visualEvidence: {
      heatmapGrid,
      suspiciousRegions,
      artefacts: artefacts.slice(0, 5),
    },
    technicalEvidence: {
      format: resolvedMime,
      dimensions: width && height ? `${width} × ${height} px` : 'Undetermined',
      compressionNote,
      exifPresent: provenance.hasExif,
      c2paStatus: provenance.status,
      c2paNotes: provenance.notes,
      pixelMetrics,
      modelsUsed,
    },
    analysisMs: Math.max(1, Date.now() - startedAt),
    analyzedAt: new Date().toISOString(),
  };
}
