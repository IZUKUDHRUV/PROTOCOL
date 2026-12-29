import crypto from 'node:crypto';
import {
  checkBulkRow, CREDITS_PER_LISTING, findRepeats, MAX_BULK_ROWS, readDuplicateAction, rowLabel,
} from '../../shared/bulkRows.mjs';
import { formatPaise } from '../../shared/price.mjs';
import { HttpError } from '../httpError.mjs';
import { generateGroundedProductListing } from '../listingGenerator.mjs';
import { readRightsConfirmation } from './imageRights.mjs';

const TEXT_FIELDS = [
  'name', 'description', 'category', 'vendor', 'price', 'compareAtPrice', 'stock', 'sku', 'model', 'imageUrl', 'referenceUrls', 'sourceUrl', 'title', 'colour', 'size',
  'material', 'specs', 'options', 'variants', 'tags', 'seoTitle', 'seoDescription', 'instructions', 'sheet',
];
const MAX_TEXT = 20_000;
const isUploadedPhoto = (url) => /^data:/i.test(url);

export function readRow(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const row = Object.fromEntries(TEXT_FIELDS.map((key) => [key, String(source[key] ?? '').trim().slice(0, isUploadedPhoto(source[key]) ? undefined : MAX_TEXT)]));
  row.name ||= String(source.productNameInput ?? '').trim();
  row.price ||= String(source.askingPrice ?? '').trim();
  row.description ||= String(source.sellerNotes ?? '').trim();
  if (source.stock === undefined && source.stockQty !== undefined) row.stock = String(source.stockQty ?? '').trim();
  if (Number.isInteger(source.rowNumber) && source.rowNumber > 0) row.rowNumber = source.rowNumber;
  if (source.productId) row.productId = String(source.productId);
  if (source.rightsConfirmation) row.rightsConfirmation = source.rightsConfirmation;
  row.duplicateAction = readDuplicateAction(source.duplicateAction);
  return row;
}

/** What is kept of a failed row, so it can be put right later. Uploaded pictures are too large to keep here. */
function rowToKeep({ rightsConfirmation: _rights, ...row }) {
  return isUploadedPhoto(row.imageUrl) ? { ...row, imageUrl: '', photoMissing: true } : row;
}

/** Uploaded photos need a confirmation, unless they are saved catalog photos that already have one. */
function assertPhotoRights(rows, products, user) {
  const known = new Set(
    products.flatMap((p) => p.images || []).filter((img) => img.rights && img.rights.basis !== 'UNCONFIRMED').map((img) => img.url)
  );
  for (const row of rows) {
    if (isUploadedPhoto(row.imageUrl) && !known.has(row.imageUrl)) readRightsConfirmation(row.rightsConfirmation, user);
  }
}

const photoOf = (row, id, styleTemplate) => ({
  id,
  name: `${row.name} Image`,
  url: row.imageUrl,
  angleLabel: styleTemplate,
  source: 'upload',
  disclosureStatus: 'ORIGIN_UNVERIFIED',
  sellerDeclaration: 'unsure',
  sourceUrl: row.sourceUrl || undefined,
  rightsConfirmation: row.rightsConfirmation,
});

const writeListing = (row) =>
  generateGroundedProductListing({
    productNameInput: row.name,
    sellerNotes: row.description,
    category: row.category,
    vendor: row.vendor,
    askingPrice: row.price,
    sku: row.sku,
    targetLanguage: 'en',
  });

async function createDraft(row, check, { productId, styleTemplate, createProduct }) {
  const listing = await writeListing({ ...row, category: row.category || 'General' });
  const saved = await createProduct({
    id: productId,
    productNameInput: row.name,
    sellerNotes: row.description,
    askingPrice: check.priceNeeded ? '' : formatPaise(check.pricePaise),
    stockQty: check.stockBlank ? null : check.stockQty,
    sku: row.sku,
    marketplace: 'shopify',
    tone: 'luxury',
    styleTemplate,
    suggestedPriceRange: 'Not estimated',
    isPublished: false,
    draftStatus: 'draft',
    approvalStatus: 'generated',
    images: row.imageUrl ? [{ ...photoOf(row, `${productId}-photo`, styleTemplate), isPrimary: true }] : [],
    ...listing,
  });
  return { saved, listing, credits: CREDITS_PER_LISTING };
}

