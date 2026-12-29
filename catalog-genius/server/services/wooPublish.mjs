import { descriptionHtml } from '../../shared/imageCredits.mjs';
import { brandOf, skuOf } from '../../shared/productModel.mjs';
import { imageAlt, productTitle, regularAndSale, seoDescription, seoTitle, wooParentSku } from '../../shared/storeCsv.mjs';
import { validatePublicHttpUrl } from '../urlImporter.mjs';
import { checkProductImages } from './productImages.mjs';
import { chunk, currencyWarning, exportEach, findDifferences, imageFingerprint, planProduct, storeError } from './storePublish.mjs';

/**
 * Sends products to WooCommerce through its REST API (wc/v3).
 * https://woocommerce.github.io/woocommerce-rest-api-docs/
 */
export async function normalizeWooStore(raw, network) {
  const input = String(raw || '').trim();
  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(input) ? input : `https://${input}`);
  } catch {
    throw storeError('Enter the address of your WooCommerce store, for example https://my-shop.com.');
  }
  if (url.protocol !== 'https:') throw storeError('The store address must start with https://, because the keys are sent with every request.');
  if (url.username || url.password) throw storeError('Leave the username and password out of the store address.');
  try {
    await validatePublicHttpUrl(url.href, network);
  } catch (err) {
    throw storeError(err.message);
  }
  return `${url.origin}${url.pathname.replace(/\/wp-(?:admin|json).*$/, '').replace(/\/+$/, '')}`;
}

