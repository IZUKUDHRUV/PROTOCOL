import { ProductListing, ProductVariant } from '../types/catalog';

const SHOPIFY_HEADERS = [
  'Handle',
  'Title',
  'Body (HTML)',
  'Vendor',
  'Product Category',
  'Type',
  'Tags',
  'Published',
  'Option1 Name',
  'Option1 Value',
  'Option2 Name',
  'Option2 Value',
  'Option3 Name',
  'Option3 Value',
  'Variant SKU',
  'Variant Grams',
  'Variant Inventory Tracker',
  'Variant Inventory Qty',
  'Variant Inventory Policy',
  'Variant Fulfillment Service',
  'Variant Price',
  'Variant Compare At Price',
  'Variant Requires Shipping',
  'Variant Taxable',
  'Variant Barcode',
  'Image Src',
  'Image Position',
  'Image Alt Text',
  'Gift Card',
  'SEO Title',
  'SEO Description',
  'Status',
];

const WOO_HEADERS = [
  'ID',
  'Type',
  'SKU',
  'Name',
  'Published',
  'Is featured?',
  'Visibility in catalog',
  'Short description',
  'Description',
  'In stock?',
  'Stock',
  'Regular price',
  'Sale price',
  'Categories',
  'Tags',
  'Images',
];

function csvEscape(value: string | number | boolean | undefined | null): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function slugifyHandle(title: string, fallbackId: string): string {
  const slug = String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || fallbackId;
}

