import crypto from 'node:crypto';
import { verifyExportMediaSignature } from './orderAutomation.mjs';
import {
  assertSourceAllowed,
  confirmRights,
  mergeRights,
  readRightsConfirmation,
  rightsFromStudioImage,
  rightsFromUpload,
} from './services/imageRights.mjs';
import { downloadReference } from './services/references.mjs';
import {
  generateStudioView,
  loadReferenceBuffers,
  saveImageToProduct,
} from './services/studioGeneration.mjs';
import {
  getGeminiImageModel,
  getImageModelCapabilities,
  VIEW_TYPE_LABELS,
} from './studioGemini.mjs';
import {
  checkStudioRateLimit,
  MAX_OUTPUTS_PER_REQUEST,
  sanitizeUntrustedText,
  validateImageUpload,
} from './studioSecurity.mjs';
import { MAX_COPY_PROMPT, suggestProductDetails } from './agents/copywritingAgent.mjs';
import {
  createWorkflowServices,
  handleStudioWorkflowRoute,
  sanitizeProductInfoInput,
  scopeStudioStore,
} from './studioWorkflowRoutes.mjs';

const VALID_APPROVAL_STATUSES = new Set(['pending', 'approved', 'rejected']);

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function buildHydratedSession(session, store) {
  return Promise.all([
    store.listReferences(session.id),
    store.listImages(session.id),
    store.listMessages(session.id),
  ]).then(([references, images, messages]) => ({
    session,
    references,
    images,
    messages,
  }));
}

export async function handleStudioRoute({
  method,
  pathName,
  url,
  req,
  res,
  user,
  readBody,
  store,
  mediaStorage,
  geminiService,
  disclosureStore = null,
  customDetector,
  workflowServices = null,
}) {
  try {
    return await handleStudioRouteInner({
      method,
      pathName,
      url,
      req,
      res,
      user,
      readBody,
      store: scopeStudioStore(store, user),
      mediaStorage,
      geminiService,
      disclosureStore,
      customDetector,
      workflowServices,
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'INVALID_JSON') {
      sendJson(res, 400, { error: 'Malformed JSON body.' });
      return true;
    }
    if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { error: 'Uploaded payload exceeds server limit.' });
      return true;
    }
    if (err && typeof err === 'object' && 'statusCode' in err) {
      sendJson(res, Number(err.statusCode) || 400, {
        error: err instanceof Error ? err.message : 'Studio request failed.',
        ...(err.code ? { code: err.code } : {}),
      }, err.headers);
      return true;
    }
    throw err;
  }
}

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

