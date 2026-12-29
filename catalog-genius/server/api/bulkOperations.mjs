import { z } from 'zod';
import {
  BULK_MODES, makesImages, writesText, checkBulkRow, CREDITS_PER_IMAGE, CREDITS_PER_LISTING, DUPLICATE_ACTIONS, MAX_BULK_ROWS, MAX_IMAGE_PRODUCTS, MAX_IMAGES_PER_PRODUCT, STYLE_TEMPLATES,
} from '../../shared/bulkRows.mjs';
import { variantsToText } from '../../shared/variantText.mjs';
import { HttpError } from '../httpError.mjs';
import { checkMarketplaceGuidelines } from '../listingGenerator.mjs';
import { approveBatchImages, cancelBatch, createBatch, discardBatchImages, getBatch, resumeBatch, retryBatchItem, runBatchItem } from '../services/bulkBatches.mjs';
import { publishingBlock } from '../services/imageRights.mjs';
import { MAX_REFERENCE_URLS } from '../services/steelReferences.mjs';
import { aiLabelOf } from './productView.mjs';
import { scrapeProductFromUrl } from '../urlImporter.mjs';

/** Bulk jobs of the public API. The work itself is services/bulkBatches.mjs, the same as Bulk AI Studio. */
const nullable = z.string().nullable();
const STEPS = ['import', 'details', 'listing', 'images', 'draft', 'authenticity', 'guidelines', 'approval', 'publish'];
const RUN_LIMIT_MS = 280_000; // Vercel ends a run at 300 seconds.
const RUN_FOR_MS = 60_000; // A run starts no new product after this, so it ends well inside Vercel's limit.

const imageUrls = z.array(z.url({ protocol: /^https?$/, error: 'must be a full http(s) address' }).max(2000).regex(/^\S+$/)).max(4);
const referenceUrls = z.array(z.url({ protocol: /^https?$/, error: 'must be a full http(s) address' }).max(2000).regex(/^\S+$/)).max(MAX_REFERENCE_URLS);
// Prices and names are checked per product, so one bad row never refuses the others.
const rowFields = (variants) => ({
  name: z.string().max(200).describe('Product name.'),
  description: z.string().max(5000).optional(),
  brand: z.string().max(120).optional(),
  category: z.string().max(200).optional(),
  price: z.string().max(40).optional().describe('Price in rupees, such as "1999".'),
  stock: z.number().int().optional().describe('Units in stock. 0 means out of stock.'),
  sku: z.string().max(120).optional(),
  model: z.string().max(100).optional().describe('Model name or number.'),
  colour: z.string().max(200).optional(),
  size: z.string().max(200).optional(),
  material: z.string().max(200).optional(),
  specifications: z.string().max(2000).optional().describe('One "Name: value" per line.'),
  tags: z.array(z.string().min(1).max(60)).max(30).optional(),
  variants: variants.optional(),
  imageUrls: imageUrls.optional().describe('Public addresses of photos of this product.'),
  referenceUrls: referenceUrls.optional().describe('Product pages to look for reference photos on. Used when mode is images.'),
  sourceUrl: z.string().max(2000).optional().describe('The page the photos come from.'),
  instructions: z.string().max(900).optional().describe('Wishes for this product only.'),
  whenItExists: z.enum(DUPLICATE_ACTIONS).optional().describe('What to do when the SKU or product is already there. Default: skip.'),
});

export const bulkInput = ({ variants, rights }) => ({
  products: z.array(z.strictObject(rowFields(variants))).max(MAX_BULK_ROWS).default([]),
  importUrls: z.array(z.url({ protocol: /^https?$/, error: 'must be a full http(s) address' }).max(2000)).max(20).default([]).describe('Public product pages to read. Each one becomes a product after the ones in products.'),
  mode: z.enum(BULK_MODES).default('listings').describe('images: write listings and make images. photos: make images and keep the text as it is. listings: write listings. import: save your data as it is, without AI.'),
  instructions: z.string().max(900).optional().describe('Wishes for every product, such as the look of the images.'),
  style: z.enum(STYLE_TEMPLATES.map((t) => t.id)).default('white-background'),
  imagesPerProduct: z.number().int().min(1).max(MAX_IMAGES_PER_PRODUCT).default(1),
  findReferences: z.boolean().default(false).describe('Search the web for reference photos with a suitable licence.'),
  photoRights: rights.optional().describe('Your right to use all the photos in imageUrls and on the pages in referenceUrls.'),
});

