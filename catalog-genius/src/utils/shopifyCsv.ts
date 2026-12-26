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

export interface ShopifyCsvOptions {
  origin?: string;
  signedUrlMap?: Record<string, string>;
}

export interface ShopifyCsvResult {
  csv: string;
  skippedInlineImageCount: number;
  exportedImageCount: number;
  warnings: string[];
}

function resolveShopifyImageUrl(
  rawUrl: string,
  product: ProductListing,
  imageId: string,
  origin?: string,
  signedUrlMap?: Record<string, string>
): string | null {
  const signedOverride = signedUrlMap?.[`${product.id}::${imageId}`];
  if (signedOverride && /^https?:\/\//i.test(signedOverride)) {
    return signedOverride;
  }

  const url = String(rawUrl || '').trim();
  if (/^https?:\/\//i.test(url)) return url;

  const cleanOrigin = origin ? origin.replace(/\/+$/, '') : '';
  if (!cleanOrigin) return null;

  if (signedOverride && signedOverride.startsWith('/api/')) {
    return `${cleanOrigin}${signedOverride}`;
  }

  if (url.startsWith('/api/')) {
    return `${cleanOrigin}${url}`;
  }

  // For published products with inline uploaded images, map to public Catalog Genius media route
  if (product.isPublished && /^data:image\//i.test(url)) {
    return `${cleanOrigin}/api/media/product/${encodeURIComponent(product.id)}/${encodeURIComponent(imageId)}`;
  }

  return null;
}

export function buildShopifyCsv(
  products: ProductListing[],
  options?: ShopifyCsvOptions
): ShopifyCsvResult {
  const rows: string[] = [SHOPIFY_HEADERS.map(csvEscape).join(',')];
  const origin =
    options?.origin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
  const signedUrlMap = options?.signedUrlMap;
  let skippedInlineImageCount = 0;
  let exportedImageCount = 0;
  const warnings: string[] = [];
  const seenHandles = new Set<string>();

  for (const product of products) {
    let handle = slugifyHandle(product.generatedTitle || product.productNameInput, product.id);
    if (seenHandles.has(handle)) {
      handle = `${handle}-${product.id.slice(-4).toLowerCase()}`;
    }
    seenHandles.add(handle);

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

    const publicImages = product.images
      .map((img) => ({
        img,
        resolvedUrl: resolveShopifyImageUrl(img.url, product, img.id, origin, signedUrlMap),
      }))
      .filter((entry): entry is { img: typeof product.images[number]; resolvedUrl: string } =>
        Boolean(entry.resolvedUrl)
      );

    const skippedForProd = product.images.length - publicImages.length;
    skippedInlineImageCount += skippedForProd;
    exportedImageCount += publicImages.length;

    if (!isPublished && skippedForProd > 0) {
      warnings.push(
        `"${product.generatedTitle}" is a draft with inline images — publish it or use Shopify Admin API to push draft media.`
      );
    }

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
        firstImg ? firstImg.resolvedUrl : '',
        firstImg ? 1 : '',
        firstImg ? `${product.generatedTitle} — ${firstImg.img.angleLabel}` : '',
        status,
      ]
        .map(csvEscape)
        .join(',')
    );

    // Additional image rows for Shopify CSV
    for (let i = 1; i < publicImages.length; i++) {
      const { img, resolvedUrl } = publicImages[i];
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
          resolvedUrl,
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
    exportedImageCount,
    warnings,
  };
}

export function downloadShopifyCsv(
  products: ProductListing[],
  filename = 'shopify-products.csv',
  options?: ShopifyCsvOptions
) {
  const { csv, skippedInlineImageCount, exportedImageCount, warnings } = buildShopifyCsv(
    products,
    options
  );
  // Prepend UTF-8 BOM so Shopify & Excel decode ₹ and non-ASCII text accurately
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { skippedInlineImageCount, exportedImageCount, warnings };
}
