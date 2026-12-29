import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { HttpError } from '../httpError.mjs';
import { getGeminiImageModel, getGeminiTextModel } from '../studioGemini.mjs';
import { referenceResearch } from './steelReferences.mjs';
import { shopifyCredentials, wooCredentials } from './storeRoutes.mjs';

/**
 * The outside services of the app: what is set up, whether it answers, and whether an admin switched it off.
 * "connected" is shown only after a real answer with the credentials that are set now.
 */
const TIMEOUT_MS = 10_000;
const env = (name) => String(process.env[name] || '').trim();

const SERVICES = {
  shopify: {
    settings: ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ADMIN_TOKEN'],
    tools: ['export_shopify_csv', 'publish_to_store'],
    routes: [/^\/api\/admin\/export-shopify$/, /^\/api\/admin\/shopify\//],
    async test(fetchFn) {
      const { storeDomain, accessToken } = shopifyCredentials();
      const res = await fetchFn(`https://${storeDomain}/admin/api/2026-10/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': accessToken },
        body: JSON.stringify({ query: '{ shop { name } }' }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const name = (await res.json().catch(() => null))?.data?.shop?.name;
      if (!res.ok || !name) throw new Error(`Shopify refused the request (${res.status}). Check the store address and the admin token.`);
      return `The store "${name}" answered.`;
    },
  },
  woocommerce: {
    settings: ['WOOCOMMERCE_STORE_URL', 'WOOCOMMERCE_CONSUMER_KEY', 'WOOCOMMERCE_CONSUMER_SECRET'],
    tools: ['export_woocommerce_csv', 'publish_to_store'],
    routes: [/^\/api\/admin\/export-woocommerce$/],
    async test(fetchFn) {
      const { storeUrl, consumerKey, consumerSecret } = wooCredentials();
      const base = `https://${storeUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
      const res = await fetchFn(`${base}/wp-json/wc/v3/products?per_page=1`, {
        method: 'GET',
        headers: { Authorization: `Basic ${Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64')}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok || !Array.isArray(await res.json().catch(() => null))) {
        throw new Error(`WooCommerce refused the request (${res.status}). Check the store address and the API keys.`);
      }
      return 'The store answered.';
    },
  },
  gemini_studio: {
    settings: ['GEMINI_API_KEY'],
    tools: [
      'generate_listing', 'suggest_product_details', 'generate_product_images', 'enhance_product_image', 'validate_product_image',
    ],
    routes: [
      /^\/api\/studio\/copywriting\//, /^\/api\/studio\/sessions\/[^/]+\/generate$/, /^\/api\/studio\/images\/[^/]+\/review$/,
      /^\/api\/studio\/workflows(?:\/[\w-]+\/run)?$/, /^\/api\/admin\/(?:listing-generate|batch-listings|image-agent|review-chat)$/,
    ],
    async test() {
      const ai = new GoogleGenAI({ apiKey: env('GEMINI_API_KEY'), httpOptions: { timeout: TIMEOUT_MS } });
      const models = [...new Set([getGeminiTextModel(), getGeminiImageModel()])];
      for (const model of models) {
        try {
          await ai.models.get({ model });
        } catch (err) {
          throw new Error(`Gemini refused the model ${model}${err?.status ? ` (${err.status})` : ''}. Check GEMINI_API_KEY and the model name.`);
        }
      }
      return `The key works for ${models.join(' and ')}. No image was made.`;
    },
  },
  steel: {
    settings: ['STEEL_API_KEY'],
    tools: ['search_product_references', 'scrape_product_page'],
    routes: [/^\/api\/admin\/references\/discover$/],
    async test() {
      await referenceResearch.test({ signal: AbortSignal.timeout(45_000) });
      return 'Steel.dev opened a test page and returned its content.';
    },
  },
  web_importer: { settings: [], tools: ['import_product_from_url'], routes: [/^\/api\/admin\/import-url$/] },
};

const isConfigured = (service) => service.settings.every(env);
/** Changes when the credentials do, so an old test never speaks for new ones. */
const markOf = (service) => crypto.createHash('sha256').update(service.settings.map(env).join('\n')).digest('hex').slice(0, 16);
const isOff = (platform, id) => platform?.mcpIntegrations?.find((x) => x.id === id)?.enabled === false;

export function integrationView(item) {
  const service = SERVICES[item.id];
  const { lastTest, ...shown } = item;
  if (!service) return { ...shown, status: 'not_configured', message: null, lastTestedAt: null, canTest: false };
  const test = lastTest?.mark === markOf(service) ? lastTest : null;
  const missing = service.settings.filter((name) => !env(name));
  const base = { ...shown, tools: service.tools, lastTestedAt: test?.at || null, canTest: Boolean(service.test) && !missing.length };
  if (!item.enabled) return { ...base, status: 'off', message: 'Switched off. Its tools are refused.' };
  if (missing.length) return { ...base, status: 'not_configured', message: `Set ${missing.join(', ')} on the server.` };
  if (!service.test) return { ...base, status: 'built_in', message: 'Part of this app. Nothing to connect.' };
  if (!test) return { ...base, status: 'configured', message: 'Set up, but not tested yet.' };
  return { ...base, status: test.ok ? 'connected' : 'error', message: test.message };
}

/** Asks the service for real and returns what to save. */
export async function testIntegration(id, fetchFn = globalThis.fetch) {
  const service = SERVICES[id];
  if (!service?.test) throw new HttpError(400, 'There is nothing to test for this integration.');
  if (!isConfigured(service)) throw new HttpError(409, 'Set up this integration on the server first.', { code: 'NOT_CONFIGURED' });
  const result = { mark: markOf(service), at: new Date().toISOString() };
  try {
    return { ...result, ok: true, message: await service.test(fetchFn) };
  } catch (err) {
    console.error('integration.test', id, err?.name || 'Error');
    const known = err instanceof Error && !['TypeError', 'TimeoutError', 'AbortError'].includes(err.name);
    return { ...result, ok: false, message: known ? err.message : 'The service did not answer.' };
  }
}

const NAMES = { shopify: 'Shopify', woocommerce: 'WooCommerce', gemini_studio: 'Gemini', steel: 'Steel.dev', web_importer: 'The product importer' };
const refuseOff = (id) => new HttpError(403, `${NAMES[id]} is switched off under MCP & Connectors.`, { code: 'INTEGRATION_OFF' });

export const isResearchOff = (platform) => isOff(platform, 'steel');
export const isAiOff = (platform) => isOff(platform, 'gemini_studio');

/** Refuses a request of the web app that needs an integration which is switched off. */
export function assertRouteAllowed(platform, method, path) {
  if (method === 'GET') return;
  for (const [id, { routes }] of Object.entries(SERVICES)) {
    if (isOff(platform, id) && routes.some((r) => r.test(path))) throw refuseOff(id);
  }
  if (method === 'POST' && /^\/api\/admin\/(?:bulk-batches|bulk-jobs|batch-listings)$/.test(path)) assertPlan(platform, 'bulkCreateEnabled');
}

/** Refuses an API operation the same way. */
export function assertOperationAllowed(platform, name, input) {
  for (const [id, { tools }] of Object.entries(SERVICES)) {
    if (!isOff(platform, id)) continue;
    const used =
      name === 'publish_to_store' ? id === input.store
      : name === 'run_catalog_workflow' ? (id === 'gemini_studio' && input.mode !== 'import') || (id === 'web_importer' && input.importUrls.length > 0)
      : tools.includes(name);
    if (used) throw refuseOff(id);
  }
}

/** Tools that can never work now, so assistants do not see them. */
export const hiddenTools = (platform) =>
  Object.entries(SERVICES).flatMap(([id, { tools }]) => (isOff(platform, id) ? tools.filter((t) => t !== 'publish_to_store') : []));

const PLAN_FEATURES = { bulkCreateEnabled: 'bulk creation', mcpEnabled: 'MCP' };

export function assertPlan(platform, feature) {
  const plan = platform?.plans?.find((p) => p.id === platform.billing?.activePlanId);
  if (plan && plan[feature] === false) {
    throw new HttpError(403, `The ${plan.name} does not include ${PLAN_FEATURES[feature]}. Choose another plan under Pricing.`, { code: 'PLAN_REQUIRED' });
  }
}
