import { HttpError } from '../httpError.mjs';
import { getImageModelCapabilities } from '../studioGemini.mjs';
import { validateImageUpload } from '../studioSecurity.mjs';
import { assertSourceAllowed, confirmRights, readRightsConfirmation } from './imageRights.mjs';
import { downloadReference } from './references.mjs';

/** A saved product photo reused as a reference keeps its recorded rights, so its bytes come from here and not from the browser. */
async function readProductPhoto({ store, mediaStorage, network, from }) {
  const product = await store.getProduct(String(from.productId || ''));
  const photo = product?.images?.find((img) => img.id === String(from.imageId || ''));
  if (!photo) return null;
  const found = { rights: photo.rights, url: photo.url };
  if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(photo.url)) return { ...found, dataUrl: photo.url };
  try {
    const mediaId = /^\/api\/studio\/media\/([^/?#]+)$/.exec(photo.url)?.[1];
    const media = mediaId && (await store.findMediaRecordById(decodeURIComponent(mediaId)));
    const file = media
      ? await mediaStorage.readImage(media)
      : /^https?:/i.test(photo.url) && (await downloadReference({ imageUrl: photo.url }, network || {}));
    return file ? { ...found, dataUrl: `data:${file.mimeType};base64,${file.buffer.toString('base64')}` } : found;
  } catch {
    return found; // Without the file its rights cannot be passed on, so the person is asked.
  }
}

/** Stores one checked photo in a studio session. The first one becomes the main photo. */
export async function storeReference({ store, mediaStorage, session, photo, rights, isPrimary = false }) {
  const saved = await mediaStorage.saveImage({ kind: 'reference', ...photo });
  const isFirst = (await store.listReferences(session.id)).length === 0;
  return store.addReference({
    id: saved.mediaId,
    sessionId: session.id,
    productId: session.productId,
    originalFilename: photo.fileName,
    mimeType: saved.mimeType,
    byteSize: saved.byteSize,
    storagePath: saved.storagePath,
    publicUrl: saved.publicUrl,
    isPrimary: isPrimary || isFirst,
    rights,
    createdAt: new Date().toISOString(),
  });
}

/** Saves uploaded reference photos. Rights first, then the files: nothing is saved unless every photo passes. */
export async function addStudioReferences({ store, mediaStorage, session, items, rights: sharedRights, user, network }) {
  const existingRefs = await store.listReferences(session.id);
  const maxRefs = Math.max(getImageModelCapabilities().maxReferenceImages, 6);
  if (existingRefs.length + items.length > maxRefs) {
    throw new HttpError(400, `A session supports up to ${maxRefs} reference images. Remove an existing reference first.`);
  }

  const ready = [];
  for (const item of items) {
    const own = item.fromProduct && (await readProductPhoto({ store, mediaStorage, network, from: item.fromProduct }));
    let rights = own?.rights;
    if (!own?.dataUrl || !rights || rights.basis === 'UNCONFIRMED') {
      rights = confirmRights(own?.rights, readRightsConfirmation(item.rights || sharedRights, user));
      await assertSourceAllowed({ sourceUrl: rights.sourceUrl, imageUrl: own?.url, title: item.fileName }, network);
    }
    const { buffer, mimeType, safeFileName } = validateImageUpload({
      dataUrl: own?.dataUrl || item.dataUrl,
      mimeType: own ? undefined : item.mimeType,
      fileName: item.fileName,
    });
    ready.push({ rights, isPrimary: Boolean(item.isPrimary), photo: { buffer, mimeType, fileName: safeFileName } });
  }

  const created = [];
  for (const item of ready) created.push(await storeReference({ store, mediaStorage, session, ...item }));
  await store.updateSession(session.id, { updatedAt: new Date().toISOString() });
  return created;
}