/**
 * Blank cells keep what the product has. A live product only gets the values from the file:
 * new listing text and photos would reach shoppers before anyone has looked at them.
 */
async function updateExisting(row, check, product, { rowId, styleTemplate, updateProduct }) {
  const patch = {};
  if (!check.priceNeeded) patch.askingPrice = formatPaise(check.pricePaise);
  if (!check.stockBlank) patch.stockQty = check.stockQty;
  if (row.vendor) patch.vendor = row.vendor;
  if (row.category) patch.generatedCategory = row.category;
  if (product.isPublished) {
    const notes = ['This product is live, so its text and photos were not changed.'];
    return { saved: await updateProduct(product.id, patch), credits: 0, notes };
  }

  const merged = {
    name: row.name,
    description: row.description || product.sellerNotes || '',
    category: row.category || product.generatedCategory || 'General',
    vendor: row.vendor || product.vendor || '',
    price: patch.askingPrice || product.askingPrice || '',
    sku: product.sku || row.sku,
  };
  const listing = await writeListing(merged);
  Object.assign(patch, listing, { productNameInput: merged.name, sellerNotes: merged.description, sku: merged.sku });
  const photos = product.images || [];
  // Rows loaded from the catalog carry the product's own photo.
  if (row.imageUrl && !row.productId && !photos.some((img) => img.url === row.imageUrl)) {
    patch.images = [...photos, { ...photoOf(row, `${rowId}-photo`, styleTemplate), isPrimary: photos.length === 0 }];
  }
  return { saved: await updateProduct(product.id, patch), listing, credits: CREDITS_PER_LISTING };
}

/** Runs one row and describes what really happened to it. */
async function runRow({ row, index, repeat, jobId, attempt = 1, styleTemplate, listProducts, createProduct, updateProduct }) {
  const item = { index, name: row.name || rowLabel(row, index), rowNumber: row.rowNumber, sku: row.sku };
  const fail = (error, field) => ({ ...item, status: 'failed', error, field, input: rowToKeep(row) });

  const check = checkBulkRow(row);
  if (check.problems.length) {
    return fail(check.problems.map((p) => p.message).join(' '), check.problems[0].field);
  }
  try {
    // Read again for every row: a product may have been added since the batch began.
    const products = await listProducts();
    const [found] = findRepeats([row], products);
    const targets = found?.productIds || (repeat?.productId ? [repeat.productId] : []);
    const isRepeat = targets.length > 0 || Boolean(repeat);
    if (isRepeat && row.duplicateAction === 'skip') {
      const reason = targets.length && !repeat?.label
        ? row.productId ? 'This product is already in your catalog.' : `SKU ${row.sku} is already in your catalog.`
        : `SKU ${row.sku} is already used by ${repeat.label} in this file.`;
      return { ...item, status: 'skipped', reason };
    }

    const rowId = `bulk-${jobId.replace('job-', '')}-${index + 1}${attempt > 1 ? `-${attempt}` : ''}`;
    const options = { rowId, productId: rowId, styleTemplate, createProduct, updateProduct };
    let result;
    let action = 'created';
    if (targets.length && row.duplicateAction === 'update') {
      if (targets.length > 1) {
        return fail(`${targets.length} products use SKU ${row.sku}, so it is not clear which one to update. Give them different SKUs first.`, 'sku');
      }
      action = 'updated';
      result = await updateExisting(row, check, products.find((p) => p.id === targets[0]), options);
    } else {
      result = await createDraft(row, check, options);
    }

    const { saved, listing, credits, notes = [] } = result;
    if (action === 'created' && check.stockBlank) notes.push('No stock count was given, so stock is empty. Add one before you sell this product.');
    return {
      ...item,
      name: listing?.generatedTitle || item.name,
      status: 'completed',
      action,
      productId: saved.id,
      credits,
      priceNeeded: !(saved.priceCents > 0),
      notes,
      seoTitle: listing?.seoTitle,
      tags: listing?.generatedTags,
      photoNote: saved.photosLeftOut?.[0]?.reason,
    };
  } catch (err) {
    if (!(err instanceof HttpError)) console.error('bulk.row', jobId, index, err);
    return fail(err instanceof Error ? err.message : 'This product could not be saved.');
  }
}

