import crypto from 'node:crypto';
import {
  BULK_MODES, checkBulkRow, CREDITS_PER_IMAGE, CREDITS_PER_LISTING, findRepeats, MAX_BULK_ROWS, MAX_IMAGE_PRODUCTS, MAX_IMAGES_PER_PRODUCT,
  makesImages, MAX_PHOTOS_PER_ROW, MAX_RUNNING, readDuplicateAction, rowLabel, splitImageLinks, splitList, STYLE_TEMPLATES, writesText,
} from '../../shared/bulkRows.mjs';
import { formatPaise } from '../../shared/price.mjs';
import { optionValues, variantsFromText } from '../../shared/variantText.mjs';
import { approveWorkflow, createWorkflowRecord, runWorkflow, STOPS_GENERATION } from '../agents/workflowOrchestrator.mjs';
import { HttpError } from '../httpError.mjs';
import { appendActivityHistory } from '../platformEngine.mjs';
import { getActiveImageModel, getImageModelCapabilities, isImageModelConfigured } from '../studioGemini.mjs';
import { sanitizeUntrustedText } from '../studioSecurity.mjs';
import { chargeCredits, readRow } from './bulkCreate.mjs';
import { checkWebPhoto, confirmRights, readRightsConfirmation } from './imageRights.mjs';
import { DEFAULT_INTENDED_USE } from './licensing.mjs';
import { downloadReference } from './references.mjs';
import { MAX_REFERENCE_URLS, readReferenceUrls } from './steelReferences.mjs';
import { addStudioReferences, storeReference } from './studioReferences.mjs';

/**
 * Bulk AI Studio batches. Each product runs in a request of its own and its progress is saved, so a
 * batch can go on after a refresh or a time-out. Images come from the Automatic workflow. Every store
 * and service arrives through `services`, and running an item twice never repeats finished work.
 */
const LEASE_MS = 300_000; // As long as Vercel lets one request run.
// Nothing in this batch can succeed until someone acts, so the batch waits instead of failing every product.
const PAUSES = new Set([...STOPS_GENERATION, 'RATE_LIMITED']);
const LIVE_NOTE = 'This product is live, so its text and photos were not changed.';
const NO_AI_NOTE = 'Built from your details, without AI.';

/** At most three, because one person may have three image workflows running. */
export const getMaxRunning = () => {
  const value = Number(process.env.BULK_CONCURRENCY);
  return Number.isInteger(value) && value >= 1 ? Math.min(value, 3) : MAX_RUNNING;
};

const now = () => new Date().toISOString();
const isRunning = (item) => item.status === 'running' && Date.parse(item.lease?.expiresAt) > Date.now();
const isLeftOver = (item) => item.status === 'running' && !isRunning(item);
const usesImages = (batch) => makesImages(batch.mode);
const styleOf = (batch) => STYLE_TEMPLATES.find((t) => t.id === batch.styleTemplate) || STYLE_TEMPLATES[0];
const conflict = (message, code) => new HttpError(409, message, { code });

/** Works out where a row starts: ready, skipped as a repeat, or failed with what to correct. */
function settleRow(item, repeat, rows) {
  const { row } = item;
  Object.assign(item, { name: row.name || rowLabel(row, item.index), sku: row.sku, reason: null, field: null, status: 'waiting' });
  const { problems } = checkBulkRow(row);
  if (problems.length) {
    Object.assign(item, { status: 'failed', reason: problems.map((p) => p.message).join(' '), field: problems[0].field });
  } else if (repeat && row.duplicateAction === 'skip') {
    item.status = 'skipped';
    item.reason = repeat.productIds.length
      ? knownBy(row, repeat)
      : `${row.sku ? `SKU ${row.sku}` : 'This product'} is already in ${rowLabel(rows[repeat.earlierRow], repeat.earlierRow).toLowerCase()} of this file.`;
  }
}
const knownBy = (row, repeat) =>
  repeat.productIds.includes(row.productId) || !row.sku ? 'This product is already in your catalog.' : `SKU ${row.sku} is already in your catalog.`;

function refreshStatus(batch) {
  if (batch.status === 'cancelled') return;
  const left = batch.items.some((i) => i.status === 'waiting' || i.status === 'running');
  if (!left) Object.assign(batch, { status: 'done', pause: null });
  else if (batch.status === 'done') batch.status = 'running';
}

function readPhotoList(raw) {
  const photos = (Array.isArray(raw) ? raw : []).map((p) => ({
    key: String(p?.key || '').slice(0, 60),
    name: String(p?.name || 'photo').slice(0, 160),
    referenceId: null,
  }));
  if (photos.some((p) => !p.key) || new Set(photos.map((p) => p.key)).size !== photos.length) {
    throw new HttpError(400, 'Every photo needs its own key.', { code: 'PHOTO_KEY_REQUIRED' });
  }
  if (photos.length > MAX_PHOTOS_PER_ROW) {
    throw new HttpError(400, `A product can have up to ${MAX_PHOTOS_PER_ROW} photos in a batch. Add the others to the product afterwards.`, {
      code: 'TOO_MANY_PHOTOS',
    });
  }
  return photos;
}

/**
 * Saves the rows and what should happen to them. Nothing runs yet.
 * Each row may have `photos: [{key, name}]`, which are then sent one by one with `addBatchPhoto`.
 */
