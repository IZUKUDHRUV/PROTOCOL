import { resolvePriceCents } from '../../shared/price.mjs';
import { buildShopifyCsv, type StoreCsvOptions } from '../../shared/storeCsv.mjs';
import type { ProductListing } from '../types/catalog';

export { buildShopifyCsv };

export const formatShopifyPrice = (askingPrice: string, priceCents?: number): string =>
  (resolvePriceCents({ askingPrice, priceCents }) / 100).toFixed(2);

export function downloadCsv(csv: string, filename: string) {
  // The byte order mark makes Excel read ₹ and other non-English text correctly.
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadShopifyCsv(products: ProductListing[], filename = 'shopify-products.csv', options?: StoreCsvOptions) {
  const out = buildShopifyCsv(products, options);
  downloadCsv(out.csv, filename);
  return out;
}
