import { parsePrice } from './price.mjs';
import { variantsFromText } from './variantText.mjs';

/** The rules for one Bulk AI Studio row. The screen and the server both use them. */
export const MAX_BULK_ROWS = 100;
export const CREDITS_PER_LISTING = 2;
export const CREDITS_PER_IMAGE = 1;
export const DUPLICATE_ACTIONS = ['skip', 'update', 'create'];
/** images: AI text and images. photos: images only, the text stays as it is. listings: AI text only. import: no AI. */
export const BULK_MODES = ['images', 'photos', 'listings', 'import'];
export const makesImages = (mode) => mode === 'images' || mode === 'photos';
export const writesText = (mode) => mode === 'images' || mode === 'listings';
/** Products with images that one person may have open at once, waiting for approval included. */
export const MAX_IMAGE_PRODUCTS = 20;
export const MAX_IMAGES_PER_PRODUCT = 4;
export const MAX_PHOTOS_PER_ROW = 4;
/** Products that run at the same time. The server can change it with BULK_CONCURRENCY. */
export const MAX_RUNNING = 2;

export const STYLE_TEMPLATES = [
  { id: 'white-background', label: 'Clean White Packshot', view: 'white-background' },
  { id: 'lifestyle', label: 'Editorial Lifestyle Scene', view: 'lifestyle' },
  { id: 'three-quarter', label: 'Three-Quarter Studio Angle', view: 'three-quarter' },
  {
    id: 'minimal-dark', label: 'Dark Luxury Backdrop', view: 'custom',
    scene: 'Scene: a dark, near-black luxury studio backdrop with soft, directional light and a subtle reflection under the product.',
  },
];

const WHOLE_NUMBER = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/;
const text = (value) => String(value ?? '').trim();

/** @returns {{ok: true, qty: number, blank: boolean, error: null} | {ok: false, qty: null, blank: false, error: string}} */
export function parseStock(input) {
  const raw = text(input);
  if (!raw) return { ok: true, qty: 0, blank: true, error: null };
  const qty = WHOLE_NUMBER.test(raw) ? Number(raw.replace(/,/g, '')) : NaN;
  if (!Number.isSafeInteger(qty)) {
    return {
      ok: false, qty: null, blank: false,
      error: `"${raw.slice(0, 40)}" is not a valid stock count. Enter a whole number, 0 or more.`,
    };
  }
  return { ok: true, qty, blank: false, error: null };
}

/** Problems stop a row. A missing price or stock count does not. */
export function checkBulkRow(row = {}) {
  const problems = [];
  if (!text(row.name)) problems.push({ field: 'name', message: 'Product name is missing.' });
  const price = text(row.price) ? parsePrice(row.price) : { ok: true, paise: 0, error: null };
  if (!price.ok) problems.push({ field: 'price', message: price.error });
  const compareAt = text(row.compareAtPrice) ? parsePrice(row.compareAtPrice) : { ok: true, paise: 0 };
  if (!compareAt.ok) problems.push({ field: 'compareAtPrice', message: `Compare-at price: ${compareAt.error}` });
  const stock = parseStock(row.stock);
  if (!stock.ok) problems.push({ field: 'stock', message: stock.error });
  const { error } = variantsFromText(row.variants);
  if (error) problems.push({ field: 'variants', message: error });
  return {
    problems,
    pricePaise: price.ok ? price.paise : 0,
    priceNeeded: price.ok && price.paise === 0,
    compareAtPaise: compareAt.ok ? compareAt.paise : 0,
    stockQty: stock.ok ? stock.qty : 0,
    stockBlank: stock.blank,
  };
}

export const skuKey = (sku) => text(sku).toLowerCase();

/** What to call a row in messages: its line in the spreadsheet, or its place in the queue. */
export const rowLabel = (row, index) => (row?.rowNumber ? `Row ${row.rowNumber}` : `Item ${index + 1}`);

/**
 * Finds rows whose product is already in the catalog, or that came earlier in the file.
 * A product ID decides when the catalog knows it; otherwise the SKU does.
 * One entry per row, null when the row is new.
 */
export function findRepeats(rows, products) {
  const known = new Set(products.map((p) => p.id));
  const firstRow = new Map();
  return rows.map((row, index) => {
    const sku = skuKey(row?.sku);
    const id = text(row?.productId);
    const keys = [id && `id:${id}`, sku && `sku:${sku}`].filter(Boolean);
    const earlier = keys.map((key) => firstRow.get(key)).find((at) => at !== undefined);
    for (const key of keys) if (!firstRow.has(key)) firstRow.set(key, index);
    const matches = known.has(id) ? [{ id }] : products.filter((p) => sku && skuKey(p.sku) === sku);
    if (matches.length === 0 && earlier === undefined) return null;
    return { sku: text(row.sku), productIds: matches.map((p) => p.id), earlierRow: earlier ?? null };
  });
}

/** Image links of one cell. Commas are part of many addresses, so only a comma before the next link splits. */
export function splitImageLinks(value) {
  const parts = text(value).split(/[\s|]+|[,;]+(?=\s*(?:https?:)?\/)/i).map((part) => part.replace(/[,;]+$/, ''));
  return [...new Set(parts.filter((part) => /^(https?:\/\/|\/api\/)/i.test(part)))];
}

const LIST_KEYS = { tags: /[,;|\n]/, size: /[,;|/\n]/ };
export const splitList = (value, kind = 'tags') => [
  ...new Set(text(value).split(LIST_KEYS[kind]).map((part) => part.trim()).filter(Boolean)),
];

export const readDuplicateAction = (value) => (DUPLICATE_ACTIONS.includes(value) ? value : 'skip');
