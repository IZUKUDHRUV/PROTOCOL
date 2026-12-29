import { parsePrice } from './price.mjs';

/** The rules for one Bulk AI Studio row. The screen and the server both use them. */
export const MAX_BULK_ROWS = 100;
export const CREDITS_PER_LISTING = 2;
export const DUPLICATE_ACTIONS = ['skip', 'update', 'create'];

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
  const stock = parseStock(row.stock);
  if (!stock.ok) problems.push({ field: 'stock', message: stock.error });
  return {
    problems,
    pricePaise: price.ok ? price.paise : 0,
    priceNeeded: price.ok && price.paise === 0,
    stockQty: stock.ok ? stock.qty : 0,
    stockBlank: stock.blank,
  };
}

export const skuKey = (sku) => text(sku).toLowerCase();

/** What to call a row in messages: its line in the spreadsheet, or its place in the queue. */
export const rowLabel = (row, index) => (row?.rowNumber ? `Row ${row.rowNumber}` : `Item ${index + 1}`);

/**
 * Finds rows whose product is already in the catalog, or whose SKU came earlier in the file.
 * One entry per row, null when the row is new.
 */
export function findRepeats(rows, products) {
  const firstRow = new Map();
  return rows.map((row, index) => {
    const key = skuKey(row?.sku);
    const earlier = key ? firstRow.get(key) : undefined;
    if (key && earlier === undefined) firstRow.set(key, index);
    const matches = products.filter((p) => (row?.productId ? p.id === row.productId : key && skuKey(p.sku) === key));
    if (matches.length === 0 && earlier === undefined) return null;
    return { sku: text(row.sku), productIds: matches.map((p) => p.id), earlierRow: earlier ?? null };
  });
}

export const readDuplicateAction = (value) => (DUPLICATE_ACTIONS.includes(value) ? value : 'skip');
