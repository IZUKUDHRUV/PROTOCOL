import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'bulk-batches-'));
process.env.CATALOG_STATE_FILE = path.join(tmp, 'state.json');
process.env.STUDIO_MEDIA_DIR = path.join(tmp, 'media');
process.env.ADMIN_USERNAME = 'owner_admin';
process.env.ADMIN_PASSWORD = 'password123';

const { BACKENDS } = await import('./testing/backends.mjs');
const { installWorld, picture } = await import('./testing/outsideWorld.mjs');
const { differenceHash, hashDistance } = await import('./services/imageProcessing.mjs');
const { referenceResearch } = await import('./services/steelReferences.mjs');
const { resetStudioRateLimitsForTest } = await import('./studioSecurity.mjs');
const { transaction } = await import('./stateStore.mjs');
const { createStateWorkflowStore } = await import('./services/workflowStore.mjs');
const { parseSpreadsheet, rowsFromSheet, sortPictures } = await import('../shared/spreadsheet.mjs');
const { CATALOG_HEADERS, catalogCsv, catalogRows } = await import('../shared/catalogTable.mjs');
const { writeWorkbook } = await import('../shared/xlsx/writeWorkbook.mjs');

const OWN = { basis: 'OWN_PHOTO', confirmed: true };
const world = installWorld();
const png = (seed) => picture(seed, { width: 64, height: 64, format: 'png' });
const asDataUrl = (data) => `data:image/png;base64,${Buffer.from(data).toString('base64')}`;

after(async () => {
  world.restore();
  await fs.rm(tmp, { recursive: true, force: true });
});