export async function createBatch({ rows: rawRows, settings = {}, user, services }) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) throw new HttpError(400, 'Add at least one product row.');
  if (rawRows.length > MAX_BULK_ROWS) {
    throw new HttpError(400, `A batch can have up to ${MAX_BULK_ROWS} rows. This one has ${rawRows.length}. Split it into smaller batches.`, {
      code: 'TOO_MANY_ROWS',
    });
  }
  const mode = settings.mode ?? 'listings';
  if (!BULK_MODES.includes(mode)) throw new HttpError(400, `Choose one of these modes: ${BULK_MODES.join(', ')}.`, { code: 'INVALID_MODE' });
  const imagesPerProduct = settings.imagesPerProduct ?? 1;
  if (!Number.isInteger(imagesPerProduct) || imagesPerProduct < 1 || imagesPerProduct > MAX_IMAGES_PER_PRODUCT) {
    throw new HttpError(400, `Choose 1 to ${MAX_IMAGES_PER_PRODUCT} images per product.`, { code: 'INVALID_IMAGE_COUNT' });
  }
  const styleTemplate = settings.styleTemplate ?? STYLE_TEMPLATES[0].id;
  if (!STYLE_TEMPLATES.some((t) => t.id === styleTemplate)) throw new HttpError(400, 'That style template does not exist.', { code: 'INVALID_STYLE' });
  const linkRights = settings.linkRights ? readRightsConfirmation(settings.linkRights, user) : null;

  const rows = rawRows.map(readRow);
  if (rows.some((row) => /^data:/i.test(row.imageUrl))) {
    throw new HttpError(400, 'Send photos one at a time after the batch is made, not inside the rows.', { code: 'PHOTO_IN_ROW' });
  }
  const repeats = findRepeats(rows, await services.listProducts());
  const batch = {
    id: `batch_${crypto.randomBytes(6).toString('hex')}`,
    ownerUserId: user.id,
    mode,
    styleTemplate,
    imagesPerProduct,
    instruction: sanitizeUntrustedText(settings.instruction, 900),
    findReferences: settings.findReferences === true,
    linkRights,
    status: 'running',
    pause: null,
    allowWithoutAi: false,
    items: rows.map((row, index) => {
      const item = {
        index, rowNumber: row.rowNumber, sheet: row.sheet || undefined, row, photos: readPhotoList(rawRows[index]?.photos), attempt: 1,
        earlierRow: repeats[index]?.earlierRow ?? null, productId: null, workflowId: null, notes: [], charged: { listing: false, images: 0 },
        imagesPlanned: makesImages(mode) ? imagesPerProduct : 0, imagesMade: 0, providerCalls: [],
      };
      settleRow(item, repeats[index], rows);
      return item;
    }),
    createdAt: now(),
    updatedAt: now(),
  };
  refreshStatus(batch);
  const saved = await services.batchStore.create(user.id, (others, platform) => {
    if (usesImages(batch)) {
      const count = (b) => b.items.filter((i) => ['waiting', 'running', 'needs_review'].includes(i.status)).length;
      const open = others.filter(usesImages).reduce((sum, b) => sum + count(b), 0);
      if (open + count(batch) > MAX_IMAGE_PRODUCTS) {
        throw new HttpError(
          409,
          open
            ? `Up to ${MAX_IMAGE_PRODUCTS} products with images can be open at once, and ${open} from earlier batches are not finished. Approve or discard their images first, or use a smaller batch.`
            : `A batch with images can have up to ${MAX_IMAGE_PRODUCTS} products. This one has ${count(batch)}. Split it, or choose "Listings only".`,
          { code: 'TOO_MANY_IMAGE_PRODUCTS' }
        );
      }
    }
    appendActivityHistory(platform, { action: 'bulk_batch', summary: `Bulk AI Studio started a batch of ${rows.length} rows` });
    return batch;
  });
  return publicBatch(saved, services);
}

async function ownBatch(batchId, user, services) {
  const batch = await services.batchStore.get(batchId);
  if (!batch || String(batch.ownerUserId) !== String(user.id)) throw new HttpError(404, 'Batch not found.');
  return batch;
}
function itemOf(batch, index) {
  const item = batch.items[index];
  if (!item) throw new HttpError(404, 'That row is not in this batch.');
  return item;
}

/** Shows a batch as it is now. A run that was cut off counts as waiting, because it can go on. */
function publicItem(item) {
  const { lease: _lease, row, photos, charged, providerCalls, ...rest } = item;
  return {
    ...rest,
    status: isLeftOver(item) ? 'waiting' : item.status,
    photos: photos.map(({ key, name, referenceId }) => ({ key, name, uploaded: Boolean(referenceId) })),
    credits: (charged.listing ? CREDITS_PER_LISTING : 0) + charged.images * CREDITS_PER_IMAGE,
    providerCalls: { total: providerCalls.length, failed: providerCalls.filter((c) => c.ok === false).length, last: providerCalls.at(-1) || null },
    ...(item.status === 'failed' && { row }),
  };
}

async function publicBatch(batch, services, { withImages = true } = {}) {
  const { ownerUserId: _owner, linkRights: _rights, ...rest } = batch;
  const items = await Promise.all(
    batch.items.map(async (item) => {
      const shown = publicItem(item);
      if (!withImages || !['needs_review', 'running'].includes(item.status) || !item.workflowId) return shown;
      const workflow = await services.workflowStore.get(item.workflowId);
      if (!workflow) return { ...shown, reason: 'The images of this product are no longer stored.' };
      return {
        ...shown,
        stage: workflow.stages.find((s) => s.status === 'running')?.label || null,
        warnings: workflow.warnings,
        images: item.status === 'needs_review' ? imagesOf(workflow) : [],
      };
    })
  );
  const count = (status) => items.filter((i) => i.status === status).length;
  return {
    ...rest,
    items,
    counts: Object.fromEntries(['waiting', 'running', 'needs_review', 'done', 'failed', 'skipped', 'cancelled'].map((s) => [s, count(s)])),
    credits: items.reduce((sum, i) => sum + i.credits, 0),
    imageModelCalls: items.reduce((sum, i) => sum + i.providerCalls.total, 0),
    imageModel: usesImages(batch) ? getActiveImageModel() : null,
    researchPages: items.reduce((sum, i) => sum + (i.research?.pages || 0), 0),
  };
}

