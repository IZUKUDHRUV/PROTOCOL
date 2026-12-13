import { ProductListing } from '../types/catalog';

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
  'Variant SKU',
  'Variant Inventory Qty',
  'Variant Inventory Policy',
  'Variant Fulfillment Service',
  'Variant Price',
  'Variant Requires Shipping',
  'Variant Taxable',
  'Image Src',
  'Image Position',
  'Image Alt Text',
  'Status',
];

function csvEscape(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function slugifyHandle(title: string, fallbackId: string): string {
  const slug = title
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
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

export function buildShopifyCsv(products: ProductListing[]): {
  csv: string;
  skippedInlineImageCount: number;
} {
  const rows: string[] = [SHOPIFY_HEADERS.map(csvEscape).join(',')];
  let skippedInlineImageCount = 0;

  for (const product of products) {
    const handle = slugifyHandle(product.generatedTitle || product.productNameInput, product.id);
    const brandAttr = product.attributes.find((a) =>
      /brand|vendor|maker/i.test(a.key)
    )?.value;
    const skuAttr = product.attributes.find((a) => /sku|serial|style/i.test(a.key))?.value;
    const vendor = brandAttr || 'Catalog Genius';
    const type = product.generatedCategory.split('>').pop()?.trim() || 'General';
    const price = formatShopifyPrice(product.askingPrice, product.priceCents);
    const qty = product.stockQty ?? 1;
    const isPublished = Boolean(product.isPublished);
    const status = isPublished ? 'active' : 'draft';

    // Shopify CSV Image Src requires public HTTP(S) URLs (inline data: URIs are pushed via Shopify Admin API)
    const publicImages = product.images.filter((img) => /^https?:\/\//i.test(img.url));
    skippedInlineImageCount += product.images.length - publicImages.length;

    const firstImg = publicImages[0];
    rows.push(
      [
        handle,
        product.generatedTitle,
        descriptionToHtml(product.generatedDescription),
        vendor,
        product.generatedCategory,
        type,
        product.generatedTags.join(', '),
        isPublished ? 'TRUE' : 'FALSE',
        'Title',
        'Default Title',
        skuAttr || product.id,
        qty,
        'deny',
        'manual',
        price,
        'TRUE',
        'TRUE',
        firstImg ? firstImg.url : '',
        firstImg ? 1 : '',
        firstImg ? `${product.generatedTitle} — ${firstImg.angleLabel}` : '',
        status,
      ]
        .map(csvEscape)
        .join(',')
    );

    // Additional image rows for Shopify CSV
    for (let i = 1; i < publicImages.length; i++) {
      const img = publicImages[i];
      rows.push(
        [
          handle,
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          img.url,
          i + 1,
          `${product.generatedTitle} — ${img.angleLabel}`,
          '',
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }

  return {
    csv: rows.join('\r\n'),
    skippedInlineImageCount,
  };
}

export function downloadShopifyCsv(products: ProductListing[], filename = 'shopify-products.csv') {
  const { csv, skippedInlineImageCount } = buildShopifyCsv(products);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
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
