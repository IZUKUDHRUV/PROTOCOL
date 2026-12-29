import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'bulk-studio-'));
process.env.CATALOG_STATE_FILE = path.join(tmp, 'state.json');
process.env.STUDIO_MEDIA_DIR = path.join(tmp, 'media');
process.env.ADMIN_USERNAME = 'owner_admin';
process.env.ADMIN_PASSWORD = 'password123';
delete process.env.GEMINI_API_KEY;

const { BACKENDS } = await import('./testing/backends.mjs');
const { installWorld, picture } = await import('./testing/outsideWorld.mjs');
const { resetStudioRateLimitsForTest } = await import('./studioSecurity.mjs');

const OWN = { basis: 'OWN_PHOTO', confirmed: true };
const world = installWorld();
const upload = `data:image/jpeg;base64,${(await picture(77, { width: 64, height: 64 })).toString('base64')}`;

after(async () => {
  world.restore();
  await fs.rm(tmp, { recursive: true, force: true });
});

for (const [name, start] of Object.entries(BACKENDS)) {
  describe(`Bulk AI Studio data on the ${name}`, () => {
    let backend;
    let token;
    let count = 0;
    const admin = async (p, body, method = body ? 'POST' : 'GET') => {
      const res = await fetch(`http://127.0.0.1:${backend.server.address().port}${backend.toUrl(p)}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, data: await res.json() };
    };
    const products = async () => (await admin('/api/products')).data.products;
    const product = async (id) => (await products()).find((p) => p.id === id);
    const withSku = async (sku) => (await products()).filter((p) => p.sku === sku);
    const newSku = () => `SKU-${(count += 1)}`;
    const run = async (...items) => {
      const res = await admin('/api/admin/orchestrate', { instruction: 'Write listings.', items });
      assert.equal(res.status, 201, JSON.stringify(res.data));
      return res.data.job;
    };
    const retry = (job, index, row = {}) => admin(`/api/admin/bulk-jobs/${job.id}/rows/${index}/retry`, { row });
    const credits = async () => (await admin('/api/admin/bulk-jobs')).data.remainingCredits;

    before(async () => {
      backend = await start();
      token = (await admin('/api/auth/login', { username: 'owner_admin', password: 'password123' })).data.token;
    });
    after(() => new Promise((resolve) => backend.server.close(resolve)));
    beforeEach(() => {
      world.reset();
      resetStudioRateLimitsForTest();
    });

    it('keeps a failed row and retries only that row with the corrected price', async () => {
      const sku = newSku();
      const job = await run(
        { name: 'Good mug', price: '₹10', sku: newSku() },
        { name: 'Blue mug', price: '$20', vendor: 'Acme', sku, stock: '7', category: 'Kitchen', description: 'Hand thrown in Jaipur.', rowNumber: 3 }
      );
      assert.equal(job.failedCount, 1);
      const failed = job.items[1];
      assert.equal(failed.field, 'price');
      assert.equal(failed.rowNumber, 3);
      assert.equal(failed.input.price, '$20');
      const before = (await products()).length;

      const res = await retry(job, 1, { price: '₹20' });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      assert.equal(res.data.job.succeededCount, 2);
      assert.equal(res.data.job.failedCount, 0);
      assert.equal(res.data.item.input, undefined);
      assert.equal((await products()).length, before + 1);
      const saved = await product(res.data.item.productId);
      assert.equal(saved.priceCents, 2000);
      assert.equal(saved.vendor, 'Acme');
      assert.equal(saved.sku, sku);
      assert.equal(saved.stockQty, 7);
      assert.match(saved.sellerNotes, /Hand thrown in Jaipur/);
      assert.equal(saved.isPublished, false);

      const left = await credits();
      assert.equal((await retry(job, 1)).data.code, 'ROW_NOT_FAILED');
      assert.equal(await credits(), left, 'a second retry charges nothing');
    });

    it('charges nothing for failed or skipped rows and counts a retry once', async () => {
      const start = await credits();
      const job = await run({ name: 'Bad', price: 'cheap', sku: newSku() });
      assert.equal(await credits(), start);
      assert.equal((await retry(job, 0)).data.item.status, 'failed');
      assert.equal(await credits(), start);
      assert.equal((await retry(job, 0, { price: '5' })).data.item.status, 'completed');
      assert.equal(await credits(), start - 2);
    });

    it('leaves a missing price empty, saves the draft and blocks publishing', async () => {
      const job = await run({ name: 'No price', sku: newSku() }, { name: 'Zero price', price: '0', sku: newSku() });
      for (const item of job.items) {
        assert.equal(item.priceNeeded, true);
        const saved = await product(item.productId);
        assert.equal(saved.askingPrice, '');
        assert.equal(saved.priceCents, 0);
        const refused = await admin(`/api/products/${saved.id}`, { isPublished: true }, 'PUT');
        assert.equal(refused.status, 400);
        assert.match(refused.data.error, /Set a price/);
      }
    });

    it('keeps stock 0 as 0, leaves blank empty and says so, and refuses bad counts', async () => {
      const job = await run(
        { name: 'Zero', price: '9', stock: '0' }, { name: 'Blank', price: '9' }, { name: 'Twelve', price: '9', stock: '12' },
        { name: 'Negative', price: '9', stock: '-3' }, { name: 'Text', price: '9', stock: 'many' }
      );
      const stock = await Promise.all(job.items.slice(0, 3).map(async (i) => (await product(i.productId)).stockQty));
      assert.deepEqual(stock, [0, null, 12]);
      assert.deepEqual(job.items[0].notes, []);
      assert.match(job.items[1].notes[0], /stock is empty/);
      assert.deepEqual(job.items.slice(3).map((i) => [i.status, i.field]), [['failed', 'stock'], ['failed', 'stock']]);
    });

    it('applies the same stock and price rules to the older batch import', async () => {
      const res = await admin('/api/admin/batch-listings', {
        items: [{ name: 'Zero', price: '9', stock: '0' }, { name: 'Blank' }, { name: 'Bad', price: '9', stock: '-1' }],
      });
      assert.deepEqual(res.data.products.map((p) => p.stockQty), [0, 0]);
      assert.equal(res.data.products[1].askingPrice, '');
      assert.match(res.data.failedRows[0].error, /not a valid stock count/);
    });

    it('leaves the brand and SKU empty when none is given', async () => {
      const job = await run({ name: 'Plain mug', price: '9' });
      const saved = await product(job.items[0].productId);
      assert.equal(saved.vendor, '');
      assert.equal(saved.sku, '');
      assert.doesNotMatch(JSON.stringify(saved), /Catalog Genius/);
    });

    it('reports a row without a name by its line number, and it can be named', async () => {
      const job = await run({ price: '9', sku: newSku(), rowNumber: 6 });
      assert.equal(job.items[0].name, 'Row 6');
      assert.match(job.items[0].error, /name is missing/);
      assert.equal((await retry(job, 0, { name: 'Found it' })).data.item.status, 'completed');
    });

    it('skips repeated SKUs by default, so the same file twice makes no duplicates', async () => {
      const file = [{ name: 'A', price: '1', sku: newSku() }, { name: 'B', price: '2', sku: newSku() }];
      await run(...file);
      const start = [(await products()).length, await credits()];
      const again = await run(...file.map((r) => ({ ...r, sku: r.sku.toLowerCase() })));
      assert.equal(again.skippedCount, 2);
      assert.match(again.items[0].reason, /already in your catalog/);
      assert.deepEqual([(await products()).length, await credits()], start);
    });

    it('handles a SKU that repeats inside one file: skip, update or create', async () => {
      const rows = (sku, duplicateAction) => [
        { name: 'First', price: '1', sku, rowNumber: 2 }, { name: 'Second', price: '2', sku, rowNumber: 3, duplicateAction },
      ];
      const [a, b, c] = [newSku(), newSku(), newSku()];
      assert.match((await run(...rows(a))).items[1].reason, /already used by row 2/);
      assert.equal((await withSku(a)).length, 1);
      assert.equal((await run(...rows(b, 'update'))).items[1].action, 'updated');
      assert.deepEqual((await withSku(b)).map((p) => p.priceCents), [200]);
      await run(...rows(c, 'create'));
      assert.equal((await withSku(c)).length, 2);
      const unclear = await run({ name: 'Third', price: '3', sku: c, duplicateAction: 'update' });
      assert.match(unclear.items[0].error, /2 products use SKU/);
    });

    it('updates a draft without clearing what the file leaves blank', async () => {
      const sku = newSku();
      const first = await run({ name: 'Mug', price: '50', stock: '4', vendor: 'Acme', sku, description: 'Blue glaze.' });
      const id = first.items[0].productId;
      const job = await run({ name: 'Mug large', sku, stock: '0', duplicateAction: 'update' });
      assert.equal(job.items[0].productId, id);
      const saved = await product(id);
      assert.equal(saved.generatedTitle, 'Mug large');
      assert.deepEqual([saved.priceCents, saved.stockQty, saved.vendor, saved.sku], [5000, 0, 'Acme', sku]);
      assert.match(saved.generatedDescription, /Blue glaze/);
    });

    it('changes only the file values of a live product, and uses no credits', async () => {
      const sku = newSku();
      const first = await run({ name: 'Live mug', price: '50', stock: '4', sku, description: 'Old text.' });
      const id = first.items[0].productId;
      assert.equal((await admin(`/api/products/${id}`, { isPublished: true }, 'PUT')).status, 200);
      const start = await credits();
      const job = await run({
        name: 'New name', price: '60', stock: '9', sku, description: 'New text.', duplicateAction: 'update',
        imageUrl: upload, rightsConfirmation: OWN,
      });
      assert.match(job.items[0].notes[0], /product is live/);
      const saved = await product(id);
      assert.deepEqual([saved.priceCents, saved.stockQty, saved.isPublished, saved.images.length], [6000, 9, true, 0]);
      assert.equal(saved.generatedTitle, 'Live mug');
      assert.equal(await credits(), start);
    });

    it('does not store uploaded pictures with a failed row, but accepts them again', async () => {
      const job = await run({ name: 'Mug', price: '$1', sku: newSku(), imageUrl: upload, rightsConfirmation: OWN });
      assert.equal(job.items[0].input.imageUrl, '');
      assert.equal(job.items[0].input.photoMissing, true);
      assert.equal((await retry(job, 0, { price: '1', imageUrl: upload })).data.code, 'RIGHTS_NOT_CONFIRMED');
      const res = await retry(job, 0, { price: '1', imageUrl: upload, rightsConfirmation: OWN });
      assert.equal((await product(res.data.item.productId)).images[0].rights.basis, 'OWN_PHOTO');
    });

    it('still leaves out a Shutterstock photo, for new and updated products', async () => {
      const sku = newSku();
      const row = { name: 'Shoe', price: '9', sku, imageUrl: 'https://image.shutterstock.com/aero-9.jpg' };
      assert.match((await run(row)).items[0].photoNote, /paid stock library/);
      assert.match((await run({ ...row, duplicateAction: 'update' })).items[0].photoNote, /paid stock library/);
      assert.equal((await withSku(sku))[0].images.length, 0);
    });

    it('refuses more rows than a batch can hold instead of dropping them', async () => {
      const res = await admin('/api/admin/bulk-jobs', { items: Array.from({ length: 101 }, (_, i) => ({ name: `Item ${i}` })) });
      assert.equal(res.status, 400);
      assert.equal(res.data.code, 'TOO_MANY_ROWS');
    });
  });
}
