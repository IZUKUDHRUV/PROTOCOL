import { resolvePriceCents } from './price.mjs';
import { brandOf, skuOf, stockOf } from './productModel.mjs';
import { optionValues, variantsToText } from './variantText.mjs';

/**
 * The columns of the catalog CSV and Excel exports. Every value comes from the saved product,
 * a value the product does not have stays empty, and the importer knows every header.
 * A CSV holds image links only. The Excel file also holds the pictures themselves.
 */
const SIZE = /^sizes?$/i;
const COLOUR = /^colou?rs?$/i;
const BASIC = /^(sizes?|colou?rs?|brand|vendor|sku)$/i;
const isGiven = (value) => String(value ?? '').trim() && !/^(unspecified|not specified|unknown|n\/a)$/i.test(String(value).trim());

const attribute = (p, name) => (p.attributes || []).filter((a) => name.test(a.key) && isGiven(a.value)).map((a) => a.value);
const option = (p, name) => (optionValues(p.variants, name).length ? optionValues(p.variants, name) : attribute(p, name)).join(', ');
const rupees = (paise) => (paise > 0 ? paise / 100 : null);
const stockStatus = (qty) => (Number.isInteger(qty) ? (qty > 0 ? 'In stock' : 'Out of stock') : '');
const creditsOf = (p) =>
  [...new Set((p.images || []).flatMap((img) => String(img.credit || img.rights?.creditLine || '').split('\n').filter(Boolean)))].join('\n');

const COLUMNS = [
  ['Product ID', (p) => p.id],
  ['Product Name', (p) => p.productNameInput],
  ['Listing Title', (p) => p.generatedTitle],
  ['Description', (p) => p.generatedDescription],
  ['Brand', brandOf],
  ['SKU', skuOf],
  ['Price', (p) => rupees(resolvePriceCents(p))],
  ['Compare-at Price', (p) => rupees(p.compareAtPriceCents)],
  ['Stock', stockOf],
  ['Stock Status', (p) => stockStatus(stockOf(p))],
  ['Category', (p) => p.generatedCategory],
  ['Tags', (p) => (p.generatedTags || []).join(', ')],
  ['Colour', (p) => option(p, COLOUR)],
  ['Size', (p) => option(p, SIZE)],
  ['Other Options', (p) => (p.attributes || []).filter((a) => !BASIC.test(a.key) && isGiven(a.value)).map((a) => `${a.key}: ${a.value}`).join('\n')],
  ['Variants', (p) => variantsToText(p.variants)],
  ['Image URLs', (_p, links) => links.join('\n')],
  ['Image Credits', creditsOf],
  ['SEO Title', (p) => p.seoTitle],
  ['SEO Description', (p) => p.seoDescription],
  ['Status', (p) => (p.isPublished ? 'Published' : 'Draft')],
];

export const CATALOG_HEADERS = COLUMNS.map(([header]) => header);

/** @param linksOf Gives the public addresses of a product's images. */
export const catalogRows = (products, linksOf) =>
  products.map((p) => {
    const links = linksOf(p);
    return COLUMNS.map(([, read]) => read(p, links) ?? null);
  });

/** Quotes a cell, and stops spreadsheets from running text as a formula. The importer undoes both. */
function csvCell(value) {
  const text = typeof value === 'string' && /^[=+\-@]/.test(value) ? `'${value}` : String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const catalogCsv = (products, linksOf) =>
  [CATALOG_HEADERS, ...catalogRows(products, linksOf)].map((row) => row.map(csvCell).join(',')).join('\r\n');
