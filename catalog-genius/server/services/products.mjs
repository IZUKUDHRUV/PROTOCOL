import crypto from 'node:crypto';
import { formatPaise, parsePrice, resolvePriceCents } from '../../shared/price.mjs';
import { normalizeVariants, readCount, totalStock, variantProblems } from '../../shared/productModel.mjs';
import { HttpError } from '../httpError.mjs';
import { assertRightsForPublishing } from './imageRights.mjs';

function requirePrice(value) {
  const parsed = parsePrice(value);
  if (!parsed.ok) throw new HttpError(400, parsed.error);
  return parsed.paise;
}

function requireCents(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new HttpError(400, 'priceCents must be a whole number of paise, 0 or more.');
  }
  return value;
}

export function assertPublishable(product) {
  if (product.isPublished && resolvePriceCents(product) <= 0) {
    throw new HttpError(400, 'Set a price above ₹0 before publishing this product.');
  }
  assertRightsForPublishing(product);
}

/** Refuses variants that would lose data in a store, and keeps the product's stock equal to their total. */
function withVariants(product, given) {
  const variants = normalizeVariants(given);
  const [problem] = variantProblems(variants);
  if (problem) throw new HttpError(400, problem, { code: 'VARIANTS_INVALID' });
  return withStockTotal({ ...product, variants });
}

function withStockTotal(product) {
  const total = totalStock(product.variants || []);
  return total === null ? product : { ...product, stockQty: total };
}

/**
 * Takes ordered items out of stock. The caller has already checked that there is enough.
 * @param lines [{ variantId, quantity }] of this product
 */
export function takeStock(product, lines) {
  const taken = (test) => lines.filter(test).reduce((sum, l) => sum + l.quantity, 0);
  const counted = new Set((product.variants || []).filter((v) => readCount(v.stockQty) !== null).map((v) => v.id));
  const variants = product.variants?.map((v) =>
    counted.has(v.id) ? { ...v, stockQty: v.stockQty - taken((l) => l.variantId === v.id) } : v
  );
  const fromProduct = taken((l) => !counted.has(l.variantId));
  return withStockTotal({ ...product, ...(variants && { variants }), ...(fromProduct && { stockQty: product.stockQty - fromProduct }) });
}

const isBlank = (value) => value === undefined || value === null || String(value).trim() === '';

/** Validates and completes a new product. Both backends store exactly this record. */
export function buildProductRecord(input = {}) {
  const p = input && typeof input === 'object' ? input : {};
  let askingPrice = ''; // No price yet, which is not the same as a price of ₹0.
  let priceCents = 0;
  if (!isBlank(p.askingPrice)) {
    askingPrice = String(p.askingPrice).trim();
    priceCents = requirePrice(askingPrice);
  } else if (p.priceCents !== undefined && p.priceCents !== null) {
    priceCents = requireCents(p.priceCents);
    askingPrice = priceCents ? formatPaise(priceCents) : '';
  }

  const { storeLinks: _links, ...given } = p; // Only a store export writes these.
  let record = {
    ...given,
    id: String(p.id || `product-${Date.now()}`),
    productNameInput: String(p.productNameInput || 'New Product'),
    sellerNotes: String(p.sellerNotes || ''),
    askingPrice,
    priceCents,
    stockQty: readCount(p.stockQty), // Null when nobody gave a count, which is not the same as 0.
    marketplace: String(p.marketplace || 'shopify'),
    tone: String(p.tone || 'balanced'),
    // Every photo needs an ID: disclosures and credits are stored under it.
    images: Array.isArray(p.images) ? p.images.map((img) => (img?.id ? img : { ...img, id: `img-${crypto.randomUUID()}` })) : [],
    generatedTitle: String(p.generatedTitle || 'New Product Listing'),
    generatedDescription: String(p.generatedDescription || ''),
    generatedCategory: String(p.generatedCategory || ''),
    generatedTags: Array.isArray(p.generatedTags) ? p.generatedTags : [],
    attributes: Array.isArray(p.attributes) ? p.attributes : [],
    suggestedPriceRange: String(p.suggestedPriceRange || '₹3,800 – ₹7,999'),
    // The admin screens read every one of these fields.
    authenticity: {
      status: 'Needs review',
      summary: 'The photos have not been checked yet.',
      confidenceNote: 'No check has been run.',
      signals: [],
      checkedAt: '',
      ...p.authenticity,
    },
    draftStatus: String(p.draftStatus || 'draft'),
    isPublished: Boolean(p.isPublished),
    isEdited: Boolean(p.isEdited),
    updatedAt: String(p.updatedAt || 'Just now'),
  };
  if (p.variants !== undefined) record = withVariants(record, p.variants);
  assertPublishable(record);
  return record;
}

/**
 * Applies an edit. The admin UI sends whole listings, so whichever price field
 * actually changed is the edit; an unchanged stale copy of the other is ignored.
 */
export function applyProductPatch(existing, patch = {}) {
  const textChanged =
    patch.askingPrice !== undefined && String(patch.askingPrice) !== existing.askingPrice;
  const centsChanged =
    patch.priceCents !== undefined &&
    patch.priceCents !== null &&
    patch.priceCents !== existing.priceCents;

  let { askingPrice, priceCents } = existing;
  if (textChanged) {
    askingPrice = String(patch.askingPrice).trim();
    priceCents = requirePrice(askingPrice);
  } else if (centsChanged) {
    priceCents = requireCents(patch.priceCents);
    askingPrice = formatPaise(priceCents);
  } else {
    priceCents = resolvePriceCents(existing);
  }

  const { storeLinks: _links, ...changes } = patch;
  let updated = {
    ...existing,
    ...changes,
    id: existing.id,
    askingPrice,
    priceCents,
    stockQty:
      patch.stockQty === undefined || (patch.stockQty !== null && readCount(patch.stockQty) === null)
        ? existing.stockQty
        : readCount(patch.stockQty),
    updatedAt: patch.updatedAt !== undefined ? String(patch.updatedAt) : 'Just now',
  };
  // An older product with variants that would be refused today can still be edited otherwise.
  if (patch.variants !== undefined && JSON.stringify(patch.variants) !== JSON.stringify(existing.variants)) {
    updated = withVariants(updated, patch.variants);
  } else {
    updated = withStockTotal(updated);
  }
  assertPublishable(updated);
  return updated;
}
