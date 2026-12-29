import crypto from 'node:crypto';
import {
  approveWorkflow,
  assertIdle,
  cancelWorkflow,
  createWorkflowRecord,
  runWorkflow,
  startNewVersion,
  toPublicWorkflow,
} from './agents/workflowOrchestrator.mjs';
import { HttpError } from './httpError.mjs';
import { readApprovedCopy } from './services/approvedCopy.mjs';
import { analyzeImageForProcessing } from './imageProcessor.mjs';
import { generateGroundedProductListing } from './listingGenerator.mjs';
import { readRightsConfirmation } from './services/imageRights.mjs';
import { createSerpApiImageSearch } from './services/serpApiImages.mjs';
import { DEFAULT_INTENDED_USE } from './services/licensing.mjs';
import { getGeminiImageModel, getImageModelCapabilities, VIEW_TYPE_LABELS } from './studioGemini.mjs';
import { checkStudioRateLimit, MAX_OUTPUTS_PER_REQUEST, sanitizeUntrustedText } from './studioSecurity.mjs';

const BASE = '/api/studio/workflows';
const SESSION_PREFIX = 'studio-wf-';
const HEARTBEAT_MS = 15_000;
const MAX_INSTRUCTIONS = 1200;

// One client per server process, so its short-lived result cache is shared between requests.
const referenceImageSearch = createSerpApiImageSearch();

export function createWorkflowServices(services) {
  return {
    imageSearch: referenceImageSearch,
    analyzeImage: analyzeImageForProcessing,
    generateListing: generateGroundedProductListing,
    network: {},
    ...services,
  };
}

export function sanitizeProductInfoInput(raw = {}) {
  return {
    name: sanitizeUntrustedText(raw.name, 140),
    category: sanitizeUntrustedText(raw.category, 120),
    brand: sanitizeUntrustedText(raw.brand, 100),
    description: sanitizeUntrustedText(raw.description, 1500),
    model: sanitizeUntrustedText(raw.model, 100),
    colour: sanitizeUntrustedText(raw.colour, 80),
    variant: sanitizeUntrustedText(raw.variant, 100),
    material: sanitizeUntrustedText(raw.material, 120),
    dimensions: sanitizeUntrustedText(raw.dimensions, 120),
    specifications: sanitizeUntrustedText(raw.specifications, 800),
  };
}

/**
 * Workflow sessions belong to one admin. For everyone else they do not exist, except
 * images that their owner has saved to a product.
 */
export function scopeStudioStore(store, user) {
  const isHidden = async (sessionId) => {
    if (!String(sessionId || '').startsWith(SESSION_PREFIX)) return false;
    const session = await store.getSession(sessionId);
    return !user || !session || String(session.adminUserId) !== String(user.id);
  };
  const scoped = Object.create(store);
  return Object.assign(scoped, {
    async getSession(id) {
      return (await isHidden(id)) ? null : store.getSession(id);
    },
    async listSessions(filter) {
      return (await store.listSessions(filter)).filter(
        (s) => !s.id.startsWith(SESSION_PREFIX) || (user && String(s.adminUserId) === String(user.id))
      );
    },
    async getReference(id) {
      const ref = await store.getReference(id);
      return ref && !(await isHidden(ref.sessionId)) ? ref : null;
    },
    async getImage(id) {
      const image = await store.getImage(id);
      return image && !(await isHidden(image.sessionId)) ? image : null;
    },
    async deleteSession(id) {
      return (await isHidden(id)) ? null : store.deleteSession(id);
    },
    async deleteImage(id) {
      return (await scoped.getImage(id)) ? store.deleteImage(id) : null;
    },
    async setPrimaryReference(sessionId, refId) {
      return (await isHidden(sessionId)) ? null : store.setPrimaryReference(sessionId, refId);
    },
    async findMediaRecordById(id) {
      const image = await store.getImage(id);
      const item = image || (await store.getReference(id));
      // A photo that was put on a product follows the rules of that product.
      const isPrivate = item && !image?.savedToProduct && (await isHidden(item.sessionId));
      if (isPrivate && !(await store.isMediaUrlOnProduct(item.publicUrl))) return null;
      return store.findMediaRecordById(id);
    },
  });
}

export function enforceRateLimit(user, bucket) {
  const rate = checkStudioRateLimit(user.id, bucket);
  if (!rate.allowed) {
    throw new HttpError(429, `Rate limit exceeded. Try again in ${rate.retryAfterSec}s.`, {
      code: 'RATE_LIMITED',
      headers: { 'Retry-After': String(rate.retryAfterSec) },
    });
  }
}

function readViews(raw) {
  const views = [...new Set(Array.isArray(raw) ? raw.map(String) : [])].filter((v) => Object.hasOwn(VIEW_TYPE_LABELS, v));
  return views.slice(0, MAX_OUTPUTS_PER_REQUEST);
}

