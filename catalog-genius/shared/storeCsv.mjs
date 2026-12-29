import { creditsHtml, descriptionHtml, isExportable } from './imageCredits.mjs';
import { brandOf, skuOf, stockOf, variantTable } from './productModel.mjs';

/** The Shopify and WooCommerce product files. The export screen and the server both use these. */
const SHOPIFY_COLUMNS = [
  'Handle', 'Title', 'Body (HTML)', 'Vendor', 'Product Category', 'Type', 'Tags', 'Published',
  'Option1 Name', 'Option1 Value', 'Option2 Name', 'Option2 Value', 'Option3 Name', 'Option3 Value',
  'Variant SKU', 'Variant Grams', 'Variant Inventory Tracker', 'Variant Inventory Qty', 'Variant Inventory Policy',
  'Variant Fulfillment Service', 'Variant Price', 'Variant Compare At Price', 'Variant Requires Shipping', 'Variant Taxable',
  'Variant Barcode', 'Gift Card', 'SEO Title', 'SEO Description', 'Image Src', 'Image Position', 'Image Alt Text', 'Status',
];

const escapeCell = (value) => {
  const str = String(value ?? '');
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};
const toCsv = (columns, rows) =>
  [columns, ...rows.map((row) => columns.map((c) => row[c]))].map((cells) => cells.map(escapeCell).join(',')).join('\n');

export const formatAmount = (paise) => (paise / 100).toFixed(2);
export const productTitle = (product) => String(product.generatedTitle || product.productNameInput || '').trim();
export const productType = (product) =>
  String(product.productType || '').trim() || String(product.generatedCategory || '').split('>').pop().trim();
const oneLine = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
export const seoTitle = (product) => oneLine(product.seoTitle || productTitle(product), 70);
export const seoDescription = (product) =>
  oneLine(product.seoDescription || product.shortDescription || product.generatedDescription, 160);

export const imageAlt = (product, img) => {
  const label = img.disclosure?.customerLabel || (img.originType === 'ai-generated' ? 'AI-Generated Image' : '');
  return oneLine(`${productTitle(product)}${img.angleLabel ? ` — ${img.angleLabel}` : ''}${label ? ` (${label})` : ''}`, 500);
};

const slug = (value) =>
  String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);

function handles() {
  const seen = new Set();
  return (product) => {
    const base = slug(productTitle(product)) || slug(product.id) || 'product';
    let handle = base;
    if (seen.has(handle)) handle = `${base}-${slug(product.id).slice(-8) || seen.size}`;
    while (seen.has(handle)) handle = `${handle}-2`;
    seen.add(handle);
    return handle;
  };
}

/** The regular and sale price of a store that knows both, such as WooCommerce. */
export function regularAndSale({ priceCents, compareAtPriceCents }) {
  if (priceCents <= 0) return { regular: '', sale: '' };
  return compareAtPriceCents > priceCents
    ? { regular: formatAmount(compareAtPriceCents), sale: formatAmount(priceCents) }
    : { regular: formatAmount(priceCents), sale: '' };
}

