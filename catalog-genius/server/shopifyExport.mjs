import { buildShopifyCsv as buildCsv } from '../shared/storeCsv.mjs';

/** The Shopify file as text, for tools that need only that. */
export const buildShopifyCsv = (products = [], options = {}) => buildCsv(products, options).csv;
