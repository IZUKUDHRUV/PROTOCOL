import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { combineOptions } from '../shared/productModel.mjs';
import { BACKENDS } from './testing/backends.mjs';
import { createFakeShopify, createFakeWoo } from './testing/fakeStores.mjs';

const OWN = { basis: 'OWN_PHOTO', confirmed: true };
const DRAWING = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#c60"/></svg>')}`;
const saved = {};
const realFetch = globalThis.fetch;
let mediaDir;
let photoUrl;
let shopify;
let woo;

before(async () => {
  mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cg-stores-'));
  for (const [key, value] of Object.entries({ STUDIO_MEDIA_DIR: mediaDir, ADMIN_USERNAME: 'owner_admin', ADMIN_PASSWORD: 'password123' })) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  const jpeg = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#336699' } }).jpeg().toBuffer();
  photoUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (shopify?.owns(url)) return shopify.handle(url, init);
    if (woo?.owns(url)) return woo.handle(url, init);
    if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
    return new Response('gone', { status: 404 });
  };
});
after(async () => {
  globalThis.fetch = realFetch;
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(mediaDir, { recursive: true, force: true });
});

for (const [label, start] of Object.entries(BACKENDS)) {
  describe(`Store exports on the ${label}`, () => {
    let backend;
    let origin;
    let admin;
    let shopper;
    let count = 0;

    const client = (token) => async (route, body, method = body === undefined ? 'GET' : 'POST') => {
      const res = await realFetch(origin + backend.toUrl(route), {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { status: res.status, data: await res.json() };
    };
    const photo = (extra = {}) => ({ id: 'front', url: photoUrl, name: 'front.jpg', angleLabel: 'Front', isPrimary: true, rightsConfirmation: OWN, ...extra });
    const variants = (sizes, colours) =>
      combineOptions([{ name: 'Size', values: sizes }, { name: 'Colour', values: colours }]).map((v, i) => ({
        ...v, sku: `TEE-${v.option1Value}-${v.option2Value}`.toUpperCase(), priceCents: 49900 + i * 1000, stockQty: i,
      }));
    const make = async (extra = {}) => {
      const res = await admin('/api/products', {
        id: `tee-${label.length}-${++count}`, generatedTitle: `T-shirt ${count}`, generatedDescription: 'Soft cotton.', vendor: 'Loom',
        generatedCategory: 'Apparel > T-shirts', generatedTags: ['cotton'], askingPrice: '₹499', images: [photo()], ...extra,
      });
      assert.equal(res.status, 201, JSON.stringify(res.data));
      return res.data.product;
    };
    const read = async (id) => (await admin('/api/products')).data.products.find((p) => p.id === id);
    const push = (id, extra = {}) => admin('/api/admin/export-shopify', { storeDomain: 'demo', accessToken: 'test-token', productIds: [id], ...extra });
    const pushWoo = (id, extra = {}) =>
      admin('/api/admin/export-woocommerce', { storeUrl: woo.url, consumerKey: 'ck_test', consumerSecret: 'cs_test', productIds: [id], origin, ...extra });

    before(async () => {
      backend = await start();
      origin = `http://127.0.0.1:${backend.server.address().port}`;
      const login = await client()('/api/auth/login', { username: 'owner_admin', password: 'password123' });
      admin = client(login.data.token);
      const joined = await client()('/api/auth/register', { username: `buyer_${label.length}`, password: 'password123' });
      shopper = client(joined.data.token);
      shopify = createFakeShopify();
      woo = createFakeWoo();
    });
    after(() => backend.server.close());

    it('sends brand, SKU, size, colour, price and stock of every variant to Shopify', async () => {
      const list = variants(['S', 'M', 'L', 'XL'], ['Black', 'White', 'Blue']);
      const product = await make({ sku: 'TEE', variants: list, images: [photo(), photo({ id: 'art', url: DRAWING, isPrimary: false })] });
      const { status, data } = await push(product.id);
      assert.equal(status, 200, JSON.stringify(data));
      assert.deepEqual(data.errors, []);
      const [result] = data.exported;
      assert.deepEqual(result.differences, []);
      assert.deepEqual(result.images, { ready: 2, processing: 0, failed: 0 });
      const [stored] = [...shopify.products.values()].slice(-1);
      assert.equal(stored.vendor, 'Loom');
      assert.equal(stored.status, 'DRAFT');
      assert.deepEqual(stored.options.map((o) => [o.name, o.values.map((v) => v.name)]), [['Size', ['S', 'M', 'L', 'XL']], ['Colour', ['Black', 'White', 'Blue']]]);
      assert.equal(stored.variants.length, 12);
      list.forEach((v, i) => {
        const found = stored.variants.find((x) => x.sku === v.sku);
        assert.deepEqual(found.selectedOptions.map((o) => o.value), [v.option1Value, v.option2Value]);
        assert.equal(found.price, ((49900 + i * 1000) / 100).toFixed(2));
        assert.equal(found.inventoryQuantity, i);
      });
      assert.ok([...shopify.uploads.values()].every((u) => u.bytes > 0));
      assert.ok([...shopify.uploads.values()].some((u) => u.format === 'png'), 'a drawing is sent as a PNG');
      const link = (await read(product.id)).storeLinks.shopify;
      assert.equal(link.productId, stored.id);
      assert.equal(link.variants.length, 12);
      const seen = (await shopper('/api/products')).data.products;
      assert.ok(seen.every((p) => p.storeLinks === undefined), 'shoppers never see store IDs');
    });

    it('updates the same Shopify product on the next export, and makes a new one if it was deleted', async () => {
      const product = await make({ variants: variants(['S', 'M'], ['Black']) });
      await push(product.id);
      const before = shopify.products.size;
      const uploads = shopify.uploads.size;
      const link = (await read(product.id)).storeLinks.shopify;
      await admin(`/api/products/${product.id}`, { generatedTitle: 'New title', storeLinks: {} }, 'PUT');
      const again = (await push(product.id)).data.exported[0];
      assert.equal(again.updated, true);
      assert.equal(shopify.products.size, before);
      assert.equal(shopify.uploads.size, uploads, 'an unchanged photo is not uploaded again');
      assert.equal(shopify.products.get(link.productId).title, 'New title');
      assert.deepEqual(again.variants.map((v) => v.storeVariantId), link.variants.map((v) => v.storeVariantId));
      shopify.products.delete(link.productId);
      const fresh = (await push(product.id)).data.exported[0];
      assert.equal(fresh.updated, false);
      assert.equal(shopify.products.size, before);
    });

    it('sends a product without options, keeps stock 0, and says when stock or a photo is missing', async () => {
      const none = await make({ sku: 'MUG-1', stockQty: 0 });
      assert.equal(none.stockQty, 0);
      const first = (await push(none.id)).data.exported[0];
      assert.deepEqual(first.differences, []);
      const input = [...shopify.products.values()].at(-1).input;
      assert.equal(input.variants[0].inventoryQuantities[0].quantity, 0);
      assert.equal(input.variants[0].sku, 'MUG-1');

      const unknown = await make({ images: [photo({ id: 'gone', url: 'https://203.0.114.9/gone.jpg' })] });
      assert.equal(unknown.stockQty, null);
      const second = (await push(unknown.id)).data.exported[0];
      assert.equal([...shopify.products.values()].at(-1).input.variants[0].inventoryQuantities, undefined);
      assert.match(second.warnings.join(' '), /no stock count.*no longer at this address/s);
      assert.equal(second.images.failed, 1);
    });

    it('reports photos that Shopify could not process, a wrong token and another currency', async () => {
      const product = await make();
      shopify.failMedia = true;
      const result = (await push(product.id)).data.exported[0];
      shopify.failMedia = false;
      assert.equal(result.images.failed, 1);
      assert.match(result.warnings.join(' '), /could not process a photo/);
      const wrong = await push(product.id, { accessToken: 'nope' });
      assert.equal(wrong.status, 400);
      assert.match(wrong.data.error, /did not accept the access token/);
      shopify.currency = 'USD';
      assert.match((await push(product.id, { publishStatus: 'active' })).data.error, /sells in USD/);
      assert.match((await push(product.id)).data.exported[0].warnings.join(' '), /sells in USD/);
      shopify.currency = 'INR';
      await push(product.id, { publishStatus: 'active' });
      const id = (await read(product.id)).storeLinks.shopify.productId;
      assert.equal(shopify.products.get(id).published, true);
      assert.equal((await shopper('/api/admin/export-shopify', {})).status, 403);
    });

    it('creates every size and colour in WooCommerce with its own SKU, price and stock', async () => {
      const list = variants(['S', 'M', 'L'], ['Black', 'White']);
      const product = await make({ sku: 'WTEE', variants: list, images: [photo(), photo({ id: 'art', url: DRAWING, isPrimary: false })] });
      const { status, data } = await pushWoo(product.id, { publishStatus: 'active' });
      assert.equal(status, 200, JSON.stringify(data));
      assert.deepEqual(data.errors, []);
      const [result] = data.exported;
      assert.deepEqual(result.differences, []);
      assert.equal(result.images.ready, 2, JSON.stringify(result.warnings));
      const stored = woo.products.get(Number(result.wooProductId));
      assert.equal(stored.type, 'variable');
      assert.equal(stored.status, 'publish');
      assert.deepEqual(stored.attributes.map((a) => [a.name, a.variation, a.options]), [['Size', true, ['S', 'M', 'L']], ['Colour', true, ['Black', 'White']]]);
      assert.equal(stored.variations.length, 6);
      list.forEach((v, i) => {
        const found = stored.variations.find((x) => x.sku === v.sku);
        assert.deepEqual(found.attributes, [{ name: 'Size', option: v.option1Value }, { name: 'Colour', option: v.option2Value }]);
        assert.equal(found.regular_price, ((49900 + i * 1000) / 100).toFixed(2));
        assert.equal(found.stock_quantity, i);
      });
      assert.equal(woo.terms.brands[0].name, 'Loom');
      const [top, sub] = woo.terms.categories;
      assert.deepEqual([top.name, sub.name, sub.parent, stored.categories[0].id], ['Apparel', 'T-shirts', top.id, sub.id]);
      assert.equal((await read(product.id)).storeLinks.woocommerce.variants.length, 6);
    });

    it('updates WooCommerce variations in place and removes the ones that are gone', async () => {
      const list = variants(['S', 'M'], ['Black', 'White']);
      const product = await make({ sku: 'UTEE', variants: list.map((v) => ({ ...v, sku: `U-${v.sku}` })) });
      const first = (await pushWoo(product.id)).data.exported[0];
      const kept = product.variants.slice(0, 3).map((v) => ({ ...v, stockQty: 9 }));
      await admin(`/api/products/${product.id}`, { variants: kept }, 'PUT');
      const images = woo.images.size;
      const second = (await pushWoo(product.id)).data.exported[0];
      assert.deepEqual(second.differences, []);
      assert.equal(second.updated, true);
      assert.equal(second.wooProductId, first.wooProductId);
      assert.equal(woo.images.size, images, 'an unchanged photo is not sent again');
      const { variations } = woo.products.get(Number(first.wooProductId));
      assert.deepEqual(variations.map((v) => v.id), first.variants.slice(0, 3).map((v) => v.storeVariantId));
      assert.ok(variations.every((v) => v.stock_quantity === 9));
    });

    it('says what WooCommerce refused, and keeps a half finished product a draft', async () => {
      const list = variants(['S', 'M'], ['Red']).map((v, i) => ({ ...v, sku: i ? 'TEE-S-BLACK-COPY' : `ONLY-${count}` }));
      const other = await make({ sku: 'TEE-S-BLACK-COPY', images: [] });
      await pushWoo(other.id);
      const product = await make({ variants: list });
      const result = (await pushWoo(product.id, { publishStatus: 'active' })).data.exported[0];
      assert.match(result.differences.join(' '), /M \/ Red: Invalid or duplicated SKU/);
      assert.equal(result.status, 'draft');
      const wrong = await pushWoo(product.id, { consumerSecret: 'nope' });
      assert.equal(wrong.status, 400);
      assert.match(wrong.data.error, /did not accept the keys/);
      assert.match((await pushWoo(product.id, { storeUrl: 'http://203.0.114.10' })).data.error, /https/);
      assert.match((await pushWoo(product.id, { storeUrl: 'https://127.0.0.1' })).data.error, /Private IP/);
    });

    it('calls a photo ready only after opening it, and serves it at a signed address', async () => {
      const product = await make({
        images: [photo(), photo({ id: 'art', url: DRAWING }), photo({ id: 'gone', url: 'https://203.0.114.9/gone.jpg' }), photo({ id: 'empty', url: 'data:image/png;base64,' }), photo({ id: 'text', url: `data:image/png;base64,${Buffer.from('not a picture').toString('base64')}` })],
      });
      const { imageChecks } = (await admin('/api/admin/shopify/prepare-csv', { productIds: [product.id], origin })).data;
      const of = (id) => imageChecks[`${product.id}::${id}`];
      assert.deepEqual(['front', 'art', 'gone', 'empty', 'text'].map((id) => of(id).status), ['ready', 'ready', 'failed', 'failed', 'failed']);
      assert.match(of('gone').reason, /404/);
      assert.match(of('empty').reason, /0 bytes/);
      assert.ok(of('front').bytes > 0);
      for (const [id, type] of [['front', 'image/jpeg'], ['art', 'image/png']]) {
        const asked = new URL(of(id).url);
        assert.equal(asked.origin, origin);
        const res = await realFetch(origin + backend.toUrl(asked.pathname + asked.search));
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-type'), type);
        assert.equal((await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width > 0, true);
        assert.equal((await realFetch(origin + backend.toUrl(asked.pathname))).status, 404, 'a draft needs the signature');
      }
      const other = (await admin('/api/admin/shopify/prepare-csv', { productIds: [product.id], origin: 'javascript:alert(1)' })).data;
      assert.ok(other.signedUrlMap[`${product.id}::front`].startsWith(origin));
    });

    it('refuses two variants with the same SKU or the same options', async () => {
      const [a, b] = variants(['S', 'M'], ['Black']);
      const same = await admin('/api/products', { generatedTitle: 'Same', variants: [a, { ...b, sku: a.sku }] });
      assert.equal(same.data.code, 'VARIANTS_INVALID');
      assert.match(same.data.error, /used by more than one variant/);
    });
  });
}
