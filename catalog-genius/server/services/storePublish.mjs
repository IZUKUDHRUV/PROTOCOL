import crypto from 'node:crypto';
import { isExportable } from '../../shared/imageCredits.mjs';
import { brandOf, variantTable } from '../../shared/productModel.mjs';
import { productTitle } from '../../shared/storeCsv.mjs';
import { publishingBlock } from './imageRights.mjs';

/** What the Shopify and WooCommerce exports share: the checks before, and the comparison after. */
export const storeError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** Tells whether a photo has changed since it was last sent. */
export const imageFingerprint = (img) => crypto.createHash('sha256').update(String(img.url)).digest('hex').slice(0, 20);

export const chunk = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Refuses a product that a store would get wrong, and lists what it will miss. */
export function planProduct(product) {
  const rights = isExportable(product) ? null : publishingBlock(product);
  if (rights) throw storeError(rights);
  if (!productTitle(product)) throw storeError('This product has no title.');
  const table = variantTable(product);
  if (table.problems.length) throw storeError(table.problems.join(' '));
  if (table.variants.some((v) => v.priceCents <= 0)) throw storeError('Set a price above ₹0 before exporting this product.');
  const warnings = [...table.warnings];
  if (!brandOf(product)) warnings.push('It has no brand.');
  return { ...table, warnings };
}

/** Prices are rupees. A store in another currency would show the same number as dollars. */
export function currencyWarning(currency, live) {
  if (!currency || currency === 'INR') return null;
  const message = `Your store sells in ${currency}, but Catalog Genius prices are in rupees and are sent without conversion.`;
  if (live) throw storeError(`${message} Export as drafts and correct the prices there first.`);
  return `${message} Correct the prices before you publish.`;
}

/**
 * Compares what the store says it saved with what was sent.
 * @param saved [{ options: [{ name, value }], sku, priceCents, stockQty }]
 */
export function findDifferences(sent, saved) {
  const id = (v) => v.options.map((o) => `${o.name}=${o.value}`.toLowerCase()).sort().join('|');
  const byId = new Map(saved.map((v) => [id(v), v]));
  const differences = [];
  if (saved.length !== sent.length) differences.push(`The store has ${saved.length} variants instead of ${sent.length}.`);
  for (const v of sent) {
    const name = v.options.map((o) => o.value).join(' / ') || 'The product';
    const found = byId.get(id(v));
    if (!found) {
      differences.push(`${name} is missing in the store.`);
      continue;
    }
    if ((found.sku || '') !== v.sku) differences.push(`${name}: the store saved SKU "${found.sku || ''}" instead of "${v.sku}".`);
    if (found.priceCents !== v.priceCents) differences.push(`${name}: the store saved a price of ${found.priceCents / 100} instead of ${v.priceCents / 100}.`);
    if (v.stockQty !== null && found.stockQty !== v.stockQty) {
      differences.push(`${name}: the store shows a stock of ${found.stockQty ?? 'none'} instead of ${v.stockQty}.`);
    }
  }
  return differences;
}

/** Exports one product at a time. One that fails never stops the others. */
export async function exportEach(products, run) {
  const exported = [];
  const errors = [];
  for (const product of products) {
    try {
      exported.push(await run(product));
    } catch (err) {
      if (!err?.statusCode) console.error('store.export', err?.message);
      errors.push({ productId: product.id, title: productTitle(product), error: err instanceof Error ? err.message : 'The export failed.' });
    }
  }
  return { exported, errors };
}
