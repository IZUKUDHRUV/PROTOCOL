import { resolvePriceCents } from '../shared/price.mjs';
import { productCredits, publishingBlock } from './services/imageRights.mjs';

function normalizeStoreDomain(rawDomain) {
  let domain = String(rawDomain || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  if (!domain) return '';
  if (!domain.includes('.')) {
    domain = `${domain}.myshopify.com`;
  }
  return domain;
}

function formatShopifyPrice(product) {
  return (resolvePriceCents(product) / 100).toFixed(2);
}

function descriptionToHtml(text) {
  const escaped = String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

function bodyHtml(description, product) {
  const credits = productCredits(product);
  return descriptionToHtml(description) + (credits.length ? descriptionToHtml(`Image credits:\n${credits.join('\n')}`) : '');
}

function csvEscape(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toHandle(value) {
  return String(value || 'product')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'product';
}

export function buildShopifyCsv(products = []) {
  const headers = [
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
    'Variant Price',
    'Image Src',
    'Image Position',
    'Image Alt Text',
    'SEO Title',
    'SEO Description',
    'Status',
  ];
  const rows = [headers.join(',')];

  for (const product of Array.isArray(products) ? products : []) {
    const title = String(product?.generatedTitle || product?.productNameInput || 'Untitled Product').trim();
    const handle = toHandle(title || product?.id);
    const body = bodyHtml(product?.generatedDescription || product?.sellerNotes || '', product);
    const vendor = String(product?.vendor || 'Catalog Genius').trim();
    const category = String(product?.generatedCategory || '').trim();
    const tags = Array.isArray(product?.generatedTags) ? product.generatedTags.join(', ') : '';
    // A product without a price stays a draft in Shopify, even if it was published here.
    const isActive = product?.isPublished === true && resolvePriceCents(product) > 0;
    const price = formatShopifyPrice(product);
    const sku = String(product?.sku || '').trim();
    const images = Array.isArray(product?.images)
      ? product.images.filter((img) => /^https?:\/\//i.test(String(img?.url || '')))
      : [];

    const firstImg = images[0];
    rows.push(
      [
        handle,
        title,
        body,
        vendor,
        category,
        category,
        tags,
        isActive ? 'true' : 'false',
        'Title',
        'Default Title',
        sku,
        price,
        firstImg?.url || '',
        firstImg ? '1' : '',
        firstImg?.altText || title,
        product?.seoTitle || title,
        product?.seoDescription || '',
        isActive ? 'active' : 'draft',
      ]
        .map(csvEscape)
        .join(',')
    );

    for (let i = 1; i < images.length; i++) {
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
          images[i].url,
          String(i + 1),
          images[i].altText || title,
          '',
          '',
          '',
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }

  return rows.join('\n');
}

export async function exportProductsToShopify({
  storeDomain,
  accessToken,
  products,
  publishStatus = 'draft',
}) {
  const domain = normalizeStoreDomain(storeDomain || process.env.SHOPIFY_STORE_DOMAIN);
  const token = String(accessToken || process.env.SHOPIFY_ADMIN_TOKEN || '').trim();

  if (!domain || !/^[a-z0-9.-]+\.myshopify\.com$/i.test(domain)) {
    throw Object.assign(
      new Error('Enter a valid Shopify store domain (e.g., my-store.myshopify.com).'),
      { statusCode: 400 }
    );
  }
  if (!token) {
    throw Object.assign(
      new Error('Shopify Admin API access token (shpat_...) is required.'),
      { statusCode: 400 }
    );
  }
  if (!Array.isArray(products) || products.length === 0) {
    throw Object.assign(new Error('Select at least one product to export.'), { statusCode: 400 });
  }

  const exported = [];
  const errors = [];

  for (const product of products) {
    try {
      if (resolvePriceCents(product) <= 0) {
        throw new Error('Set a price above ₹0 before exporting this product.');
      }
      const rightsProblem = publishingBlock(product);
      if (rightsProblem) throw new Error(rightsProblem);
      const brandAttr = (product.attributes || []).find((a) =>
        /brand|vendor|maker/i.test(a.key)
      )?.value;
      const skuAttr = (product.attributes || []).find((a) =>
        /sku|serial|style/i.test(a.key)
      )?.value;

      const shopifyImages = [];
      for (const img of product.images || []) {
        const alt = `${product.generatedTitle} — ${img.angleLabel || 'Photo'}${
          img.originType === 'ai-generated' ? ' (AI-Generated Image)' : ''
        }`;
        if (/^https?:\/\//i.test(img.url)) {
          shopifyImages.push({ src: img.url, alt });
        } else if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(img.url)) {
          const base64 = img.url.split(',')[1];
          if (base64) {
            shopifyImages.push({
              attachment: base64,
              filename: img.name || 'product.png',
              alt,
            });
          }
        }
      }

      const payload = {
        product: {
          title: product.generatedTitle || product.productNameInput,
          body_html: bodyHtml(product.generatedDescription, product),
          vendor: brandAttr || 'Catalog Genius',
          product_type:
            String(product.generatedCategory || '').split('>').pop()?.trim() || 'General',
          tags: Array.isArray(product.generatedTags)
            ? product.generatedTags.join(', ')
            : '',
          status: publishStatus === 'active' ? 'active' : 'draft',
          variants: [
            {
              price: formatShopifyPrice(product),
              sku: skuAttr || product.id,
              inventory_management: 'shopify',
              inventory_quantity: product.stockQty ?? 1,
            },
          ],
          images: shopifyImages,
        },
      };

      const res = await fetch(`https://${domain}/admin/api/2024-10/products.json`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': token,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.product) {
        const msg =
          typeof data.errors === 'string'
            ? data.errors
            : data.errors
            ? JSON.stringify(data.errors)
            : `Shopify API error (${res.status})`;
        errors.push({ productId: product.id, title: product.generatedTitle, error: msg });
      } else {
        exported.push({
          productId: product.id,
          shopifyProductId: data.product.id,
          title: data.product.title,
          adminUrl: `https://${domain}/admin/products/${data.product.id}`,
        });
      }
    } catch (err) {
      errors.push({
        productId: product.id,
        title: product.generatedTitle,
        error: err instanceof Error ? err.message : 'Export request failed',
      });
    }
  }

  return { exported, errors };
}