function countJob(job) {
  const count = (status) => job.items.filter((i) => i.status === status).length;
  job.succeededCount = count('completed');
  job.failedCount = count('failed');
  job.skippedCount = count('skipped');
  job.creditsConsumed = job.items.reduce((sum, i) => sum + (i.credits || 0), 0);
}

export function chargeCredits(platform, credits, reason) {
  if (credits <= 0) return;
  const { billing } = platform;
  billing.remainingCredits = Math.max(0, billing.remainingCredits - credits);
  billing.usedCredits += credits;
  billing.creditHistory.unshift({
    id: `cred-${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    delta: -credits,
    reason,
  });
}

function assertCredits(platform, needed) {
  const { remainingCredits } = platform.billing;
  if (remainingCredits < needed) {
    throw new HttpError(402, `Insufficient credits: requires ${needed} credits, but only ${remainingCredits} remaining.`);
  }
}

/** Creates drafts from rows. Nothing is published, and a bad row never stops the others. */
export async function runBulkCreateJob({ items, styleTemplate, platform, listProducts, createProduct, updateProduct, user }) {
  if (items.length > MAX_BULK_ROWS) {
    throw new HttpError(400, `A batch can have up to ${MAX_BULK_ROWS} rows. This one has ${items.length}. Split it into smaller batches.`, {
      code: 'TOO_MANY_ROWS',
    });
  }
  const rows = items.map(readRow);
  const products = await listProducts();
  const repeats = findRepeats(rows, products);
  const mayRun = rows.filter(
    (row, i) => checkBulkRow(row).problems.length === 0 && !(repeats[i] && row.duplicateAction === 'skip')
  );
  assertCredits(platform, mayRun.length * CREDITS_PER_LISTING);
  assertPhotoRights(rows, products, user);

  const job = {
    id: `job-${crypto.randomBytes(4).toString('hex')}`,
    createdAt: new Date().toISOString(),
    styleTemplate,
    totalCount: rows.length,
    items: [],
  };
  for (const [index, row] of rows.entries()) {
    const earlier = repeats[index]?.earlierRow;
    const repeat = earlier === null || earlier === undefined
      ? null
      : { label: rowLabel(rows[earlier], earlier).toLowerCase(), productId: job.items[earlier].productId };
    job.items.push(
      await runRow({ row, index, repeat, jobId: job.id, styleTemplate, listProducts, createProduct, updateProduct })
    );
  }
  countJob(job);
  chargeCredits(platform, job.creditsConsumed, `Bulk Create Studio (${job.succeededCount} succeeded, template: ${styleTemplate})`);
  platform.bulkJobs.unshift(job);
  if (platform.bulkJobs.length > 30) platform.bulkJobs.length = 30;
  return job;
}

/** Runs one failed row again with the user's corrections on top of its original data. */
export async function retryBulkRow({ jobId, index, changes, platform, listProducts, createProduct, updateProduct, user }) {
  const job = platform.bulkJobs.find((j) => j.id === jobId);
  const item = job?.items.find((i) => i.index === index);
  if (!item) throw new HttpError(404, 'That row was not found. It may belong to an older batch.');
  if (item.status !== 'failed') throw new HttpError(409, 'Only a failed row can be tried again.', { code: 'ROW_NOT_FAILED' });
  if (!item.input) {
    throw new HttpError(409, 'The original data of this row was not kept. Import it again.', { code: 'ROW_DATA_MISSING' });
  }
  const { photoMissing, ...original } = item.input;
  const given = changes && typeof changes === 'object' ? changes : {};
  const row = readRow({ ...original, ...given, rowNumber: original.rowNumber, productId: original.productId });
  assertCredits(platform, CREDITS_PER_LISTING);
  assertPhotoRights([row], await listProducts(), user);

  const attempt = (item.attempt || 1) + 1;
  const next = await runRow({
    row, index, repeat: null, jobId, attempt, styleTemplate: job.styleTemplate, listProducts, createProduct, updateProduct,
  });
  if (photoMissing && !row.imageUrl) {
    if (next.input) next.input.photoMissing = true;
    if (next.status === 'completed') next.notes.push('The photo of this row was not kept. Add it to the product.');
  }
  job.items[job.items.indexOf(item)] = { ...next, attempt };
  countJob(job);
  chargeCredits(platform, next.credits || 0, `Bulk Create Studio (retry of ${next.name})`);
  return { job, item: job.items.find((i) => i.index === index) };
}