/** The address of a photo for a store, or the reason it has none. */
function resolveImage(product, img, { origin = '', signedUrlMap = {}, imageChecks = {} }) {
  const id = `${product.id}::${img.id}`;
  const check = imageChecks[id];
  if (check) return check.status === 'ready' ? { url: check.url } : { reason: check.reason };
  const cleanOrigin = origin.replace(/\/+$/, '');
  const url = String(signedUrlMap[id] || img.url || '').trim();
  if (/^https?:\/\//i.test(url)) return { url };
  if (!cleanOrigin) return { reason: 'It has no public web address.' };
  if (url.startsWith('/api/')) return { url: `${cleanOrigin}${url}` };
  if (product.isPublished && /^data:image\//i.test(url)) {
    return { url: `${cleanOrigin}/api/media/product/${encodeURIComponent(product.id)}/${encodeURIComponent(img.id)}` };
  }
  return { reason: 'It has no public web address while the product is a draft.' };
}

/** What both files need from each product, with everything that is left out named in a warning. */
function prepare(products, options) {
  const report = { warnings: [], errors: [], exportedImageCount: 0, skippedImageCount: 0, variantCount: 0 };
  const entries = [];
  for (const product of Array.isArray(products) ? products : []) {
    const name = `"${productTitle(product) || product.id}"`;
    if (!isExportable(product)) {
      report.warnings.push(`${name} is left out: a new photo has no confirmed rights. Confirm them under Image rights in the product editor.`);
      continue;
    }
    if (!productTitle(product)) {
      report.errors.push(`Product ${product.id} is left out: it has no title.`);
      continue;
    }
    const table = variantTable(product);
    if (table.problems.length) {
      report.errors.push(...table.problems.map((p) => `${name} is left out. ${p}`));
      continue;
    }
    report.warnings.push(...table.warnings.map((w) => `${name}: ${w}`));
    if (!brandOf(product)) report.warnings.push(`${name} has no brand.`);
    const priced = table.variants.every((v) => v.priceCents > 0);
    if (!priced) report.warnings.push(`${name} has no price${table.options.length ? ' on every variant' : ''}, so it is exported as a draft.`);

    const images = [];
    for (const img of product.images || []) {
      const { url, reason } = resolveImage(product, img, options);
      if (url) images.push({ img, url });
      else {
        report.skippedImageCount += 1;
        report.warnings.push(`${name}: the photo "${img.angleLabel || img.name || img.id}" is left out. ${reason}`);
      }
    }
    report.exportedImageCount += images.length;
    report.variantCount += table.variants.length;
    entries.push({ product, ...table, images, active: Boolean(product.isPublished) && priced });
  }
  if (/^https?:\/\/(?:127\.0\.0\.1|localhost)/i.test(options.origin || '') && report.exportedImageCount) {
    report.warnings.push('The photo addresses point to this computer. Export from the live site so that stores can open them.');
  }
  report.warnings = [...new Set(report.warnings)];
  if (!entries.length && !report.errors.length && report.warnings.length) report.errors.push(report.warnings[0]);
  return { entries, report };
}

function result(csv, entries, report) {
  return {
    csv,
    productCount: entries.length,
    exportedImageCount: report.exportedImageCount,
    skippedInlineImageCount: report.skippedImageCount,
    warnings: report.warnings,
    validation: {
      valid: report.errors.length === 0 && entries.length > 0,
      productsIncluded: entries.length,
      variantsIncluded: report.variantCount,
      imagesIncluded: report.exportedImageCount,
      imagesLeftOut: report.skippedImageCount,
      errors: report.errors,
      warnings: report.warnings,
    },
  };
}

export function buildShopifyCsv(products, options = {}) {
  const { entries, report } = prepare(products, options);
  const handleOf = handles();
  const rows = [];
  for (const { product, options: optionList, variants, images, active } of entries) {
    const handle = handleOf(product);
    for (let i = 0; i < Math.max(variants.length, images.length, 1); i++) {
      const row = { Handle: handle };
      if (i === 0) {
        Object.assign(row, {
          Title: productTitle(product),
          'Body (HTML)': descriptionHtml(product),
          Vendor: brandOf(product),
          'Product Category': product.generatedCategory || '',
          Type: productType(product),
          Tags: (product.generatedTags || []).join(', '),
          Published: active ? 'true' : 'false',
          'Option1 Name': optionList[0]?.name || 'Title',
          'Option2 Name': optionList[1]?.name,
          'Option3 Name': optionList[2]?.name,
          'Gift Card': 'false',
          'SEO Title': seoTitle(product),
          'SEO Description': seoDescription(product),
          Status: active ? 'active' : 'draft',
        });
      }
      const v = variants[i];
      if (v) {
        Object.assign(row, {
          'Option1 Value': v.options[0]?.value || 'Default Title',
          'Option2 Value': v.options[1]?.value,
          'Option3 Value': v.options[2]?.value,
          'Variant SKU': v.sku,
          'Variant Grams': v.weightGrams,
          'Variant Inventory Tracker': 'shopify',
          'Variant Inventory Qty': v.stockQty,
          'Variant Inventory Policy': 'deny',
          'Variant Fulfillment Service': 'manual',
          'Variant Price': v.priceCents > 0 ? formatAmount(v.priceCents) : '',
          'Variant Compare At Price': v.compareAtPriceCents > v.priceCents ? formatAmount(v.compareAtPriceCents) : '',
          'Variant Requires Shipping': 'true',
          'Variant Taxable': 'true',
          'Variant Barcode': v.barcode,
        });
      }
      if (images[i]) {
        Object.assign(row, { 'Image Src': images[i].url, 'Image Position': i + 1, 'Image Alt Text': imageAlt(product, images[i].img) });
      }
      rows.push(row);
    }
  }
  return result(toCsv(SHOPIFY_COLUMNS, rows), entries, report);
}

/** WooCommerce splits these cells at commas, so a comma inside a value needs a backslash. */
const wooList = (values) => values.map((v) => String(v).replace(/,/g, '\\,')).join(', ');

/** WooCommerce links variations to their product by SKU, so the product must have one of its own. */
export function wooParentSku(product, variants) {
  const sku = skuOf(product);
  return sku && !variants.some((v) => v.sku.toLowerCase() === sku.toLowerCase()) ? sku : String(product.id);
}

export function buildWooCommerceCsv(products, options = {}) {
  const { entries, report } = prepare(products, options);
  const slots = [1, 2, 3].slice(0, Math.max(2, ...entries.map((e) => e.options.length)));
  const columns = [
    'ID', 'Type', 'SKU', 'Name', 'Published', 'Is featured?', 'Visibility in catalog', 'Short description', 'Description',
    'In stock?', 'Stock', 'Regular price', 'Sale price', 'Categories', 'Tags', 'Images', 'Parent', 'Brands',
    ...slots.flatMap((n) => [`Attribute ${n} name`, `Attribute ${n} value(s)`, `Attribute ${n} visible`, `Attribute ${n} global`]),
    'Meta: _yoast_wpseo_title', 'Meta: _yoast_wpseo_metadesc',
  ];
  const rows = [];
  for (const { product, options: optionList, variants, images, active } of entries) {
    const variable = optionList.length > 0;
    const sku = variable ? wooParentSku(product, variants) : skuOf(product);
    const single = regularAndSale(variants[0]);
    const inStock = variants.some((v) => v.stockQty > 0) ? 1 : 0;
    rows.push({
      Type: variable ? 'variable' : 'simple',
      SKU: sku,
      Name: productTitle(product),
      Published: active ? 1 : -1,
      'Is featured?': 0,
      'Visibility in catalog': 'visible',
      'Short description': product.shortDescription || String(product.generatedDescription || '').slice(0, 160),
      Description: [product.generatedDescription, creditsHtml(product)].filter(Boolean).join('\n\n'),
      'In stock?': inStock,
      Stock: variable ? '' : stockOf(product),
      'Regular price': variable ? '' : single.regular,
      'Sale price': variable ? '' : single.sale,
      Categories: wooList([String(product.generatedCategory || '').replace(/\s*>\s*/g, ' > ')].filter(Boolean)),
      Tags: wooList(product.generatedTags || []),
      Images: images.map((i) => i.url.replace(/,/g, '%2C')).join(', '),
      Brands: wooList([brandOf(product)].filter(Boolean)),
      ...Object.fromEntries(optionList.flatMap((o, i) => [
        [`Attribute ${i + 1} name`, o.name],
        [`Attribute ${i + 1} value(s)`, wooList(o.values)],
        [`Attribute ${i + 1} visible`, 1],
        [`Attribute ${i + 1} global`, 0],
      ])),
      'Meta: _yoast_wpseo_title': seoTitle(product),
      'Meta: _yoast_wpseo_metadesc': seoDescription(product),
    });
    if (!variable) continue;
    for (const v of variants) {
      const { regular, sale } = regularAndSale(v);
      rows.push({
        Type: 'variation',
        SKU: v.sku,
        Name: `${productTitle(product)} - ${v.options.map((o) => o.value).join(', ')}`,
        Published: 1,
        'Is featured?': 0,
        'Visibility in catalog': 'visible',
        'In stock?': v.stockQty > 0 ? 1 : 0,
        Stock: v.stockQty,
        'Regular price': regular,
        'Sale price': sale,
        Parent: sku,
        ...Object.fromEntries(v.options.flatMap((o, i) => [
          [`Attribute ${i + 1} name`, o.name],
          [`Attribute ${i + 1} value(s)`, wooList([o.value])],
          [`Attribute ${i + 1} global`, 0],
        ])),
      });
    }
  }
  return result(toCsv(columns, rows), entries, report);
}