export const retryInput = ({ variants }) => ({
  items: z
    .array(z.strictObject({ index: z.number().int().min(0), changes: z.strictObject(rowFields(variants)).partial().optional().describe('Corrected fields.') }))
    .min(1)
    .max(MAX_BULK_ROWS)
    .optional()
    .describe('Leave out to try every failed item again.'),
});

export const itemView = z.object({
  index: z.number().describe('Position in the products that you sent, from 0.'),
  name: z.string(),
  sku: nullable,
  status: z.enum(['waiting', 'running', 'needs_review', 'done', 'failed', 'skipped', 'cancelled']),
  step: nullable.describe('What is happening now.'),
  steps: z.array(z.object({ id: z.enum(STEPS), status: z.enum(['pending', 'running', 'done', 'skipped', 'failed']), detail: nullable })),
  reason: nullable.describe('Why it failed or was skipped.'),
  notes: z.array(z.string()),
  productId: nullable,
  usedAi: z.boolean().nullable(),
  imageModelCalls: z.number(),
  researchPages: z.number().describe('Pages opened to find reference photos.'),
  images: z.array(z.object({ id: z.string(), url: z.string(), altText: z.string(), check: nullable })),
  guidelines: z.object({ ready: z.boolean(), score: z.number(), failed: z.array(z.string()) }).nullable().describe('Marketplace check of the saved draft.'),
});

const toRow = ({ brand, specifications, tags, stock, imageUrls: urls, referenceUrls: pages, whenItExists, variants, ...rest }, toVariants) => ({
  ...rest,
  ...(brand !== undefined && { vendor: brand }),
  ...(specifications !== undefined && { specs: specifications }),
  ...(tags && { tags: tags.join(', ') }),
  ...(stock !== undefined && { stock: String(stock) }),
  ...(urls && { imageUrl: urls.join('\n') }),
  ...(pages && { referenceUrls: pages.join('\n') }),
  ...(whenItExists && { duplicateAction: whenItExists }),
  ...(variants && { variants: variantsToText(toVariants(variants)) }),
});

const perRow = (mode, images) => ((writesText(mode) ? CREDITS_PER_LISTING : 0) + (makesImages(mode) ? images * CREDITS_PER_IMAGE : 0));

export const bulkCredits = ({ products, importUrls, mode, imagesPerProduct }) =>
  (importUrls.length + products.filter((p) => !checkBulkRow(toRow({ ...p, variants: undefined })).problems.length).length) * perRow(mode, imagesPerProduct);

/** Refuses what can never run, and returns what the job has to remember. */
export async function startBulk({ input, toVariants, user, services }) {
  const count = input.products.length + input.importUrls.length;
  if (!count) throw new HttpError(400, 'Send at least one entry in products or importUrls.', { code: 'INVALID_INPUT' });
  if (count > MAX_BULK_ROWS) throw new HttpError(400, `A job can have up to ${MAX_BULK_ROWS} products.`, { code: 'TOO_MANY_ROWS' });
  if (makesImages(input.mode) && count > MAX_IMAGE_PRODUCTS) {
    throw new HttpError(400, `A job with images can have up to ${MAX_IMAGE_PRODUCTS} products.`, { code: 'TOO_MANY_IMAGE_PRODUCTS' });
  }
  const plan = {
    rows: input.products.map((p, i) => ({ ...toRow(p, toVariants), rowNumber: i + 1 })),
    settings: {
      mode: input.mode, styleTemplate: input.style, imagesPerProduct: input.imagesPerProduct, instruction: input.instructions || '',
      findReferences: input.findReferences, linkRights: input.photoRights,
    },
  };
  // Pages are read by the worker, because they can be slow. Without them the batch is made at once.
  if (input.importUrls.length) return { batchId: null, plan, pages: input.importUrls.map((url) => ({ url, row: null, error: null })), firstPage: plan.rows.length };
  return { batchId: (await createBatch({ ...plan, user, services })).id, pages: [], firstPage: count };
}

