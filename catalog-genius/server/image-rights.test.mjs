import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { mergeRights, prepareProductImages, publishingBlock, toShopperProduct } from './services/imageRights.mjs';
import { createDatabase } from './db.mjs';
import { resetStudioRateLimitsForTest } from './studioSecurity.mjs';
import { clearSearchCacheForTest } from './services/serpApiImages.mjs';
import { buildShopifyCsv } from './shopifyExport.mjs';
import { BACKENDS } from './testing/backends.mjs';
import { createFakeShopify } from './testing/fakeStores.mjs';
import { readAnswer } from './testing/readAnswer.mjs';
import { installWorld, picture } from './testing/outsideWorld.mjs';

const ENV = { GEMINI_API_KEY: 'test-gemini-key', SERPAPI_API_KEY: 'test-serpapi-key', ADMIN_USERNAME: 'owner_admin', ADMIN_PASSWORD: 'password123' };
const OWN = { basis: 'OWN_PHOTO', confirmed: true };
const CREDIT = /by Asha Rao, CC BY 4\.0/;
const WEB = {
  creditRequired: { url: 'https://photos.example.net/aero-x1.jpg', sourceUrl: 'https://photos.example.net/aero-x1' },
  allowed: { url: 'https://images.pexels.com/photos/123/aero.jpg', sourceUrl: 'https://www.pexels.com/photo/aero-123/' },
  unclear: { url: 'https://forum.example.com/aero-x1.jpg', sourceUrl: 'https://forum.example.com/aero-x1' },
  restricted: { url: 'https://image.shutterstock.com/aero-9.jpg', sourceUrl: 'https://www.shutterstock.com/image-photo/aero-9' },
  noncommercial: { url: 'https://nc.example.net/aero-x1.jpg', sourceUrl: 'https://nc.example.net/aero-x1' },
};
const saved = {};
let world;
let mediaDir;
let shopify;
let upload;

before(async () => {
  mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cg-rights-'));
  for (const [key, value] of Object.entries({ ...ENV, STUDIO_MEDIA_DIR: mediaDir })) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  upload = `data:image/jpeg;base64,${(await picture(9)).toString('base64')}`;
  world = installWorld();
  const outside = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (shopify?.owns(String(input))) return shopify.handle(String(input), init);
    return outside(input, init);
  };
});
after(async () => {
  world.restore();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(mediaDir, { recursive: true, force: true });
});