for (const [name, start] of Object.entries(BACKENDS)) {
  describe(`Bulk AI Studio batches on the ${name}`, () => {
    let backend;
    let count = 0;
    const tokens = {};
    const send = async (p, body, { method = body ? 'POST' : 'GET', as = 'owner_admin' } = {}) =>
      fetch(`http://127.0.0.1:${backend.server.address().port}${backend.toUrl(p)}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(tokens[as] && { Authorization: `Bearer ${tokens[as]}` }) },
        body: body ? JSON.stringify(body) : undefined,
      });
    const call = async (...args) => {
      const res = await send(...args);
      return { status: res.status, data: await res.json() };
    };
    const base = '/api/admin/bulk-batches';
    const newSku = () => `B-${name[0]}${(count += 1)}`;
    const products = async () => (await call('/api/products')).data.products;
    const product = async (id) => (await products()).find((p) => p.id === id);
    const credits = async () => (await call(base)).data.remainingCredits;
    const get = async (batch) => (await call(`${base}/${batch.id}`)).data.batch;
    const create = async (rows, settings = {}) => {
      const res = await call(base, { rows, settings });
      assert.equal(res.status, 201, JSON.stringify(res.data));
      return res.data.batch;
    };
    const addPhoto = (batch, index, key, data, rights = OWN) =>
      call(`${base}/${batch.id}/items/${index}/photos`, { key, dataUrl: asDataUrl(data), mimeType: 'image/png', fileName: `${key}.png`, rights });
    const run = async (batch, index) => {
      const res = await send(`${base}/${batch.id}/items/${index}/run`, {});
      const body = await res.text();
      if (res.status !== 200) return { status: res.status, ...JSON.parse(body) };
      const events = [...body.matchAll(/event: (\w+)\ndata: (.*)\n/g)].map(([, event, data]) => ({ event, data: JSON.parse(data) }));
      assert.equal(events.at(-1).event, 'end', body.slice(-300));
      return { events, ...events.at(-1).data };
    };
    const runAll = async (batch) => {
      const results = [];
      for (const item of batch.items) if (item.status === 'waiting') results.push(await run(batch, item.index));
      return results;
    };
    const act = (batch, action, body = {}) => call(`${base}/${batch.id}/${action}`, body);
    const discardAll = async (batch) => {
      for (const item of (await get(batch)).items) if (item.status === 'needs_review') await act(batch, `items/${item.index}/discard`);
    };

    before(async () => {
      backend = await start();
      for (const user of backend.login) {
        backend.useAdmin?.(user);
        tokens[user] = (await call('/api/auth/login', { username: user, password: 'password123' }, { as: null })).data.token;
        assert.ok(tokens[user]);
      }
    });
    after(() => new Promise((resolve) => backend.server.close(resolve)));
    beforeEach(() => {
      world.reset();
      resetStudioRateLimitsForTest();
      process.env.GEMINI_API_KEY = 'test-key';
      delete process.env.STEEL_API_KEY;
      referenceResearch.clearCache();
    });

    const licensed = (n, seed, licence = 'by/4.0') => {
      const page = `https://photos${n}.example.net/item`;
      return {
        page, image: `${page}.jpg`, title: `Item ${n}`, seed,
        html: licence && `<script type="application/ld+json">{"@type":"ImageObject","contentUrl":"${page}.jpg","license":"https://creativecommons.org/licenses/${licence}/","creator":{"name":"Asha"}}</script>`,
      };
    };
    const photosSent = async (body) =>
      Promise.all(body.contents.flatMap((c) => c.parts || c).filter((p) => p.inlineData).map((p) => differenceHash(Buffer.from(p.inlineData.data, 'base64'))));
    const looksLike = async (hash, seed) => hashDistance(hash, await differenceHash(await picture(seed))) <= 5;

    it('gives every spreadsheet row its own research, prompt and images, and one failure does not stop the others', async () => {
      process.env.STEEL_API_KEY = 'test-steel-key';
      const skus = Array.from({ length: 3 }, newSku);
      world.pages = [licensed(1, 71), licensed(2, 72), licensed(3, 73)];
      const csv = [
        'Product Name,Brand,Model,Colour,SKU,Price,Stock,Image Prompt,Reference URLs',
        `Copper Lamp,Glow,CL-1,Copper,${skus[0]},1200,0,Show the cord,${world.pages[0].page}`,
        `Teak Stool,Oak,TS-2,Brown,${skus[1]},900,4,,${world.pages[1].page}`,
        `Wool Rug,Loom,WR-3,Red,${skus[2]},700,2,Show the weave,${world.pages[2].page}`,
      ].join('\n');
      const [sheet] = (await parseSpreadsheet(new TextEncoder().encode(csv), 'goods.csv')).sheets;
      const rows = rowsFromSheet(sheet);
      assert.deepEqual([rows[0].instructions, rows[0].referenceUrls, rows[0].model, rows[0].imageUrl], ['Show the cord', world.pages[0].page, 'CL-1', '']);
      world.refuse = 'Wool Rug';
      const batch = await create(rows, { mode: 'images', instruction: 'Neutral grey background everywhere.' });
      await runAll(batch);
      const done = await get(batch);
      assert.deepEqual(done.items.map((i) => i.status), ['needs_review', 'needs_review', 'failed']);

      const calls = Object.fromEntries(['Copper Lamp', 'Teak Stool'].map((n) => [n, world.calls.image.filter((b) => JSON.stringify(b.contents).includes(n))]));
      for (const [n, own, seed, other] of [['Copper Lamp', 'Show the cord', 71, 'Show the weave'], ['Teak Stool', 'TS-2', 72, 'Show the cord']]) {
        assert.equal(calls[n].length, 1, `the image model is called once for ${n}`);
        const prompt = JSON.stringify(calls[n][0].contents);
        assert.ok(prompt.includes('Neutral grey background everywhere.') && prompt.includes(own) && !prompt.includes(other));
        const sent = await photosSent(calls[n][0]);
        assert.equal(sent.length, 1);
        assert.ok(await looksLike(sent[0], seed), `${n} is made from the photo on its own page`);
      }
      assert.deepEqual(done.items.map((i) => i.research?.pages), [1, 1, 1]);
      assert.equal(done.researchPages, world.calls.steel.length, 'the count shown is the number of real requests');
      assert.equal(done.imageModelCalls, world.calls.image.length);
      const lamp = await product(done.items[0].productId);
      assert.deepEqual([lamp.sku, lamp.stockQty, lamp.isPublished], [skus[0], 0, false]);
      assert.equal(lamp.attributes.find((a) => a.key === 'Model').value, 'CL-1');
      assert.equal((await products()).filter((p) => skus.includes(p.sku)).length, 2, 'images never become products of their own');

      const { data } = await act(batch, 'approve', { selections: done.items.slice(0, 2).map((i) => ({ index: i.index, imageIds: i.images.map((x) => x.imageId) })) });
      assert.ok(data.results.every((r) => r.ok), JSON.stringify(data.results));
      const [image] = (await product(done.items[1].productId)).images;
      assert.equal(image.provenance.sources[0].sourceUrl, world.pages[1].page);
      assert.match(image.provenance.sources[0].creditLine, /Asha/);
    });

    it('uses a photo without a licence only when the seller says their rights cover the links, and never a restricted one', async () => {
      process.env.STEEL_API_KEY = 'test-steel-key';
      world.pages = [licensed(4, 74, ''), licensed(5, 75, 'by-nc/4.0')];
      const rows = world.pages.map((p, i) => ({ name: `Item ${i + 4}`, sku: newSku(), price: '100', stock: '1', referenceUrls: p.page }));
      const without = await create(rows, { mode: 'images' });
      await runAll(without);
      assert.deepEqual((await Promise.all(world.calls.image.map(photosSent))).map((p) => p.length), [0, 0]);
      await discardAll(without);

      world.calls.image = [];
      const covered = await create(rows.map((r) => ({ ...r, sku: newSku() })), { mode: 'images', linkRights: OWN });
      await runAll(covered);
      const sent = await Promise.all(world.calls.image.map(photosSent));
      assert.deepEqual(sent.map((p) => p.length), [1, 0], 'the non-commercial photo stays out');
      assert.ok(await looksLike(sent[0][0], 74));
      assert.equal(JSON.stringify((await get(covered))).includes('linkRights'), false);
      await discardAll(covered);
    });

    it('says when product links could not be used', async () => {
      const batch = await create([{ name: 'Plain Cup', sku: newSku(), price: '10', stock: '1', referenceUrls: 'https://a.example/p' }], { mode: 'images' });
      await runAll(batch);
      const [item] = (await get(batch)).items;
      assert.ok(item.notes.some((n) => n.includes('photo search is not set up')), JSON.stringify(item.notes));
      await discardAll(batch);
    });

    it('imports an Excel file with a picture per row, exports it, imports it again and finds nothing changed', async () => {
      const skus = Array.from({ length: 5 }, newSku);
      const file = await writeWorkbook({
        sheetName: 'Goods', headers: ['Photo', 'Product Name', 'Brand Name', 'SKU', 'Price', 'Stock', 'Tags', 'Variants'],
        rows: skus.map((sku, i) => [null, `Item ${sku}`, 'Loom', sku, 100 + i, i, 'summer, new', i === 1 ? `Size=S; Colour=Black; SKU=${sku}-S; Price=99; Stock=0\nSize=M; Colour=White; SKU=${sku}-M` : null]),
        pictures: await Promise.all(skus.map(async (_, i) => ({ row: i, data: await png(40 + i), mimeType: 'image/png' }))),
      });
      const load = async (bytes) => {
        const [sheet] = (await parseSpreadsheet(bytes, 'goods.xlsx')).sheets;
        return { rows: rowsFromSheet(sheet), pictures: sortPictures(sheet).matched };
      };
      const importFile = async ({ rows, pictures }, duplicateAction) => {
        const withPhotos = rows.map((r) => ({
          ...r, duplicateAction, photos: pictures.filter((p) => p.row === r.rowNumber).map((p) => ({ key: p.name, name: p.name })),
        }));
        const batch = await create(withPhotos, { mode: 'import' });
        for (const [i, r] of rows.entries()) {
          if (batch.items[i].status !== 'waiting') continue;
          for (const p of pictures.filter((x) => x.row === r.rowNumber)) assert.equal((await addPhoto(batch, i, p.name, p.data)).status, 201);
        }
        await runAll(batch);
        return get(batch);
      };

      const before = await credits();
      const first = await importFile(await load(file), 'skip');
      assert.equal(first.counts.done, 5, JSON.stringify(first.items.map((i) => i.reason)));
      assert.equal(await credits(), before, 'an import without AI is free');
      assert.equal(world.calls.listing.length + world.calls.image.length, 0);
      const saved = await Promise.all(first.items.map((i) => product(i.productId)));
      const pixels = new Set();
      for (const [i, p] of saved.entries()) {
        assert.deepEqual([p.sku, p.vendor, p.priceCents, p.stockQty, p.isPublished], [skus[i], 'Loom', 10_000 + i * 100, i, false]);
        assert.equal(p.images.length, 1);
        assert.equal(p.images[0].rights.basis, 'OWN_PHOTO');
        pixels.add(Buffer.from(await (await send(p.images[0].url)).arrayBuffer()).toString('base64'));
      }
      assert.equal(pixels.size, 5, 'every product has its own picture');
      assert.deepEqual(saved[1].variants.map((v) => [v.option1Value, v.option2Value, v.sku, v.stockQty]), [['S', 'Black', `${skus[1]}-S`, 0], ['M', 'White', `${skus[1]}-M`, undefined]]);

      const links = (p) => p.images.map((img) => img.url);
      const exported = await writeWorkbook({
        sheetName: 'Products', headers: ['Photo', ...CATALOG_HEADERS], rows: catalogRows(saved, links).map((r) => [null, ...r]),
        pictures: await Promise.all(saved.map(async (p, i) => ({ row: i, data: Buffer.from(await (await send(p.images[0].url)).arrayBuffer()), mimeType: 'image/png', name: p.images[0].id }))),
      });
      const again = await load(exported);
      assert.equal(again.pictures.length, 5);
      assert.deepEqual(again.rows.map((r) => r.productId), saved.map((p) => p.id));

      const skipped = await importFile(again, 'skip');
      assert.equal(skipped.counts.skipped, 5);
      const total = (await products()).length;
      // The screen leaves out pictures that the product already has.
      const updated = await importFile({ rows: again.rows, pictures: [] }, 'update');
      assert.equal(updated.counts.done, 5, JSON.stringify(updated.items.map((i) => i.reason)));
      assert.equal((await products()).length, total, 'no duplicates');
      const compare = await Promise.all(saved.map((p) => product(p.id)));
      assert.equal(catalogCsv(compare, links), catalogCsv(saved, links));
    });

    it('calls the image model with the instruction, the product and its photo, and saves nothing without approval', async () => {
      const sku = newSku();
      const before = await credits();
      const batch = await create(
        [{ name: 'Blue mug', vendor: 'Loom', price: '20', stock: '0', sku, colour: 'Blue', instructions: 'Show steam.', photos: [{ key: 'a', name: 'a.png' }] }],
        { mode: 'images', imagesPerProduct: 2, styleTemplate: 'minimal-dark', instruction: 'Use a marble table.' }
      );
      assert.equal((await addPhoto(batch, 0, 'a', await png(1), null)).data.code, 'RIGHTS_NOT_CONFIRMED');
      assert.equal((await addPhoto(batch, 0, 'a', await png(1))).status, 201);
      assert.equal((await addPhoto(batch, 0, 'a', await png(1))).status, 201, 'sending it again is harmless');
      const result = await run(batch, 0);
      assert.equal(result.item.status, 'needs_review', JSON.stringify(result.item));
      assert.ok(result.events.some((e) => e.data.stage === 'Generating product images'));

      assert.equal(world.calls.image.length, 2);
      for (const request of world.calls.image) {
        const sent = JSON.stringify(request);
        for (const wanted of [/Use a marble table/, /Show steam/, /dark, near-black luxury studio/, /Blue mug/, /Loom/]) assert.match(sent, wanted);
        assert.equal(request.contents.flatMap((c) => c.parts).filter((p) => p.inlineData).length, 1, 'the photo is sent');
      }
      assert.match(JSON.stringify(world.calls.listing[0]), /Use a marble table/);
      const review = await get(batch);
      assert.equal(review.imageModelCalls, 2);
      assert.equal(review.items[0].providerCalls.last.ok, true);
      assert.equal(review.items[0].images.length, 2);
      assert.equal(await credits(), before - 4, '2 for the text and 1 for each image');

      const draft = await product(result.item.productId);
      assert.deepEqual([draft.stockQty, draft.vendor, draft.priceCents, draft.isPublished], [0, 'Loom', 2000, false]);
      assert.equal(draft.images.length, 1, 'only the seller’s own photo');
      assert.equal((await call(`${base}/${batch.id}`, null, { as: 'other_admin' })).status, 404);

      assert.equal((await act(batch, 'approve', { selections: [] })).status, 400);
      assert.equal((await act(batch, 'approve', { selections: [{ index: 0, imageIds: ['nope'] }] })).data.results[0].ok, false);
      const approved = await act(batch, 'approve', { selections: [{ index: 0, imageIds: [review.items[0].images[0].imageId] }] });
      assert.deepEqual(approved.data.results, [{ index: 0, ok: true }]);
      const after = await product(draft.id);
      assert.equal(after.images.length, 2);
      assert.equal(after.isPublished, false);
      assert.equal((await get(batch)).items[0].status, 'done');
      assert.equal(await credits(), before - 4);
    });

    it('maps each style to its view', async () => {
      const views = { 'white-background': /pure-white studio/, lifestyle: /lifestyle environment/, 'three-quarter': /45-degree three-quarter/ };
      for (const [styleTemplate, wanted] of Object.entries(views)) {
        const batch = await create([{ name: `Cup ${styleTemplate}`, price: '5' }], { mode: 'images', styleTemplate });
        assert.equal((await run(batch, 0)).item.status, 'needs_review');
        assert.match(JSON.stringify(world.calls.image.at(-1)), wanted);
        await discardAll(batch);
      }
    });

    it('shows the image model the saved photos of an existing product', async () => {
      const sku = newSku();
      const first = await create([{ name: 'Tin', price: '7', sku, photos: [{ key: 'a', name: 'a.png' }] }], { mode: 'import' });
      await addPhoto(first, 0, 'a', await png(7));
      assert.equal((await run(first, 0)).item.status, 'done');
      const again = await create([{ name: 'Tin', sku, duplicateAction: 'update' }], { mode: 'images' });
      const { item } = await run(again, 0);
      assert.equal(item.status, 'needs_review', JSON.stringify(item));
      assert.equal(item.action, 'updated');
      assert.equal(world.calls.image[0].contents.flatMap((c) => c.parts).filter((p) => p.inlineData).length, 1);
      await discardAll(again);
      assert.equal((await product(item.productId)).images.length, 1);
    });

    it('makes images only, and changes nothing else about an existing product', async () => {
      const first = await create([{ name: 'Tote', price: '349', stock: '4', sku: newSku(), vendor: 'Loom', category: 'Bags', description: 'Natural cotton.' }], { mode: 'listings' });
      const made = await product((await run(first, 0)).item.productId);
      const texts = world.calls.listing.length;
      const before = await credits();
      const batch = await create([{ productId: made.id, name: made.generatedTitle, sku: made.sku, price: '349', stock: '4', description: 'Natural cotton.', duplicateAction: 'update' }], { mode: 'photos' });
      const { item } = await run(batch, 0);
      assert.deepEqual([item.status, item.action, item.usedAi], ['needs_review', 'unchanged', null], JSON.stringify(item));
      assert.equal(world.calls.listing.length, texts, 'no text is written');
      assert.equal(world.calls.image.length, 1);
      assert.match(JSON.stringify(world.calls.image[0]), /Natural cotton/);
      assert.equal(await credits(), before - 1);
      assert.deepEqual(await product(made.id), made);
      const [{ imageId }] = (await get(batch)).items[0].images;
      await act(batch, 'approve', { selections: [{ index: 0, imageIds: [imageId] }] });
      const after = await product(made.id);
      assert.equal(after.images.length, 1);
      assert.deepEqual([after.generatedTitle, after.priceCents, after.stockQty, after.isPublished], [made.generatedTitle, 34900, 4, false]);
    });

    it('finishes products 1 and 3 when product 2 fails, and a retry pays only for what it makes', async () => {
      world.refuse = 'Unlucky vase';
      const before = await credits();
      const batch = await create(['Mug', 'Unlucky vase', 'Bowl'].map((n) => ({ name: n, price: '9', sku: newSku(), vendor: 'Acme' })), { mode: 'images' });
      await runAll(batch);
      let now = await get(batch);
      assert.deepEqual(now.items.map((i) => i.status), ['needs_review', 'failed', 'needs_review']);
      assert.match(now.items[1].reason, /refused/);
      assert.equal(now.items[1].providerCalls.failed, 1);
      assert.equal(now.items[1].productId, null);
      assert.equal(await credits(), before - 6);

      world.refuse = null;
      const calls = world.calls.image.length;
      const retried = await act(batch, 'items/1/retry');
      assert.equal(retried.data.batch.items[1].status, 'waiting');
      assert.equal((await run(batch, 1)).item.status, 'needs_review');
      assert.equal(world.calls.image.length, calls + 1);
      assert.equal(await credits(), before - 9);
      // Running finished products again does nothing.
      now = await get(batch);
      for (const i of [0, 1, 2]) assert.equal((await run(batch, i)).ran, false);
      assert.equal(world.calls.image.length, calls + 1);
      assert.equal(await credits(), before - 9);
      await discardAll(now);
    });

    it('goes on after a run was cut off without repeating or charging anything twice', async () => {
      const before = await credits();
      const batch = await create([{ name: 'Lamp', price: '9', sku: newSku() }, { name: 'Desk', price: '9', sku: newSku() }], { mode: 'images', imagesPerProduct: 2 });
      await run(batch, 0);
      const [first, second] = await Promise.all([run(batch, 1), run(batch, 1)]);
      assert.equal([first, second].filter((r) => r.ran).length, 1, 'only one of two equal requests runs');
      assert.equal(world.calls.image.length, 4);
      const total = (await products()).length;

      // As if the server had stopped after saving the product and before saving the result.
      const cutOff = (b) => {
        Object.assign(b.items[1], { status: 'running', productId: null, charged: { listing: false, images: 0 }, lease: { runId: 'gone', expiresAt: '2020-01-01T00:00:00.000Z' } });
      };
      await backend.editBatch(batch.id, cutOff);
      assert.equal((await get(batch)).items[1].status, 'waiting');
      const spent = await credits();
      assert.equal((await run(batch, 1)).item.status, 'needs_review');
      assert.equal(world.calls.image.length, 4, 'no image is made again');
      assert.equal((await products()).length, total, 'no second product');
      assert.equal(await credits(), spent - 4);
      assert.equal(before - spent, 8);
      await discardAll(batch);
    });

    it('pauses the batch without a key or quota, and finishes without AI only when asked', async () => {
      delete process.env.GEMINI_API_KEY;
      const before = await credits();
      const batch = await create([{ name: 'Rug', price: '9', sku: newSku() }, { name: 'Mat', price: '9', sku: newSku() }], { mode: 'images' });
      const stopped = await run(batch, 0);
      assert.equal(stopped.pause.code, 'GEMINI_NOT_CONFIGURED');
      assert.equal(stopped.item.status, 'waiting');
      assert.equal(world.calls.image.length + world.calls.search.length, 0);
      assert.equal((await run(batch, 1)).code, 'BATCH_PAUSED');

      process.env.GEMINI_API_KEY = 'test-key';
      world.images = 'quota';
      await act(batch, 'resume');
      const quota = await run(batch, 0);
      assert.equal(quota.pause.code, 'QUOTA_EXHAUSTED', JSON.stringify(quota));
      assert.equal(quota.item.status, 'waiting');
      assert.ok(quota.item.providerCalls.failed >= 1);
      assert.equal(await credits(), before);

      world.listing = 'quota';
      await act(batch, 'resume', { withoutAi: true });
      await runAll(batch);
      const done = await get(batch);
      assert.deepEqual(done.items.map((i) => [i.status, i.usedAi]), [['done', false], ['done', false]]);
      assert.match(done.items[0].notes.join(' '), /Built from your details, without AI/);
      assert.equal(await credits(), before, 'text without AI is free');

      const listings = await create([{ name: 'Fan', price: '9' }], { mode: 'listings' });
      assert.equal((await run(listings, 0)).pause.code, 'QUOTA_EXHAUSTED');
      world.listing = 'ok';
      await act(listings, 'resume');
      assert.equal((await run(listings, 0)).item.usedAi, true);
      assert.equal(await credits(), before - 2);
    });

    it('cancels what has not started and keeps what is finished', async () => {
      const batch = await create(['A1', 'A2', 'A3'].map((n) => ({ name: n, price: '9' })), { mode: 'listings' });
      const kept = (await run(batch, 0)).item.productId;
      const cancelled = (await act(batch, 'cancel')).data.batch;
      assert.deepEqual(cancelled.items.map((i) => i.status), ['done', 'cancelled', 'cancelled']);
      assert.equal((await run(batch, 1)).ran, false);
      assert.ok(await product(kept));
    });

    it('keeps a failed row, corrects it and never guesses a price', async () => {
      const sku = newSku();
      const batch = await create(
        [{ name: 'Tray', price: '$20', vendor: 'Acme', sku, description: 'Made in Jaipur.', stock: '4', rowNumber: 7, sheet: 'Goods' }, { name: 'Free tray', stock: '' }, { name: '', price: '4', rowNumber: 9 }],
        { mode: 'listings' }
      );
      assert.deepEqual(batch.items.map((i) => [i.status, i.field]), [['failed', 'price'], ['waiting', null], ['failed', 'name']]);
      assert.equal((await act(batch, 'items/0/retry', { changes: { price: '$21' } })).data.batch.items[0].status, 'failed');
      await act(batch, 'items/0/retry', { changes: { price: '₹20' } });
      const { item } = await run(batch, 0);
      assert.deepEqual([item.rowNumber, item.sheet], [7, 'Goods']);
      const saved = await product(item.productId);
      assert.deepEqual([saved.priceCents, saved.vendor, saved.sku, saved.stockQty, saved.sellerNotes], [2000, 'Acme', sku, 4, 'Made in Jaipur.']);
      const free = (await run(batch, 1)).item;
      assert.equal(free.priceNeeded, true);
      assert.match(free.notes.join(' '), /stock is empty/);
      const unpriced = await product(free.productId);
      assert.deepEqual([unpriced.askingPrice, unpriced.priceCents, unpriced.stockQty, unpriced.vendor], ['', 0, null, '']);
      assert.equal((await call(`/api/products/${unpriced.id}`, { isPublished: true }, { method: 'PUT' })).status, 400);
    });

    it('skips repeats by default, also for a product added after the batch was made', async () => {
      const sku = newSku();
      const batch = await create([{ name: 'One', price: '1', sku }, { name: 'Two', price: '2', sku: sku.toLowerCase() }], { mode: 'import' });
      assert.match(batch.items[1].reason, /already in item 1 of this file/);
      const other = await create([{ name: 'Other', price: '1', sku }], { mode: 'import' });
      await run(other, 0);
      assert.equal((await run(batch, 0)).item.status, 'skipped');
      assert.equal((await products()).filter((p) => p.sku?.toLowerCase() === sku.toLowerCase()).length, 1);

      const update = await create([{ name: 'Uno', price: '5', sku, duplicateAction: 'update' }, { name: 'Uno', stock: '8', sku, duplicateAction: 'update' }], { mode: 'import' });
      assert.equal((await run(update, 1)).code, 'WAIT_FOR_EARLIER_ROW');
      await runAll(update);
      const [saved] = (await products()).filter((p) => p.sku === sku);
      assert.deepEqual([saved.priceCents, saved.stockQty, saved.productNameInput], [500, 8, 'Uno']);
    });

    it('blocks a Shutterstock link, uses a licensed link, and leaves an unclear one to the seller', async () => {
      const links = ['https://image.shutterstock.com/aero-9.jpg', 'https://images.pexels.com/photos/123/aero.jpg', 'https://forum.example.com/aero-x1.jpg'];
      const rows = [
        { name: 'Aero', price: '9', imageUrl: links.slice(0, 2).join('\n'), sourceUrl: 'https://www.pexels.com/photo/aero-123/' },
        { name: 'Aero X1', price: '9', imageUrl: links[2] },
      ];
      const batch = await create(rows, { mode: 'images' });
      const sentPhotos = () => world.calls.image.at(-1).contents.flatMap((c) => c.parts).filter((p) => p.inlineData).length;
      const rightsOf = async (item) => (await product(item.productId)).images.map((i) => [i.originalUrl || i.url, i.rights.basis]);

      const licensed = (await run(batch, 0)).item;
      assert.deepEqual(await rightsOf(licensed), [[links[1], 'WEB_LICENCE']]);
      assert.match(licensed.notes.join(' '), /Photo not added/);
      assert.ok(!world.calls.fetched.includes(links[0]));
      assert.equal(sentPhotos(), 1, 'only the licensed photo reaches the model');

      const unclear = (await run(batch, 1)).item;
      assert.deepEqual(await rightsOf(unclear), [[links[2], 'UNCONFIRMED']]);
      assert.match(unclear.notes.join(' '), /no licence that we could find/);
      assert.equal(sentPhotos(), 0);
      await discardAll(batch);

      const confirmed = await create([rows[1], { ...rows[0], name: 'Aero 3' }], { mode: 'images', linkRights: OWN });
      assert.deepEqual(await rightsOf((await run(confirmed, 0)).item), [[links[2], 'OWN_PHOTO']]);
      assert.equal(sentPhotos(), 1);
      assert.match((await run(confirmed, 1)).item.notes.join(' '), /Photo not added/, 'a statement never unlocks a restricted photo');
      await discardAll(confirmed);
    });

    it('says which photo is missing instead of going on without it', async () => {
      const batch = await create([{ name: 'Clock', price: '9', photos: [{ key: 'x', name: 'clock-front.jpg' }] }], { mode: 'import' });
      const { item } = await run(batch, 0);
      assert.equal(item.status, 'failed');
      assert.match(item.reason, /clock-front\.jpg/);
      await act(batch, 'items/0/retry', { withoutMissingPhotos: true });
      assert.equal((await run(batch, 0)).item.status, 'done');
    });

    it('limits open products with images and counts the unapproved ones', async () => {
      const rows = (n) => Array.from({ length: n }, (_, i) => ({ name: `Row ${i}`, price: '1' }));
      assert.equal((await call(base, { rows: rows(21), settings: { mode: 'images' } })).data.code, 'TOO_MANY_IMAGE_PRODUCTS');
      const batch = await create(rows(20), { mode: 'images' });
      const refused = await call(base, { rows: rows(1), settings: { mode: 'images' } });
      assert.match(refused.data.error, /20 from earlier batches are not finished/);
      await act(batch, 'cancel');
      assert.equal((await call(base, { rows: rows(101), settings: { mode: 'import' } })).data.code, 'TOO_MANY_ROWS');
      assert.equal((await call(base, { rows: rows(1), settings: { mode: 'images', imagesPerProduct: 5 } })).data.code, 'INVALID_IMAGE_COUNT');
    });

    it('lets shoppers see a photo of a published product, and nobody else’s private ones', async () => {
      const batch = await create([{ name: 'Vase', price: '9', photos: [{ key: 'v', name: 'v.png' }] }], { mode: 'import' });
      await addPhoto(batch, 0, 'v', await png(5));
      const { item } = await run(batch, 0);
      const { images } = await product(item.productId);
      assert.equal((await send(images[0].url, null, { as: null })).status, 401);
      assert.equal((await call(`/api/products/${item.productId}`, { isPublished: true }, { method: 'PUT' })).status, 200);
      assert.equal((await send(images[0].url, null, { as: null })).status, 200);
    });
  });
}

describe('Clean-up of old workflows on Vercel', () => {
  it('never removes bulk images that still wait for approval', async () => {
    const saved = await transaction((doc) => {
      const old = doc.studioWorkflows;
      doc.studioWorkflows = [];
      return old;
    });
    const store = createStateWorkflowStore({});
    const record = (id, batch) => ({ id, ownerUserId: 1, status: 'completed', approval: null, batch, stages: [], references: [], usedSources: [], searchDataPurged: true, updatedAt: new Date().toISOString() });
    await store.create(record('bulk-open', { id: 'b', index: 0, released: false }));
    await store.create(record('bulk-discarded', { id: 'b', index: 1, released: true }));
    for (let i = 0; i < 45; i += 1) await store.create(record(`wf-${i}`, null));
    const ids = await transaction((doc) => {
      const left = doc.studioWorkflows.map((w) => w.id);
      doc.studioWorkflows = saved;
      return left;
    });
    assert.equal(ids.length, 40);
    assert.ok(ids.includes('bulk-open'));
    assert.ok(!ids.includes('bulk-discarded'));
  });
});