export function formatShopifyPrice(askingPrice: string, priceCents?: number): string {
  if (typeof priceCents === 'number' && priceCents > 0) {
    return (priceCents / 100).toFixed(2);
  }
  const num = Number(String(askingPrice || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) && num > 0 ? num.toFixed(2) : '0.00';
}

function descriptionToHtml(text: string): string {
  const escaped = String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

function isPublicHttpUrl(url: string): boolean {
  return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(String(url || '').trim());
}

export interface CsvValidationSummary {
  valid: boolean;
  productsCount: number;
  variantsCount: number;
  imagesCount: number;
  rowsCount: number;
  skippedInlineImageCount: number;
  errors: string[];
  warnings: string[];
}

export function validateShopifyCsv(products: ProductListing[]): CsvValidationSummary {
  const errors: string[] = [];
  const warnings: string[] = [];
  const seenHandles = new Map<string, string>();
  let variantsCount = 0;
  let imagesCount = 0;
  let skippedInlineImageCount = 0;

  if (!Array.isArray(products) || products.length === 0) {
    errors.push('Select at least one product to export.');
  }

  for (const product of products || []) {
    const title = String(product.generatedTitle || product.productNameInput || '').trim();
    const handle = slugifyHandle(title, product.id);
    if (!title) {
      errors.push(`Product "${product.id}" is missing a required Title.`);
    }
    if (!/^[a-z0-9-]+$/i.test(handle)) {
      errors.push(`Product "${title || product.id}" produced an invalid Shopify Handle "${handle}".`);
    }
    if (seenHandles.has(handle)) {
      warnings.push(
        `Duplicate Handle "${handle}" detected ("${title}" and "${seenHandles.get(handle)}"). Rename one title to avoid Shopify row merge.`
      );
    } else {
      seenHandles.set(handle, title || product.id);
    }

    const price = Number(formatShopifyPrice(product.askingPrice, product.priceCents));
    if (!Number.isFinite(price) || price <= 0) {
      warnings.push(`Product "${title || product.id}" has zero or non-numeric Variant Price.`);
    }

    const variants =
      Array.isArray(product.variants) && product.variants.length > 0
        ? product.variants
        : [{ id: 'default' }];
    variantsCount += variants.length;

    const allImgs = product.images || [];
    const publicImgs = allImgs.filter((img) => isPublicHttpUrl(img.url));
    const skipped = allImgs.length - publicImgs.length;
    skippedInlineImageCount += skipped;
    imagesCount += publicImgs.length;

    if (skipped > 0) {
      warnings.push(
        `"${title || product.id}": skipped ${skipped} private/inline image(s) because Shopify CSV Image Src requires public HTTPS URLs.`
      );
    }
  }

  const { csv } = buildShopifyCsv(products || []);
  const lines = csv.split('\r\n').filter((l) => l.length > 0);
  if (lines.length === 0 || !lines[0].startsWith('Handle,Title,')) {
    errors.push('Shopify CSV header verification failed.');
  }

  return {
    valid: errors.length === 0,
    productsCount: (products || []).length,
    variantsCount,
    imagesCount,
    rowsCount: Math.max(0, lines.length - 1),
    skippedInlineImageCount,
    errors,
    warnings,
  };
}

export function buildShopifyCsv(products: ProductListing[]): {
  csv: string;
  skippedInlineImageCount: number;
} {
  const rows: string[] = [SHOPIFY_HEADERS.map(csvEscape).join(',')];
  let skippedInlineImageCount = 0;

  for (const product of products) {
    const title = product.generatedTitle || product.productNameInput;
    const handle = slugifyHandle(title, product.id);
    const brandAttr =
      product.brand ||
      product.attributes.find((a) => /brand|vendor|maker/i.test(a.key))?.value;
    const skuAttr =
      product.sku ||
      product.attributes.find((a) => /sku|serial|style/i.test(a.key))?.value;
    const vendor = brandAttr || 'Catalog Genius';
    const category = product.generatedCategory || '';
    const type = product.productType || category.split('>').pop()?.trim() || 'General';
    const basePrice = formatShopifyPrice(product.askingPrice, product.priceCents);
    const baseQty = product.stockQty ?? 1;
    const isPublished = Boolean(product.isPublished);
    const status = isPublished ? 'active' : 'draft';
    const seoTitle = product.seoTitle || title.slice(0, 70);
    const seoDesc =
      product.seoDescription ||
      (product.shortDescription || product.generatedDescription || '').replace(/\s+/g, ' ').slice(0, 160);

    // Shopify CSV Image Src must be publicly accessible HTTPS URLs (never local paths or data: URIs)
    const publicImages = (product.images || []).filter((img) => isPublicHttpUrl(img.url));
    skippedInlineImageCount += (product.images || []).length - publicImages.length;

    const variants: ProductVariant[] =
      Array.isArray(product.variants) && product.variants.length > 0
        ? product.variants
        : [
            {
              id: 'default',
              option1Name: 'Title',
              option1Value: 'Default Title',
              sku: skuAttr || product.id,
              price: basePrice,
              grams: product.weightGrams || undefined,
              inventoryQty: baseQty,
            },
          ];

    const maxExtraRows = Math.max(variants.length, publicImages.length, 1);

    for (let r = 0; r < maxExtraRows; r += 1) {
      const variant = variants[r];
      const img = publicImages[r];
      const isFirst = r === 0;

      const rowCells = [
        handle,
        isFirst ? title : '',
        isFirst ? descriptionToHtml(product.generatedDescription) : '',
        isFirst ? vendor : '',
        isFirst ? category : '',
        isFirst ? type : '',
        isFirst ? (product.generatedTags || []).join(', ') : '',
        isFirst ? (isPublished ? 'TRUE' : 'FALSE') : '',
        variant ? variant.option1Name || (variants.length === 1 ? 'Title' : 'Option 1') : '',
        variant ? variant.option1Value || (variants.length === 1 ? 'Default Title' : '') : '',
        variant ? variant.option2Name || '' : '',
        variant ? variant.option2Value || '' : '',
        variant ? variant.option3Name || '' : '',
        variant ? variant.option3Value || '' : '',
        variant ? variant.sku || '' : '',
        variant ? (variant.grams ? String(variant.grams) : '') : '',
        variant ? 'shopify' : '',
        variant ? String(variant.inventoryQty ?? baseQty) : '',
        variant ? 'deny' : '',
        variant ? 'manual' : '',
        variant ? formatShopifyPrice(variant.price || basePrice, variant.price ? undefined : product.priceCents) : '',
        variant?.compareAtPrice ? formatShopifyPrice(variant.compareAtPrice) : '',
        variant ? 'TRUE' : '',
        variant ? 'TRUE' : '',
        variant?.barcode || '',
        img ? img.url : '',
        img ? r + 1 : '',
        img ? `${title} — ${img.angleLabel || `Photo ${r + 1}`}` : '',
        isFirst ? 'FALSE' : '',
        isFirst ? seoTitle : '',
        isFirst ? seoDesc : '',
        isFirst ? status : '',
      ];
      rows.push(rowCells.map(csvEscape).join(','));
    }
  }

  return {
    csv: rows.join('\r\n'),
    skippedInlineImageCount,
  };
}

export function buildWooCommerceCsv(products: ProductListing[]): {
  csv: string;
  skippedInlineImageCount: number;
} {
  const rows: string[] = [WOO_HEADERS.map(csvEscape).join(',')];
  let skippedInlineImageCount = 0;

  for (const product of products) {
    const title = product.generatedTitle || product.productNameInput;
    const skuAttr =
      product.sku ||
      product.attributes.find((a) => /sku|serial|style/i.test(a.key))?.value ||
      product.id;
    const price = formatShopifyPrice(product.askingPrice, product.priceCents);
    const qty = product.stockQty ?? 1;
    const isPublished = Boolean(product.isPublished);
    const publicImages = (product.images || []).filter((img) => isPublicHttpUrl(img.url));
    skippedInlineImageCount += (product.images || []).length - publicImages.length;

    rows.push(
      [
        '',
        product.variants && product.variants.length > 1 ? 'variable' : 'simple',
        skuAttr,
        title,
        isPublished ? 1 : 0,
        0,
        'visible',
        product.shortDescription || title,
        product.generatedDescription || '',
        qty > 0 ? 1 : 0,
        qty,
        price,
        '',
        product.generatedCategory || 'Featured Catalog',
        (product.generatedTags || []).join(', '),
        publicImages.map((i) => i.url).join(', '),
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  return {
    csv: rows.join('\r\n'),
    skippedInlineImageCount,
  };
}

export function downloadShopifyCsv(products: ProductListing[], filename = 'shopify-products.csv') {
  const { csv, skippedInlineImageCount } = buildShopifyCsv(products);
  const bomCsv = `\uFEFF${csv}`;
  const blob = new Blob([bomCsv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { skippedInlineImageCount };
}

export function downloadWooCommerceCsv(
  products: ProductListing[],
  filename = 'woocommerce-products.csv'
) {
  const { csv, skippedInlineImageCount } = buildWooCommerceCsv(products);
  const bomCsv = `\uFEFF${csv}`;
  const blob = new Blob([bomCsv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { skippedInlineImageCount };
}