for (const [label, start] of Object.entries(BACKENDS)) {
  describe(`Image rights on the ${label}`, () => {
    let backend;
    let admin;
    let adminId;
    let shopper;
    let count = 0;

    const client = (token) => async (p, body, method = body ? 'POST' : 'GET') => {
      const res = await fetch(`http://127.0.0.1:${backend.server.address().port}${backend.toUrl(p)}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(p === '/api/mcp' && { Accept: 'application/json, text/event-stream' }), ...(token && { Authorization: `Bearer ${token}` }) },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return { status: res.status, text, data: p === '/api/mcp' || res.headers.get('content-type')?.includes('json') ? readAnswer(text) : null };
    };
    const make = (images, fields = {}) =>
      admin('/api/products', { id: `rights-${(count += 1)}`, productNameInput: 'Aero', generatedTitle: 'Aero X1', askingPrice: '₹999', images, ...fields });
    const photo = (fields = {}) => ({ id: 'photo-1', name: 'front.jpg', angleLabel: 'Front', isPrimary: true, url: upload, ...fields });
    const update = (id, patch) => admin(`/api/products/${id}`, patch, 'PUT');
    const readProduct = async (id, as = admin) => (await as('/api/products')).data.products.find((p) => p.id === id);
    const newSession = async () => (await admin('/api/studio/sessions', { productInfo: { name: 'Aero' } })).data.session.id;
    const addReference = (sessionId, rights, extra = {}) =>
      admin(`/api/studio/sessions/${sessionId}/references`, { files: [{ dataUrl: upload, fileName: 'mine.jpg' }], rights, ...extra });
    const readSession = async (id) => (await admin(`/api/studio/sessions/${id}`)).data;
    const savedFiles = async () => (await fs.readdir(mediaDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).length;
    const createRun = async (settings = {}) =>
      (await admin('/api/studio/workflows', { productInfo: { name: 'Aero X1', brand: 'Acme' }, settings: { views: ['front'], ...settings } })).data.workflow;
    const run = async (id) => {
      await admin(`/api/studio/workflows/${id}/run`, {});
      return (await admin(`/api/studio/workflows/${id}`)).data.workflow;
    };
    const approve = (workflow, body = {}) =>
      admin(`/api/studio/workflows/${workflow.id}/approve`, { imageIds: [workflow.outputs.at(-1).imageId], ...body });
    const pushToShopify = async (id, publishStatus) =>
      (await admin('/api/admin/export-shopify', { storeDomain: 'demo.myshopify.com', accessToken: 'test-token', productIds: [id], publishStatus })).data;

    before(async () => {
      backend = await start();
      const login = await client()('/api/auth/login', { username: 'owner_admin', password: 'password123' });
      admin = client(login.data.token);
      adminId = login.data.user.id;
      const joined = await client()('/api/auth/register', { username: `shopper${Date.now()}`, password: 'password123' });
      shopper = client(joined.data.token);
    });
    after(() => new Promise((resolve) => backend.server.close(resolve)));
    beforeEach(() => {
      world.reset();
      shopify = createFakeShopify();
      resetStudioRateLimitsForTest();
      clearSearchCacheForTest();
    });

    it('refuses an upload without confirmation and saves nothing', async () => {
      const session = await newSession();
      const before = await savedFiles();
      for (const rights of [undefined, {}, { basis: 'OWN_PHOTO' }, { basis: 'OWN_PHOTO', confirmed: 'yes' }, { confirmed: true }, { basis: 'WEB_LICENCE', confirmed: true }, { basis: 'UNCONFIRMED', confirmed: true }]) {
        const res = await addReference(session, rights);
        assert.equal(res.status, 400, JSON.stringify(rights));
        assert.equal(res.data.code, 'RIGHTS_NOT_CONFIRMED');
      }
      assert.equal((await readSession(session)).references.length, 0);
      assert.equal(await savedFiles(), before);
    });

    it('saves nothing when only one photo of several is confirmed', async () => {
      const session = await newSession();
      const before = await savedFiles();
      const res = await admin(`/api/studio/sessions/${session}/references`, {
        files: [{ dataUrl: upload, fileName: 'a.jpg', rights: OWN }, { dataUrl: upload, fileName: 'b.jpg' }],
      });
      assert.equal(res.data.code, 'RIGHTS_NOT_CONFIRMED');
      assert.equal((await readSession(session)).references.length, 0);
      assert.equal(await savedFiles(), before);
    });

    it('records the basis with the server’s own user and time', async () => {
      const session = await newSession();
      const startedAt = Date.now();
      const res = await addReference(session, { ...OWN, confirmedBy: 9999, confirmedByName: 'Someone else', confirmedAt: '2001-01-01T00:00:00.000Z' });
      assert.equal(res.status, 201, res.text);
      const { rights } = (await readSession(session)).references[0];
      assert.equal(rights.basis, 'OWN_PHOTO');
      assert.equal(rights.confirmedBy, adminId);
      assert.notEqual(rights.confirmedByName, 'Someone else');
      assert.ok(Date.parse(rights.confirmedAt) >= startedAt);
    });

    it('needs licence details for LICENSED and a note for BRAND_PERMISSION', async () => {
      const session = await newSession();
      assert.equal((await addReference(session, { basis: 'LICENSED', confirmed: true })).data.code, 'LICENCE_DETAILS_REQUIRED');
      assert.equal((await addReference(session, { basis: 'LICENSED', confirmed: true, licenceUrl: 'javascript:alert(1)' })).data.code, 'LICENCE_LINK_INVALID');
      assert.equal((await addReference(session, { basis: 'BRAND_PERMISSION', confirmed: true, note: '  ' })).data.code, 'PERMISSION_NOTE_REQUIRED');
      assert.equal((await addReference(session, { basis: 'LICENSED', confirmed: true, licenceName: 'Order 12' })).status, 201);
      assert.equal((await addReference(session, { basis: 'BRAND_PERMISSION', confirmed: true, note: 'Asha at Acme' })).status, 201);
      assert.equal((await readSession(session)).references.length, 2);
    });

    it('lets a product with an unconfirmed photo be a draft but not be published', async () => {
      const draft = await make([photo({ rights: { basis: 'OWN_PHOTO', confirmedBy: adminId } })]);
      assert.equal(draft.status, 201, draft.text);
      const { id, images } = draft.data.product;
      assert.equal(images[0].rights.basis, 'UNCONFIRMED', 'a record sent by the browser is ignored');
      assert.equal((await update(id, { generatedTitle: 'Aero X1 blue' })).status, 200);

      for (const patch of [{ isPublished: true }, { isPublished: true, images: [{ ...images[0], rights: { basis: 'OWN_PHOTO' } }] }]) {
        const refused = await update(id, patch);
        assert.equal(refused.status, 400);
        assert.equal(refused.data.code, 'RIGHTS_UNCONFIRMED');
        assert.match(refused.data.error, /front\.jpg.*Image rights/);
      }
      assert.equal((await make([photo()], { isPublished: true })).data.code, 'RIGHTS_UNCONFIRMED');
      assert.equal((await readProduct(id)).isPublished, false);

      const pushed = await pushToShopify(id, 'active');
      assert.equal(pushed.exported.length, 0);
      assert.match(pushed.errors[0].error, /front\.jpg/);
      assert.equal(shopify.products.size, 0);

      const confirmed = await update(id, { images: [{ ...images[0], rightsConfirmation: OWN }] });
      assert.equal(confirmed.data.product.images[0].rights.confirmedBy, adminId);
      assert.equal(confirmed.data.product.images[0].rightsConfirmation, undefined);
      assert.equal((await update(id, { isPublished: true })).status, 200);
    });

    it('keeps a live product live when an unconfirmed photo is refused', async () => {
      const { data } = await make([photo({ rightsConfirmation: OWN })], { isPublished: true });
      const { id, images } = data.product;
      const refused = await update(id, { images: [...images, photo({ id: 'photo-2', url: `${upload}AAAA`, isPrimary: false })] });
      assert.equal(refused.data.code, 'RIGHTS_UNCONFIRMED');
      const replaced = await update(id, { images: [{ ...images[0], url: `${upload}AAAA` }] });
      assert.equal(replaced.data.code, 'RIGHTS_UNCONFIRMED', 'a replaced photo is a new photo');
      const now = await readProduct(id);
      assert.equal(now.isPublished, true);
      assert.equal(now.images.length, 1);
    });

    it('leaves products from before this feature published and unconfirmed', async () => {
      const id = `old-${label.length}`;
      await backend.addOldProduct({ id, images: [photo()], generatedTitle: 'Old', isPublished: true });
      const old = await readProduct(id);
      assert.equal(old.images[0].rights, undefined);
      const edited = await update(id, { ...old, generatedTitle: 'Old, edited' });
      assert.equal(edited.status, 200, edited.text);
      assert.equal(edited.data.product.isPublished, true);
      assert.equal(edited.data.product.images[0].rights, undefined, 'nothing is confirmed automatically');
      assert.equal((await update(id, { isPublished: false })).status, 200);
      assert.equal((await update(id, { isPublished: true })).status, 200);
      assert.equal((await pushToShopify(id, 'active')).exported.length, 1);
    });

    it('asks for confirmation when a photo is uploaded straight to a product', async () => {
      const { id } = (await make([])).data.product;
      const own = `data:image/jpeg;base64,${(await picture(`declare ${label}`)).toString('base64')}`;
      const declare = (extra) =>
        admin('/api/disclosures/declare', {
          productId: id, imageId: 'up-1', sellerDeclaration: 'original', dataUrl: own, fileName: 'a.jpg',
          newImage: { name: 'a.jpg', url: own, angleLabel: 'Front', isPrimary: true }, ...extra,
        });
      const refused = await declare({});
      assert.equal(refused.status, 400);
      assert.equal(refused.data.code, 'RIGHTS_NOT_CONFIRMED');
      assert.equal((await readProduct(id)).images.length, 0);
      const added = await declare({ rights: { ...OWN, confirmedBy: 5555 } });
      assert.equal(added.data.product.images[0].rights.confirmedBy, adminId);
    });

    it('never uses a restricted photo, even when the box is ticked', async () => {
      for (const name of ['restricted', 'noncommercial']) {
        for (const extra of [{}, { rightsConfirmation: OWN }, { sourceUrl: WEB.allowed.sourceUrl, url: WEB.restricted.url, rightsConfirmation: OWN }]) {
          const res = await make([photo({ ...WEB[name], ...extra })]);
          assert.equal(res.status, 400, `${name} ${JSON.stringify(extra)}`);
          assert.equal(res.data.code, 'RIGHTS_RESTRICTED');
        }
      }
      const session = await newSession();
      const before = await savedFiles();
      const res = await addReference(session, { basis: 'LICENSED', confirmed: true, licenceName: 'x', sourceUrl: WEB.restricted.sourceUrl });
      assert.equal(res.data.code, 'RIGHTS_RESTRICTED');
      assert.equal(await savedFiles(), before);
    });

    it('checks the licence of photos from links and keeps their source', async () => {
      const { images } = (await make([
        photo({ id: 'a', ...WEB.creditRequired }),
        photo({ id: 'b', ...WEB.allowed }),
        photo({ id: 'c', ...WEB.unclear }),
        photo({ id: 'd', url: WEB.unclear.url, sourceUrl: WEB.allowed.sourceUrl }),
      ])).data.product;
      const [credited, allowed, unclear, elsewhere] = images.map((i) => i.rights);
      assert.equal(credited.basis, 'WEB_LICENCE');
      assert.match(credited.creditLine, CREDIT);
      assert.equal(allowed.basis, 'WEB_LICENCE');
      assert.equal(allowed.confirmedBy, null, 'a licence that was found is not a person’s confirmation');
      assert.equal(unclear.basis, 'UNCONFIRMED');
      assert.equal(unclear.sourceUrl, WEB.unclear.sourceUrl);
      assert.equal(elsewhere.basis, 'UNCONFIRMED', 'a photo site’s licence does not cover a file from another site');
    });

    it('leaves restricted photos out of spreadsheet and bulk jobs and says why', async () => {
      const linked = 'https://blog.example.org/copy.jpg'; // The link is the image file itself.
      const batch = await admin('/api/admin/batch-listings', {
        items: [{ name: 'Shoe A', price: '999', imageUrl: WEB.restricted.url }, { name: 'Shoe B', price: '999', imageUrl: linked }],
      });
      assert.equal(batch.data.processedCount, 2, batch.text);
      assert.equal(batch.data.products[0].images.length, 0);
      assert.match(batch.data.photosLeftOut[0].reason, /paid stock library/);
      assert.equal(batch.data.products[1].images[0].rights.basis, 'UNCONFIRMED');
      assert.equal(batch.data.products[1].images[0].rights.sourceUrl, linked);

      const bulk = (item) => admin('/api/admin/bulk-jobs', { items: [{ name: 'Shoe', price: '999', ...item }] });
      assert.equal((await bulk({ imageUrl: upload.replace('/9j/', '/9k/') })).data.code, 'RIGHTS_NOT_CONFIRMED');
      assert.match((await bulk(WEB_ITEM('restricted'))).data.job.items[0].photoNote, /paid stock library/);
      const done = await bulk({ imageUrl: upload.replace('/9j/', '/9k/'), rightsConfirmation: OWN });
      assert.equal((await readProduct(done.data.job.items[0].productId)).images[0].rights.confirmedBy, adminId);
    });

    it('checks photos found by a link import, over the app and over MCP', async () => {
      const page = { url: 'https://shop.example.org/aero-x1' };
      const imported = (await admin('/api/admin/import-url', page)).data;
      assert.equal(imported.product.images.length, 1);
      assert.equal(imported.product.images[0].rights.basis, 'UNCONFIRMED');
      assert.equal(imported.product.images[0].rights.sourceUrl, page.url);
      assert.match(imported.photosLeftOut[0].reason, /paid stock library/);
      const mcp = await admin('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'import_product_from_url', arguments: { ...page, saveDraft: true } } });
      const found = mcp.data.result.structuredContent;
      assert.deepEqual(found.found.imageUrls, imported.product.images.map((img) => img.url));
      assert.deepEqual(found.photosLeftOut, imported.photosLeftOut);
      assert.equal(found.product.images[0].rights, 'UNCONFIRMED');
      assert.match(found.product.publishingProblem, /cannot be published yet/);
    });

    it('keeps a CC BY credit through enhancement and correction, to the shop and Shopify', async () => {
      world.results = ['attribution'];
      world.reviews = [{ colorConsistency: 40, detectedDifferences: ['Wrong colour.'], corrections: [{ attribute: 'colour', problem: 'The shoe is red.', instruction: 'Make it blue.', severity: 'major' }] }];
      const { id, sessionId } = await createRun();
      const note = 'Asha at Acme, by email';
      assert.equal((await addReference(sessionId, { basis: 'BRAND_PERMISSION', confirmed: true, note })).status, 201);
      const workflow = await run(id);
      assert.equal(workflow.status, 'completed', JSON.stringify(workflow.stages));
      assert.ok(workflow.outputs.some((o) => o.correctionOf), 'an image was corrected');
      assert.ok(workflow.outputs.some((o) => o.kind === 'enhanced'), 'an image was enhanced');
      const report = workflow.copyrightReport;
      for (const image of report.images) {
        assert.match(image.creditLines.join(), CREDIT);
        assert.equal(image.rights.basis, 'WEB_LICENCE', 'the strictest basis applies');
        assert.match(image.explanation, /Rights confirmed by the seller: Brand or supplier permission/);
      }
      assert.equal(report.uploads[0].rights.note, note);
      assert.equal(report.uploads[0].rights.confirmedBy, adminId);
      assert.match(report.notice, /not legal advice.*does not cover trademarks/);

      const result = await approve(workflow);
      assert.equal(result.status, 200, result.text);
      const { product } = result.data;
      assert.match(product.images[0].rights.creditLine, CREDIT);
      assert.deepEqual(product.images[0].rights.sources.map((s) => s.basis).sort(), ['BRAND_PERMISSION', 'WEB_LICENCE']);
      assert.equal((await update(product.id, { isPublished: true, askingPrice: '₹999' })).status, 200);

      const list = await shopper('/api/products');
      const seen = list.data.products.find((p) => p.id === product.id).images[0];
      assert.match(seen.credit, CREDIT);
      assert.equal(seen.rights, undefined);
      assert.equal(seen.provenance, undefined);
      for (const secret of [note, 'confirmedBy', 'BRAND_PERMISSION']) assert.ok(!list.text.includes(secret), secret);

      await pushToShopify(product.id, 'draft');
      assert.match([...shopify.products.values()][0].descriptionHtml, /Image credits:.*by Asha Rao, CC BY 4\.0.*<\/p>$/);
      const csv = await admin('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'export_shopify_csv', arguments: { productIds: [product.id] } } });
      assert.match(csv.data.result.structuredContent.csv, CREDIT);
    });

    it('keeps rights in Manual mode, through an edit and after the upload is deleted', async () => {
      const session = await newSession();
      const added = await addReference(session, { basis: 'LICENSED', confirmed: true, licenceName: 'Order 12', creditLine: 'Photo: Dev Shah' });
      const generate = async (extra = {}) =>
        (await admin(`/api/studio/sessions/${session}/generate`, { prompt: 'Studio', viewTypes: ['front'], ...extra })).data.generatedImages[0];
      const first = await generate();
      await admin(`/api/studio/sessions/${session}/references/${added.data.added[0].id}`, undefined, 'DELETE');
      const edited = await generate({ targetImageId: first.id });
      const { id } = (await make([])).data.product;
      const res = await admin(`/api/studio/images/${edited.id}/save-to-product`, { productId: id });
      assert.equal(res.data.product.images[0].rights.creditLine, 'Photo: Dev Shah');
      assert.equal(res.data.product.images[0].rights.basis, 'LICENSED');

      const reused = await admin(`/api/studio/sessions/${session}/references`, {
        files: [{ dataUrl: upload, fileName: 'again.jpg', fromProduct: { productId: id, imageId: res.data.product.images[0].id } }],
      });
      assert.equal(reused.status, 201, reused.text);
      assert.equal(reused.data.added[0].rights.creditLine, 'Photo: Dev Shah');
    });

    it('does not put an unconfirmed web photo on a live product', async () => {
      world.results = ['unknown'];
      const { id } = await createRun({ uncertainPolicy: 'ask' });
      const waiting = await run(id);
      const review = (rights) => admin(`/api/studio/workflows/${id}/references/review`, { approvedIds: [waiting.references[0].id], confirmRights: true, rights });
      assert.equal((await review({ basis: 'LICENSED', confirmed: true })).data.code, 'LICENCE_DETAILS_REQUIRED');
      assert.equal((await review()).status, 200);
      const workflow = await run(id);
      const live = (await make([photo({ rightsConfirmation: OWN })], { isPublished: true })).data.product;
      const refused = await approve(workflow, { productId: live.id, applyListing: true });
      assert.equal(refused.status, 400);
      assert.match(refused.data.error, /cannot be published yet/);
      const now = await readProduct(live.id);
      assert.deepEqual([now.isPublished, now.images.length, now.generatedTitle], [true, 1, 'Aero X1']);
      assert.equal((await approve(workflow)).data.product.images[0].rights.basis, 'UNCONFIRMED');
    });

    it('runs Automatic mode without uploads as before, and the result can be published', async () => {
      const workflow = await run((await createRun({ findReferences: false })).id);
      assert.equal(workflow.status, 'completed');
      assert.equal(workflow.copyrightReport.images[0].explanation, 'Made without reference photos.');
      assert.deepEqual(workflow.copyrightReport.uploads, []);
      const { product } = (await approve(workflow)).data;
      assert.equal(product.images[0].rights.basis, null, 'no photo rights are claimed');
      assert.equal((await update(product.id, { isPublished: true, askingPrice: '₹999' })).status, 200);
    });
  });
}

const WEB_ITEM = (name) => ({ imageUrl: WEB[name].url, sourceUrl: WEB[name].sourceUrl });

describe('Combining and showing rights', () => {
  const rights = (basis, creditLine = null) => ({ basis, creditLine, confirmedBy: 1, note: 'private' });

  it('keeps every credit once and uses the strictest basis', () => {
    const merged = mergeRights([rights('OWN_PHOTO', 'A'), rights('WEB_LICENCE', 'B'), rights('LICENSED', 'A')]);
    assert.equal(merged.basis, 'WEB_LICENCE');
    assert.deepEqual(merged.creditLine.split('\n').sort(), ['A', 'B']);
    const again = mergeRights([merged, rights('UNCONFIRMED')]);
    assert.equal(again.basis, 'UNCONFIRMED');
    assert.equal(again.sources.length, 4);
    assert.ok(publishingBlock({ images: [{ id: 'x', name: 'x', rights: again }] }));
  });

  it('keeps the credit when a person confirms, and when an image is a copy of a saved one', async () => {
    const url = 'data:image/png;base64,AAAA';
    const existing = [{ id: 'a', url, rights: { ...rights('UNCONFIRMED', 'Asha'), sources: [rights('UNCONFIRMED', 'Asha'), rights('OWN_PHOTO')] } }];
    const { images } = await prepareProductImages({ existing, incoming: [{ id: 'a', url, rightsConfirmation: OWN }], user: { id: 7 } });
    assert.equal(images[0].rights.creditLine, 'Asha');
    assert.equal(mergeRights([images[0].rights]).basis, 'OWN_PHOTO', 'the confirmation counts for later versions');
    const copy = await prepareProductImages({
      incoming: [{ id: 'b', url: 'data:image/png;base64,BBBB', derivedFrom: { productId: 'p', imageId: 'a' } }],
      products: [{ id: 'p', images }],
      user: { id: 7 },
    });
    assert.equal(copy.images[0].rights.creditLine, 'Asha');
  });

  it('escapes credits in the CSV and gives shoppers nothing but the credit', () => {
    const product = { id: 'p', generatedTitle: 'Shoe', images: [{ id: 'a', url: 'https://a.example/a.jpg', rights: rights('WEB_LICENCE', '<script>x</script>') }] };
    const csv = buildShopifyCsv([product]);
    assert.ok(csv.includes('&lt;script&gt;x&lt;/script&gt;') && !csv.includes('<script>'));
    assert.deepEqual(toShopperProduct(product).images[0], { id: 'a', url: 'https://a.example/a.jpg', credit: '<script>x</script>' });
  });
});

describe('The catalog command line tool', () => {
  it('refuses to publish an unconfirmed photo and still publishes older products', () => {
    const file = path.join(mediaDir, 'cli.db');
    const db = createDatabase(file);
    const [blocked, older] = db.prepare('SELECT id FROM products LIMIT 2').all().map((r) => r.id);
    db.prepare('UPDATE products SET is_published = 0').run();
    db.prepare('UPDATE products SET images_json = ? WHERE id = ?').run(JSON.stringify([{ id: 'a', name: 'front.jpg', url: 'x', rights: { basis: 'UNCONFIRMED' } }]), blocked);
    const publish = (id) =>
      spawnSync(process.execPath, ['server/manage-catalog.mjs', 'publish', id], { env: { ...process.env, CATALOG_DB_PATH: file }, encoding: 'utf8' });
    const isPublished = (id) => db.prepare('SELECT is_published FROM products WHERE id = ?').get(id).is_published;
    const refused = publish(blocked);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /front\.jpg/);
    assert.equal(isPublished(blocked), 0);
    assert.equal(publish(older).status, 0);
    assert.equal(isPublished(older), 1);
    db.close();
  });
});