function readSettings(raw = {}) {
  const views = readViews(raw.views);
  const ratios = getImageModelCapabilities().supportedAspectRatios;
  return {
    views: views.length ? views : ['white-background', 'three-quarter'],
    aspectRatio: ratios.includes(raw.aspectRatio) ? raw.aspectRatio : '1:1',
    language: ['en', 'hi', 'kn'].includes(raw.language) ? raw.language : 'en',
    findReferences: raw.findReferences !== false,
    uncertainPolicy: raw.uncertainPolicy === 'ask' ? 'ask' : 'skip',
    enhance: raw.enhance !== false,
  };
}

/** Creates a run and its session. Used by the studio screen and by the public API. */
export async function createStudioWorkflow({ input, services, user }) {
  const { studioStore, workflowStore } = services;
  const productInfo = sanitizeProductInfoInput(input.productInfo);
  if (!productInfo.name) throw new HttpError(400, 'Enter the product name.');
  const approvedCopy = readApprovedCopy(input.copy, productInfo);
  // One photo shows one colour. The others are kept for the variants.
  if (approvedCopy?.colours.length > 1) productInfo.colour = approvedCopy.colours[0];
  const productId = input.productId ? String(input.productId) : null;
  if (productId && !(await studioStore.getProduct(productId))) throw new HttpError(404, 'That product does not exist.');
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  const createdAt = new Date().toISOString();
  const session = await studioStore.createSession({
    id: `${SESSION_PREFIX}${suffix}`,
    productId,
    adminUserId: user.id,
    productInfo,
    modelUsed: getGeminiImageModel(),
    status: 'idle',
    createdAt,
    updatedAt: createdAt,
  });
  return workflowStore.create(
    createWorkflowRecord({
      id: `wf_${suffix}`,
      ownerUserId: user.id,
      sessionId: session.id,
      productId,
      productInfo,
      approvedCopy,
      instructions: sanitizeUntrustedText(input.instructions, MAX_INSTRUCTIONS),
      settings: readSettings(input.settings),
      intendedUse: DEFAULT_INTENDED_USE,
    })
  );
}

/**
 * Streams the real state of a run. `run` gets a `send(event, data)` function; what it returns is the end event.
 * Closing the page does not stop the run; cancel does.
 */
export async function streamProgress({ res, name, run }) {
  let started = false;
  let open = true;
  res.on('close', () => {
    open = false;
  });
  const write = (event, data) => {
    if (open) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const send = (event, data) => {
    if (!started) {
      started = true;
      // Sent only once the run has really started, so refusals keep their HTTP status.
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        'X-Accel-Buffering': 'no',
      });
    }
    write(event, data);
  };
  const heartbeat = setInterval(() => started && open && res.write(': keep-alive\n\n'), HEARTBEAT_MS);
  try {
    send('end', await run(send));
  } catch (err) {
    if (!started) throw err;
    console.error('stream', name, err);
    write('error', { error: err instanceof HttpError ? err.message : 'The connection to the run was lost.' });
  } finally {
    clearInterval(heartbeat);
    if (started) res.end();
  }
}

