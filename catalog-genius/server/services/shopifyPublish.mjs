import { descriptionHtml } from '../../shared/imageCredits.mjs';
import { brandOf } from '../../shared/productModel.mjs';
import { formatAmount, imageAlt, productTitle, productType, seoDescription, seoTitle } from '../../shared/storeCsv.mjs';
import { readImage, toStoreFile } from './productImages.mjs';
import { currencyWarning, exportEach, findDifferences, imageFingerprint, planProduct, storeError } from './storePublish.mjs';

/**
 * Sends products to Shopify through the GraphQL Admin API. Shopify has retired the older
 * REST product endpoints. https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/productSet
 */
export const SHOPIFY_API_VERSION = '2026-10';
export const SHOPIFY_SCOPES = 'write_products, write_files, write_inventory, read_locations, read_publications and write_publications';

export const QUERIES = {
  shop: `query CatalogGeniusShop {
    shop { name currencyCode }
    locations(first: 20) { nodes { id name isActive fulfillsOnlineOrders } }
  }`,
  publications: `query CatalogGeniusPublications { publications(first: 50) { nodes { id name } } }`,
  staged: `mutation CatalogGeniusUploads($input: [StagedUploadInput!]!) {
    stagedUploadsCreate(input: $input) {
      stagedTargets { url resourceUrl parameters { name value } }
      userErrors { field message }
    }
  }`,
  set: `mutation CatalogGeniusProduct($input: ProductSetInput!, $identifier: ProductSetIdentifiers) {
    productSet(input: $input, identifier: $identifier, synchronous: true) {
      product {
        id title vendor status
        variants(first: 100) {
          nodes { id sku price inventoryQuantity selectedOptions { name value } }
        }
        media(first: 100) { nodes { id status mediaErrors { message } } }
      }
      userErrors { code field message }
    }
  }`,
  media: `query CatalogGeniusMedia($id: ID!) {
    product(id: $id) { media(first: 100) { nodes { id status mediaErrors { message } } } }
  }`,
  publish: `mutation CatalogGeniusPublish($id: ID!, $input: [PublicationInput!]!) {
    publishablePublish(id: $id, input: $input) { userErrors { field message } }
  }`,
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function normalizeShopDomain(raw) {
  let domain = String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (domain && !domain.includes('.')) domain += '.myshopify.com';
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(domain)) {
    throw storeError('Enter a valid Shopify store domain, for example my-store.myshopify.com.');
  }
  return domain;
}

