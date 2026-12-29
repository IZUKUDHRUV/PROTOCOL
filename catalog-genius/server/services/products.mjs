import crypto from 'node:crypto';
import { formatPaise, parsePrice, resolvePriceCents } from '../../shared/price.mjs';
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

  const record = {
    ...p,
    id: String(p.id || `product-${Date.now()}`),
    productNameInput: String(p.productNameInput || 'New Product'),
    sellerNotes: String(p.sellerNotes || ''),
    askingPrice,
    priceCents,
    stockQty: typeof p.stockQty === 'number' && p.stockQty >= 0 ? Math.floor(p.stockQty) : 1,
    marketplace: String(p.marketplace || 'shopify'),
    tone: String(p.tone || 'balanced'),
    // Every photo needs an ID: disclosures and credits are stored under it.
    images: Array.isArray(p.images) ? p.images.map((img) => (img?.id ? img : { ...img, id: `img-${crypto.randomUUID()}` })) : [],
    generatedTitle: String(p.generatedTitle || 'New Product Listing'),
    generatedDescription: String(p.generatedDescription || ''),
    generatedCategory: String(p.generatedCategory || 'Featured Catalog'),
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

  const updated = {
    ...existing,
    ...patch,
    id: existing.id,
    askingPrice,
    priceCents,
    stockQty:
      typeof patch.stockQty === 'number' && patch.stockQty >= 0
        ? Math.floor(patch.stockQty)
        : existing.stockQty,
    updatedAt: patch.updatedAt !== undefined ? String(patch.updatedAt) : 'Just now',
  };
  assertPublishable(updated);
  return updated;
}
