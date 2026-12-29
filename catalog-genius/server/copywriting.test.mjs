import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { buildVariants } from './services/approvedCopy.mjs';
import { readFacts, readPrices } from './services/copyFacts.mjs';
import { resetStudioRateLimitsForTest } from './studioSecurity.mjs';
import { BACKENDS } from './testing/backends.mjs';
import { installWorld } from './testing/outsideWorld.mjs';

const PROMPT =
  'Premium oversized black cotton T-shirt from Loom, minimalist streetwear style, available in S, M, L and XL. Price ₹1,299. 240 GSM.';
const ENV = { GEMINI_API_KEY: 'test-gemini-key', ADMIN_USERNAME: 'owner_admin', ADMIN_PASSWORD: 'password123' };
const saved = {};
let world;
let mediaDir;

before(async () => {
  mediaDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cg-copy-'));
  for (const [key, value] of Object.entries({ ...ENV, STUDIO_MEDIA_DIR: mediaDir })) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  world = installWorld();
});
after(async () => {
  world.restore();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(mediaDir, { recursive: true, force: true });
});

describe('facts in AI copy', () => {
  it('knows the sizes in a range and nothing outside it', () => {
    const facts = readFacts("Men's tee, S to XL");
    for (const size of ['S', 'M', 'L', 'XL', 'Medium']) assert.ok(facts.hasSize(size), size);
    for (const size of ['XS', 'XXL', '42']) assert.ok(!facts.hasSize(size), size);
    assert.ok(!readFacts("Men's tee").hasSize('S'), 'the s of “men’s” is not a size');
  });

  it('tells a price from other numbers', () => {
    assert.deepEqual([...readPrices('Rs. 1,299 for 240 GSM, 50 pieces')], [129900]);
    assert.deepEqual([...readPrices('sells for 799')], [79900]);
    assert.deepEqual([...readPrices('240 GSM cotton')], []);
  });

  it('finds claims that the seller did not make', () => {
    const facts = readFacts('Black cotton tee');
    assert.deepEqual(facts.unsupported('A black cotton tee.'), []);
    assert.deepEqual(facts.unsupported('Organic, water-resistant, made in India, 300 GSM'), ['organic', '300', 'water-resistant', 'made in india']);
  });

  it('builds one variant for each combination, without made-up values', () => {
    const variants = buildVariants({ sizes: ['S', 'M', 'L'], colours: ['Black', 'White'] });
    assert.equal(variants.length, 6);
    const { option1Name, option1Value, option2Name, option2Value, sku, priceCents, stockQty } = variants[1];
    assert.deepEqual([option1Name, option1Value, option2Name, option2Value], ['Size', 'S', 'Colour', 'White']);
    assert.deepEqual([sku, priceCents, stockQty], [undefined, undefined, undefined]);
    assert.deepEqual(buildVariants({ sizes: ['Free size'], colours: ['Black'] }), []);
  });
});