/** The final version of each image. Replaced originals stay in the workflow. */
function imagesOf(workflow) {
  const outputs = workflow.outputs.filter((o) => o.version === workflow.version && !o.supersededBy);
  return outputs
    .filter((o) => !outputs.some((child) => child.kind === 'enhanced' && child.parentImageId === o.imageId))
    .map(({ imageId, url, title, altText, viewType, model, changes, validation }) => ({
      imageId, url, title, altText, viewType, model, changes,
      validation: validation && { status: validation.status, explanation: validation.explanation, problems: validation.problems },
    }));
}

export const getBatch = async ({ batchId, user, services }) => publicBatch(await ownBatch(batchId, user, services), services);

export async function listBatches({ user, services }) {
  const batches = await services.batchStore.listByOwner(user.id);
  return Promise.all(batches.map((b) => publicBatch(b, services, { withImages: false })));
}

/** The photos of a row live in the studio session that its workflow later uses. */
async function sessionFor(batch, item, user, services) {
  const id = `studio-wf-${batch.id.replace('batch_', 'b')}-${item.index}`;
  const existing = await services.studioStore.getSession(id);
  if (existing) return existing;
  const at = now();
  return services.studioStore.createSession({
    id, productId: null, adminUserId: user.id, productInfo: productInfoOf(item.row), modelUsed: getActiveImageModel(), status: 'idle', createdAt: at, updatedAt: at,
  });
}

/** Saves one photo of a row. Sending the same photo again changes nothing. */
export async function addBatchPhoto({ batchId, index, key, photo, user, services }) {
  const batch = await ownBatch(batchId, user, services);
  const item = itemOf(batch, index);
  const slot = item.photos.find((p) => p.key === key);
  if (!slot) throw new HttpError(404, 'This row does not expect that photo.', { code: 'PHOTO_NOT_EXPECTED' });
  if (slot.referenceId) return publicItem(item);
  if (!['waiting', 'failed'].includes(item.status)) throw conflict('Photos can only be added before the product runs.', 'ITEM_NOT_WAITING');
  const [saved] = await addStudioReferences({
    store: services.studioStore,
    mediaStorage: services.mediaStorage,
    session: await sessionFor(batch, item, user, services),
    items: [photo],
    user,
    network: services.network,
  });
  const updated = await services.batchStore.update(batchId, (latest) => {
    latest.items[index].photos.find((p) => p.key === key).referenceId = saved.id;
  });
  return publicItem(updated.items[index]);
}

/** The saved record as it is now. A request's own copy can be older than the last run. */
const latestWorkflow = (services, id) =>
  services.workflowStore.update(id, () => {}).catch((err) => {
    if (err.statusCode === 404) return null;
    throw err;
  });

const isPlaceholder = (value) => !value || /^unspecified$/i.test(value);

/** What the seller stated about the product, as attributes of the saved record. */
function attributesOf(row) {
  // Options that the variants hold already are not repeated.
  const { variants } = variantsFromText(row.variants);
  const pairs = [
    ['Colour', optionValues(variants, /^colou?rs?$/i).length ? '' : row.colour],
    ['Size', optionValues(variants, /^sizes?$/i).length ? '' : row.size],
    ['Material', row.material],
    ['Model', row.model],
  ];
  for (const line of `${row.options}\n${row.specs}`.split(/\n| · /)) {
    const match = /^\s*([^:]{1,50}):\s*(.+)$/.exec(line);
    if (match) pairs.push([match[1].trim(), match[2].trim()]);
    else if (line.trim()) pairs.push(['Details', line.trim()]);
  }
  return pairs
    .filter(([, value]) => value)
    .map(([key, value], i) => ({ id: `attr-file-${i + 1}`, key, value: value.slice(0, 500), source: 'user' }));
}

function productInfoOf(row) {
  const colours = splitList(row.colour, 'size');
  const freeVariants = variantsFromText(row.variants).isList ? '' : row.variants;
  return {
    name: sanitizeUntrustedText(row.name, 140),
    category: sanitizeUntrustedText(row.category, 120),
    brand: sanitizeUntrustedText(row.vendor, 100),
    description: sanitizeUntrustedText(row.description, 1500),
    model: sanitizeUntrustedText(row.model, 100),
    // One photo can only show one colour. The listing hears about all of them below.
    colour: sanitizeUntrustedText(colours[0], 80),
    variant: '',
    material: sanitizeUntrustedText(row.material, 120),
    dimensions: '',
    specifications: sanitizeUntrustedText(
      [colours.length > 1 && `Colours: ${colours.join(', ')}.`, row.size && `Sizes: ${row.size}.`, row.options, row.specs, freeVariants].filter(Boolean).join(' '),
      800
    ),
  };
}

const LISTING_KEYS = [
  'generatedTitle', 'shortDescription', 'generatedDescription', 'highlights', 'generatedCategory', 'productType', 'generatedTags', 'seoTitle',
  'seoDescription', 'listingConfidenceNotes', 'translations', 'model',
];