export async function handleStudioWorkflowRoute({ method, pathName, req, res, user, readBody, sendJson, services }) {
  const { workflowStore, studioStore } = services;

  if (pathName === BASE && method === 'GET') {
    const workflows = await workflowStore.listByOwner(user.id);
    sendJson(res, 200, {
      searchConfigured: services.imageSearch.isConfigured(),
      workflows: workflows.map((w) => {
        const { status, version, productInfo, outputs, approval, createdAt, updatedAt, id } = toPublicWorkflow(w);
        return {
          id, status, version, name: productInfo.name, imageCount: outputs.length,
          approved: Boolean(approval), createdAt, updatedAt, previewUrl: outputs.at(-1)?.url || null,
        };
      }),
    });
    return true;
  }

  if (pathName === BASE && method === 'POST') {
    enforceRateLimit(user, 'studio_workflow');
    const workflow = await createStudioWorkflow({ input: await readBody(req), services, user });
    sendJson(res, 201, { workflow: toPublicWorkflow(workflow) });
    return true;
  }

  const match = /^\/api\/studio\/workflows\/([\w-]+)(?:\/(.+))?$/.exec(pathName);
  const workflow = match && (await workflowStore.get(match[1]));
  if (!workflow || String(workflow.ownerUserId) !== String(user.id)) {
    throw new HttpError(404, 'Workflow not found.');
  }
  const action = match[2] || '';

  if (!action && method === 'GET') {
    const uploads = await studioStore.listReferences(workflow.sessionId);
    sendJson(res, 200, {
      workflow: toPublicWorkflow(workflow),
      uploads: uploads.map(({ id, publicUrl, originalFilename, isPrimary }) => ({ id, publicUrl, originalFilename, isPrimary })),
    });
    return true;
  }
  if (method !== 'POST') throw new HttpError(405, 'Method not allowed.');

  if (action === 'run') {
    enforceRateLimit(user, 'studio_generate');
    await streamProgress({
      res,
      name: workflow.id,
      run: async (send) => {
        const { status } = await runWorkflow({ workflowId: workflow.id, services, user, onUpdate: (update) => send('workflow', update) });
        return { status };
      },
    });
    return true;
  }

  if (action === 'cancel') {
    sendJson(res, 200, { workflow: await cancelWorkflow({ workflowId: workflow.id, services }) });
    return true;
  }

  const body = await readBody(req);

  if (action === 'references/review') {
    const approved = new Set(Array.isArray(body.approvedIds) ? body.approvedIds.map(String) : []);
    if (approved.size && body.confirmRights !== true) {
      throw new HttpError(400, 'Confirm that you have the right to use the photos you chose.', { code: 'RIGHTS_NOT_CONFIRMED' });
    }
    // Without a stated basis the photos can be used, but the result stays unconfirmed and cannot be published.
    const rights = approved.size && body.rights ? readRightsConfirmation(body.rights, user) : null;
    const updated = await workflowStore.update(workflow.id, (latest) => {
      if (latest.status !== 'awaiting_review') throw new HttpError(409, 'There is nothing to decide right now.', { code: 'NO_REVIEW_PENDING' });
      const undecided = latest.references.filter(
        (r) => ['UNKNOWN', 'REVIEW_REQUIRED'].includes(r.assessment?.status) && !r.decision
      );
      if ([...approved].some((id) => !undecided.some((r) => r.id === id))) {
        throw new HttpError(400, 'Only photos with an unclear licence can be approved here.', { code: 'NOT_REVIEWABLE' });
      }
      const decidedAt = new Date().toISOString();
      undecided.forEach((r) => {
        Object.assign(r, { decision: approved.has(r.id) ? 'approved' : 'rejected', decidedBy: user.id, decidedAt });
        if (rights && approved.has(r.id)) r.rights = { ...rights, sourceUrl: r.sourceUrl };
      });
      latest.status = 'queued';
      Object.assign(latest.stages.find((s) => s.id === 'check_licensing'), { status: 'pending', detail: null });
      latest.history.push({ at: decidedAt, event: 'references_reviewed', version: latest.version, approvedIds: [...approved] });
    });
    sendJson(res, 200, { workflow: toPublicWorkflow(updated) });
    return true;
  }

  if (action === 'regenerate') {
    const updated = await workflowStore.update(workflow.id, (latest) => {
      assertIdle(latest);
      if (latest.outputs.length === 0) throw new HttpError(409, 'Run the workflow first.', { code: 'NOTHING_TO_REGENERATE' });
      const views = readViews(body.views);
      if (views.length) latest.settings.views = views;
      startNewVersion(latest, {
        plan: latest.settings.views.map((viewType) => ({ viewType })),
        prompt: sanitizeUntrustedText(body.prompt, 2400),
      });
    });
    sendJson(res, 200, { workflow: toPublicWorkflow(updated) });
    return true;
  }

  const enhance = /^images\/([^/]+)\/enhance$/.exec(action);
  if (enhance) {
    const imageId = decodeURIComponent(enhance[1]);
    const instruction = sanitizeUntrustedText(body.instruction, 600);
    if (!instruction) throw new HttpError(400, 'Say what should be improved.');
    const updated = await workflowStore.update(workflow.id, (latest) => {
      assertIdle(latest);
      const source = latest.outputs.find((o) => o.imageId === imageId);
      if (!source) throw new HttpError(404, 'Image not found.');
      startNewVersion(latest, {
        plan: [{
          viewType: source.viewType,
          parentImageId: imageId,
          instruction: `Improve this photo: ${instruction}\nKeep the product’s design, proportions, features, colours and branding exactly as they are.`,
        }],
        fromStage: 'generate_images',
        event: 'image_edited',
      });
    });
    sendJson(res, 200, { workflow: toPublicWorkflow(updated) });
    return true;
  }

  if (action === 'approve') {
    const imageIds = [...new Set(Array.isArray(body.imageIds) ? body.imageIds.map(String) : [])];
    if (imageIds.length === 0) throw new HttpError(400, 'Choose at least one image.');
    if (imageIds.length > 12) throw new HttpError(400, 'Choose up to 12 images at a time.');
    const result = await approveWorkflow({
      workflow,
      services,
      user,
      imageIds,
      productId: body.productId ? String(body.productId) : null,
      applyListing: body.applyListing === true,
    });
    sendJson(res, 200, result);
    return true;
  }

  throw new HttpError(404, 'Not found.');
}