async function handleStudioRouteInner({
  method,
  pathName,
  url,
  req,
  res,
  user,
  readBody,
  store,
  mediaStorage,
  geminiService,
  disclosureStore,
  customDetector,
  workflowServices,
}) {
  // Public-ish binary media reader with strict authorization check
  if (method === 'GET' && pathName.startsWith('/api/studio/media/')) {
    const mediaId = decodeURIComponent(pathName.slice('/api/studio/media/'.length));
    const record = await store.findMediaRecordById(mediaId);
    if (!record) {
      if (!user) {
        sendJson(res, 401, { error: 'Authentication required to view studio media.' });
        return true;
      }
      sendJson(res, 404, { error: 'Studio media asset not found.' });
      return true;
    }

    const publishedOk = await store.isMediaUrlPublished(record.publicUrl);
    const exportSigOk = verifyExportMediaSignature(
      record.publicUrl,
      url?.searchParams?.get('sig')
    );
    if (!publishedOk && !exportSigOk) {
      if (!user) {
        sendJson(res, 401, { error: 'Authentication required to view studio media.' });
        return true;
      }
      if (user.role !== 'admin') {
        sendJson(res, 403, { error: 'Unauthorized access to private studio asset.' });
        return true;
      }
    }

    const fileData = await mediaStorage.readImage({
      mediaId: record.mediaId,
      storagePath: record.storagePath,
      mimeType: record.mimeType,
    });
    if (!fileData) {
      sendJson(res, 404, { error: 'Stored image binary could not be retrieved.' });
      return true;
    }

    res.writeHead(200, {
      'Content-Type': fileData.mimeType || 'image/png',
      'Content-Length': String(fileData.buffer.length),
      'Cache-Control': user?.role === 'admin' ? 'private, max-age=300' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(fileData.buffer);
    return true;
  }

  if (!pathName.startsWith('/api/studio/')) {
    return false;
  }

  // Every other /api/studio/* route requires admin privileges
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return true;
  }
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Admin privileges required for AI Product Studio.' });
    return true;
  }

  // ---- STUDIO CONFIG & CAPABILITIES ----
  if (method === 'GET' && pathName === '/api/studio/config') {
    sendJson(res, 200, {
      ...geminiService.getConfigSummary(),
      storage: mediaStorage.getCapabilities(),
      viewTypes: VIEW_TYPE_LABELS,
      limits: {
        maxReferenceBytes: 7 * 1024 * 1024,
        maxOutputsPerRequest: MAX_OUTPUTS_PER_REQUEST,
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    });
    return true;
  }

  // ---- COPYWRITING AGENT: suggestions for the product form, saves nothing ----
  if (method === 'POST' && pathName === '/api/studio/copywriting/suggest') {
    const rate = checkStudioRateLimit(user.id, 'copywriting');
    if (!rate.allowed) {
      sendJson(res, 429, { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` }, { 'Retry-After': String(rate.retryAfterSec) });
      return true;
    }
    const body = await readBody(req);
    if (String(body.prompt || '').length > MAX_COPY_PROMPT) {
      sendJson(res, 400, { error: `Use at most ${MAX_COPY_PROMPT} characters.` });
      return true;
    }
    sendJson(
      res,
      200,
      await suggestProductDetails({
        prompt: body.prompt,
        confirmed: body.confirmed,
        fields: Array.isArray(body.fields) ? body.fields.map(String) : null,
        previous: body.previous,
      })
    );
    return true;
  }

  // ---- AUTOMATIC WORKFLOW (two agents, one orchestrator) ----
  if (workflowServices && pathName.startsWith('/api/studio/workflows')) {
    return handleStudioWorkflowRoute({
      method,
      pathName,
      req,
      res,
      user,
      readBody,
      sendJson,
      services: createWorkflowServices({
        studioStore: store,
        mediaStorage,
        geminiService,
        disclosureStore,
        customDetector,
        ...workflowServices,
      }),
    });
  }

  // ---- SESSIONS LIST / CREATE ----
  if (method === 'GET' && pathName === '/api/studio/sessions') {
    const productId = url.searchParams.get('productId') || undefined;
    const sessions = await store.listSessions({ productId });
    const sessionIdParam = url.searchParams.get('sessionId');
    const active = sessionIdParam
      ? sessions.find((s) => s.id === sessionIdParam) || (await store.getSession(sessionIdParam))
      : sessions[0] || null;

    if (!active) {
      sendJson(res, 200, { sessions, active: null });
      return true;
    }

    const hydrated = await buildHydratedSession(active, store);
    sendJson(res, 200, { sessions, active: hydrated });
    return true;
  }

  if (method === 'POST' && pathName === '/api/studio/sessions') {
    const body = await readBody(req);
    const productId = body.productId ? String(body.productId).trim() : null;
    if (productId) {
      const product = await store.getProduct(productId);
      if (!product) {
        sendJson(res, 404, { error: 'Referenced product does not exist.' });
        return true;
      }
    }

    const now = new Date().toISOString();
    const session = await store.createSession({
      id: `studio-${crypto.randomUUID().slice(0, 12)}`,
      productId,
      adminUserId: user.id,
      productInfo: sanitizeProductInfoInput(body.productInfo),
      modelUsed: getGeminiImageModel(),
      status: 'idle',
      createdAt: now,
      updatedAt: now,
    });
    const hydrated = await buildHydratedSession(session, store);
    sendJson(res, 201, hydrated);
    return true;
  }

  // ---- SESSION DETAIL / UPDATE ----
  const sessionMatch = /^\/api\/studio\/sessions\/([^/]+)$/.exec(pathName);
  if (sessionMatch) {
    const sessionId = decodeURIComponent(sessionMatch[1]);
    const session = await store.getSession(sessionId);
    if (!session) {
      sendJson(res, 404, { error: 'Studio session not found.' });
      return true;
    }

    if (method === 'GET') {
      sendJson(res, 200, await buildHydratedSession(session, store));
      return true;
    }

    if (method === 'PUT') {
      const body = await readBody(req);
      let nextProductId = session.productId;
      if (body.productId !== undefined) {
        if (body.productId) {
          const p = await store.getProduct(String(body.productId));
          if (!p) {
            sendJson(res, 404, { error: 'Selected product was not found.' });
            return true;
          }
          nextProductId = p.id;
        } else {
          nextProductId = null;
        }
      }

      const updated = await store.updateSession(sessionId, {
        productId: nextProductId,
        productInfo:
          body.productInfo !== undefined
            ? sanitizeProductInfoInput(body.productInfo)
            : session.productInfo,
      });
      sendJson(res, 200, await buildHydratedSession(updated, store));
      return true;
    }

    if (method === 'DELETE') {
      const removed = await store.deleteSession(sessionId);
      if (!removed) {
        sendJson(res, 404, { error: 'Studio session not found.' });
        return true;
      }
      for (const ref of removed.references) {
        await mediaStorage.deleteImage({ mediaId: ref.id, storagePath: ref.storagePath });
      }
      for (const img of removed.images) {
        await mediaStorage.deleteImage({ mediaId: img.id, storagePath: img.generatedPath });
      }
      if (disclosureStore?.deleteDisclosuresByImageIds && removed.images.length > 0) {
        await disclosureStore.deleteDisclosuresByImageIds(
          removed.images.map((img) => `studio-gallery-${img.id}`)
        );
      }
      sendJson(res, 200, {
        deletedSessionId: sessionId,
        deletedImagesCount: removed.images.length,
        deletedReferencesCount: removed.references.length,
        updatedProducts: removed.updatedProducts,
      });
      return true;
    }
  }

  // ---- REFERENCE IMAGES UPLOAD ----
  const refsListMatch = /^\/api\/studio\/sessions\/([^/]+)\/references$/.exec(pathName);
  if (refsListMatch && method === 'POST') {
    const sessionId = decodeURIComponent(refsListMatch[1]);
    const session = await store.getSession(sessionId);
    if (!session) {
      sendJson(res, 404, { error: 'Studio session not found.' });
      return true;
    }

    const body = await readBody(req, 25 * 1024 * 1024);
    const items = Array.isArray(body.files)
      ? body.files
      : [{ dataUrl: body.dataUrl, mimeType: body.mimeType, fileName: body.fileName, isPrimary: body.isPrimary }];

    if (items.length === 0) {
      sendJson(res, 400, { error: 'No reference image files supplied.' });
      return true;
    }

    const existingRefs = await store.listReferences(sessionId);
    const maxRefs = Math.max(getImageModelCapabilities().maxReferenceImages, 6);
    if (existingRefs.length + items.length > maxRefs) {
      sendJson(res, 400, {
        error: `A session supports up to ${maxRefs} reference images. Remove an existing reference first.`,
      });
      return true;
    }

    // Rights first, then the files themselves: nothing is saved unless every photo passes.
    const ready = [];
    for (const item of items) {
      const network = workflowServices?.network;
      const own = item.fromProduct && (await readProductPhoto({ store, mediaStorage, network, from: item.fromProduct }));
      let rights = own?.rights;
      if (!own?.dataUrl || !rights || rights.basis === 'UNCONFIRMED') {
        rights = confirmRights(own?.rights, readRightsConfirmation(item.rights || body.rights, user));
        await assertSourceAllowed({ sourceUrl: rights.sourceUrl, imageUrl: own?.url, title: item.fileName }, network);
      }
      ready.push({
        rights,
        validated: validateImageUpload({
          dataUrl: own?.dataUrl || item.dataUrl,
          mimeType: own ? undefined : item.mimeType,
          fileName: item.fileName,
        }),
      });
    }

    const createdRefs = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const { rights, validated } = ready[i];

      const saved = await mediaStorage.saveImage({
        kind: 'reference',
        buffer: validated.buffer,
        mimeType: validated.mimeType,
        fileName: validated.safeFileName,
      });

      const shouldBePrimary =
        Boolean(item.isPrimary) || (existingRefs.length === 0 && createdRefs.length === 0);

      const record = await store.addReference({
        id: saved.mediaId,
        sessionId,
        productId: session.productId,
        originalFilename: validated.safeFileName,
        mimeType: saved.mimeType,
        byteSize: saved.byteSize,
        storagePath: saved.storagePath,
        publicUrl: saved.publicUrl,
        isPrimary: shouldBePrimary,
        rights,
        createdAt: new Date().toISOString(),
      });
      createdRefs.push(record);
    }

    await store.updateSession(sessionId, { updatedAt: new Date().toISOString() });
    const allRefs = await store.listReferences(sessionId);
    sendJson(res, 201, { added: createdRefs, references: allRefs });
    return true;
  }

  const refPrimaryMatch = /^\/api\/studio\/sessions\/([^/]+)\/references\/([^/]+)\/primary$/.exec(
    pathName
  );
  if (refPrimaryMatch && method === 'PATCH') {
    const sessionId = decodeURIComponent(refPrimaryMatch[1]);
    const refId = decodeURIComponent(refPrimaryMatch[2]);
    const references = await store.setPrimaryReference(sessionId, refId);
    if (!references) {
      sendJson(res, 404, { error: 'Reference image not found in this session.' });
      return true;
    }
    sendJson(res, 200, { references });
    return true;
  }

  const refDeleteMatch = /^\/api\/studio\/sessions\/([^/]+)\/references\/([^/]+)$/.exec(pathName);
  if (refDeleteMatch && method === 'DELETE') {
    const sessionId = decodeURIComponent(refDeleteMatch[1]);
    const refId = decodeURIComponent(refDeleteMatch[2]);
    const existing = await store.getReference(refId);
    if (!existing || existing.sessionId !== sessionId) {
      sendJson(res, 404, { error: 'Reference image not found.' });
      return true;
    }
    await store.deleteReference(refId);
    await mediaStorage.deleteImage({ mediaId: existing.id, storagePath: existing.storagePath });
    const references = await store.listReferences(sessionId);
    sendJson(res, 200, { references });
    return true;
  }

  // ---- CANCEL IN-PROGRESS GENERATION ----
  if (method === 'POST' && pathName === '/api/studio/cancel') {
    const body = await readBody(req);
    const requestId = String(body.requestId || '').trim();
    const canceled = requestId ? geminiService.cancelRequest(requestId) : false;
    sendJson(res, 200, { ok: true, canceled });
    return true;
  }

  // ---- GENERATE / MULTI-VIEW / CONVERSATIONAL EDIT / REGENERATE ----
  const genMatch = /^\/api\/studio\/sessions\/([^/]+)\/generate$/.exec(pathName);
  if (genMatch && method === 'POST') {
    const sessionId = decodeURIComponent(genMatch[1]);
    const session = await store.getSession(sessionId);
    if (!session) {
      sendJson(res, 404, { error: 'Studio session not found.' });
      return true;
    }

    const rate = checkStudioRateLimit(user.id, 'studio_generate');
    if (!rate.allowed) {
      sendJson(
        res,
        429,
        {
          error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.`,
          retryAfterSec: rate.retryAfterSec,
        },
        { 'Retry-After': String(rate.retryAfterSec) }
      );
      return true;
    }

    const body = await readBody(req, 20 * 1024 * 1024);
    const cleanPrompt = sanitizeUntrustedText(body.prompt, 2500);
    if (!cleanPrompt) {
      sendJson(res, 400, { error: 'Please describe the product or edit you want to generate.' });
      return true;
    }

    const productInfo =
      body.productInfo !== undefined
        ? sanitizeProductInfoInput(body.productInfo)
        : session.productInfo;
    await store.updateSession(sessionId, {
      productInfo,
      status: 'generating',
    });

    const requestedViewsRaw = Array.isArray(body.viewTypes) && body.viewTypes.length > 0
      ? body.viewTypes
      : [body.viewType || 'white-background'];
    const requestedViews = requestedViewsRaw
      .map((v) => String(v || 'custom'))
      .filter((v) => Object.prototype.hasOwnProperty.call(VIEW_TYPE_LABELS, v));
    const viewQueue =
      requestedViews.length > 0 ? requestedViews.slice(0, MAX_OUTPUTS_PER_REQUEST) : ['custom'];

    const outputCount = Math.max(
      1,
      Math.min(MAX_OUTPUTS_PER_REQUEST, Number(body.outputCount || viewQueue.length || 1))
    );
    const expandedViews = [];
    for (let i = 0; i < outputCount; i++) {
      expandedViews.push(viewQueue[i % viewQueue.length]);
    }

    const aspectRatio = String(body.aspectRatio || '1:1');
    const clientRequestId = body.requestId ? String(body.requestId) : `req-${crypto.randomUUID()}`;
    const targetImageId = body.targetImageId ? String(body.targetImageId) : null;

    // Load session references in primary-first order
    const { references: refs, buffers: referenceBuffers } = await loadReferenceBuffers({
      store,
      mediaStorage,
      sessionId,
    });

    let previousGenerated = null;
    const sourceRights = refs.map(rightsFromUpload);
    if (targetImageId) {
      const prevImg = await store.getImage(targetImageId);
      if (!prevImg || prevImg.sessionId !== sessionId) {
        await store.updateSession(sessionId, { status: 'idle' });
        sendJson(res, 404, { error: 'Target generated image not found in this session.' });
        return true;
      }
      sourceRights.push(rightsFromStudioImage(prevImg));
      const prevBin = await mediaStorage.readImage({
        mediaId: prevImg.id,
        storagePath: prevImg.generatedPath,
        mimeType: prevImg.mimeType,
      });
      if (prevBin) {
        previousGenerated = prevBin;
      }
    }

    const conversationHistory = await store.listMessages(sessionId);

    const userMsg = await store.addMessage({
      id: `smsg-u-${crypto.randomUUID().slice(0, 10)}`,
      sessionId,
      role: 'user',
      text: cleanPrompt,
      viewType: expandedViews.join(', '),
      targetImageId,
      generatedImageIds: [],
      createdAt: new Date().toISOString(),
    });

    const createdImages = [];
    const replyNotes = [];

    try {
      for (let i = 0; i < expandedViews.length; i++) {
        const generated = await generateStudioView({
          store,
          mediaStorage,
          geminiService,
          session,
          productInfo,
          prompt: cleanPrompt,
          viewType: expandedViews[i],
          aspectRatio,
          referenceBuffers,
          referencePaths: refs.map((r) => r.storagePath),
          rights: mergeRights(sourceRights),
          previousGenerated,
          parentImageId: targetImageId,
          conversationHistory,
          outputIndex: i,
          totalOutputs: expandedViews.length,
          requestId: `${clientRequestId}:${i}`,
        });
        if (generated.replyText) replyNotes.push(generated.replyText);
        createdImages.push(...generated.images);
      }

      const assistantMsg = await store.addMessage({
        id: `smsg-a-${crypto.randomUUID().slice(0, 10)}`,
        sessionId,
        role: 'assistant',
        text:
          replyNotes[0] ||
          `Generated ${createdImages.length} studio image(s) in ${expandedViews.join(', ')} view(s).`,
        viewType: expandedViews.join(', '),
        targetImageId,
        generatedImageIds: createdImages.map((img) => img.id),
        createdAt: new Date().toISOString(),
      });

      const updatedSession = await store.updateSession(sessionId, {
        status: 'idle',
        modelUsed: createdImages[0]?.modelUsed || getGeminiImageModel(),
      });

      sendJson(res, 200, {
        session: updatedSession,
        generatedImages: createdImages,
        userMessage: userMsg,
        assistantMessage: assistantMsg,
      });
      return true;
    } catch (genErr) {
      await store.updateSession(sessionId, {
        status: genErr?.code === 'CANCELED' ? 'canceled' : 'error',
      });
      const statusCode =
        genErr && typeof genErr === 'object' && 'statusCode' in genErr
          ? Number(genErr.statusCode)
          : 502;
      sendJson(res, statusCode === 499 ? 409 : statusCode, {
        error: genErr instanceof Error ? genErr.message : 'Studio image generation failed.',
        code: genErr?.code || 'GEMINI_ERROR',
      });
      return true;
    }
  }

  // ---- IMAGE APPROVAL (Approve / Reject) ----
  const approvalMatch = /^\/api\/studio\/images\/([^/]+)\/approval$/.exec(pathName);
  if (approvalMatch && method === 'PATCH') {
    const imageId = decodeURIComponent(approvalMatch[1]);
    const img = await store.getImage(imageId);
    if (!img) {
      sendJson(res, 404, { error: 'Generated studio image not found.' });
      return true;
    }
    const body = await readBody(req);
    const approvalStatus = String(body.approvalStatus || '').trim();
    if (!VALID_APPROVAL_STATUSES.has(approvalStatus)) {
      sendJson(res, 400, { error: 'Approval status must be pending, approved, or rejected.' });
      return true;
    }
    const updated = await store.updateImage(imageId, { approvalStatus });
    sendJson(res, 200, { image: updated });
    return true;
  }

  // ---- DELETE GENERATED STUDIO IMAGE ----
  const deleteImageMatch = /^\/api\/studio\/images\/([^/]+)$/.exec(pathName);
  if (deleteImageMatch && method === 'DELETE') {
    const imageId = decodeURIComponent(deleteImageMatch[1]);
    const removed = await store.deleteImage(imageId);
    if (!removed) {
      sendJson(res, 404, { error: 'Generated studio image not found.' });
      return true;
    }
    await mediaStorage.deleteImage({
      mediaId: removed.image.id,
      storagePath: removed.image.generatedPath,
    });
    if (disclosureStore?.deleteDisclosuresByImageIds) {
      await disclosureStore.deleteDisclosuresByImageIds([`studio-gallery-${removed.image.id}`]);
    }
    const remainingImages = await store.listImages(removed.image.sessionId);
    sendJson(res, 200, {
      deletedImageId: imageId,
      images: remainingImages,
      updatedProducts: removed.updatedProducts,
    });
    return true;
  }

  // ---- ON-DEMAND FIDELITY REVIEW ----
  const reviewMatch = /^\/api\/studio\/images\/([^/]+)\/review$/.exec(pathName);
  if (reviewMatch && method === 'POST') {
    const rate = checkStudioRateLimit(user.id, 'studio_review');
    if (!rate.allowed) {
      sendJson(
        res,
        429,
        { error: `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.` },
        { 'Retry-After': String(rate.retryAfterSec) }
      );
      return true;
    }

    const imageId = decodeURIComponent(reviewMatch[1]);
    const img = await store.getImage(imageId);
    if (!img) {
      sendJson(res, 404, { error: 'Generated studio image not found.' });
      return true;
    }
    const session = await store.getSession(img.sessionId);
    const refs = await store.listReferences(img.sessionId);
    if (refs.length === 0) {
      sendJson(res, 400, { error: 'Upload at least one reference photo to run fidelity comparison.' });
      return true;
    }

    const referenceBuffers = [];
    for (const ref of refs) {
      const loaded = await mediaStorage.readImage({
        mediaId: ref.id,
        storagePath: ref.storagePath,
        mimeType: ref.mimeType,
      });
      if (loaded) referenceBuffers.push(loaded);
    }
    const genBin = await mediaStorage.readImage({
      mediaId: img.id,
      storagePath: img.generatedPath,
      mimeType: img.mimeType,
    });
    if (!genBin) {
      sendJson(res, 404, { error: 'Generated image binary missing.' });
      return true;
    }

    const fidelityReview = await geminiService.reviewProductFidelity({
      referenceBuffers,
      generatedBuffer: genBin.buffer,
      generatedMimeType: genBin.mimeType,
      productInfo: session?.productInfo || {},
      viewType: img.viewType,
    });

    const updated = await store.updateImage(imageId, { fidelityReview });
    sendJson(res, 200, { image: updated });
    return true;
  }

  // ---- SAVE APPROVED IMAGE TO PRODUCT GALLERY (Preserves originals!) ----
  const saveToProdMatch = /^\/api\/studio\/images\/([^/]+)\/save-to-product$/.exec(pathName);
  if (saveToProdMatch && method === 'POST') {
    const imageId = decodeURIComponent(saveToProdMatch[1]);
    const img = await store.getImage(imageId);
    if (!img) {
      sendJson(res, 404, { error: 'Generated studio image not found.' });
      return true;
    }
    if (img.approvalStatus === 'rejected') {
      sendJson(res, 400, {
        error: 'Rejected images cannot be saved to a product gallery. Approve or mark pending first.',
      });
      return true;
    }

    const body = await readBody(req);
    const targetProductId = String(body.productId || img.productId || '').trim();
    if (!targetProductId) {
      sendJson(res, 400, { error: 'Select a target product before saving to its gallery.' });
      return true;
    }

    const saved = await saveImageToProduct({
      store,
      mediaStorage,
      disclosureStore,
      image: img,
      productId: targetProductId,
      user,
      customDetector,
      fromOriginalPhoto: Boolean(body.fromOriginalPhoto),
      isWatermarked: Boolean(body.watermarkedUrl),
    });
    sendJson(res, 200, saved);
    return true;
  }

  sendJson(res, 404, { error: 'Studio endpoint not found.' });
  return true;
}