for (const [label, start] of Object.entries(BACKENDS)) {
  describe(`Copywriting Agent on the ${label}`, () => {
    let backend;
    let token;
    const call = (p, { method = 'GET', body, auth = token } = {}) =>
      fetch(`http://127.0.0.1:${backend.server.address().port}${backend.toUrl(p)}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    const post = async (p, body, options = {}) => {
      const res = await call(p, { method: 'POST', body, ...options });
      return { status: res.status, data: await res.json() };
    };
    const suggest = (body, options) => post('/api/studio/copywriting/suggest', body, options);
    const valuesOf = ({ suggestions }) => Object.fromEntries(suggestions.map((s) => [s.field, s.value]));

    before(async () => {
      backend = await start();
      backend.useAdmin?.('owner_admin');
      token = (await post('/api/auth/login', { username: 'owner_admin', password: 'password123' }, { auth: null })).data.token;
    });
    after(() => new Promise((resolve) => backend.server.close(resolve)));
    beforeEach(() => {
      world.reset();
      resetStudioRateLimitsForTest();
    });

    it('sends the seller’s words to the model and returns what they support', async () => {
      world.copy = {
        name: 'Oversized Black T-shirt', brand: 'Loom', category: 'Clothing > T-shirts', price: '₹1,299', model: '', colour: ['Black'],
        description: 'A black cotton T-shirt with an oversized cut. It keeps to a minimalist streetwear look.',
        sizes: ['S', 'M', 'L', 'XL'], material: 'cotton', dimensions: '',
        specifications: [{ name: 'Fit', value: 'Oversized' }, { name: 'Weight', value: '240 GSM' }],
        tags: ['streetwear', 'oversized'], instructions: 'Soft daylight on a plain concrete background.',
      };
      const { status, data } = await suggest({ prompt: PROMPT });
      assert.equal(status, 200, JSON.stringify(data));
      assert.ok(JSON.stringify(world.calls.copy[0].contents).includes('minimalist streetwear style'));
      const values = valuesOf(data);
      assert.equal(values.brand, 'Loom');
      assert.equal(values.price, '₹1,299');
      assert.equal(values.sizes, 'S, M, L, XL');
      assert.equal(values.specifications, 'Fit: Oversized\nWeight: 240 GSM');
      assert.match(values.description, /cotton/);
      assert.deepEqual(data.leftOut, []);
      assert.deepEqual(data.toConfirm, ['model', 'dimensions']);
    });

    it('never passes on facts that the model made up', async () => {
      world.copy = {
        name: 'Organic Tee', brand: 'Nike', price: '₹999', model: 'NK-100', colour: ['Black', 'Red'], sizes: ['M', 'XXL'],
        material: '100% organic cotton', dimensions: '70 x 50 cm', specifications: [{ name: 'Warranty', value: '2 years' }],
        description: 'A plain black T-shirt. It is waterproof and has a 2 year warranty. Easy to match.', tags: ['tee', 'waterproof'],
      };
      const { data } = await suggest({ prompt: 'black t-shirt in size M' });
      assert.deepEqual(valuesOf(data), { colour: 'Black', description: 'A plain black T-shirt. Easy to match.', sizes: 'M', tags: 'tee' });
      assert.deepEqual(
        data.leftOut.map((l) => l.field).sort(),
        ['brand', 'colour', 'description', 'dimensions', 'material', 'model', 'name', 'price', 'sizes', 'specifications', 'tags']
      );
      for (const field of ['brand', 'price', 'material']) assert.ok(data.toConfirm.includes(field));
    });

    it('writes only the requested field and uses confirmed values as facts', async () => {
      world.copy = { title: 'Loom Linen Shirt', brand: 'Loom' };
      const { data } = await suggest({ confirmed: { name: 'Shirt', brand: 'Loom', material: 'linen' }, fields: ['title'], previous: { title: 'Old title' } });
      assert.deepEqual(data.suggestions, [{ field: 'title', value: 'Loom Linen Shirt', basis: 'written' }]);
      assert.deepEqual(world.calls.copy[0].generationConfig.responseSchema.required, ['title']);
      assert.ok(JSON.stringify(world.calls.copy[0].contents).includes('Old title'));
    });

    it('reports real failures and never answers without the model', async () => {
      assert.equal((await suggest({ prompt: '  ' })).status, 400);
      assert.equal((await suggest({ prompt: 'x'.repeat(1501) })).status, 400);
      assert.equal((await suggest({ prompt: 'A tee', fields: ['stock'] })).status, 400);
      assert.equal((await suggest({ prompt: 'A tee' }, { auth: null })).status, 401);
      assert.equal(world.calls.copy.length, 0);
      world.copy = { status: 400 };
      const refused = await suggest({ prompt: 'A tee' });
      assert.ok(refused.status >= 400);
      assert.ok(!JSON.stringify(refused.data).includes('provider detail'));
      delete process.env.GEMINI_API_KEY;
      try {
        const { status, data } = await suggest({ prompt: 'A tee' });
        assert.equal(status, 503);
        assert.equal(data.code, 'GEMINI_NOT_CONFIGURED');
      } finally {
        process.env.GEMINI_API_KEY = ENV.GEMINI_API_KEY;
      }
    });

    it('saves reviewed text, price and variants to the draft product', async () => {
      const input = {
        productInfo: {
          name: 'Oversized tee', brand: 'Loom', category: 'Clothing > T-shirts', description: 'Reviewed description.', model: 'LM-1',
          colour: 'Black, White', material: 'Cotton', specifications: 'Fit: Oversized',
        },
        copy: {
          title: 'Loom Oversized Tee', price: '₹1,299', sizes: 'S, M', tags: 'tee, loom', seoTitle: 'Loom tee', seoDescription: 'A tee.',
          useDescription: true, unconfirmed: ['material', 'tags', 'not-a-field'],
        },
        instructions: 'Plain background',
        settings: { views: ['front'], findReferences: false },
      };
      const bad = await post('/api/studio/workflows', { ...input, copy: { ...input.copy, price: 'cheap' } });
      assert.equal(bad.status, 400);
      const { status, data } = await post('/api/studio/workflows', input);
      assert.equal(status, 201, JSON.stringify(data));
      const { id } = data.workflow;
      await (await call(`/api/studio/workflows/${id}/run`, { method: 'POST' })).text();
      const { workflow } = await (await call(`/api/studio/workflows/${id}`)).json();
      assert.equal(workflow.status, 'completed', JSON.stringify(workflow.stages));
      assert.ok(JSON.stringify(world.calls.image[0]).includes('Plain background'));
      assert.ok(!JSON.stringify(world.calls.image[0]).includes('Black, White'), 'one photo shows one colour');
      const approved = await post(`/api/studio/workflows/${id}/approve`, { imageIds: [workflow.outputs.at(-1).imageId], applyListing: true });
      assert.equal(approved.status, 200, JSON.stringify(approved.data));

      const { products } = await (await call('/api/products')).json();
      const product = products.find((p) => p.id === approved.data.product.id);
      assert.equal(product.generatedTitle, 'Loom Oversized Tee');
      assert.equal(product.generatedDescription, 'Reviewed description.');
      assert.equal(product.generatedCategory, 'Clothing > T-shirts');
      assert.deepEqual([product.vendor, product.sku, product.priceCents, product.isPublished], ['Loom', 'LM-1', 129900, false]);
      assert.deepEqual(product.generatedTags, ['tee', 'loom']);
      assert.deepEqual(product.variants.map((v) => `${v.option1Value}/${v.option2Value}`), ['S/Black', 'S/White', 'M/Black', 'M/White']);
      const attribute = (key) => product.attributes.filter((a) => a.key === key).map((a) => [a.value, a.source]);
      assert.deepEqual(attribute('Material'), [['Cotton', 'ai']]);
      assert.deepEqual(attribute('Fit'), [['Oversized', 'user']]);
      assert.ok(!product.listingConfidenceNotes.some((n) => /price missing|SKU unspecified/i.test(n)));
      assert.match(product.listingConfidenceNotes[0], /not confirmed yet: material, tags\.$/);
    });
  });
}
