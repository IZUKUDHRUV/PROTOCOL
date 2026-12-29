import sharp from 'sharp';
import { useDrawingFonts } from './drawingFonts.mjs';
import { createExportMediaSignature, verifyExportMediaSignature } from '../orderAutomation.mjs';
import { fetchPublicPage, readLimitedBytes, validatePublicHttpUrl } from '../urlImporter.mjs';

useDrawingFonts();

/**
 * Reads, checks and serves product photos. A photo is only ever called ready after its real
 * bytes have been read and decoded here, whatever its address or content type claims.
 */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_SERVED_BYTES = 4 * 1024 * 1024; // A Vercel function cannot answer with more than 4.5 MB.
const MAX_SIDE = 4096;
const FETCH_TIMEOUT_MS = 12_000;
const TYPES = {
  jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  svg: 'image/svg+xml', avif: 'image/avif', heif: 'image/heic', tiff: 'image/tiff',
};
/** What both Shopify and WooCommerce accept without conversion. */
const STORE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

class ImageProblem extends Error {}

function decodeDataUrl(url) {
  const comma = url.indexOf(',');
  if (comma === -1) throw new ImageProblem('The saved picture data is damaged.');
  const isBase64 = /;base64$/i.test(url.slice(0, comma));
  const data = url.slice(comma + 1);
  if (isBase64) return Buffer.from(data, 'base64');
  try {
    return Buffer.from(decodeURIComponent(data), 'utf8');
  } catch {
    return Buffer.from(data, 'utf8');
  }
}

async function download(address, network = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const start = await validatePublicHttpUrl(address, network);
    const { response } = await fetchPublicPage(start, { ...network, accept: 'image/*,*/*;q=0.5' }, controller.signal);
    if (!response.ok) {
      await response.body?.cancel();
      const reason = {
        401: 'The website does not allow other sites to use this photo (error 401).',
        403: 'The website does not allow other sites to use this photo (error 403).',
        404: 'The photo is no longer at this address (error 404).',
        410: 'The photo is no longer at this address (error 410).',
      }[response.status];
      throw new ImageProblem(reason || `The website answered with error ${response.status}.`);
    }
    return await readLimitedBytes(response, MAX_IMAGE_BYTES, 'The photo is larger than 20 MB.');
  } catch (err) {
    if (err?.name === 'AbortError') throw new ImageProblem('The website took too long to send the photo.');
    if (err instanceof ImageProblem) throw err;
    throw new ImageProblem(err instanceof TypeError ? 'The website could not be reached.' : err.message);
  } finally {
    clearTimeout(timer);
  }
}

const studioMediaId = (url) => {
  const match = /^\/api\/studio\/media\/([^/?#]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
};

/**
 * The real bytes of a photo, wherever it is kept.
 * @returns {{ok: true, buffer, mimeType, bytes, width, height, source} | {ok: false, reason}}
 */
export async function readImage(url, { studioStore, mediaStorage, network } = {}) {
  const address = String(url || '').trim();
  try {
    let buffer;
    let source = 'upload';
    if (/^data:/i.test(address)) {
      buffer = decodeDataUrl(address);
    } else if (studioMediaId(address)) {
      source = 'stored';
      const record = await studioStore?.findMediaRecordById(studioMediaId(address));
      const file = record && (await mediaStorage?.readImage(record));
      if (!file) throw new ImageProblem('The saved picture file is missing from storage.');
      buffer = file.buffer;
    } else if (/^https?:\/\//i.test(address)) {
      source = 'link';
      buffer = await download(address, network);
    } else {
      throw new ImageProblem('This photo has no usable address.');
    }
    if (!buffer?.length) throw new ImageProblem('The picture file is empty (0 bytes).');
    if (buffer.length > MAX_IMAGE_BYTES) throw new ImageProblem('The photo is larger than 20 MB.');
    const meta = await sharp(buffer).metadata().catch(() => null);
    if (!meta?.width || !TYPES[meta.format]) throw new ImageProblem('The file is not a picture that can be opened.');
    const mimeType = meta.format === 'heif' && meta.compression === 'av1' ? TYPES.avif : TYPES[meta.format];
    return { ok: true, buffer, mimeType, bytes: buffer.length, width: meta.width, height: meta.height, source };
  } catch (err) {
    if (!(err instanceof ImageProblem)) console.error('image.read', err);
    return { ok: false, reason: err instanceof ImageProblem ? err.message : 'The photo could not be read.' };
  }
}

/** Converts drawings, unusual formats and very large files into something a store accepts. */
export async function toStoreFile(image) {
  const fits = image.bytes <= MAX_SERVED_BYTES && Math.max(image.width, image.height) <= MAX_SIDE;
  if (STORE_TYPES[image.mimeType] && fits) {
    return { buffer: image.buffer, mimeType: image.mimeType, extension: STORE_TYPES[image.mimeType] };
  }
  const drawing = image.mimeType === 'image/svg+xml';
  const picture = sharp(image.buffer, drawing ? { density: 144 } : {})
    .rotate()
    .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true });
  return drawing
    ? { buffer: await picture.png().toBuffer(), mimeType: 'image/png', extension: 'png' }
    : { buffer: await picture.flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer(), mimeType: 'image/jpeg', extension: 'jpg' };
}

