import crypto from 'node:crypto';
import { HttpError } from '../httpError.mjs';
import { ALLOWED_REFERENCE_MIME_TYPES, detectMagicMimeType } from '../studioSecurity.mjs';
import { inspectImage } from './imageProcessing.mjs';
import { fetchImage } from './references.mjs';

/** Vercel refuses request bodies over 4.5 MB, and base64 adds a third. */
export const MAX_INLINE_BYTES = 3 * 1024 * 1024;
const MAX_REMOTE_BYTES = 7 * 1024 * 1024;

const fail = (code, message, status = 400) => new HttpError(status, message, { code });

function decodeBase64(value) {
  const match = /^data:([^;,]+)?(?:;[^,]*)?,(.*)$/s.exec(value.trim());
  if (match && !/^data:[^,]*;base64,/i.test(value.trim())) {
    throw fail('IMAGE_UNREADABLE', 'The image data must be base64. Send "data:image/jpeg;base64,..." or plain base64.');
  }
  const body = (match ? match[2] : value).replace(/\s+/g, '');
  if (!body) throw fail('IMAGE_EMPTY', 'The image is empty (0 bytes). Send the file content as base64.');
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(body)) {
    throw fail('IMAGE_UNREADABLE', 'The image data is not valid base64.');
  }
  return Buffer.from(body, 'base64');
}

async function readStored(services, { productId, imageId }) {
  const { studioStore, mediaStorage } = services;
  let mediaId = imageId;
  if (productId) {
    const photo = (await studioStore.getProduct(productId))?.images?.find((img) => img.id === imageId);
    if (!photo) throw fail('IMAGE_NOT_FOUND', 'That product has no photo with this ID.', 404);
    const url = String(photo.url || '');
    if (/^data:/i.test(url)) return decodeBase64(url);
    if (/^https?:/i.test(url)) return null;
    mediaId = decodeURIComponent(/^\/api\/studio\/media\/([^/?#]+)$/.exec(url)?.[1] || '');
  }
  const record = mediaId && (await studioStore.findMediaRecordById(mediaId));
  const file = record && (await mediaStorage.readImage(record));
  if (!file) throw fail('IMAGE_NOT_FOUND', 'The stored image could not be found or read.', 404);
  return file.buffer;
}

/**
 * Reads one image from inline data, a web address or this workspace's storage, and proves that it is
 * usable: it has bytes, its content is really JPEG, PNG or WebP, and it decodes. The type comes
 * from the bytes, never from what the caller or the source claimed.
 */
export async function readImageInput(input, { services, signal }) {
  const given = [input.data, input.url, input.imageId].filter((v) => v !== undefined && v !== null);
  if (given.length !== 1) throw fail('IMAGE_SOURCE_INVALID', 'Give the image in exactly one way: data, url or imageId.');

  let buffer;
  let { url } = input;
  let source = input.data !== undefined ? 'inline' : url ? 'url' : 'stored';
  if (source === 'inline') buffer = decodeBase64(input.data);
  if (source === 'stored') {
    buffer = await readStored(services, input);
    if (!buffer) {
      source = 'url'; // A product photo that is only a link.
      url = (await services.studioStore.getProduct(input.productId)).images.find((img) => img.id === input.imageId).url;
    }
  }
  if (source === 'url') {
    try {
      buffer = await fetchImage(url, { fetchFn: globalThis.fetch, ...services.network, signal, maxBytes: MAX_REMOTE_BYTES, timeoutMs: 15_000 });
    } catch (err) {
      signal?.throwIfAborted();
      const timedOut = err?.name === 'TimeoutError';
      throw fail('IMAGE_FETCH_FAILED', timedOut ? 'The image address did not answer in 15 seconds.' : `The image could not be downloaded: ${err.message}`, 422);
    }
  }

  if (buffer.length === 0) throw fail('IMAGE_EMPTY', 'The image is empty (0 bytes).');
  if (source === 'inline' && buffer.length > MAX_INLINE_BYTES) {
    throw fail('IMAGE_TOO_LARGE', 'Inline images can be up to 3 MB. Send a smaller image, or a public address in "url" (up to 7 MB).', 413);
  }
  const mimeType = detectMagicMimeType(buffer);
  if (!ALLOWED_REFERENCE_MIME_TYPES.has(mimeType)) {
    throw fail('IMAGE_TYPE_UNSUPPORTED', 'The content is not a JPEG, PNG or WebP image.', 415);
  }
  let details;
  try {
    details = await inspectImage(buffer);
  } catch {
    throw fail('IMAGE_UNREADABLE', 'The image is damaged or incomplete and could not be decoded.');
  }
  return {
    buffer,
    mimeType,
    byteSize: buffer.length,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    width: details.width,
    height: details.height,
    source,
    sourceUrl: source === 'url' ? url : null,
  };
}
