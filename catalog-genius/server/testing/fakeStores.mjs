import sharp from 'sharp';

/**
 * Stand-ins for a Shopify and a WooCommerce store. They keep what they are sent and apply the
 * rules the real ones apply to it, so a wrong payload fails here too. They prove what we send,
 * not that a real store accepts it.
 */
export function createFakeShopify({ currency = 'INR' } = {}) {
  const shop = { products: new Map(), uploads: new Map(), calls: [], currency, failMedia: false, nextId: 1 };
  const gid = (type) => `gid://shopify/${type}/${shop.nextId++}`;
  const reply = (data) => Response.json({ data });

  function setProduct({ input, identifier }) {
    const errors = (message, code = 'INVALID_INPUT') => ({ productSet: { product: null, userErrors: [{ code, field: ['input'], message }] } });
    const old = identifier?.id && shop.products.get(identifier.id);
    if (identifier?.id && !old) return errors('Product does not exist', 'PRODUCT_DOES_NOT_EXIST');
    if (!input.title) return errors("Title can't be blank");
    const options = input.productOptions;
    const seen = new Set();
    const variants = [];
    for (const v of input.variants) {
      const chosen = options.map((o) => v.optionValues.find((x) => x.optionName === o.name));
      if (chosen.some((c, i) => !c || !options[i].values.some((x) => x.name === c.name))) return errors('Option value does not exist');
      const combination = chosen.map((c) => c.name).join(' / ');
      if (seen.has(combination)) return errors(`The variant '${combination}' already exists`);
      seen.add(combination);
      if (v.id && !old?.variants.some((x) => x.id === v.id)) return errors('Product variant does not exist', 'PRODUCT_VARIANT_DOES_NOT_EXIST');
      variants.push({
        id: v.id || gid('ProductVariant'), sku: v.sku, price: v.price, compareAtPrice: v.compareAtPrice,
        inventoryQuantity: v.inventoryQuantities?.[0].quantity ?? 0,
        selectedOptions: chosen.map((c) => ({ name: c.optionName, value: c.name })),
      });
    }
    const media = [];
    for (const f of input.files || []) {
      if (f.id && !old?.media.some((m) => m.id === f.id)) return errors('File does not exist', 'INVALID_INPUT');
      if (!f.id && !shop.uploads.has(f.originalSource)) return errors('Image was not uploaded');
      media.push({ id: f.id || gid('MediaImage'), alt: f.alt, source: f.originalSource });
    }
    const id = old?.id || gid('Product');
    const product = { id, title: input.title, vendor: input.vendor, status: input.status, descriptionHtml: input.descriptionHtml, options, variants, media, input };
    shop.products.set(id, product);
    return { productSet: { product: { ...product, variants: { nodes: variants }, media: { nodes: media.map((m) => ({ id: m.id, status: 'PROCESSING', mediaErrors: [] })) } }, userErrors: [] } };
  }

  async function handle(url, init) {
    if (url.startsWith('https://uploads.shopify.test/')) {
      const file = init.body.get('file');
      const buffer = Buffer.from(await file.arrayBuffer());
      const meta = await sharp(buffer).metadata();
      shop.uploads.set(`${url}/${file.name}`, { bytes: buffer.length, format: meta.format, name: file.name });
      return new Response(null, { status: 201 });
    }
    if (!/^https:\/\/[a-z0-9-]+\.myshopify\.com\/admin\/api\/2026-10\/graphql\.json$/.test(url)) return new Response('Not found', { status: 404 });
    if (init.headers['X-Shopify-Access-Token'] !== 'test-token') return Response.json({ errors: '[API] Invalid API key or access token' }, { status: 401 });
    const { query, variables } = JSON.parse(init.body);
    const name = /(?:query|mutation) (\w+)/.exec(query)[1];
    shop.calls.push(name);
    if (name === 'CatalogGeniusShop') return reply({ shop: { name: 'Demo', currencyCode: shop.currency }, locations: { nodes: [{ id: 'gid://shopify/Location/1', name: 'Main', isActive: true, fulfillsOnlineOrders: true }] } });
    if (name === 'CatalogGeniusUploads') {
      const stagedTargets = variables.input.map((f) => {
        const at = `https://uploads.shopify.test/${shop.nextId++}`;
        return { url: at, resourceUrl: `${at}/${f.filename}`, parameters: [{ name: 'key', value: f.filename }] };
      });
      return reply({ stagedUploadsCreate: { stagedTargets, userErrors: [] } });
    }
    if (name === 'CatalogGeniusProduct') return reply(setProduct(variables));
    if (name === 'CatalogGeniusMedia') {
      const nodes = shop.products.get(variables.id).media.map((m) =>
        shop.failMedia ? { id: m.id, status: 'FAILED', mediaErrors: [{ message: 'Image could not be processed' }] } : { id: m.id, status: 'READY', mediaErrors: [] });
      return reply({ product: { media: { nodes } } });
    }
    if (name === 'CatalogGeniusPublications') return reply({ publications: { nodes: [{ id: 'gid://shopify/Publication/1', name: 'Online Store' }] } });
    if (name === 'CatalogGeniusPublish') {
      shop.products.get(variables.id).published = true;
      return reply({ publishablePublish: { userErrors: [] } });
    }
    return Response.json({ errors: [{ message: `Unknown operation ${name}` }] });
  }
  return Object.assign(shop, { handle, owns: (url) => /^https:\/\/(?:[a-z0-9-]+\.myshopify\.com|uploads\.shopify\.test)\//.test(url) });
}

export function createFakeWoo({ url = 'https://203.0.114.10', currency = 'INR', brands = true, readImage = globalThis.fetch } = {}) {
  const shop = { products: new Map(), terms: { categories: [], tags: [], brands: [] }, images: new Map(), requests: [], currency, nextId: 1 };
  const json = (data, status = 200) => Response.json(data, { status });
  const error = (code, message, status = 400, data = {}) => json({ code, message, data: { status, ...data } }, status);
  const skuTaken = (sku, id) => sku && [...shop.products.values()].flatMap((p) => [p, ...p.variations]).some((x) => x.sku === sku && x.id !== id);
  const priced = (x) => ({ ...x, price: x.sale_price || x.regular_price || '' });

  async function saveImages(list) {
    const saved = [];
    for (const img of list) {
      if (img.id) {
        if (!shop.images.has(img.id)) throw error('woocommerce_product_invalid_image_id', `#${img.id} is an invalid image ID.`);
        saved.push({ ...shop.images.get(img.id), alt: img.alt });
        continue;
      }
      const res = await readImage(img.src);
      const buffer = Buffer.from(await res.arrayBuffer());
      // WordPress goes by the file name in the address.
      if (!res.ok || !/\.(?:jpe?g|png|gif|webp)$/i.test(new URL(img.src).pathname) || !buffer.length) {
        throw error('woocommerce_product_image_upload_error', `Error getting remote image ${img.src}.`);
      }
      const { format } = await sharp(buffer).metadata();
      const record = { id: shop.nextId++, src: `${url}/uploads/${shop.nextId}.${format}`, alt: img.alt, bytes: buffer.length };
      shop.images.set(record.id, record);
      saved.push(record);
    }
    return saved;
  }

  async function saveProduct(old, body) {
    if (skuTaken(body.sku, old?.id)) return error('product_invalid_sku', 'Invalid or duplicated SKU.');
    let images = old?.images || [];
    if (body.images) images = await saveImages(body.images);
    const product = priced({ variations: [], stock_quantity: null, ...old, ...body, images, id: old?.id || shop.nextId++ });
    shop.products.set(product.id, product);
    return json(product, old ? 200 : 201);
  }

  function saveVariation(parent, id, body) {
    const attributes = body.attributes || [];
    const bad = attributes.find((a) => !parent.attributes.some((p) => p.variation && p.name === a.name && p.options.includes(a.option)));
    if (bad) return { error: { code: 'invalid', message: `${bad.name} is not an attribute of the product.` } };
    if (skuTaken(body.sku, id)) return { id: 0, error: { code: 'product_invalid_sku', message: 'Invalid or duplicated SKU.' } };
    const old = parent.variations.find((v) => v.id === id);
    const saved = priced({ stock_quantity: null, ...old, ...body, id: old?.id || shop.nextId++ });
    if (old) parent.variations[parent.variations.indexOf(old)] = saved;
    else parent.variations.push(saved);
    return saved;
  }

  async function handle(address, init = {}) {
    const { pathname, searchParams } = new URL(address);
    const path = pathname.replace('/wp-json/wc/v3/', '');
    const body = init.body ? JSON.parse(init.body) : null;
    shop.requests.push({ method: init.method, path, body });
    if (init.headers.Authorization !== `Basic ${Buffer.from('ck_test:cs_test').toString('base64')}`) return error('woocommerce_rest_cannot_view', 'Sorry, you cannot list resources.', 401);
    if (path === 'data/currencies/current') return json({ code: shop.currency });
    const term = /^products\/(categories|tags|brands)$/.exec(path)?.[1];
    if (term) {
      if (term === 'brands' && !brands) return error('rest_no_route', 'No route was found.', 404);
      const list = shop.terms[term];
      if (init.method === 'GET') {
        const parent = searchParams.get('parent');
        return json(list.filter((t) => t.name.toLowerCase().includes(searchParams.get('search').toLowerCase()) && (parent === null || t.parent === Number(parent))));
      }
      const created = { id: shop.nextId++, parent: 0, ...body };
      list.push(created);
      return json(created, 201);
    }
    if (path === 'products') return init.method === 'GET' ? json([]) : saveProduct(null, body).catch((e) => e);
    const [, id, rest] = /^products\/(\d+)(?:\/(.+))?$/.exec(path) || [];
    const product = shop.products.get(Number(id));
    if (!product) return error('woocommerce_rest_product_invalid_id', 'Invalid ID.', 404);
    if (!rest) return init.method === 'GET' ? json(product) : saveProduct(product, body).catch((e) => e);
    // A variation without a SKU answers with the one of its product.
    if (rest === 'variations') return json(product.variations.map((v) => ({ ...v, sku: v.sku || product.sku })));
    const answer = {};
    if (body.delete) {
      product.variations = product.variations.filter((v) => !body.delete.includes(v.id));
      answer.delete = body.delete.map((x) => ({ id: x }));
    }
    if (body.update) answer.update = body.update.map((v) => saveVariation(product, v.id, v));
    if (body.create) answer.create = body.create.map((v) => saveVariation(product, null, v));
    return json(answer);
  }
  return Object.assign(shop, { url, handle, owns: (address) => address.startsWith(`${url}/wp-json/`) });
}
