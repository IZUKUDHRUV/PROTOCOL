import { resolvePriceCents } from '../../shared/price.mjs';
import { ProductListing } from '../types/catalog';
import { creditsHtml, isExportable } from './imageRights';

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
  'Gift Card',
  'SEO Title',
  'SEO Description',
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
  return (resolvePriceCents({ askingPrice, priceCents }) / 100).toFixed(2);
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

export interface ShopifyCsvValidationSummary {
  valid: boolean;
  productsIncluded: number;
  variantsIncluded: number;
  imagesIncluded: number;
  errors: string[];
  warnings: string[];
}

export interface ShopifyCsvResult {
  csv: string;
  skippedInlineImageCount: number;
  exportedImageCount: number;
  warnings: string[];
  validation: ShopifyCsvValidationSummary;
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
  selected: ProductListing[],
  options?: ShopifyCsvOptions
): ShopifyCsvResult {
  const rows: string[] = [SHOPIFY_HEADERS.map(csvEscape).join(',')];
  const origin =
    options?.origin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
  const signedUrlMap = options?.signedUrlMap;
  let skippedInlineImageCount = 0;
  let exportedImageCount = 0;
  let variantsIncluded = 0;
  const warnings: string[] = [];
  const errors: string[] = [];
  const products = selected.filter(isExportable);
  for (const product of selected) {
    if (isExportable(product)) continue;
    warnings.push(
      `"${product.generatedTitle || product.id}" is left out: a new photo has no confirmed rights. Confirm them under Image rights in the product editor.`
    );
  }
  if (selected.length > 0 && products.length === 0) errors.push(warnings[0]);
  const seenHandles = new Set<string>();

  for (const product of products) {
    let handle = slugifyHandle(product.generatedTitle || product.productNameInput, product.id);
    if (seenHandles.has(handle)) {
      handle = `${handle}-${product.id.slice(-4).toLowerCase()}`;
    }
    seenHandles.add(handle);

    const brandAttr =
      product.vendor ||
      product.attributes.find((a) => /brand|vendor|maker/i.test(a.key))?.value;
    const skuAttr =
      product.sku ||
      product.attributes.find((a) => /sku|serial|style/i.test(a.key))?.value;
    const vendor = brandAttr || 'Catalog Genius';
    const type =
      product.productType || product.generatedCategory.split('>').pop()?.trim() || 'General';
    const basePrice = formatShopifyPrice(product.askingPrice, product.priceCents);
    const compareAtPrice =
      typeof product.compareAtPriceCents === 'number' && product.compareAtPriceCents > 0
        ? (product.compareAtPriceCents / 100).toFixed(2)
        : '';
    const baseQty = product.stockQty ?? 1;
    const baseGrams = product.weightGrams ?? 0;
    const isPublished = Boolean(product.isPublished);
    const status = isPublished ? 'active' : 'draft';
    const seoTitle = (product.seoTitle || product.generatedTitle || '').slice(0, 70);
    const seoDescription = (
      product.seoDescription ||
      product.shortDescription ||
      product.generatedDescription ||
      ''
    )
      .replace(/\s+/g, ' ')
      .slice(0, 160);

    if (!product.generatedTitle?.trim()) {
      errors.push(`Product "${product.id}" is missing a Title.`);
    }
    if (Number(basePrice) <= 0) {
      warnings.push(`"${product.generatedTitle || product.id}" has a ₹0.00 price.`);
    }
    if (/^(?:127\.0\.0\.1|localhost)/i.test(origin?.replace(/^https?:\/\//i, '') || '')) {
      warnings.push(
        'Localhost image URLs detected — deploy to HTTPS before importing directly into Shopify.'
      );
    }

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

    const variantList =
      Array.isArray(product.variants) && product.variants.length > 0
        ? product.variants
        : [
            {
              id: 'default',
              option1Name: 'Title',
              option1Value: 'Default Title',
              sku: skuAttr || product.id,
              priceCents: product.priceCents,
              compareAtPriceCents: product.compareAtPriceCents,
              stockQty: baseQty,
              weightGrams: baseGrams,
              barcode: '',
            },
          ];

    variantsIncluded += variantList.length;

    const firstVariant = variantList[0];
    const firstImg = publicImages[0];
    const firstVariantPrice =
      typeof firstVariant.priceCents === 'number' && firstVariant.priceCents > 0
        ? (firstVariant.priceCents / 100).toFixed(2)
        : basePrice;
    const firstVariantCompare =
      typeof firstVariant.compareAtPriceCents === 'number' && firstVariant.compareAtPriceCents > 0
        ? (firstVariant.compareAtPriceCents / 100).toFixed(2)
        : compareAtPrice;

    rows.push(
      [
        handle,
        product.generatedTitle,
        descriptionToHtml(product.generatedDescription) + creditsHtml(product),
        vendor,
        product.generatedCategory,
        type,
        product.generatedTags.join(', '),
        isPublished ? 'TRUE' : 'FALSE',
        firstVariant.option1Name || 'Title',
        firstVariant.option1Value || 'Default Title',
        firstVariant.option2Name || '',
        firstVariant.option2Value || '',
        '',
        '',
        firstVariant.sku || skuAttr || product.id,
        firstVariant.weightGrams ?? baseGrams,
        'shopify',
        firstVariant.stockQty ?? baseQty,
        'deny',
        'manual',
        firstVariantPrice,
        firstVariantCompare,
        'TRUE',
        'TRUE',
        firstVariant.barcode || '',
        'FALSE',
        seoTitle,
        seoDescription,
        firstImg ? firstImg.resolvedUrl : '',
        firstImg ? 1 : '',
        firstImg
          ? `${product.generatedTitle} — ${firstImg.img.angleLabel}${
              firstImg.img.disclosure?.customerLabel
                ? ` (${firstImg.img.disclosure.customerLabel})`
                : ''
            }`
          : '',
        status,
      ]
        .map(csvEscape)
        .join(',')
    );

    const maxExtraRows = Math.max(variantList.length - 1, publicImages.length - 1);
    for (let i = 1; i <= maxExtraRows; i++) {
      const v = variantList[i];
      const imgEntry = publicImages[i];
      const vPrice = v
        ? typeof v.priceCents === 'number' && v.priceCents > 0
          ? (v.priceCents / 100).toFixed(2)
          : basePrice
        : '';
      const vCompare =
        v && typeof v.compareAtPriceCents === 'number' && v.compareAtPriceCents > 0
          ? (v.compareAtPriceCents / 100).toFixed(2)
          : '';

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
          v ? v.option1Value || '' : '',
          '',
          v ? v.option2Value || '' : '',
          '',
          '',
          v ? v.sku || '' : '',
          v ? v.weightGrams ?? baseGrams : '',
          v ? 'shopify' : '',
          v ? v.stockQty ?? baseQty : '',
          v ? 'deny' : '',
          v ? 'manual' : '',
          vPrice,
          vCompare,
          v ? 'TRUE' : '',
          v ? 'TRUE' : '',
          v ? v.barcode || '' : '',
          '',
          '',
          '',
          imgEntry ? imgEntry.resolvedUrl : '',
          imgEntry ? i + 1 : '',
          imgEntry ? `${product.generatedTitle} — ${imgEntry.img.angleLabel}` : '',
          '',
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }

  const dedupWarnings = Array.from(new Set(warnings));
  return {
    csv: rows.join('\r\n'),
    skippedInlineImageCount,
    exportedImageCount,
    warnings: dedupWarnings,
    validation: {
      valid: errors.length === 0 && products.length > 0,
      productsIncluded: products.length,
      variantsIncluded,
      imagesIncluded: exportedImageCount,
      errors,
      warnings: dedupWarnings,
    },
  };
}

export function downloadShopifyCsv(
  products: ProductListing[],
  filename = 'shopify-products.csv',
  options?: ShopifyCsvOptions
) {
  const { csv, skippedInlineImageCount, exportedImageCount, warnings, validation } =
    buildShopifyCsv(products, options);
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
  return { skippedInlineImageCount, exportedImageCount, warnings, validation };
}