export const productMediaPath = (productId, imageId) =>
  `/api/media/product/${encodeURIComponent(productId)}/${encodeURIComponent(imageId)}`;

/** A lasting public address. The extension is needed: WooCommerce refuses files without one. */
function publicAddress(product, img, extension, origin) {
  const path = productMediaPath(product.id, img.id);
  return `${origin}${path}.${extension}?sig=${encodeURIComponent(createExportMediaSignature(path))}`;
}

async function inBatches(list, size, run) {
  const results = [];
  for (let i = 0; i < list.length; i += size) results.push(...(await Promise.all(list.slice(i, i + size).map(run))));
  return results;
}

/**
 * Checks every photo of a product for a store export.
 * @returns [{ imageId, status: 'ready' | 'failed', url, alt..., reason, mimeType, bytes, width, height }]
 */
export async function checkProductImages(product, { origin = '', ...sources } = {}) {
  const cleanOrigin = String(origin || '').replace(/\/+$/, '');
  return inBatches((product.images || []).filter(Boolean), 6, async (img) => {
    const image = await readImage(img.url, sources);
    if (!image.ok) return { imageId: img.id, status: 'failed', url: null, reason: image.reason };
    const details = { mimeType: image.mimeType, bytes: image.bytes, width: image.width, height: image.height };
    if (image.source === 'link') {
      if (!STORE_TYPES[image.mimeType]) {
        return { imageId: img.id, status: 'failed', url: null, reason: `Stores do not accept ${image.mimeType} links. Upload the photo instead.`, ...details };
      }
      return { imageId: img.id, status: 'ready', url: String(img.url).trim(), ...details };
    }
    try {
      const file = await toStoreFile(image);
      return { imageId: img.id, status: 'ready', url: publicAddress(product, img, file.extension, cleanOrigin), ...details };
    } catch {
      return { imageId: img.id, status: 'failed', url: null, reason: 'The photo could not be converted for a store.', ...details };
    }
  });
}

/** GET /api/media/product/:productId/:imageId(.ext): published products, or anyone with a signed address. */
export async function serveProductImage({ req, res, product, imageId, ...sources }) {
  const fail = (error) => {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error }));
    return true;
  };
  const images = product?.images || [];
  const bareId = String(imageId).replace(/\.(?:jpg|png|webp|gif)$/, '');
  const img = images.find((i) => i?.id === imageId) || images.find((i) => i?.id === bareId);
  const sig = new URL(req.url, 'http://127.0.0.1').searchParams.get('sig');
  const allowed = product?.isPublished || (img && verifyExportMediaSignature(productMediaPath(product.id, img.id), sig));
  if (!allowed) return fail('Published product media not found.');
  if (!img) return fail('Product image not found.');
  if (/^https?:/i.test(img.url)) return fail('This photo is kept on another website.');
  const image = await readImage(img.url, sources);
  if (!image.ok) return fail(image.reason);
  const file = await toStoreFile(image);
  res.writeHead(200, {
    'Content-Type': file.mimeType,
    'Content-Length': String(file.buffer.length),
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(file.buffer);
  return true;
}

/** Only a photo that someone may use is copied. An unconfirmed one stays a link. */
const MAY_COPY = new Set(['OWN_PHOTO', 'BRAND_PERMISSION', 'LICENSED', 'WEB_LICENCE']);

/** A screen that still holds the web address of a photo we have since copied means that copy. */
export const useKeptCopies = (incoming, existing = []) =>
  incoming.map((img) => {
    const kept = img && existing.find((e) => e.id === img.id && e.originalUrl && e.originalUrl === img.url);
    return kept ? { ...img, url: kept.url, originalUrl: kept.originalUrl } : img;
  });

/** Copies web photos into our own storage, so a product does not break when the other site changes. */
export async function keepWebPhotos(images, { studioStore, mediaStorage, network }) {
  return inBatches(images, 4, async (img) => {
    if (!/^https?:\/\//i.test(String(img.url || '')) || !MAY_COPY.has(img.rights?.basis)) return img;
    const image = await readImage(img.url, { network });
    if (!image.ok) return img; // The export check says why.
    try {
      const file = await toStoreFile(image);
      const saved = await mediaStorage.saveImage({ kind: 'reference', buffer: file.buffer, mimeType: file.mimeType, fileName: img.name });
      await studioStore.saveProductMedia({
        id: saved.mediaId, mimeType: saved.mimeType, byteSize: saved.byteSize, storagePath: saved.storagePath,
        publicUrl: saved.publicUrl, sourceUrl: img.url, createdAt: new Date().toISOString(),
      });
      return { ...img, url: saved.publicUrl, originalUrl: img.url };
    } catch (err) {
      console.error('image.keep', err.message);
      return img;
    }
  });
}
