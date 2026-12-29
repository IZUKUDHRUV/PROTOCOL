import { HttpError } from '../httpError.mjs';
import { exportProductsToShopify } from '../services/shopifyPublish.mjs';
import { shopifyCredentials, wooCredentials } from '../services/storeRoutes.mjs';
import { exportProductsToWooCommerce } from '../services/wooPublish.mjs';

/** Where stores fetch photos. */
export const storeOrigin = (baseUrl) => String(process.env.PUBLIC_APP_URL || baseUrl).trim().replace(/\/+$/, '');

const NAMES = { shopify: 'Shopify', woocommerce: 'WooCommerce' };
const SETTINGS = {
  shopify: ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ADMIN_TOKEN'],
  woocommerce: ['WOOCOMMERCE_STORE_URL', 'WOOCOMMERCE_CONSUMER_KEY', 'WOOCOMMERCE_CONSUMER_SECRET'],
};
const RUN_FOR_MS = 60_000;

/** The store that is set on the server. API callers never send or see its keys. */
export function storeConnection(store) {
  if (SETTINGS[store].some((name) => !String(process.env[name] || '').trim())) {
    throw new HttpError(503, `No ${NAMES[store]} store is connected on this server.`, { code: 'STORE_NOT_CONFIGURED' });
  }
  return store === 'shopify' ? shopifyCredentials() : wooCredentials();
}

/** Sends products one by one. A product's result is saved before the next one starts. */
export async function runStoreJob({ job, services, jobs }) {
  const { store, productIds, activate, origin } = job.target;
  const started = Date.now();
  let results = job.target.results;
  let progressed = false;
  for (const productId of productIds) {
    if (results.some((r) => r.productId === productId)) continue;
    if ((await jobs.get(job.workspaceId, job.id)).cancelRequested) return { status: 'cancelled' };
    if (Date.now() - started > RUN_FOR_MS) return { status: 'interrupted', progressed };
    const product = await services.getProduct(productId);
    let entry = { productId, ok: false, storeProductId: null, adminUrl: null, warnings: [], error: 'The product no longer exists.' };
    if (product) {
      const { exported, errors } = await (store === 'shopify' ? exportProductsToShopify : exportProductsToWooCommerce)({
        ...storeConnection(store),
        products: [product],
        publishStatus: activate ? 'active' : 'draft',
        origin,
        sources: { studioStore: services.studioStore, mediaStorage: services.mediaStorage, network: services.network },
        saveLink: (id, link) => services.saveStoreLink(id, store, link),
        ...services.storeServices,
      });
      const [sent] = exported;
      entry = sent
        ? {
            productId, ok: true, storeProductId: sent.shopifyProductId || sent.wooProductId,
            adminUrl: sent.adminUrl || null, warnings: [...(sent.warnings || []), ...(sent.differences || [])], error: null,
          }
        : { ...entry, error: errors[0].error };
    }
    ({ results } = (await jobs.saveTarget(job.workspaceId, job.id, (target) => {
      target.results.push(entry);
    })).target);
    progressed = true;
  }
  const failed = results.filter((r) => !r.ok);
  return failed.length === results.length
    ? { status: 'failed', error: { code: 'STORE_REFUSED', message: failed[0].error } }
    : { status: 'succeeded' };
}