/** One product page as a row. Its photos keep their unconfirmed rights unless photoRights covers them. */
async function readPage(url, services) {
  try {
    const { product: p, sourceUrl } = await scrapeProductFromUrl(url, services.network);
    return {
      error: null,
      row: {
        name: p.name || '', description: p.description || '', vendor: p.vendor || '', category: p.category || '', price: String(p.askingPrice || ''),
        stock: Number.isInteger(p.stockQty) ? String(p.stockQty) : '', sku: p.sku || '', sourceUrl: sourceUrl || url,
        imageUrl: (p.images || []).map((img) => img.url).slice(0, 4).join('\n'),
      },
    };
  } catch (err) {
    return { row: null, error: `The page could not be read. ${err instanceof Error ? err.message : ''}`.trim() };
  }
}

/** Marks the products whose page could not be read, so the reason is the real one. */
const markUnread = (services, batchId, target) =>
  services.batchStore.update(batchId, (batch) => {
    target.pages.forEach((page, i) => {
      if (page.error) Object.assign(batch.items[target.firstPage + i], { status: 'failed', reason: page.error, field: 'sourceUrl', name: page.url });
    });
  });

/** Reads the pages that are left, then makes the batch. Every page is saved, so a new run goes on where this one stopped. */
async function importPages({ job, user, services, jobs, started }) {
  let { target } = job;
  for (const [i, page] of target.pages.entries()) {
    if (page.row || page.error) continue;
    const latest = await jobs.get(job.workspaceId, job.id);
    if (latest.cancelRequested) return { stop: { status: 'cancelled', creditsUsed: 0 } };
    if (Date.now() - started > RUN_FOR_MS) return { stop: { status: 'interrupted', progressed: true } };
    const read = await readPage(page.url, services);
    ({ target } = await jobs.saveTarget(job.workspaceId, job.id, (t) => {
      Object.assign(t.pages[i], read);
    }));
  }
  const rows = [...target.plan.rows, ...target.pages.map((p) => p.row || { sourceUrl: p.url })].map((row, i) => ({ ...row, rowNumber: i + 1 }));
  const batch = await createBatch({ rows, settings: target.plan.settings, user, services });
  await markUnread(services, batch.id, target);
  return jobs.saveTarget(job.workspaceId, job.id, (t) => Object.assign(t, { batchId: batch.id, plan: null }) && undefined);
}

/** Tells what the job is now from its batch, or null while products can still run. */
function outcomeOf(batch) {
  const { waiting, running, needs_review: review, done, skipped, failed } = batch.counts;
  if (batch.status === 'cancelled') return running ? null : { status: 'cancelled' };
  if (batch.status === 'paused') return { status: 'paused', error: { code: batch.pause.code, message: batch.pause.message } };
  if (waiting || running) return null;
  if (review) return { status: 'needs_review' };
  if (failed && !done && !skipped) return { status: 'failed', error: { code: 'ALL_ITEMS_FAILED', message: 'No product could be made. Each item says why.' } };
  return { status: 'succeeded' };
}

