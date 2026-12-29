import { ProductListing } from '../types/catalog';
import { creditsHtml, isExportable } from './imageRights';
import { formatShopifyPrice, ShopifyCsvOptions } from './shopifyCsv';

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
  'Parent',
  'Attribute 1 name',
  'Attribute 1 value(s)',
  'Attribute 1 visible',
  'Attribute 1 global',
  'Meta: _yoast_wpseo_title',
  'Meta: _yoast_wpseo_metadesc',
];

function csvEscape(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function resolveImageUrl(
  rawUrl: string,
  product: ProductListing,
  imageId: string,
  origin?: string,
  signedUrlMap?: Record<string, string>
): string | null {
  const signedOverride = signedUrlMap?.[`${product.id}::${imageId}`];
  if (signedOverride && /^https?:\/\//i.test(signedOverride)) return signedOverride;
  const clean = String(rawUrl || '').trim();
  if (/^https?:\/\//i.test(clean)) return clean;
  const cleanOrigin = origin ? origin.replace(/\/+$/, '') : '';
  if (!cleanOrigin) return null;
  if (signedOverride && signedOverride.startsWith('/api/')) return `${cleanOrigin}${signedOverride}`;
  if (clean.startsWith('/api/')) return `${cleanOrigin}${clean}`;
  if (product.isPublished && /^data:image\//i.test(clean)) {
    return `${cleanOrigin}/api/media/product/${encodeURIComponent(product.id)}/${encodeURIComponent(imageId)}`;
  }
  return null;
}

export function buildWooCommerceCsv(
  selected: ProductListing[],
  options?: ShopifyCsvOptions
): { csv: string; exportedImageCount: number; productCount: number } {
  const rows: string[] = [WOO_HEADERS.map(csvEscape).join(',')];
  const origin =
    options?.origin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);
  const signedUrlMap = options?.signedUrlMap;
  let exportedImageCount = 0;
  const products = selected.filter(isExportable);

  for (const product of products) {
    const skuAttr =
      product.sku ||
      product.attributes.find((a) => /sku|serial|style/i.test(a.key))?.value ||
      product.id;
    const price = formatShopifyPrice(product.askingPrice, product.priceCents);
    const compareAt =
      typeof product.compareAtPriceCents === 'number' && product.compareAtPriceCents > 0
        ? (product.compareAtPriceCents / 100).toFixed(2)
        : '';
    const regularPrice = compareAt && Number(compareAt) > Number(price) ? compareAt : price;
    const salePrice = compareAt && Number(compareAt) > Number(price) ? price : '';

    const imageUrls = product.images
      .map((img) => resolveImageUrl(img.url, product, img.id, origin, signedUrlMap))
      .filter((u): u is string => Boolean(u));
    exportedImageCount += imageUrls.length;

    const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
    const optionName = hasVariants ? product.variants![0].option1Name || 'Variant' : '';
    const optionValues = hasVariants
      ? product.variants!.map((v) => v.option1Value).filter(Boolean).join(', ')
      : '';

    rows.push(
      [
        '',
        hasVariants ? 'variable' : 'simple',
        skuAttr,
        product.generatedTitle,
        product.isPublished ? 1 : 0,
        0,
        product.isPublished ? 'visible' : 'hidden',
        product.shortDescription || product.generatedDescription.slice(0, 160),
        [product.generatedDescription, creditsHtml(product)].filter(Boolean).join('\n\n'),
        (product.stockQty ?? 1) > 0 ? 1 : 0,
        product.stockQty ?? 1,
        regularPrice,
        salePrice,
        product.generatedCategory.replace(/\s*>\s*/g, ' > '),
        product.generatedTags.join(', '),
        imageUrls.join(', '),
        '',
        optionName,
        optionValues,
        hasVariants ? 1 : '',
        hasVariants ? 1 : '',
        (product.seoTitle || product.generatedTitle || '').slice(0, 70),
        (product.seoDescription || product.shortDescription || '').slice(0, 160),
      ]
        .map(csvEscape)
        .join(',')
    );

    if (hasVariants) {
      for (const v of product.variants!) {
        const vPrice =
          typeof v.priceCents === 'number' && v.priceCents > 0
            ? (v.priceCents / 100).toFixed(2)
            : regularPrice;
        rows.push(
          [
            '',
            'variation',
            v.sku || `${skuAttr}-${v.option1Value}`,
            `${product.generatedTitle} - ${v.option1Value}`,
            1,
            0,
            'visible',
            '',
            '',
            (v.stockQty ?? product.stockQty ?? 1) > 0 ? 1 : 0,
            v.stockQty ?? product.stockQty ?? 1,
            vPrice,
            '',
            '',
            '',
            '',
            skuAttr,
            v.option1Name || optionName,
            v.option1Value,
            '',
            1,
            '',
            '',
          ]
            .map(csvEscape)
            .join(',')
        );
      }
    }
  }

  return { csv: rows.join('\r\n'), exportedImageCount, productCount: products.length };
}

export function downloadWooCommerceCsv(
  products: ProductListing[],
  filename = 'woocommerce-products.csv',
  options?: ShopifyCsvOptions
) {
  const result = buildWooCommerceCsv(products, options);
  const blob = new Blob([`\uFEFF${result.csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return result;
}
