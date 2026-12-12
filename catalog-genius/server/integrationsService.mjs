function normalizeShopifyDomain(raw) {
  let domain = String(raw || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  if (!domain) return '';
  if (!domain.includes('.')) domain = `${domain}.myshopify.com`;
  return domain;
}

function normalizeWooUrl(raw) {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) return `https://${clean}`;
  return clean;
}

function maskSecret(val) {
  const s = String(val || '');
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

export function sanitizeIntegrationForClient(rec) {
  if (!rec) return null;
  const creds = rec.credentials || {};
  return {
    provider: rec.provider,
    storeUrl: rec.storeUrl,
    connected: Boolean(rec.connected),
    storeName: rec.storeName || null,
    lastTestedAt: rec.lastTestedAt || null,
    lastExportAt: rec.lastExportAt || null,
    lastError: rec.lastError || null,
    maskedCredential: maskSecret(creds.accessToken || creds.consumerKey),
    updatedAt: rec.updatedAt,
  };
}

export async function testShopifyConnection({ storeDomain, accessToken }) {
  const domain = normalizeShopifyDomain(storeDomain);
  const token = String(accessToken || '').trim();
  if (!domain || !/^[a-z0-9.-]+\.myshopify\.com$/i.test(domain)) {
    throw Object.assign(
      new Error('Valid Shopify store domain required (e.g., my-store.myshopify.com).'),
      { statusCode: 400 }
    );
  }
  if (!token) {
    throw Object.assign(new Error('Shopify Admin API access token is required.'), {
      statusCode: 400,
    });
  }

  const res = await fetch(`https://${domain}/admin/api/2024-10/shop.json`, {
    headers: {
      'X-Shopify-Access-Token': token,
      'Content-Type': 'application/json',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.shop) {
    throw Object.assign(
      new Error(
        data.errors
          ? `Shopify API rejected credentials: ${JSON.stringify(data.errors)}`
          : `Shopify connection failed (HTTP ${res.status}).`
      ),
      { statusCode: res.status === 401 || res.status === 403 ? 401 : 502 }
    );
  }

  return {
    storeUrl: domain,
    storeName: data.shop.name || domain,
    currency: data.shop.currency || 'INR',
  };
}

export async function importShopifyProducts({ storeDomain, accessToken, limit = 15 }) {
  const domain = normalizeShopifyDomain(storeDomain);
  const token = String(accessToken || '').trim();
  const res = await fetch(
    `https://${domain}/admin/api/2024-10/products.json?limit=${Math.min(50, Math.max(1, limit))}`,
    {
      headers: {
        'X-Shopify-Access-Token': token,
        'Content-Type': 'application/json',
      },
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(data.products)) {
    throw Object.assign(new Error(`Shopify import failed (HTTP ${res.status}).`), {
      statusCode: 502,
    });
  }
  return data.products.map((sp) => ({
    externalId: String(sp.id),
    title: sp.title || 'Shopify Product',
    description: String(sp.body_html || '').replace(/<[^>]+>/g, ' ').trim(),
    category: sp.product_type || 'Shopify Import',
    brand: sp.vendor || '',
    tags: String(sp.tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    price: sp.variants?.[0]?.price || '0.00',
    sku: sp.variants?.[0]?.sku || `SHP-${sp.id}`,
    stockQty: sp.variants?.[0]?.inventory_quantity ?? 1,
    images: (sp.images || []).slice(0, 5).map((img, i) => ({
      id: `shp-img-${sp.id}-${img.id}`,
      name: `shopify-${img.id}.jpg`,
      url: img.src,
      angleLabel: i === 0 ? 'Primary Imported Photo' : `Angle ${i + 1}`,
      isPrimary: i === 0,
    })),
    isPublished: sp.status === 'active',
  }));
}

export async function testWooCommerceConnection({ storeUrl, consumerKey, consumerSecret }) {
  const url = normalizeWooUrl(storeUrl);
  const key = String(consumerKey || '').trim();
  const secret = String(consumerSecret || '').trim();
  if (!url || !/^https?:\/\/[a-z0-9.-]+/i.test(url)) {
    throw Object.assign(new Error('Enter a valid WooCommerce store URL (https://...).'), {
      statusCode: 400,
    });
  }
  if (!key || !secret) {
    throw Object.assign(
      new Error('WooCommerce Consumer Key and Consumer Secret are required.'),
      { statusCode: 400 }
    );
  }

  const auth = Buffer.from(`${key}:${secret}`).toString('base64');
  const res = await fetch(`${url}/wp-json/wc/v3/products?per_page=1`, {
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw Object.assign(
      new Error(
        data?.message
          ? `WooCommerce API error: ${data.message}`
          : `WooCommerce connection failed (HTTP ${res.status}).`
      ),
      { statusCode: res.status === 401 || res.status === 403 ? 401 : 502 }
    );
  }
  return { storeUrl: url, storeName: new URL(url).hostname };
}

export async function exportProductsToWooCommerce({
  storeUrl,
  consumerKey,
  consumerSecret,
  products,
  publishStatus = 'draft',
}) {
  const url = normalizeWooUrl(storeUrl);
  const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const exported = [];
  const errors = [];

  for (const product of products) {
    try {
      const priceNum =
        typeof product.priceCents === 'number' && product.priceCents > 0
          ? (product.priceCents / 100).toFixed(2)
          : Number(String(product.askingPrice || '').replace(/[^0-9.]/g, '') || 0).toFixed(2);
      const images = (product.images || [])
        .filter((i) => /^https?:\/\//i.test(i.url))
        .map((i) => ({ src: i.url, alt: `${product.generatedTitle} — ${i.angleLabel}` }));

      const payload = {
        name: product.generatedTitle || product.productNameInput,
        type: 'simple',
        regular_price: priceNum,
        description: product.generatedDescription || '',
        short_description: product.shortDescription || product.generatedTitle || '',
        sku: product.sku || product.id,
        manage_stock: true,
        stock_quantity: product.stockQty ?? 1,
        status: publishStatus === 'publish' ? 'publish' : 'draft',
        images,
      };

      const res = await fetch(`${url}/wp-json/wc/v3/products`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.id) {
        errors.push({
          productId: product.id,
          title: product.generatedTitle,
          error: out.message || `WooCommerce HTTP ${res.status}`,
        });
      } else {
        exported.push({
          productId: product.id,
          wooProductId: out.id,
          title: out.name,
          permalink: out.permalink || `${url}/?p=${out.id}`,
        });
      }
    } catch (err) {
      errors.push({
        productId: product.id,
        title: product.generatedTitle,
        error: err instanceof Error ? err.message : 'Network error',
      });
    }
  }
  return { exported, errors };
}