/** Runs products one after another until the time is up. Every product is saved as soon as it ends. */
export async function runBulkJob({ job, user, services, jobs }) {
  const started = Date.now();
  let { batchId } = job.target;
  if (!batchId) {
    const imported = await importPages({ job, user, services, jobs, started });
    if (imported.stop) return imported.stop;
    batchId = imported.target.batchId;
  }
  const context = { batchId, user, services };
  let progressed = false;
  for (;;) {
    const batch = await getBatch(context);
    const outcome = outcomeOf(batch);
    if (outcome) return { ...outcome, ...(outcome.status !== 'paused' && { creditsUsed: batch.credits }) };
    const next = batch.items.find((i) => i.status === 'waiting' && !(i.earlierRow !== null && ['waiting', 'running'].includes(batch.items[i.earlierRow].status)));
    if (!next) return { status: 'interrupted', progressed, delaySeconds: 15 }; // The rest is running elsewhere.
    if (Date.now() - started > RUN_FOR_MS) return { status: 'interrupted', progressed };
    try {
      const { item, ran, pause, retryAfterSec } = await runBatchItem({
        ...context, index: next.index,
        services: { ...services, runOptions: { ...services.runOptions, budgetMs: RUN_LIMIT_MS - (Date.now() - started) } },
      });
      progressed ||= ran;
      if (item.status === 'waiting' && !pause) return { status: 'interrupted', progressed, delaySeconds: retryAfterSec || 0 };
    } catch (err) {
      if (err.code === 'TOO_MANY_RUNS') return { status: 'interrupted', progressed: true, delaySeconds: 15 };
      if (!['BATCH_CANCELLED', 'BATCH_PAUSED', 'WAIT_FOR_EARLIER_ROW'].includes(err.code)) throw err;
    }
  }
}

const step = (id, status, detail = null) => ({ id, status, detail });

/** What really happened to one product, step by step. Nothing is marked done without a saved result. */
function stepsOf({ item, mode, page, product, guidelines, reviewed }) {
  const running = item.status === 'running';
  const saved = Boolean(product);
  const ai = !writesText(mode) ? [step('listing', 'skipped', 'You chose to keep the text as it is.')]
    : [saved ? step('listing', item.usedAi ? 'done' : 'skipped', item.usedAi ? null : 'The text was built from your details, or was not changed.') : step('listing', running ? 'running' : 'pending', running ? item.stage || null : null)];
  const images = !makesImages(mode) ? step('images', 'skipped', 'This job makes no images.')
    : saved ? step('images', 'done', `${item.imagesMade} made.`) : step('images', 'pending');
  const labels = [...new Set((product?.images || []).map(aiLabelOf))];
  const steps = [
    page ? step('import', page.error && !item.sku && item.status === 'failed' ? 'failed' : 'done') : step('import', 'skipped', 'You sent the details.'),
    step('details', 'done'),
    ...ai,
    images,
    saved ? step('draft', 'done') : step('draft', 'pending'),
    !saved ? step('authenticity', 'pending') : labels.length ? step('authenticity', 'done', labels.join(', ')) : step('authenticity', 'skipped', 'The product has no photos yet.'),
    guidelines ? step('guidelines', guidelines.ready ? 'done' : 'failed', guidelines.failed.join(' ') || null) : step('guidelines', 'pending'),
    !makesImages(mode) ? step('approval', product?.isPublished ? 'done' : 'pending', product?.isPublished ? null : 'Publishing needs a person’s approval.')
      : reviewed ? step('approval', 'done') : step('approval', 'pending', item.status === 'needs_review' ? 'A person must choose the images.' : null),
    product?.isPublished ? step('publish', 'done') : step('publish', 'pending'),
  ];
  if (['skipped', 'cancelled'].includes(item.status)) return steps.map((s) => (s.status === 'pending' ? step(s.id, 'skipped', item.reason || 'Cancelled.') : s));
  if (item.status !== 'failed') return steps;
  const at = page?.error && steps[0].status === 'failed' ? 0 : item.field ? 1 : steps.findIndex((s) => s.status === 'pending');
  return steps.map((s, i) => (i === at ? step(s.id, 'failed', item.reason) : i > at && s.status !== 'skipped' ? step(s.id, 'pending') : s));
}

