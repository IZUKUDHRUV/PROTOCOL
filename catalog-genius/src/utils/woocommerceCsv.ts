import { buildWooCommerceCsv, type StoreCsvOptions } from '../../shared/storeCsv.mjs';
import type { ProductListing } from '../types/catalog';
import { downloadCsv } from './shopifyCsv';

export { buildWooCommerceCsv };

export function downloadWooCommerceCsv(products: ProductListing[], filename = 'woocommerce-products.csv', options?: StoreCsvOptions) {
  const out = buildWooCommerceCsv(products, options);
  downloadCsv(out.csv, filename);
  return out;
}
