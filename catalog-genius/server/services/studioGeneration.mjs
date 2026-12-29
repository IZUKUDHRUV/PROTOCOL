import {
  buildCompactProductImageDisclosure,
  evaluateImageDisclosure,
} from '../disclosureService.mjs';
import { HttpError } from '../httpError.mjs';
import { VIEW_TYPE_LABELS } from '../studioGemini.mjs';
import { mimeToExtension } from '../studioSecurity.mjs';
import { compactImage } from './imageProcessing.mjs';
import { assertRightsForPublishing, rightsFromStudioImage } from './imageRights.mjs';

/** Image generation and saving shared by the manual studio routes and the AI Studio agent. */

export async function loadReferenceBuffers({ store, mediaStorage, sessionId }) {
  const references = (await store.listReferences(sessionId)).sort(
    (a, b) => Number(b.isPrimary) - Number(a.isPrimary)
  );
  const buffers = [];
  for (const ref of references) {
    const loaded = await mediaStorage.readImage({
      mediaId: ref.id,
      storagePath: ref.storagePath,
      mimeType: ref.mimeType,
    });
    if (loaded) {
      buffers.push({ ...loaded, id: ref.id, storagePath: ref.storagePath, isPrimary: ref.isPrimary, rights: ref.rights });
    }
  }
  return { references, buffers };
}

/** Stores one finished image and its record. New images always wait for approval. */
export async function storeStudioImage({ store, mediaStorage, buffer, mimeType, record }) {
  // Redis plans are small and cap each request, and the catalog shares that space.
  const inRedis = mediaStorage.getCapabilities?.().mode === 'vercel-kv';
  const image = (inRedis && (await compactImage(buffer))) || { buffer, mimeType };
  const saved = await mediaStorage.saveImage({
    kind: 'generated',
    ...image,
    fileName: `${record.viewType}.${mimeToExtension(image.mimeType)}`,
  });
  return store.addImage({
    parentImageId: null,
    fidelityReview: null,
    ...record,
    id: saved.mediaId,
    generatedPath: saved.storagePath,
    publicUrl: saved.publicUrl,
    mimeType: saved.mimeType,
    byteSize: saved.byteSize,
    approvalStatus: 'pending', // Always server-controlled
    generationStatus: 'completed',
    savedToProduct: false,
    createdAt: new Date().toISOString(),
  });
}

/** Generates one view, stores every image the model returns and, unless told otherwise, reviews it. */
export async function generateStudioView({
  store,
  mediaStorage,
  geminiService,
  session,
  productInfo,
  prompt,
  viewType,
  aspectRatio,
  referenceBuffers,
  referencePaths,
  rights,
  previousGenerated = null,
  parentImageId = null,
  conversationHistory = [],
  outputIndex = 0,
  totalOutputs = 1,
  requestId,
  review = true,
}) {
  const result = await geminiService.generateStudioImage({
    prompt,
    productInfo,
    viewType,
    aspectRatio,
    referenceBuffers,
    previousGenerated,
    conversationHistory,
    outputIndex,
    totalOutputs,
    requestId,
  });
  const images = [];
  for (const out of result.images) {
    const fidelityReview = review
      ? await geminiService.reviewProductFidelity({
          referenceBuffers,
          generatedBuffer: out.buffer,
          generatedMimeType: out.mimeType,
          productInfo,
          viewType,
        })
      : null;
    images.push(
      await storeStudioImage({
        store,
        mediaStorage,
        buffer: out.buffer,
        mimeType: out.mimeType,
        record: {
          sessionId: session.id,
          productId: session.productId,
          referencePaths,
          rights,
          prompt,
          modelUsed: result.model,
          viewType,
          fidelityReview,
          parentImageId,
        },
      })
    );
  }
  return { images, replyText: result.replyText, model: result.model };
}

/** Adds an approved image to a product gallery with its AI disclosure. Existing photos stay. */
export async function saveImageToProduct({
  store,
  mediaStorage,
  disclosureStore,
  image,
  productId,
  user,
  customDetector,
  fromOriginalPhoto = false,
  isWatermarked = false,
  galleryFields = {},
}) {
  if (image.approvalStatus === 'rejected') {
    throw new HttpError(
      400,
      'Rejected images cannot be saved to a product gallery. Approve or mark pending first.'
    );
  }
  const product = await store.getProduct(productId);
  if (!product) throw new HttpError(404, 'Target product not found.');

  const existingImages = Array.isArray(product.images) ? product.images : [];
  const galleryImageId = `studio-gallery-${image.id}`;
  const rights = galleryFields.rights || rightsFromStudioImage(image);
  const angleLabel = VIEW_TYPE_LABELS[image.viewType] || 'AI Studio View';
  if (!existingImages.some((entry) => entry.url === image.publicUrl)) {
    assertRightsForPublishing({ ...product, images: [...existingImages, { id: galleryImageId, name: angleLabel, rights }] });
  }

  let disclosure;
  if (disclosureStore) {
    const stored = await mediaStorage
      .readImage({ mediaId: image.id, storagePath: image.generatedPath, mimeType: image.mimeType })
      .catch(() => null);
    const record = await evaluateImageDisclosure({
      store: disclosureStore,
      productId,
      imageId: galleryImageId,
      buffer: stored?.buffer,
      mimeType: stored?.mimeType || image.mimeType,
      imageUrl: image.publicUrl,
      fileName: `${image.viewType}-${image.id}.png`,
      generationRecord: image,
      modificationRecord: fromOriginalPhoto ? { fromOriginalPhoto: true } : null,
      actorUserId: user.id,
      actorRole: user.role,
      customDetector,
    });
    disclosure = buildCompactProductImageDisclosure(record);
  }

  const nextImages = existingImages.some((entry) => entry.url === image.publicUrl)
    ? existingImages
    : [
        ...existingImages,
        {
          id: galleryImageId,
          name: `${image.viewType}-${image.id}.png`,
          url: image.publicUrl,
          angleLabel,
          isPrimary: existingImages.length === 0,
          originType: 'ai-generated',
          originConfidence: 'Gemini Studio',
          originReason: image.fidelityReview?.explanation || 'Generated in AI Product Studio.',
          isWatermarked,
          ...(disclosure ? { disclosure } : {}),
          ...galleryFields,
          rights,
        },
      ];

  const updatedProduct = await store.updateProductImages(productId, nextImages, 'Just now');
  const updatedImage = await store.updateImage(image.id, {
    productId,
    savedToProduct: true,
    approvalStatus: image.approvalStatus === 'pending' ? 'approved' : image.approvalStatus,
  });
  return { product: updatedProduct, image: updatedImage };
}