/** The product fields a row gives, with AI text underneath. What the seller wrote is never replaced. */
function fieldsFrom(row, check, listing, mode, target) {
  const own = !writesText(mode);
  const { variants } = variantsFromText(row.variants);
  const given = attributesOf(row);
  const attributes = [...given, ...(target?.attributes || []).filter((a) => !given.some((g) => g.key.toLowerCase() === a.key.toLowerCase()))];
  const has = new Set(attributes.map((a) => a.key.toLowerCase()));
  const fields = {
    ...(listing && Object.fromEntries(LISTING_KEYS.filter((k) => listing[k] !== undefined).map((k) => [k, listing[k]]))),
    ...(listing && {
      attributes: [...attributes, ...(listing.attributes || []).filter((a) => !has.has(a.key.toLowerCase()) && !isPlaceholder(a.value))],
      listingConfidenceNotes: (listing.listingConfidenceNotes || []).filter(
        (n) => !(row.sku && /^SKU /.test(n)) && !(check.pricePaise && /^Price missing/.test(n))
      ),
    }),
    ...(!listing && attributes.length && { attributes }),
    ...(own && row.title && { generatedTitle: row.title }),
    ...(own && row.description && { generatedDescription: row.description }),
    ...(row.category && { generatedCategory: row.category }),
    ...(row.vendor && { vendor: row.vendor }),
    ...(row.tags && { generatedTags: splitList(row.tags) }),
    ...(row.seoTitle && { seoTitle: row.seoTitle }),
    ...(row.seoDescription && { seoDescription: row.seoDescription }),
    ...(variants.length && { variants }),
    ...(check.pricePaise > 0 && { askingPrice: formatPaise(check.pricePaise) }),
    ...(check.compareAtPaise > 0 && { compareAtPriceCents: check.compareAtPaise }),
  };
  // The listing writer fills gaps with stock phrases. A gap is more honest than a made-up category or description.
  if (!row.category && (listing?.model === 'grounded-offline-builder' || fields.generatedCategory === 'Featured Catalog > General')) {
    delete fields.generatedCategory;
    if (fields.productType === 'General') delete fields.productType;
  }
  for (const key of ['shortDescription', 'generatedDescription', 'seoDescription']) {
    if (/curated for commerce storefront presentation/.test(fields[key] || '')) delete fields[key];
  }
  return fields;
}