/** A job whose pages are still being read has no batch yet. */
function viewImport(job) {
  const { plan, pages } = job.target;
  const items = [
    ...plan.rows.map((row) => ({ name: row.name, sku: row.sku || null, page: null })),
    ...pages.map((page) => ({ name: page.row?.name || page.url, sku: page.row?.sku || null, page })),
  ].map(({ page, ...item }, index) => ({
    index, ...item, status: 'waiting', step: page && !page.row && !page.error ? 'Waiting to read the page' : null, reason: page?.error || null, notes: [],
    productId: null, usedAi: null, imageModelCalls: 0, researchPages: 0, images: [], guidelines: null,
    steps: STEPS.map((id) => (id !== 'import' ? step(id, 'pending') : !page ? step(id, 'skipped', 'You sent the details.') : page.error ? step(id, 'failed', page.error) : step(id, page.row ? 'done' : 'pending'))),
  }));
  return { progress: { done: 0, total: items.length }, items };
}

/** The parts of the job view that come from the batch. */
export async function viewBatch({ job, user, services, imageUrl }) {
  if (!job.target.batchId) return viewImport(job);
  const batch = await getBatch({ batchId: job.target.batchId, user, services }).catch((err) => {
    if (err.statusCode === 404) return null; // Old finished batches are dropped. Their products stay.
    throw err;
  });
  if (!batch) return null;
  const products = new Map((await services.listProducts()).map((p) => [p.id, p]));
  const items = batch.items.map((item) => {
    const product = item.status === 'done' || item.status === 'needs_review' ? products.get(item.productId) : null;
    const checked = product && checkMarketplaceGuidelines(product);
    const blocked = product && publishingBlock(product);
    const guidelines = checked
      ? {
          ready: checked.enforcedPassed && !blocked,
          score: checked.score,
          failed: [...checked.rules.filter((r) => r.level === 'enforced' && !r.passed).map((r) => `${r.label}: ${r.detail}`), ...(blocked ? [blocked] : [])],
        }
      : null;
    const page = job.target.pages[item.index - job.target.firstPage] || null;
    return {
      index: item.index, name: item.name, sku: item.sku || null, status: item.status, step: item.stage || null, reason: item.reason || null,
      notes: item.notes || [], productId: item.productId || null, usedAi: item.usedAi ?? null, imageModelCalls: item.providerCalls.total, researchPages: item.research?.pages || 0,
      images: (item.images || []).map((i) => ({ id: i.imageId, url: imageUrl(i.imageId), altText: i.altText || '', check: i.validation?.status || null })),
      guidelines,
      steps: stepsOf({ item, mode: batch.mode, page, product, guidelines, reviewed: item.status === 'done' }),
    };
  });
  const ended = items.filter((i) => !['waiting', 'running'].includes(i.status)).length;
  const outcome = outcomeOf(batch);
  return {
    status: outcome?.status || (job.status === 'queued' && !ended ? 'queued' : 'running'),
    error: outcome?.error || job.error,
    progress: { done: ended, total: items.length },
    items,
  };
}

function assertBatch(job) {
  if (job.type !== 'bulk') throw new HttpError(400, 'This works only for a bulk job.', { code: 'WRONG_JOB_TYPE' });
  if (!job.target.batchId) throw new HttpError(409, 'The product pages are still being read.', { code: 'JOB_RUNNING' });
}

