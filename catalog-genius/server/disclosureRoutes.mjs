import crypto from 'node:crypto';
import {
  buildCompactProductImageDisclosure,
  computeImageHash,
  determineDisclosureDecision,
  DISCLOSURE_METADATA,
  DISCLOSURE_STATUSES,
  evaluateImageDisclosure,
  formatPublicDisclosure,
  runDedicatedDetector,
  SELLER_DECLARATION_OPTIONS,
} from './disclosureService.mjs';
import { prepareProductImages, readRightsConfirmation } from './services/imageRights.mjs';
import { sanitizeFilename, validateImageUpload } from './studioSecurity.mjs';

const ADMIN_ACTION_TO_STATUS = {
  confirm_ai_generated: {
    status: DISCLOSURE_STATUSES.AI_GENERATED,
    reviewStatus: 'admin_confirmed',
  },
  confirm_ai_modified: {
    status: DISCLOSURE_STATUSES.AI_MODIFIED,
    reviewStatus: 'admin_confirmed',
  },
  mark_seller_original: {
    status: DISCLOSURE_STATUSES.SELLER_DECLARED_ORIGINAL,
    reviewStatus: 'admin_overridden',
  },
  mark_origin_unverified: {
    status: DISCLOSURE_STATUSES.ORIGIN_UNVERIFIED,
    reviewStatus: 'admin_overridden',
  },
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
  return true;
}

/**
 * Ensures every image across a list of products has a persistent disclosure record,
 * safely migrating legacy/seed images to ORIGIN_UNVERIFIED without assuming originality,
 * and re-evaluating any image whose content hash changed (image replacement integrity).
 */
export async function syncProductDisclosures({
  store,
  products,
  actorUser = null,
  customDetector,
  mediaStorage = null,
} = {}) {
  const existingDisclosures = await store.listDisclosures();
  const byKey = new Map(existingDisclosures.map((d) => [`${d.productId}::${d.imageId}`, d]));

  const updatedProducts = [];

  for (const product of products) {
    const imgs = Array.isArray(product.images) ? product.images : [];
    const hydratedImages = [];

    for (const img of imgs) {
      const key = `${product.id}::${img.id}`;
      let record = byKey.get(key) || null;
      const currentHash = computeImageHash({ imageUrl: img.url });

      if (!record) {
        // Check if this image came from internal AI Product Studio (studio-gallery-<studioImageId>)
        const studioMatch = /^studio-gallery-(.+)$/.exec(String(img.id || ''));
        const urlMediaMatch =
          typeof img.url === 'string' && img.url.startsWith('/api/studio/media/')
            ? decodeURIComponent(img.url.slice('/api/studio/media/'.length))
            : null;
        const resolvedStudioId = studioMatch?.[1] || urlMediaMatch;
        const studioRecord = resolvedStudioId
          ? await store.getStudioImageRecord(resolvedStudioId)
          : null;

        let buffer;
        let mimeType;
        if (mediaStorage && studioRecord && typeof img.url === 'string' && img.url.startsWith('/api/studio/media/')) {
          const loaded = await mediaStorage
            .readImage({
              mediaId: studioRecord.id,
              storagePath: studioRecord.generatedPath,
              mimeType: studioRecord.mimeType,
            })
            .catch(() => null);
          if (loaded) {
            buffer = loaded.buffer;
            mimeType = loaded.mimeType;
          }
        }

        const isInternalAgent =
          img.originType === 'ai-generated' &&
          !studioRecord &&
          /Image Agent|AI-Generated Product Visual/i.test(String(img.originReason || img.angleLabel || ''));

        const internalGenRecord = studioRecord
          ? studioRecord
          : isInternalAgent
          ? {
              id: img.id,
              modelUsed: 'Gemini Image Agent',
              createdAt: new Date().toISOString(),
            }
          : null;

        record = await evaluateImageDisclosure({
          store,
          productId: product.id,
          imageId: img.id,
          buffer,
          mimeType,
          dataUrl: img.url?.startsWith('data:') ? img.url : undefined,
          imageUrl: img.url,
          fileName: img.name,
          generationRecord: internalGenRecord,
          isLegacyMigration: !internalGenRecord,
          actorUserId: actorUser?.id ?? null,
          actorRole: actorUser?.role || 'system',
          customDetector,
        });
        byKey.set(key, record);
      } else if (
        img.url &&
        !img.url.startsWith('/api/studio/media/') &&
        record.imageHash !== currentHash
      ) {
        // Image URL/contents replaced -> re-evaluate and preserve history cleanly
        record = await evaluateImageDisclosure({
          store,
          productId: product.id,
          imageId: img.id,
          dataUrl: img.url?.startsWith('data:') ? img.url : undefined,
          imageUrl: img.url,
          fileName: img.name,
          actorUserId: actorUser?.id ?? null,
          actorRole: actorUser?.role || 'system',
          customDetector,
        });
        byKey.set(key, record);
      }

      hydratedImages.push({
        ...img,
        disclosure: buildCompactProductImageDisclosure(record),
      });
    }

    updatedProducts.push({
      ...product,
      images: hydratedImages,
    });
  }

  return updatedProducts;
}

