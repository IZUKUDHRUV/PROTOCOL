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

function formatShopifyPrice(askingPrice, priceCents) {
  if (typeof priceCents === 'number' && priceCents > 0) {
    return (priceCents / 100).toFixed(2);
  }
  const num = Number(String(askingPrice || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(num) && num > 0 ? num.toFixed(2) : '0.00';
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
          body_html: descriptionToHtml(product.generatedDescription),
          vendor: brandAttr || 'Catalog Genius',
          product_type:
            String(product.generatedCategory || '').split('>').pop()?.trim() || 'General',
          tags: Array.isArray(product.generatedTags)
            ? product.generatedTags.join(', ')
            : '',
          status: publishStatus === 'active' ? 'active' : 'draft',
          variants: [
            {
              price: formatShopifyPrice(product.askingPrice, product.priceCents),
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