function createClient({ domain, token, fetchFn, pauseMs }) {
  return async function call(query, variables = {}) {
    for (let attempt = 1; ; attempt++) {
      let res;
      try {
        res = await fetchFn(`https://${domain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
          method: 'POST',
          redirect: 'manual', // The token must never follow a redirect to another site.
          headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(60_000),
        });
      } catch {
        throw storeError('Shopify could not be reached. Try again in a moment.', 502);
      }
      const data = await res.json().catch(() => null);
      const code = data?.errors?.[0]?.extensions?.code;
      // Only refusals are repeated: after any other failure the product may already exist.
      if ((res.status === 429 || code === 'THROTTLED') && attempt < 4) {
        await wait(pauseMs * attempt * 2);
        continue;
      }
      if (res.status === 401) throw storeError('Shopify did not accept the access token. Check that it belongs to this store.', 401);
      if (res.status === 404 || (res.status >= 300 && res.status < 400)) throw storeError(`No Shopify store was found at ${domain}.`);
      if (code === 'ACCESS_DENIED' || res.status === 403) {
        throw storeError(`The access token is missing a permission. It needs ${SHOPIFY_SCOPES}. Shopify says: ${data?.errors?.[0]?.message || 'access denied'}`, 403);
      }
      if (!res.ok || !data?.data) {
        const detail = Array.isArray(data?.errors) ? data.errors.map((e) => e.message).join(' ') : typeof data?.errors === 'string' ? data.errors : '';
        throw storeError(`Shopify answered with an error (${res.status}). ${detail}`.trim(), 502);
      }
      return data.data;
    }
  };
}

/** Uploads the real picture bytes, so Shopify never has to open an address on our side. */
async function uploadImages(files, { call, fetchFn }) {
  if (!files.length) return [];
  const { stagedUploadsCreate: out } = await call(QUERIES.staged, {
    input: files.map((f) => ({
      resource: 'IMAGE', httpMethod: 'POST', filename: f.filename, mimeType: f.mimeType, fileSize: String(f.buffer.length),
    })),
  });
  if (out.userErrors.length) throw storeError(`Shopify refused the photos: ${out.userErrors.map((e) => e.message).join(' ')}`);
  return Promise.all(
    files.map(async (file, i) => {
      const target = out.stagedTargets[i];
      const form = new FormData();
      for (const { name, value } of target.parameters) form.append(name, value);
      form.append('file', new Blob([file.buffer], { type: file.mimeType }), file.filename);
      const res = await fetchFn(target.url, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw storeError(`The photo "${file.label}" could not be uploaded to Shopify (${res.status}).`, 502);
      return target.resourceUrl;
    })
  );
}

/** Builds the product exactly as it is sent. `files` and `link` are optional. */
export function buildProductSetInput(product, { options, variants }, { status = 'DRAFT', locationId = null, files = null, link = null } = {}) {
  const optionList = options.length ? options : [{ name: 'Title', values: ['Default Title'] }];
  return {
    title: productTitle(product),
    descriptionHtml: descriptionHtml(product),
    vendor: brandOf(product),
    productType: productType(product),
    tags: (product.generatedTags || []).map(String).filter(Boolean),
    status,
    seo: { title: seoTitle(product), description: seoDescription(product) },
    productOptions: optionList.map((o, i) => ({ name: o.name, position: i + 1, values: o.values.map((name) => ({ name })) })),
    variants: variants.map((v, i) => {
      const saved = link?.variants?.find((l) => l.variantId === v.id);
      const chosen = v.options.length ? v.options : [{ name: 'Title', value: 'Default Title' }];
      return {
        ...(saved && { id: saved.storeVariantId }),
        position: i + 1,
        optionValues: chosen.map((o) => ({ optionName: o.name, name: o.value })),
        sku: v.sku,
        price: formatAmount(v.priceCents),
        compareAtPrice: v.compareAtPriceCents > v.priceCents ? formatAmount(v.compareAtPriceCents) : null,
        ...(v.barcode && { barcodes: [{ value: v.barcode }] }),
        inventoryPolicy: 'DENY',
        inventoryItem: {
          tracked: true,
          requiresShipping: true,
          ...(v.weightGrams !== null && { measurement: { weight: { value: v.weightGrams, unit: 'GRAMS' } } }),
        },
        // Without a count nothing is sent, so the store does not show an invented number.
        ...(v.stockQty !== null && locationId && { inventoryQuantities: [{ locationId, name: 'available', quantity: v.stockQty }] }),
      };
    }),
    ...(files && { files }),
  };
}

const GONE = new Set(['PRODUCT_DOES_NOT_EXIST', 'NOT_FOUND', 'INVALID_PRODUCT']);

async function saveProduct(call, build, link) {
  const attempts = link
    ? [
        { link, identifier: { id: link.productId } },
        { link: null, identifier: { id: link.productId } }, // A variant or photo was deleted in Shopify.
        { link: null, identifier: null }, // The product itself was deleted.
      ]
    : [{ link: null, identifier: null }];
  let gone = false;
  for (const [i, attempt] of attempts.entries()) {
    if (gone && attempt.identifier) continue;
    if (i === attempts.length - 1 && link && !gone) break;
    const { productSet } = await call(QUERIES.set, { input: await build(attempt.link), identifier: attempt.identifier });
    if (!productSet.userErrors.length && productSet.product) return { product: productSet.product, updated: Boolean(attempt.identifier) };
    gone ||= productSet.userErrors.some((e) => GONE.has(e.code));
    attempts.lastError = productSet.userErrors.map((e) => `${e.message}${e.field?.length ? ` (${e.field.join('.')})` : ''}`).join(' ');
  }
  throw storeError(`Shopify did not save the product: ${attempts.lastError || 'no reason was given.'}`);
}

/** Shopify prepares photos after it answers, so their state is read again until it is settled. */
async function settleMedia(call, product, pauseMs) {
  let nodes = product.media.nodes;
  for (let i = 1; i <= 8 && nodes.some((m) => m.status === 'UPLOADED' || m.status === 'PROCESSING'); i++) {
    await wait((pauseMs * i) / 5);
    nodes = (await call(QUERIES.media, { id: product.id })).product?.media.nodes || nodes;
  }
  return nodes;
}

async function publishOnline(call, productId) {
  try {
    const { publications } = await call(QUERIES.publications);
    const online = publications.nodes.find((p) => /online store/i.test(p.name));
    if (!online) return 'It is active, but the store has no Online Store channel to show it on.';
    const { publishablePublish } = await call(QUERIES.publish, { id: productId, input: [{ publicationId: online.id }] });
    return publishablePublish.userErrors.length ? `It is active, but not on the Online Store: ${publishablePublish.userErrors[0].message}` : null;
  } catch (err) {
    return `It is active, but not on the Online Store yet. ${err.message}`;
  }
}

/**
 * @param saveLink (productId, link) remembers the Shopify IDs, so the next export updates the same product
 * @param sources { studioStore, mediaStorage, network } where photos are read from
 */
export async function exportProductsToShopify({
  storeDomain, accessToken, products, publishStatus = 'draft', sources = {}, saveLink = async () => {}, fetchFn = globalThis.fetch, pauseMs = 1500,
}) {
  const domain = normalizeShopDomain(storeDomain);
  const token = String(accessToken || '').trim();
  if (!token) throw storeError('A Shopify Admin API access token is required.');
  if (!Array.isArray(products) || !products.length) throw storeError('Select at least one product to export.');
  const live = publishStatus === 'active';

  const call = createClient({ domain, token, fetchFn, pauseMs });
  const { shop, locations } = await call(QUERIES.shop);
  const currencyNote = currencyWarning(shop.currencyCode, live);
  const active = locations.nodes.filter((l) => l.isActive);
  const location = active.find((l) => l.fulfillsOnlineOrders) || active[0];

  return exportEach(products, async (product) => {
    const plan = planProduct(product);
    const warnings = [...plan.warnings, ...(currencyNote ? [currencyNote] : [])];
    if (!location && plan.variants.some((v) => v.stockQty !== null)) warnings.push('The store has no active location, so stock was not sent.');
    const link = product.storeLinks?.shopify?.store === domain ? product.storeLinks.shopify : null;

    const images = [];
    for (const img of product.images || []) {
      const label = img.angleLabel || img.name || img.id;
      const image = await readImage(img.url, sources);
      if (image.ok) images.push({ img, label, image, mark: imageFingerprint(img) });
      else warnings.push(`The photo "${label}" was not sent. ${image.reason}`);
    }

    const uploaded = new Map(); // Kept between attempts, so no photo is uploaded twice.
    const build = async (current) => {
      const known = (entry) => current?.images?.find((i) => i.imageId === entry.img.id && i.mark === entry.mark)?.storeImageId;
      const missing = images.filter((e) => !known(e) && !uploaded.has(e));
      const files = await Promise.all(
        missing.map(async ({ image, label, img }) => {
          const file = await toStoreFile(image);
          return { ...file, label, filename: `${String(img.id).replace(/[^\w-]+/g, '-').slice(0, 60) || 'photo'}.${file.extension}` };
        })
      );
      (await uploadImages(files, { call, fetchFn })).forEach((url, i) => uploaded.set(missing[i], { url, filename: files[i].filename }));
      return buildProductSetInput(product, plan, {
        status: live ? 'ACTIVE' : 'DRAFT',
        locationId: location?.id,
        link: current,
        files: images.map((e) =>
          known(e)
            ? { id: known(e), alt: imageAlt(product, e.img) }
            : { originalSource: uploaded.get(e).url, contentType: 'IMAGE', alt: imageAlt(product, e.img), duplicateResolutionMode: 'APPEND_UUID' }
        ),
      });
    };

    const { product: saved, updated } = await saveProduct(call, build, link);
    const optionsOf = (v) => (plan.options.length ? v.selectedOptions : []);
    const differences = findDifferences(
      plan.variants.map((v) => (location ? v : { ...v, stockQty: null })),
      saved.variants.nodes.map((v) => ({ options: optionsOf(v), sku: v.sku, priceCents: Math.round(Number(v.price) * 100), stockQty: v.inventoryQuantity }))
    );
    if ((saved.vendor || '') !== brandOf(product) && brandOf(product)) differences.push(`The store saved the vendor "${saved.vendor}" instead of "${brandOf(product)}".`);

    const sentOptions = (v) => v.options.map((o) => o.value.toLowerCase()).join('|');
    const variantIds = plan.variants.map((v) => {
      const found = saved.variants.nodes.find((n) => optionsOf(n).map((o) => o.value.toLowerCase()).join('|') === sentOptions(v));
      return found && { variantId: v.id, storeVariantId: found.id, sku: found.sku || '' };
    }).filter(Boolean);
    const numericId = saved.id.split('/').pop();
    const adminUrl = `https://${domain}/admin/products/${numericId}`;
    const mediaIds = saved.media.nodes.map((m) => m.id);
    // Saved before anything else can fail, so a second export never makes a second product.
    await saveLink(product.id, {
      store: domain, productId: saved.id, adminUrl, variants: variantIds,
      images: mediaIds.length === images.length ? images.map((e, i) => ({ imageId: e.img.id, mark: e.mark, storeImageId: mediaIds[i] })) : [],
      syncedAt: new Date().toISOString(),
    });

    const media = await settleMedia(call, saved, pauseMs);
    const failed = media.filter((m) => m.status === 'FAILED');
    for (const m of failed) warnings.push(`Shopify could not process a photo: ${m.mediaErrors[0]?.message || 'no reason was given.'}`);
    if (live) {
      const note = await publishOnline(call, saved.id);
      if (note) warnings.push(note);
    }
    return {
      productId: product.id,
      shopifyProductId: numericId,
      title: saved.title,
      vendor: saved.vendor,
      adminUrl,
      updated,
      variants: variantIds,
      images: {
        ready: media.filter((m) => m.status === 'READY').length,
        processing: media.filter((m) => m.status === 'UPLOADED' || m.status === 'PROCESSING').length,
        failed: failed.length + (product.images || []).length - images.length,
      },
      differences,
      warnings,
    };
  });
}