export async function handleDisclosureRoute({
  method,
  pathName,
  url,
  req,
  res,
  user,
  readBody,
  store,
  customDetector,
  mediaStorage = null,
}) {
  try {
    // ---- PUBLIC CUSTOMER-FACING DISCLOSURE INFO ----
    if (method === 'GET' && pathName === '/api/disclosures/public') {
      if (!user) {
        return sendJson(res, 401, { error: 'Authentication required.' });
      }
      const productId = url.searchParams.get('productId') || undefined;
      if (productId) {
        const product = await store.getProduct(productId);
        if (!product || (!product.isPublished && user.role !== 'admin')) {
          return sendJson(res, 404, { error: 'Product not found.' });
        }
        await syncProductDisclosures({
          store,
          products: [product],
          customDetector,
          mediaStorage,
        });
        const list = await store.listDisclosures({ productId });
        return sendJson(res, 200, {
          disclosures: list.map(formatPublicDisclosure),
        });
      }

      const products = await store.listProducts({ publishedOnly: user.role !== 'admin' });
      await syncProductDisclosures({
        store,
        products,
        customDetector,
        mediaStorage,
      });
      const allowedProductIds = new Set(products.map((p) => p.id));
      const all = (await store.listDisclosures()).filter((d) =>
        allowedProductIds.has(d.productId)
      );
      return sendJson(res, 200, {
        disclosures: all.map(formatPublicDisclosure),
      });
    }

    const publicDetailMatch = /^\/api\/disclosures\/public\/([^/]+)\/([^/]+)$/.exec(pathName);
    if (publicDetailMatch && method === 'GET') {
      if (!user) {
        return sendJson(res, 401, { error: 'Authentication required.' });
      }
      const productId = decodeURIComponent(publicDetailMatch[1]);
      const imageId = decodeURIComponent(publicDetailMatch[2]);
      const product = await store.getProduct(productId);
      if (!product || (!product.isPublished && user.role !== 'admin')) {
        return sendJson(res, 404, { error: 'Product not found.' });
      }
      await syncProductDisclosures({
        store,
        products: [product],
        customDetector,
        mediaStorage,
      });
      const record = await store.getDisclosure(productId, imageId);
      if (!record) {
        return sendJson(res, 404, { error: 'Image disclosure record not found.' });
      }
      return sendJson(res, 200, {
        disclosure: formatPublicDisclosure(record),
      });
    }

    // ---- SELLER UPLOAD / DECLARATION WORKFLOW ----
    if (method === 'POST' && pathName === '/api/disclosures/declare') {
      if (!user) {
        return sendJson(res, 401, { error: 'Authentication required.' });
      }
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Seller/Admin privileges required to declare image origin.' });
      }

      const body = await readBody(req, 20 * 1024 * 1024);
      const productId = String(body.productId || '').trim();
      const imageId = String(body.imageId || '').trim();
      const sellerDeclaration = String(body.sellerDeclaration || '').trim();

      if (!productId || !imageId) {
        return sendJson(res, 400, { error: 'productId and imageId are required.' });
      }
      if (!Object.prototype.hasOwnProperty.call(SELLER_DECLARATION_OPTIONS, sellerDeclaration)) {
        return sendJson(res, 400, {
          error:
            'Mandatory AI disclosure response required: ai_generated, ai_modified, original, or unsure.',
        });
      }

      const product = await store.getProduct(productId);
      if (!product) {
        return sendJson(res, 404, { error: 'Target product not found.' });
      }

      let validatedUpload = null;
      if (typeof body.dataUrl === 'string' && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(body.dataUrl)) {
        validatedUpload = validateImageUpload({
          dataUrl: body.dataUrl,
          mimeType: body.mimeType,
          fileName: body.fileName || 'uploaded-image.png',
        });
      } else if (typeof body.dataUrl === 'string' && body.dataUrl.startsWith('data:') && !body.dataUrl.startsWith('data:image/svg+xml')) {
        return sendJson(res, 400, {
          error: 'Unsupported uploaded image format. Allowed formats: JPEG, JPG, PNG, WEBP.',
        });
      }

      // A new photo needs its rights settled before anything about it is saved.
      const isNewImage = Boolean(body.newImage) && !(product.images || []).some((i) => i.id === imageId);
      let rights;
      if (isNewImage) {
        const { images } = await prepareProductImages({
          incoming: [{
            id: imageId,
            name: body.newImage.name || body.fileName,
            url: String(body.newImage.url || body.dataUrl || body.imageUrl || ''),
            rightsConfirmation: body.rights,
            derivedFrom: body.derivedFrom,
          }],
          user,
          studioStore: { getImage: (id) => store.getStudioImageRecord(id), getReference: async () => null },
          products: await store.listProducts(),
        });
        rights = images[0].rights;
        if (rights.basis === 'UNCONFIRMED') readRightsConfirmation(null, user);
      }

      const modificationRecord = body.modificationOperation
        ? { summary: String(body.modificationOperation).slice(0, 200) }
        : null;

      const record = await evaluateImageDisclosure({
        store,
        productId,
        imageId,
        buffer: validatedUpload?.buffer,
        mimeType: validatedUpload?.mimeType,
        dataUrl: body.dataUrl,
        imageUrl: body.imageUrl || body.dataUrl,
        fileName: validatedUpload?.safeFileName || sanitizeFilename(body.fileName || 'image'),
        sellerDeclaration,
        sellerId: user.id,
        modificationRecord,
        actorUserId: user.id,
        actorRole: user.role,
        customDetector,
      });

      let currentImages = Array.isArray(product.images) ? [...product.images] : [];
      if (isNewImage) {
        const ni = body.newImage;
        currentImages.push({
          id: imageId,
          name: sanitizeFilename(ni.name || body.fileName || 'uploaded-image.png'),
          url: String(ni.url || body.dataUrl || body.imageUrl || ''),
          angleLabel: String(ni.angleLabel || 'Uploaded Photo').slice(0, 80),
          isPrimary: Boolean(ni.isPrimary) || currentImages.length === 0,
          dimensions: ni.dimensions ? String(ni.dimensions).slice(0, 40) : undefined,
          originType:
            record.disclosureStatus === DISCLOSURE_STATUSES.AI_GENERATED ||
            record.disclosureStatus === DISCLOSURE_STATUSES.AI_MODIFIED ||
            record.disclosureStatus === DISCLOSURE_STATUSES.AI_SUSPECTED
              ? 'ai-generated'
              : 'original',
          disclosure: buildCompactProductImageDisclosure(record),
          rights,
        });
      }

      const targetImg = currentImages.find((i) => i.id === imageId);
      let updatedProduct = product;
      if (targetImg) {
        const nextImages = currentImages.map((i) =>
          i.id === imageId
            ? {
                ...i,
                originType:
                  record.disclosureStatus === DISCLOSURE_STATUSES.AI_GENERATED ||
                  record.disclosureStatus === DISCLOSURE_STATUSES.AI_MODIFIED ||
                  record.disclosureStatus === DISCLOSURE_STATUSES.AI_SUSPECTED
                    ? 'ai-generated'
                    : 'original',
                disclosure: buildCompactProductImageDisclosure(record),
              }
            : i
        );
        updatedProduct = await store.updateProductImages(productId, nextImages, 'Just now');
      }

      return sendJson(res, 200, {
        disclosure: record,
        publicDisclosure: formatPublicDisclosure(record),
        product: updatedProduct,
      });
    }

    // ---- ADMIN AI TRANSPARENCY MANAGEMENT ----
    if (method === 'GET' && pathName === '/api/admin/disclosures') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }

      const products = await store.listProducts();
      await syncProductDisclosures({
        store,
        products,
        actorUser: user,
        customDetector,
        mediaStorage,
      });
      const disclosures = await store.listDisclosures();

      const productMap = new Map(products.map((p) => [p.id, p]));
      const enriched = disclosures
        .map((d) => {
          const prod = productMap.get(d.productId);
          const img = prod?.images?.find((i) => i.id === d.imageId);
          if (!prod || !img) return null;
          return {
            ...d,
            productTitle: prod.generatedTitle || prod.productNameInput,
            imageName: img.name,
            imageUrl: img.url,
            angleLabel: img.angleLabel,
          };
        })
        .filter(Boolean);

      return sendJson(res, 200, { disclosures: enriched });
    }

    const historyMatch = /^\/api\/admin\/disclosures\/([^/]+)\/([^/]+)\/history$/.exec(pathName);
    if (historyMatch && method === 'GET') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const productId = decodeURIComponent(historyMatch[1]);
      const imageId = decodeURIComponent(historyMatch[2]);
      const disclosure = await store.getDisclosure(productId, imageId);
      if (!disclosure) {
        return sendJson(res, 404, { error: 'Disclosure record not found.' });
      }
      const history = await store.listDisclosureHistory(productId, imageId);
      return sendJson(res, 200, { disclosure, history });
    }

    const adminUpdateMatch = /^\/api\/admin\/disclosures\/([^/]+)\/([^/]+)$/.exec(pathName);
    if (adminUpdateMatch && method === 'PATCH') {
      if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }

      const productId = decodeURIComponent(adminUpdateMatch[1]);
      const imageId = decodeURIComponent(adminUpdateMatch[2]);
      const existing = await store.getDisclosure(productId, imageId);
      if (!existing) {
        return sendJson(res, 404, { error: 'Disclosure record not found.' });
      }

      const body = await readBody(req);
      const action = String(body.action || '').trim();
      const reason = String(body.reason || '').trim();

      if (action === 'request_review') {
        const now = new Date().toISOString();
        const updated = await store.upsertDisclosure({
          ...existing,
          reviewStatus: 'review_requested',
          adminReviewReason: reason || 'Additional manual review requested by admin.',
          updatedAt: now,
        });
        await store.addDisclosureHistory({
          id: `dhist-${crypto.randomUUID().slice(0, 12)}`,
          disclosureId: updated.id,
          productId,
          imageId,
          imageVersion: updated.imageVersion,
          imageHash: updated.imageHash,
          eventType: 'review_requested',
          previousStatus: existing.disclosureStatus,
          newStatus: updated.disclosureStatus,
          actorUserId: user.id,
          actorRole: user.role,
          reason: reason || 'Additional review requested by admin.',
          snapshot: updated,
          createdAt: now,
        });
        return sendJson(res, 200, { disclosure: updated });
      }

      if (action === 'rerun_detection') {
        const product = await store.getProduct(productId);
        const img = product?.images?.find((i) => i.id === imageId);

        let detBuffer;
        let detMime;
        if (mediaStorage && img?.url?.startsWith('/api/studio/media/')) {
          const studioMatch = /^studio-gallery-(.+)$/.exec(String(img.id || ''));
          const urlMediaId = decodeURIComponent(img.url.slice('/api/studio/media/'.length));
          const studioRecord = await store.getStudioImageRecord(studioMatch?.[1] || urlMediaId);
          if (studioRecord) {
            const loaded = await mediaStorage
              .readImage({
                mediaId: studioRecord.id,
                storagePath: studioRecord.generatedPath,
                mimeType: studioRecord.mimeType,
              })
              .catch(() => null);
            if (loaded) {
              detBuffer = loaded.buffer;
              detMime = loaded.mimeType;
            }
          }
        }

        const detector = await runDedicatedDetector({
          buffer: detBuffer,
          mimeType: detMime,
          dataUrl: img?.url?.startsWith('data:') ? img.url : undefined,
          fileName: img?.name || imageId,
          customDetector,
        });

        const reDecision = determineDisclosureDecision({
          generationRecord: existing.generationRecordId
            ? {
                id: existing.generationRecordId,
                modelUsed: existing.generationModel,
                createdAt: existing.generationTimestamp,
              }
            : null,
          sellerDeclaration: existing.sellerDeclaration,
          provenance: existing.provenance,
          detector,
        });

        const nextStatus = existing.adminDecision
          ? existing.adminDecision.disclosureStatus
          : reDecision.disclosureStatus;
        const nextMeta =
          DISCLOSURE_METADATA[nextStatus] || DISCLOSURE_METADATA.ORIGIN_UNVERIFIED;
        const now = new Date().toISOString();

        const updated = await store.upsertDisclosure({
          ...existing,
          disclosureStatus: nextStatus,
          customerLabel: nextMeta.customerLabel,
          description: nextMeta.summary,
          evidenceSource: existing.adminDecision
            ? existing.evidenceSource
            : reDecision.evidenceSource,
          reviewStatus: existing.adminDecision
            ? existing.reviewStatus
            : reDecision.reviewStatus,
          detectorResult: detector.detectorResult,
          detectorModel: detector.detectorModel,
          detectorScore: detector.detectorScore,
          calibrationStatus: detector.calibrationStatus,
          detectorExplanation: detector.explanation,
          automatedDecision: {
            disclosureStatus: reDecision.disclosureStatus,
            evidenceSource: reDecision.evidenceSource,
            detectorResult: detector.detectorResult,
            provenanceStatus: existing.provenanceStatus,
            explanationDetail: reDecision.explanationDetail,
            assignedAt: reDecision.assignedAt,
          },
          assignedAt: existing.adminDecision ? existing.assignedAt : reDecision.assignedAt,
          updatedAt: now,
        });

        await store.addDisclosureHistory({
          id: `dhist-${crypto.randomUUID().slice(0, 12)}`,
          disclosureId: updated.id,
          productId,
          imageId,
          imageVersion: updated.imageVersion,
          imageHash: updated.imageHash,
          eventType: 'detector_checked',
          previousStatus: existing.disclosureStatus,
          newStatus: updated.disclosureStatus,
          actorUserId: user.id,
          actorRole: user.role,
          reason: detector.explanation,
          snapshot: updated,
          createdAt: now,
        });

        if (product) {
          const nextImages = product.images.map((i) =>
            i.id === imageId
              ? {
                  ...i,
                  originType:
                    updated.disclosureStatus === DISCLOSURE_STATUSES.AI_GENERATED ||
                    updated.disclosureStatus === DISCLOSURE_STATUSES.AI_MODIFIED ||
                    updated.disclosureStatus === DISCLOSURE_STATUSES.AI_SUSPECTED
                      ? 'ai-generated'
                      : 'original',
                  disclosure: buildCompactProductImageDisclosure(updated),
                }
              : i
          );
          await store.updateProductImages(productId, nextImages, 'Just now');
        }

        return sendJson(res, 200, { disclosure: updated });
      }

      const mapped = ADMIN_ACTION_TO_STATUS[action];
      if (!mapped) {
        return sendJson(res, 400, { error: 'Unsupported admin disclosure action.' });
      }

      const automatedStatus = existing.automatedDecision?.disclosureStatus;
      const isOverride = Boolean(automatedStatus && mapped.status !== automatedStatus);
      if (isOverride && reason.length < 3) {
        return sendJson(res, 400, {
          error: 'A clear reason is required when manually overriding an automated result.',
        });
      }

      const now = new Date().toISOString();
      const meta = DISCLOSURE_METADATA[mapped.status];
      const adminDecision = {
        disclosureStatus: mapped.status,
        action,
        reason: reason || `Admin confirmed ${meta.customerLabel}.`,
        adminUserId: user.id,
        adminUsername: user.username,
        decidedAt: now,
      };

      const updated = await store.upsertDisclosure({
        ...existing,
        disclosureStatus: mapped.status,
        customerLabel: meta.customerLabel,
        description: meta.summary,
        evidenceSource: isOverride
          ? `admin_override (${existing.automatedDecision?.evidenceSource || 'automated'})`
          : `admin_confirmed (${existing.evidenceSource})`,
        reviewStatus: isOverride ? 'admin_overridden' : mapped.reviewStatus,
        // Preserve original automatedDecision untouched!
        automatedDecision: existing.automatedDecision,
        adminDecision,
        adminReviewReason: adminDecision.reason,
        updatedAt: now,
      });

      await store.addDisclosureHistory({
        id: `dhist-${crypto.randomUUID().slice(0, 12)}`,
        disclosureId: updated.id,
        productId,
        imageId,
        imageVersion: updated.imageVersion,
        imageHash: updated.imageHash,
        eventType: isOverride ? 'admin_override' : 'admin_confirmed',
        previousStatus: existing.disclosureStatus,
        newStatus: updated.disclosureStatus,
        actorUserId: user.id,
        actorRole: user.role,
        reason: adminDecision.reason,
        snapshot: updated,
        createdAt: now,
      });

      // Keep product image compact disclosure in sync
      const product = await store.getProduct(productId);
      if (product) {
        const nextImages = product.images.map((i) =>
          i.id === imageId
            ? {
                ...i,
                disclosure: buildCompactProductImageDisclosure(updated),
              }
            : i
        );
        await store.updateProductImages(productId, nextImages, 'Just now');
      }

      return sendJson(res, 200, { disclosure: updated });
    }

    return false;
  } catch (err) {
    if (err instanceof Error && err.message === 'INVALID_JSON') {
      return sendJson(res, 400, { error: 'Malformed JSON body.' });
    }
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { error: 'Payload too large.' });
    }
    if (err && typeof err === 'object' && 'statusCode' in err) {
      return sendJson(res, Number(err.statusCode) || 400, {
        error: err instanceof Error ? err.message : 'Disclosure request failed.',
        code: err.code,
      });
    }
    throw err;
  }
}