function createClient({ store, key, secret, fetchFn, pauseMs }) {
  const authorization = `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`;
  return async function call(method, path, body) {
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await fetchFn(`${store}/wp-json/wc/v3/${path}`, {
          method,
          redirect: 'manual', // The keys must never follow a redirect to another site.
          headers: { Authorization: authorization, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
          ...(body && { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(90_000), // The store downloads the photos while it answers.
        });
      } catch {
        throw storeError('The WooCommerce store could not be reached, or it took too long to answer.', 502);
      }
      if (res.status === 429 && attempt < 4) {
        await new Promise((resolve) => setTimeout(resolve, pauseMs * attempt * 2));
        continue;
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data !== null) return data;
      const code = data?.code || '';
      const fail = (message, statusCode) => Object.assign(storeError(message, statusCode), { code, status: res.status, data: data?.data });
      if (res.status >= 300 && res.status < 400) {
        throw fail(`The store sends visitors to another address (${String(res.headers.get('location') || '').slice(0, 200)}). Enter that address instead.`);
      }
      if (res.status === 401 || res.status === 403) {
        throw fail(`WooCommerce did not accept the keys. They need Read/Write permission and a user who can manage the shop. ${data?.message || ''}`.trim(), res.status);
      }
      if (data === null || code === 'rest_no_route') throw fail(`The WooCommerce API was not found at ${store} (${res.status}).`);
      throw fail(`WooCommerce says: ${data.message || `error ${res.status}`}`, res.status < 500 ? 400 : 502);
    }
  };
}

const plain = (s) => String(s ?? '').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').trim().toLowerCase();

/** Finds or creates categories, tags and brands. Each one is looked up once per export. */
function createTerms(call) {
  const known = new Map();
  const find = async (kind, name, parent) => {
    const query = `search=${encodeURIComponent(name)}&per_page=100${parent === undefined ? '' : `&parent=${parent}`}`;
    const found = (await call('GET', `products/${kind}?${query}`)).find((t) => plain(t.name) === plain(name));
    if (found) return found.id;
    try {
      return (await call('POST', `products/${kind}`, { name, ...(parent && { parent }) })).id;
    } catch (err) {
      if (err.code === 'term_exists' && err.data?.resource_id) return err.data.resource_id;
      throw err;
    }
  };
  return (kind, name, parent) => {
    const id = `${kind}|${parent ?? ''}|${plain(name)}`;
    if (!known.has(id)) known.set(id, find(kind, name, parent));
    return known.get(id);
  };
}

const priceFields = (v) => {
  const { regular, sale } = regularAndSale(v);
  return { regular_price: regular, sale_price: sale };
};
/** Without a count the store must not sell it, so it is shown as out of stock. */
const stockFields = (v) =>
  v.stockQty === null ? { manage_stock: false, stock_status: 'outofstock' } : { manage_stock: true, stock_quantity: v.stockQty, backorders: 'no' };

export function buildWooProduct(product, { options, variants }, { categories = [], tags = [], brands = [], images = null, brandAttribute = '' } = {}) {
  const variable = options.length > 0;
  const attributes = options.map((o, position) => ({ name: o.name, position, visible: true, variation: true, options: o.values }));
  if (brandAttribute) attributes.push({ name: 'Brand', position: attributes.length, visible: true, variation: false, options: [brandAttribute] });
  return {
    name: productTitle(product),
    type: variable ? 'variable' : 'simple',
    sku: variable ? wooParentSku(product, variants) : skuOf(product),
    description: descriptionHtml(product),
    short_description: String(product.shortDescription || ''),
    attributes,
    categories: categories.map((id) => ({ id })),
    tags: tags.map((id) => ({ id })),
    ...(brands.length > 0 && { brands: brands.map((id) => ({ id })) }),
    ...(images && { images }),
    ...(variable ? { manage_stock: false } : { ...priceFields(variants[0]), ...stockFields(variants[0]) }),
    meta_data: [
      { key: '_yoast_wpseo_title', value: seoTitle(product) },
      { key: '_yoast_wpseo_metadesc', value: seoDescription(product) },
    ],
  };
}

export const buildWooVariation = (v) => ({
  attributes: v.options.map((o) => ({ name: o.name, option: o.value })),
  sku: v.sku,
  status: 'publish',
  ...priceFields(v),
  ...stockFields(v),
});

const pairsOf = (attributes) => attributes.map((a) => ({ name: a.name, value: a.option }));
const optionKey = (options) => options.map((o) => `${plain(o.name)}=${plain(o.value)}`).sort().join('|');

const listVariations = (call, id) => call('GET', `products/${id}/variations?per_page=100`);

/** Makes the store's variations match the product, and removes the ones the product no longer has. */
async function saveVariations(call, wooId, variants, link) {
  const existing = await listVariations(call, wooId);
  const left = new Map(existing.map((e) => [e.id, e]));
  const create = [];
  const update = [];
  for (const v of variants) {
    const linked = link?.variants?.find((l) => l.variantId === v.id)?.storeVariantId;
    const match = left.get(linked) || [...left.values()].find((e) => optionKey(pairsOf(e.attributes)) === optionKey(v.options));
    if (match) {
      left.delete(match.id);
      update.push({ id: match.id, ...buildWooVariation(v) });
    } else create.push(buildWooVariation(v));
  }
  const problems = [];
  // Removed ones go first, so that their SKUs are free again.
  for (const [action, list] of [['delete', [...left.keys()]], ['update', update], ['create', create]]) {
    for (const part of chunk(list, 50)) {
      const answer = await call('POST', `products/${wooId}/variations/batch`, { [action]: part });
      (answer[action] || []).forEach((item, i) => {
        if (!item.error) return;
        const name = action === 'delete' ? 'An old variation' : part[i].attributes.map((a) => a.option).join(' / ');
        problems.push(`${name}: ${item.error.message}`);
      });
    }
  }
  return problems;
}

/**
 * @param origin public address of this site, where the store downloads the photos
 * @param saveLink (productId, link) remembers the store's IDs, so the next export updates the same product
 */
export async function exportProductsToWooCommerce({
  storeUrl, consumerKey, consumerSecret, products, publishStatus = 'draft', origin, sources = {}, saveLink = async () => {},
  fetchFn = globalThis.fetch, pauseMs = 1000,
}) {
  const key = String(consumerKey || '').trim();
  const secret = String(consumerSecret || '').trim();
  if (!key || !secret) throw storeError('A WooCommerce consumer key and consumer secret are required.');
  if (!Array.isArray(products) || !products.length) throw storeError('Select at least one product to export.');
  const store = await normalizeWooStore(storeUrl, sources.network);
  const live = publishStatus === 'active';
  const call = createClient({ store, key, secret, fetchFn, pauseMs });
  const terms = createTerms(call);

  await call('GET', 'products?per_page=1'); // Wrong keys or a wrong address stop here, before anything is made.
  const currency = await call('GET', 'data/currencies/current').then((c) => c.code, () => null);
  const currencyNote = currency
    ? currencyWarning(currency, live)
    : 'The currency of the store could not be checked. Prices are sent in rupees.';

  return exportEach(products, async (product) => {
    const plan = planProduct(product);
    const warnings = [...plan.warnings, ...(currencyNote ? [currencyNote] : [])];
    const variable = plan.options.length > 0;

    let link = product.storeLinks?.woocommerce?.store === store ? product.storeLinks.woocommerce : null;
    if (link) {
      const current = await call('GET', `products/${link.productId}`).catch((err) => {
        if (err.status === 404) return null;
        throw err;
      });
      if (!current || current.status === 'trash') link = null;
    }

    const checks = await checkProductImages(product, { origin, ...sources });
    const photos = [];
    for (const [i, img] of (product.images || []).filter(Boolean).entries()) {
      const label = img.angleLabel || img.name || img.id;
      if (checks[i].status !== 'ready') {
        warnings.push(`The photo "${label}" was not sent. ${checks[i].reason}`);
        continue;
      }
      const mark = imageFingerprint(img);
      const storeImageId = link?.images?.find((x) => x.imageId === img.id && x.mark === mark)?.storeImageId;
      photos.push({ imageId: img.id, mark, storeImageId, src: checks[i].url, alt: imageAlt(product, img) });
    }

    let parent;
    const categories = [];
    for (const name of String(product.generatedCategory || '').split('>').map((s) => s.trim()).filter(Boolean)) {
      parent = await terms('categories', name, parent ?? 0);
      categories.push(parent);
    }
    const tags = [];
    for (const name of new Set((product.generatedTags || []).map((t) => String(t).trim()).filter(Boolean))) tags.push(await terms('tags', name));
    const brand = brandOf(product);
    let brands = [];
    let brandAttribute = '';
    if (brand) {
      try {
        brands = [await terms('brands', brand)];
      } catch (err) {
        if (err.status !== 404) throw err;
        brandAttribute = brand; // WooCommerce before 9.6 has no brands.
        warnings.push('This store has no brands feature, so the brand was added as an attribute.');
      }
    }

    // A new product stays a draft until its variations are in, so shoppers never see half of it.
    const send = (images) => {
      const body = buildWooProduct(product, plan, { categories: categories.slice(-1), tags, brands, brandAttribute, images });
      const status = live && !variable ? 'publish' : link && live ? undefined : 'draft';
      return link
        ? call('PUT', `products/${link.productId}`, { ...body, ...(status && { status }) })
        : call('POST', 'products', { ...body, status: status || 'draft' });
    };
    const fresh = photos.map(({ src, alt }) => ({ src, alt }));
    const attempts = [photos.map((p) => (p.storeImageId ? { id: p.storeImageId, alt: p.alt } : { src: p.src, alt: p.alt }))];
    if (photos.some((p) => p.storeImageId)) attempts.push(fresh); // A photo was deleted in the store.
    attempts.push(null);
    let saved;
    for (const images of attempts) {
      try {
        saved = await send(images);
        if (images === null) warnings.push('The store could not download the photos, so the product was saved without them.');
        break;
      } catch (err) {
        if (images === null || !photos.length || !/image/i.test(err.code)) throw err;
        if (images === fresh || !photos.some((p) => p.storeImageId)) warnings.push(err.message);
      }
    }

    const adminUrl = `${store}/wp-admin/post.php?post=${saved.id}&action=edit`;
    const storeImages = saved.images?.length === photos.length ? saved.images : [];
    const remember = (variants) =>
      saveLink(product.id, {
        store, productId: saved.id, adminUrl, variants,
        images: storeImages.map((s, i) => ({ imageId: photos[i].imageId, mark: photos[i].mark, storeImageId: s.id })),
        syncedAt: new Date().toISOString(),
      });
    // Saved at once, so a second export never makes a second product, even if the rest fails.
    await remember(link?.variants || []);

    const differences = [];
    let variantIds = [];
    let storeRows;
    if (variable) {
      differences.push(...(await saveVariations(call, saved.id, plan.variants, link)));
      const read = await listVariations(call, saved.id);
      storeRows = read.map((r) => ({
        options: pairsOf(r.attributes),
        sku: r.sku === saved.sku ? '' : r.sku, // A variation without a SKU shows the one of its product.
        priceCents: Math.round(Number(r.price) * 100),
        stockQty: r.manage_stock === true ? r.stock_quantity : null,
      }));
      variantIds = plan.variants.map((v) => {
        const found = read.find((r) => optionKey(pairsOf(r.attributes)) === optionKey(v.options));
        return found && { variantId: v.id, storeVariantId: found.id, sku: found.sku === saved.sku ? '' : found.sku };
      }).filter(Boolean);
      await remember(variantIds);
      if (live && !differences.length && saved.status !== 'publish') saved = await call('PUT', `products/${saved.id}`, { status: 'publish' });
      else if (live && differences.length) warnings.push('The product stays as it was in the store (a new one stays a draft) until every variation is saved.');
    } else {
      storeRows = [{ options: [], sku: saved.sku, priceCents: Math.round(Number(saved.price) * 100), stockQty: saved.stock_quantity }];
    }
    differences.push(...findDifferences(plan.variants, storeRows));
    for (const o of plan.options) {
      const found = saved.attributes?.find((a) => plain(a.name) === plain(o.name));
      if (!found?.variation || o.values.some((v) => !found.options.some((x) => plain(x) === plain(v)))) {
        differences.push(`The store did not keep every value of ${o.name}.`);
      }
    }
    return {
      productId: product.id,
      wooProductId: String(saved.id),
      title: saved.name,
      status: saved.status,
      adminUrl,
      updated: Boolean(link),
      variants: variantIds,
      images: { ready: storeImages.length, processing: 0, failed: (product.images || []).length - storeImages.length },
      differences: [...new Set(differences)],
      warnings,
    };
  });
}
