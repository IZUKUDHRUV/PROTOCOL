import { HttpError } from '../httpError.mjs';
import { quoteOrder, readCheckoutSettings } from './checkout.mjs';
import { checkProductImages } from './productImages.mjs';
import { exportProductsToShopify, normalizeShopDomain } from './shopifyPublish.mjs';
import { exportProductsToWooCommerce } from './wooPublish.mjs';

const text = (v) => String(v ?? '').trim();

/** Where stores download photos: PUBLIC_APP_URL, or the address the admin has this site open at. */
function publicOrigin(req, given) {
  const configured = text(process.env.PUBLIC_APP_URL);
  for (const address of [configured, given]) {
    try {
      const url = new URL(text(address));
      if (/^https?:$/.test(url.protocol)) return url.origin;
    } catch {
      // Not an address: the next one is tried.
    }
  }
  const host = text(req.headers['x-forwarded-host'] || req.headers.host);
  const proto = text(req.headers['x-forwarded-proto']).split(',')[0] || (/^(?:127\.0\.0\.1|localhost)/.test(host) ? 'http' : 'https');
  return `${proto}://${host}`;
}

/** Saved credentials are used only for the store they were saved for. */
export function shopifyCredentials(body = {}) {
  const savedDomain = text(process.env.SHOPIFY_STORE_DOMAIN);
  const savedToken = text(process.env.SHOPIFY_ADMIN_TOKEN);
  const storeDomain = normalizeShopDomain(text(body.storeDomain) || savedDomain);
  const same = savedDomain && normalizeShopDomain(savedDomain) === storeDomain;
  return { storeDomain, accessToken: text(body.accessToken) || (same ? savedToken : '') };
}

export function wooCredentials(body = {}) {
  const saved = { url: text(process.env.WOOCOMMERCE_STORE_URL), key: text(process.env.WOOCOMMERCE_CONSUMER_KEY), secret: text(process.env.WOOCOMMERCE_CONSUMER_SECRET) };
  const bare = (url) => url.replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
  const storeUrl = text(body.storeUrl) || saved.url;
  const given = { storeUrl, consumerKey: text(body.consumerKey), consumerSecret: text(body.consumerSecret) };
  if (given.consumerKey || given.consumerSecret || !saved.url || bare(storeUrl) !== bare(saved.url)) return given;
  return { storeUrl, consumerKey: saved.key, consumerSecret: saved.secret };
}

/**
 * The routes for store exports and checkout prices, shared by both backends.
 * @param listProducts () => every product
 * @param checkout { read(), write(settings), listOrders() }
 * @param saveStoreLink (productId, store: 'shopify' | 'woocommerce', link)
 * @param sources { studioStore, mediaStorage, network }
 */
export async function handleStoreRoute({ method, pathName, req, res, user, readBody, sendJson, listProducts, checkout, saveStoreLink, sources, storeServices = {} }) {
  const send = (status, data) => {
    sendJson(res, status, data);
    return true;
  };

  if (method === 'POST' && pathName === '/api/checkout/quote') {
    const body = await readBody(req);
    const products = await listProducts();
    const { lines: _lines, ...quote } = quoteOrder({
      body, user, settings: await checkout.read(), orders: await checkout.listOrders(),
      findProduct: (id) => products.find((p) => p.id === id),
    });
    return send(200, { quote });
  }

  const adminRoutes = ['/api/admin/checkout', '/api/admin/shopify/prepare-csv', '/api/admin/export-shopify', '/api/admin/export-woocommerce', '/api/admin/store-connections'];
  if (!adminRoutes.includes(pathName)) return false;
  if (user.role !== 'admin') return send(403, { error: 'Admin privileges required.' });

  if (pathName === '/api/admin/checkout') {
    if (method === 'GET') {
      const uses = {};
      for (const { couponCode } of await checkout.listOrders()) if (couponCode) uses[couponCode] = (uses[couponCode] || 0) + 1;
      return send(200, { settings: await checkout.read(), uses });
    }
    if (method === 'PUT') {
      const settings = readCheckoutSettings((await readBody(req))?.settings);
      await checkout.write(settings);
      return send(200, { settings });
    }
    throw new HttpError(405, 'Method not allowed.', { headers: { Allow: 'GET, PUT' } });
  }

  if (pathName === '/api/admin/store-connections' && method === 'GET') {
    // Says only that credentials are saved. Whether a store accepts them shows on an export.
    return send(200, {
      shopify: { storeDomain: text(process.env.SHOPIFY_STORE_DOMAIN), saved: Boolean(text(process.env.SHOPIFY_STORE_DOMAIN) && text(process.env.SHOPIFY_ADMIN_TOKEN)) },
      woocommerce: {
        storeUrl: text(process.env.WOOCOMMERCE_STORE_URL),
        saved: ['WOOCOMMERCE_STORE_URL', 'WOOCOMMERCE_CONSUMER_KEY', 'WOOCOMMERCE_CONSUMER_SECRET'].every((n) => text(process.env[n])),
      },
    });
  }
  if (method !== 'POST') return false;

  const body = await readBody(req);
  const ids = Array.isArray(body.productIds) ? body.productIds : [];
  const all = await listProducts();
  const products = ids.length ? all.filter((p) => ids.includes(p.id)) : all;
  const origin = publicOrigin(req, body.origin);

  if (pathName === '/api/admin/shopify/prepare-csv') {
    const imageChecks = {};
    const signedUrlMap = {};
    for (const product of products) {
      for (const check of await checkProductImages(product, { origin, ...sources })) {
        const id = `${product.id}::${check.imageId}`;
        imageChecks[id] = check;
        if (check.status === 'ready') signedUrlMap[id] = check.url;
      }
    }
    return send(200, { imageChecks, signedUrlMap });
  }

  const shared = { products, publishStatus: body.publishStatus, sources, ...storeServices };
  try {
    if (pathName === '/api/admin/export-shopify') {
      const saveLink = (id, link) => saveStoreLink(id, 'shopify', link);
      return send(200, await exportProductsToShopify({ ...shopifyCredentials(body), ...shared, saveLink }));
    }
    const saveLink = (id, link) => saveStoreLink(id, 'woocommerce', link);
    return send(200, await exportProductsToWooCommerce({ ...wooCredentials(body), ...shared, origin, saveLink }));
  } catch (err) {
    if (!err?.statusCode) throw err;
    // A store's 401 must not look like this site's own sign-in ending.
    return send(err.statusCode === 401 ? 400 : err.statusCode, { error: err.message });
  }
}