export async function retryItems({ job, items, toVariants, context }) {
  assertBatch(job);
  const { caller, services, jobs, takeMore } = context;
  const batchContext = { batchId: job.target.batchId, user: caller.user, services };
  const batch = await getBatch(batchContext);
  const wanted = items || batch.items.filter((i) => i.status === 'failed').map((i) => ({ index: i.index }));
  if (!wanted.length) throw new HttpError(409, 'No item of this job has failed.', { code: 'NOTHING_FAILED' });
  for (const { index } of wanted) {
    if (batch.items[index]?.status !== 'failed') throw new HttpError(409, `Item ${index} has not failed, so it cannot be tried again.`, { code: 'ITEM_NOT_FAILED' });
  }
  // A page that could not be read is read again, unless its details were sent instead.
  const again = wanted.filter(({ index, changes }) => job.target.pages[index - job.target.firstPage]?.error && !changes?.name);
  const reads = new Map(await Promise.all(again.map(async ({ index }) => [index, await readPage(job.target.pages[index - job.target.firstPage].url, services)])));
  const ready = wanted.filter(({ index }) => !reads.get(index)?.error);
  if (!ready.length) throw new HttpError(422, [...reads.values()][0].error, { code: 'IMPORT_FAILED' });
  const credits = await takeMore(ready.length * perRow(batch.mode, batch.imagesPerProduct));
  for (const { index, changes } of ready) {
    await retryBatchItem({ ...batchContext, index, changes: { ...reads.get(index)?.row, ...(changes && toRow(changes, toVariants)) } });
  }
  await jobs.saveTarget(caller.workspace.id, job.id, (target) => {
    for (const { index } of ready) {
      const page = target.pages[index - target.firstPage];
      if (page) page.error = null;
    }
  });
  return jobs.resume(caller.workspace.id, job.id, { credits });
}

export async function resumeBulk({ job, withoutAi, context }) {
  assertBatch(job);
  const { caller, services, jobs } = context;
  await resumeBatch({ batchId: job.target.batchId, withoutAi, user: caller.user, services });
  return jobs.resume(caller.workspace.id, job.id);
}

/** Stops the batch and returns the credits that it has used. */
export async function cancelBulk({ job, user, services }) {
  if (!job.target.batchId) return 0;
  await cancelBatch({ batchId: job.target.batchId, user, services }).catch((err) => {
    if (err.code !== 'BATCH_FINISHED') throw err;
  });
  return (await getBatch({ batchId: job.target.batchId, user, services })).credits;
}

/** Saves chosen images and drops the others that a person refused. Nothing is published. */
export async function reviewImages({ job, approve = [], discard = [], context }) {
  assertBatch(job);
  const { caller, services, jobs } = context;
  const batchContext = { batchId: job.target.batchId, user: caller.user, services };
  if (!approve.length && !discard.length) throw new HttpError(400, 'Say which items to approve or discard.', { code: 'INVALID_INPUT' });
  const problems = [];
  if (approve.length) {
    const { results } = await approveBatchImages({ ...batchContext, selections: approve });
    problems.push(...results.filter((r) => !r.ok).map((r) => `Item ${r.index}: ${r.error}`));
  }
  for (const index of discard) {
    await discardBatchImages({ ...batchContext, index }).catch((err) => {
      if (!Number.isInteger(err.statusCode)) throw err;
      problems.push(`Item ${index}: ${err.message}`);
    });
  }
  const batch = await getBatch(batchContext);
  if (outcomeOf(batch)?.status === 'succeeded' && job.status === 'needs_review') {
    await jobs.settle(caller.workspace.id, job.id, { creditsUsed: batch.credits, status: 'succeeded' });
  }
  return problems;
}

/** Publishes finished products of a job after a person approved it. One refusal does not stop the others. */
export async function publishItems({ job, items, context }) {
  assertBatch(job);
  const { caller, services } = context;
  const batch = await getBatch({ batchId: job.target.batchId, user: caller.user, services });
  const wanted = items || batch.items.filter((i) => i.status === 'done').map((i) => i.index);
  if (!wanted.length) throw new HttpError(409, 'No product of this job is finished.', { code: 'NOTHING_TO_PUBLISH' });
  const results = [];
  for (const index of wanted) {
    const item = batch.items[index];
    let error = null;
    if (item?.status !== 'done') error = item?.status === 'needs_review' ? 'Its images still wait for a person’s choice.' : 'This item is not finished.';
    else if (!(await services.getProduct(item.productId))) error = 'The product no longer exists.';
    else {
      try {
        await services.updateProduct(item.productId, { isPublished: true, draftStatus: 'published' });
      } catch (err) {
        if (!Number.isInteger(err?.statusCode)) throw err;
        error = err.message;
      }
    }
    results.push({ index, productId: item?.productId || null, published: !error, error });
  }
  return results;
}