const ownMediaId = (link) => {
  const match = /^(?:https?:\/\/[^/]+)?\/api\/studio\/media\/([^/?#]+)/i.exec(link);
  return match ? decodeURIComponent(match[1]) : null;
};
const isOwnProductPhoto = (link) => /^(?:https?:\/\/[^/]+)?\/api\/media\/product\//i.test(link);

/**
 * Checks the image links of a row. Restricted ones are left out with the reason. The others go on the draft
 * with their rights record, and only those with known rights are shown to the image model.
 */
async function collectLinks({ batch, item, session, target, services }) {
  const photos = [];
  const usable = [];
  const notes = [];
  for (const link of splitImageLinks(item.row.imageUrl)) {
    const mediaId = ownMediaId(link);
    if (mediaId || isOwnProductPhoto(link)) {
      // A link into this app comes from our own export. The product or the row usually has the photo itself.
      const media = mediaId && (await services.studioStore.findMediaRecordById(mediaId));
      if (media && !target && !item.photos.length) photos.push({ url: media.publicUrl });
      else if (!target && !item.photos.length) notes.push(`This photo link does not work here, so it was left out: ${link}`);
      continue;
    }
    if (!/^https?:/i.test(link)) continue;
    try {
      const check = await checkWebPhoto({ imageUrl: link, sourceUrl: item.row.sourceUrl, title: item.row.name, brand: item.row.vendor }, services.network);
      if (check.status === 'RESTRICTED') {
        notes.push(`Photo not added. ${check.explanation}`);
        continue;
      }
      photos.push({ url: link, sourceUrl: item.row.sourceUrl || undefined });
      const rights = batch.linkRights ? confirmRights(check.rights, batch.linkRights) : check.rights;
      if (rights.basis !== 'UNCONFIRMED') usable.push({ link, rights });
      else if (usesImages(batch)) notes.push('A photo link has no licence that we could find, so the AI did not use it.');
    } catch (err) {
      notes.push(`The photo link ${link} could not be checked: ${err.message}`);
    }
  }
  if (session && usesImages(batch) && !item.workflowId) {
    const room = Math.max(0, getImageModelCapabilities().maxReferenceImages - item.photos.length);
    for (const { link, rights } of usable.slice(0, room)) {
      try {
        const file = await downloadReference({ imageUrl: link }, services.network || {});
        await storeReference({
          store: services.studioStore, mediaStorage: services.mediaStorage, session, rights,
          photo: { buffer: file.buffer, mimeType: file.mimeType, fileName: 'linked-photo.jpg' },
        });
      } catch (err) {
        notes.push(`A photo link could not be downloaded, so the AI did not use it: ${err.message}`);
      }
    }
  }
  return { photos, notes: [...new Set(notes)] };
}

/** An existing product is shown to the image model with its own photos, as long as their rights are known. */
async function useProductPhotos({ target, session, user, services }) {
  const store = services.studioStore;
  if ((await store.listReferences(session.id)).length) return [];
  const photos = (target.images || []).filter((img) => img.originType !== 'ai-generated').sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
  let unknown = 0;
  for (const img of photos.slice(0, MAX_PHOTOS_PER_ROW)) {
    try {
      await addStudioReferences({
        store, mediaStorage: services.mediaStorage, session, user, network: services.network,
        items: [{ fromProduct: { productId: target.id, imageId: img.id }, fileName: img.name }],
      });
    } catch (err) {
      if (!(err instanceof HttpError) && !err.statusCode) throw err;
      unknown += 1;
    }
  }
  return unknown ? [`${unknown} of this product’s photos could not be shown to the AI, because their rights are not confirmed or the file cannot be read.`] : [];
}

/** Saves the draft, or updates the product the row belongs to. Blank cells never erase anything. */
async function saveRow({ batch, item, listing, target, links, uploads, services }) {
  const { row } = item;
  const check = checkBulkRow(row);
  const fields = fieldsFrom(row, check, listing, batch.mode, target);
  const notes = [];
  const gallery = (id, existing) => {
    const known = new Set(existing.flatMap((img) => [img.url, img.originalUrl]));
    const added = [
      ...uploads.map((ref) => ({ url: ref.publicUrl, name: ref.originalFilename })),
      ...links.map((link) => ({ ...link, name: `${row.name} photo`, ...(batch.linkRights && /^https?:/i.test(link.url) && { rightsConfirmation: { ...batch.linkRights, confirmed: true } }) })),
    ].filter((photo) => !known.has(photo.url));
    return [
      ...existing,
      ...added.map((photo, i) => ({
        id: `${id}-photo-${i + 1}`, angleLabel: 'Product photo', source: 'upload', disclosureStatus: 'ORIGIN_UNVERIFIED', sellerDeclaration: 'unsure',
        ...photo, isPrimary: existing.length === 0 && i === 0,
      })),
    ];
  };

  if (target) {
    const patch = { ...fields };
    if (!check.stockBlank) patch.stockQty = check.stockQty;
    if (target.isPublished) {
      const { askingPrice, compareAtPriceCents, stockQty, vendor, generatedCategory } = patch;
      const live = { askingPrice, compareAtPriceCents, stockQty, vendor: row.vendor ? vendor : undefined, generatedCategory: row.category ? generatedCategory : undefined };
      notes.push(LIVE_NOTE);
      const saved = await services.updateProduct(target.id, Object.fromEntries(Object.entries(live).filter(([, v]) => v !== undefined)));
      return { saved, notes, action: 'updated' };
    }
    Object.assign(patch, { productNameInput: row.name, ...(row.description && { sellerNotes: row.description }), sku: target.sku || row.sku });
    if (uploads.length || links.length) patch.images = gallery(`${item.draftId}-${item.attempt}`, target.images || []);
    return { saved: await services.updateProduct(target.id, patch), notes, action: 'updated' };
  }

  if (check.stockBlank) notes.push('No stock count was given, so stock is empty. Add one before you sell this product.');
  const existing = await services.studioStore.getProduct(item.draftId);
  // The ID comes from the row, so a run that was cut off after saving never makes a second product.
  if (existing) return { saved: existing, notes, action: 'created' };
  const saved = await services.createProduct({
    id: item.draftId,
    productNameInput: row.name,
    sellerNotes: row.description,
    askingPrice: '',
    stockQty: check.stockBlank ? null : check.stockQty,
    sku: row.sku,
    vendor: '',
    marketplace: 'shopify',
    tone: 'luxury',
    styleTemplate: batch.styleTemplate,
    suggestedPriceRange: 'Not estimated',
    isPublished: false,
    draftStatus: 'draft',
    approvalStatus: usesImages(batch) ? 'needs_review' : 'generated',
    generatedTitle: row.title || row.name,
    generatedDescription: row.description,
    generatedCategory: '',
    ...fields,
    images: gallery(item.draftId, []),
  });
  return { saved, notes, action: 'created' };
}

/** An ID from our own export is kept when this catalog does not have it yet, so later imports still match. */
const productIdFor = (batch, item, products) => {
  const wanted = item.row.productId;
  const free = wanted && /^[\w.-]{1,80}$/.test(wanted) && !products.some((p) => p.id === wanted);
  return free ? wanted : `bulk-${batch.id.replace('batch_', '')}-${item.index + 1}`;
};

class Paused extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function assertMayRun(batch) {
  if (batch.status === 'cancelled') throw conflict('This batch was cancelled.', 'BATCH_CANCELLED');
  if (batch.status === 'paused') throw conflict(batch.pause?.message || 'This batch is paused.', 'BATCH_PAUSED');
}

/**
 * Runs one product, or goes on with it after a cut. Safe to call twice: a product that is finished or
 * already running is returned as it is, with `ran: false`.
 */
export async function runBatchItem({ batchId, index, user, services, onUpdate = () => {} }) {
  const before = await ownBatch(batchId, user, services);
  const current = itemOf(before, index);
  if (isRunning(current) || !['waiting', 'running'].includes(current.status)) return { item: publicItem(current), ran: false };
  assertMayRun(before);
  const others = (await services.batchStore.listByOwner(user.id)).flatMap((b) => b.items.filter((i) => isRunning(i) && !(b.id === batchId && i.index === index)));
  if (others.length >= getMaxRunning()) {
    throw new HttpError(429, `${getMaxRunning()} products are already running. Wait for one to finish.`, { code: 'TOO_MANY_RUNS', headers: { 'Retry-After': '10' } });
  }
  const earlier = current.earlierRow === null ? null : before.items[current.earlierRow];
  if (earlier && (earlier.status === 'waiting' || earlier.status === 'running')) {
    throw conflict(`${rowLabel(earlier.row, earlier.index)} has the same product and must finish first.`, 'WAIT_FOR_EARLIER_ROW');
  }

  const runId = crypto.randomUUID();
  let ran = true;
  let full = false;
  const claimed = await services.batchStore.update(batchId, (batch, platform) => {
    const item = batch.items[index];
    if (isRunning(item) || !['waiting', 'running'].includes(item.status)) {
      ran = false;
      return;
    }
    assertMayRun(batch);
    if (batch.items.filter(isRunning).length >= getMaxRunning()) {
      full = true;
      ran = false;
      return;
    }
    const missing = item.photos.filter((p) => !p.referenceId);
    if (missing.length) {
      Object.assign(item, {
        status: 'failed', field: 'photos',
        reason: `${missing.length === 1 ? 'A photo was' : 'Some photos were'} not uploaded: ${missing.map((p) => p.name).join(', ')}. Add ${missing.length === 1 ? 'it' : 'them'} again, or go on without.`,
      });
      refreshStatus(batch);
      ran = false;
      return;
    }
    const needed =
      (item.charged.listing || !writesText(batch.mode) ? 0 : CREDITS_PER_LISTING) + Math.max(0, item.imagesPlanned - item.charged.images) * CREDITS_PER_IMAGE;
    const aiReady = batch.mode === 'import' || (!services.aiOff && (batch.allowWithoutAi || (usesImages(batch) ? isImageModelConfigured() : Boolean(process.env.GEMINI_API_KEY))));
    if (!aiReady) {
      if (services.aiOff) pause(batch, 'INTEGRATION_OFF', 'Gemini is switched off under MCP & Connectors. Switch it on, then continue.');
      else pause(batch, 'GEMINI_NOT_CONFIGURED', 'The AI key is not set on the server, so nothing was generated. Add GEMINI_API_KEY, then continue.');
      ran = false;
    } else if (platform.billing.remainingCredits < needed) {
      pause(batch, 'INSUFFICIENT_CREDITS', `The next product needs ${needed} credits, but only ${platform.billing.remainingCredits} are left.`);
      ran = false;
    } else {
      item.status = 'running';
      item.lease = { runId, expiresAt: new Date(Date.now() + LEASE_MS).toISOString() };
    }
  });
  if (!ran) return { item: publicItem(claimed.items[index]), ran, pause: claimed.pause, ...(full && { retryAfterSec: 10 }) };

  const batch = claimed;
  const item = batch.items[index];
  const emit = (extra = {}) => onUpdate({ ...publicItem(item), ...extra });
  emit();
  let result;
  try {
    result = await processItem({ batch, item, earlier, user, services, emit });
  } catch (err) {
    if (err instanceof Paused) result = { status: 'waiting', pause: { code: err.code, message: err.message } };
    else if (err.code === 'TOO_MANY_RUNS' || err.code === 'WORKFLOW_RUNNING') result = { status: 'waiting', retryLater: err };
    else {
      if (!(err instanceof HttpError)) console.error('bulk.item', batchId, index, err);
      result = { status: 'failed', reason: err instanceof HttpError ? err.message : 'This product could not be saved because of a server error. Try again.' };
    }
  }

  const { pause: stop, retryLater, charge = {}, ...fields } = result;
  const saved = await services.batchStore.update(batchId, (latest, platform) => {
    const target = latest.items[index];
    // Another run took over after this one lost its lease. That run saves the result and the charge.
    if (target.lease?.runId !== runId) return;
    Object.assign(target, { reason: null, field: null, stage: null }, item.progress, fields, { lease: null });
    if (target.status === 'waiting' && latest.status === 'cancelled') target.status = 'cancelled';
    const listing = charge.listing && !target.charged.listing;
    const images = Math.max(0, (charge.images || 0) - target.charged.images);
    chargeCredits(platform, (listing ? CREDITS_PER_LISTING : 0) + images * CREDITS_PER_IMAGE, `Bulk AI Studio: ${target.name}`);
    target.charged = { listing: target.charged.listing || Boolean(listing), images: target.charged.images + images };
    if (stop && latest.status !== 'cancelled') pause(latest, stop.code, stop.message);
    refreshStatus(latest);
  });
  return { item: publicItem(saved.items[index]), ran: true, pause: saved.pause, ...(retryLater && { retryAfterSec: 30 }) };
}

function pause(batch, code, message) {
  if (batch.status !== 'cancelled') Object.assign(batch, { status: 'paused', pause: { code, message, at: now() } });
}

async function processItem({ batch, item, earlier, user, services, emit }) {
  const { row } = item;
  const products = await services.listProducts();
  // Looked up again: a product may have been added since the batch was made.
  const [found] = findRepeats([row], products);
  const known = found?.productIds || (earlier?.productId ? [earlier.productId] : []);
  // The product this very row saved before it was cut off is not a repeat.
  const ids = known.filter((id) => id !== item.draftId);
  if (!item.draftId) {
    item.draftId = productIdFor(batch, item, products);
    await services.batchStore.update(batch.id, (latest) => {
      latest.items[item.index].draftId = item.draftId;
    });
  }
  let target = null;
  if (ids.length && row.duplicateAction === 'skip') return { status: 'skipped', reason: knownBy(row, { productIds: ids }) };
  if (ids.length && row.duplicateAction === 'update') {
    if (ids.length > 1) {
      return { status: 'failed', field: 'sku', reason: `${ids.length} products use SKU ${row.sku}, so it is not clear which one to update. Give them different SKUs first.` };
    }
    target = products.find((p) => p.id === ids[0]) || null;
  }

  const session = item.photos.length || usesImages(batch) ? await sessionFor(batch, item, user, services) : null;
  const { photos: links, notes } = await collectLinks({ batch, item, session, target, services });
  notes.push(...linkNotes(batch, row, services));
  const uploads = session ? (await services.studioStore.listReferences(session.id)).filter((r) => item.photos.some((p) => p.referenceId === r.id)) : [];

  let listing = null;
  let workflow = null;
  if (usesImages(batch)) {
    if (target && !item.workflowId && !item.photos.length) notes.push(...(await useProductPhotos({ target, session, user, services })));
    workflow = await runImages({ batch, item, session, user, services, emit });
    if (workflow.status === 'interrupted') return { status: 'waiting', notes };
    if (workflow.status === 'cancelled') return { status: 'cancelled', reason: 'Its image workflow was cancelled.' };
    if (workflow.status !== 'completed') {
      if (PAUSES.has(workflow.errorCode)) throw new Paused(workflow.errorCode, workflow.error);
      return { status: 'failed', reason: workflow.error || 'No image could be made.' };
    }
    listing = workflow.listing;
  } else if (batch.mode === 'listings' && !target?.isPublished) {
    listing = await writeText({ batch, row, target, services });
  }

  // "Images only" on an existing product: nothing about the product itself changes.
  const untouched = batch.mode === 'photos' && target;
  const usedAi = Boolean(listing) && listing.model !== 'grounded-offline-builder';
  const { saved, notes: saveNotes, action } = untouched
    ? { saved: target, notes: [], action: 'unchanged' }
    : await saveRow({ batch, item, listing, target, links, uploads, services });
  if (listing && !usedAi) notes.push(NO_AI_NOTE);
  for (const photo of saved.photosLeftOut || []) notes.push(`Photo not added. ${photo.reason}`);
  const made = workflow ? imagesOf(workflow).length : 0;
  if (workflow && made < item.imagesPlanned) notes.push(`${made} of ${item.imagesPlanned} images were made.`);
  return {
    status: workflow ? 'needs_review' : 'done',
    title: saved.generatedTitle || null,
    productId: saved.id,
    action,
    usedAi: writesText(batch.mode) ? usedAi : null,
    priceNeeded: !(saved.priceCents > 0),
    imagesMade: made,
    notes: [...new Set([...notes, ...saveNotes])],
    charge: { listing: usedAi && !target?.isPublished, images: made },
    // Some images were made before the quota ran out: keep them, and stop the rest of the batch.
    ...(PAUSES.has(workflow?.errorCode) && { pause: { code: workflow.errorCode, message: workflow.providerCalls.at(-1)?.message || 'The image model stopped answering.' } }),
  };
}

/** Says why product links of a row were not opened. */
function linkNotes(batch, row, services) {
  if (!usesImages(batch) || !row.referenceUrls) return [];
  if (!services.referenceResearch?.isConfigured()) return ['The product links of this row were not opened, because photo search is not set up.'];
  const given = row.referenceUrls.split(/[\s;|]+/).filter(Boolean).length;
  const usable = readReferenceUrls(row.referenceUrls).length;
  if (!usable) return ['The product links of this row are not full web addresses, so they were not opened.'];
  return given > MAX_REFERENCE_URLS ? [`Only the first ${MAX_REFERENCE_URLS} product links of this row were opened.`] : [];
}

async function writeText({ batch, row, target, services }) {
  const info = productInfoOf(row);
  const listing = await services.generateListing({
    productNameInput: row.name,
    sellerNotes: [row.description || target?.sellerNotes, info.specifications].filter(Boolean).join(' '),
    category: row.category || target?.generatedCategory || '',
    vendor: row.vendor || target?.vendor || '',
    askingPrice: row.price || target?.askingPrice || '',
    sku: row.sku,
    attributes: attributesOf(row),
    targetLanguage: 'en',
    instructions: instructionsFor(batch, row),
  });
  if (listing.model === 'grounded-offline-builder' && PAUSES.has(listing.fallbackCode) && !batch.allowWithoutAi) {
    throw new Paused(listing.fallbackCode, PAUSE_TEXT[listing.fallbackCode] || 'The AI text service refused the request.');
  }
  return listing;
}
const PAUSE_TEXT = {
  GEMINI_NOT_CONFIGURED: 'The AI key is not set on the server.',
  GEMINI_AUTH_ERROR: 'Gemini refused the key that is set on the server. Check GEMINI_API_KEY.',
  QUOTA_EXHAUSTED: 'The Gemini quota is used up. Check the quota and billing in Google AI Studio, then continue.',
  RATE_LIMITED: 'Gemini is getting too many requests. Wait a minute, then continue.',
  MODEL_UNAVAILABLE: 'The Gemini model that is set on the server is not available.',
};

const instructionsFor = (batch, row) =>
  sanitizeUntrustedText([usesImages(batch) && styleOf(batch).scene, row.instructions, batch.instruction].filter(Boolean).join(' '), 1200);

/** Runs the Automatic workflow for one product. Finished stages and images are never repeated. */
async function runImages({ batch, item, session, user, services, emit }) {
  const id = `wf_${batch.id.replace('batch_', 'b')}_${item.index}_${item.attempt}`;
  let workflow = await latestWorkflow(services, id);
  if (!workflow) {
    const references = await services.studioStore.listReferences(session.id);
    workflow = await services.workflowStore.create(
      createWorkflowRecord({
        id,
        ownerUserId: user.id,
        sessionId: session.id,
        productId: null,
        productInfo: productInfoOf(item.row),
        instructions: instructionsFor(batch, item.row),
        settings: {
          views: Array(item.imagesPlanned).fill(styleOf(batch).view),
          aspectRatio: '1:1',
          language: 'en',
          findReferences: batch.findReferences && references.length === 0,
          uncertainPolicy: 'skip',
          enhance: true,
          writeListing: writesText(batch.mode),
        },
        intendedUse: DEFAULT_INTENDED_USE,
        referenceUrls: readReferenceUrls(item.row.referenceUrls),
        linkRights: batch.linkRights,
        batch: { id: batch.id, index: item.index, released: false },
      })
    );
  }
  item.workflowId = id;
  const note = (w) => {
    item.providerCalls = w.providerCalls || [];
    const { scrapes: pages, sessions, cached } = w.research || {};
    item.research = w.research ? { pages, sessions, cached, photos: Math.max(w.references.length, item.research?.photos || 0) } : null;
    item.progress = { workflowId: id, providerCalls: item.providerCalls, research: item.research };
    emit({ stage: w.stages.find((s) => s.status === 'running')?.label || null, imagesMade: new Set(w.outputs.map((o) => o.planIndex)).size });
  };
  if (workflow.status !== 'completed') {
    await runWorkflow({ workflowId: id, services, user, onUpdate: note, ...services.runOptions });
    // The browser's copy leaves things out, so the saved record is read again.
    workflow = await latestWorkflow(services, id);
  }
  note(workflow);
  return workflow;
}

/** Puts a failed row back in the queue with the user's corrections on top of its original data. */
export async function retryBatchItem({ batchId, index, changes = {}, photos, withoutMissingPhotos = false, user, services }) {
  await ownBatch(batchId, user, services);
  const products = await services.listProducts();
  const updated = await services.batchStore.update(batchId, (batch) => {
    if (batch.status === 'cancelled') throw conflict('This batch was cancelled.', 'BATCH_CANCELLED');
    const item = itemOf(batch, index);
    if (item.status !== 'failed') throw conflict('Only a failed row can be tried again.', 'ROW_NOT_FAILED');
    const { rowNumber, productId, sheet } = item.row;
    const row = readRow({ ...item.row, ...changes, rowNumber, productId, sheet });
    const textChanged = JSON.stringify([productInfoOf(row), row.instructions, row.referenceUrls]) !== JSON.stringify([productInfoOf(item.row), item.row.instructions, item.row.referenceUrls]);
    const photosChanged = withoutMissingPhotos || photos?.length > 0;
    if (withoutMissingPhotos) item.photos = item.photos.filter((p) => p.referenceId);
    if (photos?.length) item.photos = [...item.photos.filter((p) => p.referenceId), ...readPhotoList(photos)];
    readPhotoList(item.photos); // Checks the total.
    // An image workflow goes on where it failed, unless the product itself was corrected.
    if (item.workflowId && (textChanged || photosChanged)) {
      item.attempt += 1;
      item.workflowId = null;
    }
    item.row = row;
    const [found] = findRepeats([row], products);
    const earlierRow = batch.items.find((i) => i.index < index && row.sku && i.sku?.toLowerCase() === row.sku.toLowerCase())?.index ?? null;
    item.earlierRow = earlierRow;
    settleRow(item, found || (earlierRow === null ? null : { productIds: [], earlierRow }), batch.items.map((i) => i.row));
    refreshStatus(batch);
  });
  return publicBatch(updated, services);
}

/** Changes what happens to a repeated row that was skipped, so it can run after all. */
export async function setDuplicateAction({ batchId, index, action, user, services }) {
  await ownBatch(batchId, user, services);
  const updated = await services.batchStore.update(batchId, (batch) => {
    const item = itemOf(batch, index);
    if (batch.status === 'cancelled' || item.status !== 'skipped') throw conflict('Only a skipped row can be changed.', 'ROW_NOT_SKIPPED');
    item.row.duplicateAction = readDuplicateAction(action);
    if (item.row.duplicateAction !== 'skip') Object.assign(item, { status: 'waiting', reason: null });
    refreshStatus(batch);
  });
  return publicBatch(updated, services);
}

/** Continues a paused batch. `withoutAi` finishes the remaining products as listings built from the seller's details. */
export async function resumeBatch({ batchId, withoutAi = false, user, services }) {
  await ownBatch(batchId, user, services);
  const updated = await services.batchStore.update(batchId, (batch) => {
    if (batch.status !== 'paused') throw conflict('This batch is not paused.', 'BATCH_NOT_PAUSED');
    if (withoutAi) {
      batch.allowWithoutAi = true;
      batch.mode = writesText(batch.mode) ? 'listings' : 'import';
      batch.items.forEach((i) => {
        if (i.status === 'waiting') i.imagesPlanned = 0;
      });
    }
    Object.assign(batch, { status: 'running', pause: null });
    refreshStatus(batch);
  });
  return publicBatch(updated, services);
}

/** Stops the products that have not started. Finished ones, and those already running, are kept. */
export async function cancelBatch({ batchId, user, services }) {
  await ownBatch(batchId, user, services);
  const updated = await services.batchStore.update(batchId, (batch) => {
    if (batch.status === 'cancelled') return;
    if (batch.status === 'done') throw conflict('This batch has already finished.', 'BATCH_FINISHED');
    for (const item of batch.items) {
      if (item.status === 'waiting' || isLeftOver(item)) Object.assign(item, { status: 'cancelled', lease: null });
    }
    Object.assign(batch, { status: 'cancelled', pause: null });
  });
  return publicBatch(updated, services);
}

/** Saves the images a person chose to their products. Nothing is published, and one failure does not stop the others. */
export async function approveBatchImages({ batchId, selections, user, services }) {
  const batch = await ownBatch(batchId, user, services);
  const wanted = (Array.isArray(selections) ? selections : []).filter((s) => Array.isArray(s?.imageIds) && s.imageIds.length);
  if (wanted.length === 0) throw new HttpError(400, 'Choose at least one image.');
  const results = [];
  for (const { index, imageIds } of wanted) {
    try {
      const item = itemOf(batch, index);
      if (item.status !== 'needs_review') throw conflict('This product has no images waiting for approval.', 'NOTHING_TO_APPROVE');
      const workflow = await latestWorkflow(services, item.workflowId);
      if (!workflow) throw new HttpError(404, 'The images of this product are no longer stored.');
      const chosen = [...new Set(imageIds.map(String))];
      await approveWorkflow({ workflow, services, user, imageIds: chosen, productId: item.productId, applyListing: false });
      await services.batchStore.update(batchId, (latest) => {
        Object.assign(latest.items[index], { status: 'done', approvedImages: chosen.length, reason: null });
      });
      results.push({ index, ok: true });
    } catch (err) {
      if (!(err instanceof HttpError)) console.error('bulk.approve', batchId, index, err);
      results.push({ index, ok: false, error: err instanceof HttpError ? err.message : 'These images could not be saved. Try again.' });
    }
  }
  return { results, batch: await getBatch({ batchId, user, services }) };
}

/** Finishes a product without its new images. They stay in the AI Studio history until it is cleaned up. */
export async function discardBatchImages({ batchId, index, user, services }) {
  const item = itemOf(await ownBatch(batchId, user, services), index);
  if (item.status !== 'needs_review') throw conflict('This product has no images waiting for approval.', 'NOTHING_TO_APPROVE');
  await services.workflowStore
    .update(item.workflowId, (w) => {
      if (w.batch) w.batch.released = true;
    })
    .catch((err) => {
      if (err.statusCode !== 404) throw err;
    });
  await services.batchStore.update(batchId, (latest) => {
    const target = latest.items[index];
    Object.assign(target, { status: 'done', approvedImages: 0, reason: null, notes: [...target.notes, 'The new images were not used.'] });
  });
  return getBatch({ batchId, user, services });
}
