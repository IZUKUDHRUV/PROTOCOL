import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { BACKENDS } from './testing/backends.mjs';
import { createFakeShopify, createFakeWoo } from './testing/fakeStores.mjs';
import { installWorld, picture } from './testing/outsideWorld.mjs';

process.env.GEMINI_API_KEY = 'test-key';
process.env.STEEL_API_KEY = 'test-key';
const world = installWorld();
after(() => world.restore?.());

const ALL = ['catalog:read', 'catalog:write', 'ai:run', 'export:read', 'orders:read', 'orders:write'];
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

for (const [name, start] of Object.entries(BACKENDS)) {
  describe(`public API and MCP on the ${name}`, () => {
    let backend, base, admin, alpha, beta;

    /** One request. `token` is a key or a session; `raw` skips JSON parsing. */
    async function call(method, path, { token, body, headers = {}, raw } = {}) {
      const res = await fetch(base + backend.toUrl(path), {
        method,
        headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      return { status: res.status, headers: res.headers, body: raw ? Buffer.from(await res.arrayBuffer()) : await res.json().catch(() => null) };
    }
    const signIn = async (username) => {
      backend.useAdmin?.(username);
      if (backend.useAdmin) process.env.ADMIN_PASSWORD = 'password123';
      const r = await call('POST', '/api/auth/login', { body: { username, password: 'password123' } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body.token;
    };
    const makeKey = async (workspaceId, input = {}, token = admin) =>
      call('POST', `/api/developer/workspaces/${workspaceId}/keys`, { token, body: { name: 'test', scopes: ALL, ...input } });
    const makeCustomer = async (label, dailyCredits = 500) => {
      const { body } = await call('POST', '/api/developer/workspaces', { token: admin, body: { name: label, dailyCredits } });
      const { body: made, status } = await makeKey(body.workspace.id, { ratePerMinute: 300 });
      assert.equal(status, 201, JSON.stringify(made));
      return { id: body.workspace.id, key: made.secret, keyId: made.key.id };
    };
    const connect = async (token, mode) => {
      const client = new Client({ name: 'test', version: '1.0.0' }, mode && { versionNegotiation: { mode } });
      await client.connect(new StreamableHTTPClientTransport(new URL(base + backend.toUrl('/api/mcp')), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
      return client;
    };
    const tool = async (client, toolName, args = {}) => {
      const r = await client.callTool({ name: toolName, arguments: args });
      assert.notEqual(r.isError, true, r.content?.[0]?.text);
      return r.structuredContent;
    };
    const waitForJob = async (key, id) => {
      for (let i = 0; i < 200; i += 1) {
        const { body } = await call('GET', `/api/v1/jobs/${id}`, { token: key });
        if (!['queued', 'running'].includes(body.status)) return body;
        await wait(50);
      }
      throw new Error('The job did not end.');
    };

    before(async () => {
      backend = await start();
      base = `http://127.0.0.1:${backend.server.address().port}`;
      admin = await signIn(backend.login[0]);
      alpha = await makeCustomer('Alpha');
      beta = await makeCustomer('Beta');
    });
    after(() => backend.server.close());

    test('a key is shown once, stored as a hash and never listed again', async () => {
      const { body } = await makeKey(alpha.id, { name: 'once' });
      assert.match(body.secret, /^cg_test_[\w-]{43}$/);
      const { body: overview } = await call('GET', '/api/developer/overview', { token: admin });
      assert.ok(!JSON.stringify(overview).includes(body.secret));
      assert.ok(!JSON.stringify(overview).includes(sha(body.secret)));
      const stored = await backend.readDocument('api-accounts');
      assert.ok(stored.includes(sha(body.secret)));
      assert.ok(!stored.includes(body.secret));
    });

    test('missing, wrong, revoked, expired and rotated keys are refused', async () => {
      const list = (token) => call('GET', '/api/v1/products', { token });
      assert.equal((await list()).status, 401);
      assert.equal((await list(`cg_test_${'x'.repeat(43)}`)).body.error.code, 'INVALID_API_KEY');
      const inUrl = await call('GET', `/api/v1/products?api_key=${alpha.key}`);
      assert.equal(inUrl.status, 401);

      const { body: one } = await makeKey(alpha.id);
      assert.equal((await list(one.secret)).status, 200);
      const { body: next } = await call('POST', `/api/developer/keys/${one.key.id}/rotate`, { token: admin, body: {} });
      assert.equal((await list(one.secret)).body.error.code, 'API_KEY_REVOKED');
      assert.equal((await list(next.secret)).status, 200);
      await call('POST', `/api/developer/keys/${next.key.id}/revoke`, { token: admin, body: {} });
      assert.equal((await list(next.secret)).status, 401);

      const { body: short } = await makeKey(alpha.id, { expiresAt: new Date(Date.now() + 300).toISOString() });
      assert.equal((await list(short.secret)).status, 200);
      await wait(350);
      assert.equal((await list(short.secret)).body.error.code, 'API_KEY_EXPIRED');
    });

    test('permissions decide what a key may do and which tools it sees', async () => {
      const { body } = await makeKey(alpha.id, { scopes: ['catalog:read'] });
      const refused = await call('POST', '/api/v1/products', { token: body.secret, body: { name: 'No' } });
      assert.equal(refused.status, 403);
      assert.equal(refused.body.error.code, 'INSUFFICIENT_SCOPE');
      const client = await connect(body.secret);
      const names = (await client.listTools()).tools.map((t) => t.name);
      assert.ok(names.includes('list_products') && !names.includes('create_product') && !names.includes('generate_listing'));
      await assert.rejects(client.callTool({ name: 'create_product', arguments: { name: 'No' } }));
      await client.close();
      assert.equal((await makeKey(alpha.id, { scopes: ['stores:publish'] })).body.error.code, 'INVALID_SCOPE');
      // A key is no login for the website, and cannot manage keys.
      for (const path of ['/api/users', '/api/developer/overview', '/api/admin/platform']) {
        assert.equal((await call('GET', path, { token: alpha.key })).status, 401, path);
      }
    });

    test('customers cannot reach each other or the real catalog', async () => {
      const { body: made } = await call('POST', '/api/v1/products', { token: alpha.key, body: { name: 'Alpha only', price: '₹500', stock: 0, brand: 'Loom', sku: 'A-1' } });
      assert.equal(made.status, 'draft');
      const { body: real } = await call('POST', '/api/products', { token: admin, body: { productNameInput: 'Real product', generatedTitle: 'Real product', askingPrice: '₹900', stockQty: 3 } });
      for (const id of [made.id, real.product.id]) {
        for (const [method, suffix, body] of [['GET', ''], ['PATCH', '', { name: 'x' }], ['DELETE', ''], ['POST', '/publish', { confirm: true }]]) {
          assert.equal((await call(method, `/api/v1/products/${id}${suffix}`, { token: beta.key, body })).status, 404);
        }
      }
      const { body: list } = await call('GET', '/api/v1/products?limit=100', { token: beta.key });
      assert.ok(list.products.every((p) => !['Alpha only', 'Real product'].includes(p.name)));
      const { body: live } = await call('GET', '/api/products', { token: admin });
      assert.ok(!JSON.stringify(live).includes('Alpha only'));

      const customer = await call('POST', '/api/auth/register', { body: { username: `dev${Date.now()}`, password: 'password123', displayName: 'Dev' } });
      const token = customer.body.token;
      assert.equal((await call('GET', `/api/developer/workspaces/${alpha.id}/usage`, { token })).status, 404);
      assert.equal((await makeKey(alpha.id, {}, token)).status, 404);
      assert.equal((await makeKey('live', {}, token)).status, 404);
      const own = await call('POST', '/api/developer/workspaces', { token, body: { name: 'Mine', dailyCredits: 9999 } });
      assert.equal(own.body.workspace.dailyCredits, 0, 'customers cannot give themselves AI credits');
      const { body: key } = await makeKey(own.body.workspace.id, {}, token);
      const listing = await call('POST', '/api/v1/listings/generate', { token: key.secret, body: { product: { name: 'Shoe' } } });
      assert.equal(listing.body.error.code, 'AI_NOT_ENABLED');
    });

    test('REST and MCP give the same product, and 0, null and brand survive', async () => {
      const { status, body: made, headers } = await call('POST', '/api/v1/products', {
        token: alpha.key,
        body: { name: 'T-shirt', brand: 'Loom', price: 'Rs. 1,999', stock: 0, variants: [{ size: 'S', colour: 'Black', sku: 'S-B', priceCents: 199900, stock: 0 }] },
      });
      assert.equal(status, 201);
      assert.ok(headers.get('x-request-id') && headers.get('ratelimit-limit'));
      assert.deepEqual([made.brand, made.priceCents, made.stock, made.images.length], ['Loom', 199900, 0, 0]);
      assert.deepEqual(made.variants[0].options, [{ name: 'Size', value: 'S' }, { name: 'Colour', value: 'Black' }]);
      assert.equal(made.variants[0].stock, 0);
      const client = await connect(alpha.key);
      assert.deepEqual(await tool(client, 'get_product', { productId: made.id }), (await call('GET', `/api/v1/products/${made.id}`, { token: alpha.key })).body);
      const changed = await tool(client, 'update_product', { productId: made.id, title: 'New title' });
      assert.deepEqual([changed.title, changed.brand, changed.stock], ['New title', 'Loom', 0]);
      const soldOut = await tool(client, 'list_products', { inStock: false, search: 'loom' });
      assert.ok(soldOut.products.some((p) => p.id === made.id) && soldOut.products.every((p) => p.stock === 0));
      await client.close();

      const first = (await call('GET', '/api/v1/products?limit=2', { token: alpha.key })).body;
      const second = (await call('GET', `/api/v1/products?limit=2&cursor=${first.nextCursor}`, { token: alpha.key })).body;
      assert.equal(first.products.length, 2);
      assert.ok(second.products.every((p) => !first.products.some((q) => q.id === p.id)));
      assert.equal((await call('DELETE', `/api/v1/products/${made.id}`, { token: alpha.key })).body.deleted, true);
      assert.equal((await call('GET', `/api/v1/products/${made.id}`, { token: alpha.key })).status, 404);
    });

    test('bad input gives one clear error format', async () => {
      const cases = [
        [{ name: 'x', bogus: 1 }, 400, 'INVALID_INPUT'],
        [{ name: 'x', price: '$20' }, 400],
        [{ name: 'x', stock: -1 }, 400, 'INVALID_INPUT'],
        ['{broken', 400, 'INVALID_JSON'],
      ];
      for (const [body, status, code] of cases) {
        const r = await call('POST', '/api/v1/products', { token: alpha.key, body });
        assert.equal(r.status, status, JSON.stringify(r.body));
        assert.ok(r.body.error.message && r.body.error.requestId);
        if (code) assert.equal(r.body.error.code, code);
      }
      assert.equal((await call('GET', '/api/v1/products?limit=abc', { token: alpha.key })).status, 400);
      assert.equal((await call('GET', '/api/v1/nothing', { token: alpha.key })).status, 404);
      assert.equal((await call('PUT', '/api/v1/products', { token: alpha.key, body: {} })).status, 405);
      const { body: draft } = await call('POST', '/api/v1/products', { token: alpha.key, body: { name: 'No price' } });
      assert.equal((await call('POST', `/api/v1/products/${draft.id}/publish`, { token: alpha.key, body: {} })).status, 400, 'needs confirm');
      assert.equal((await call('POST', `/api/v1/products/${draft.id}/publish`, { token: alpha.key, body: { confirm: true } })).status, 400, 'needs a price');
      const client = await connect(alpha.key);
      const bad = await client.callTool({ name: 'list_products', arguments: { limit: 'abc', bogus: 1 } });
      assert.equal(bad.isError, true);
      assert.match(bad.content[0].text, /limit/);
      await client.close();
    });

    test('the same idempotency key never creates two products', async () => {
      const send = (body, key = 'order-7') => call('POST', '/api/v1/products', { token: alpha.key, body, headers: { 'Idempotency-Key': key } });
      const [a, b] = [await send({ name: 'Once' }), await send({ name: 'Once' })];
      assert.equal(a.body.id, b.body.id);
      assert.equal(b.headers.get('idempotency-replayed'), 'true');
      assert.equal((await send({ name: 'Other' })).body.error.code, 'IDEMPOTENCY_KEY_REUSED');
      const together = await Promise.all([1, 2, 3, 4].map(() => send({ name: 'Together' }, 'k2')));
      assert.equal(new Set(together.filter((r) => r.status === 201).map((r) => r.body.id)).size, 1);
      const { body } = await call('GET', '/api/v1/products?search=Together', { token: alpha.key });
      assert.equal(body.total, 1);
    });

    test('request and credit limits answer 429 with Retry-After, also in parallel', async () => {
      const { body: slow } = await makeKey(alpha.id, { ratePerMinute: 3 });
      const answers = await Promise.all(Array.from({ length: 6 }, () => call('GET', '/api/v1/products', { token: slow.secret })));
      assert.equal(answers.filter((r) => r.status === 200).length, 3);
      const limited = answers.find((r) => r.status === 429);
      assert.ok(Number(limited.headers.get('retry-after')) > 0);
      const { body: poor } = await makeKey(alpha.id, { dailyCredits: 3 });
      const runs = await Promise.all([1, 2, 3].map(() => call('POST', '/api/v1/listings/generate', { token: poor.secret, body: { product: { name: 'Aero X1' } } })));
      assert.equal(runs.filter((r) => r.status === 200).length, 1, JSON.stringify(runs.map((r) => r.body)));
      assert.ok(runs.some((r) => r.body.error?.code === 'CREDIT_LIMIT_REACHED' && r.headers.get('retry-after')));
    });

    test('an image arrives whole at the image check, over MCP and REST', async () => {
      const bytes = await picture(42, { width: 700, height: 500 });
      const client = await connect(alpha.key);
      for (const data of [bytes.toString('base64'), `data:image/jpeg;base64,${bytes.toString('base64')}`]) {
        const { received } = await tool(client, 'check_image_authenticity', { image: { data } });
        assert.deepEqual(received, { byteSize: bytes.length, mimeType: 'image/jpeg', width: 700, height: 500, sha256: sha(bytes) });
      }
      for (const [image, code] of [
        [{ data: '' }, /data/], [{ data: 'aGVsbG8=' }, /IMAGE_/], [{}, /IMAGE_SOURCE_INVALID/], [{ imageId: 'nope' }, /IMAGE_NOT_FOUND/],
      ]) {
        const r = await client.callTool({ name: 'check_image_authenticity', arguments: { image } });
        assert.equal(r.isError, true);
        assert.match(r.content[0].text, code);
      }
      const { body: product } = await call('POST', '/api/v1/products', {
        token: alpha.key, body: { name: 'With photo', price: '₹10', images: [{ data: bytes.toString('base64'), rights: { basis: 'OWN_PHOTO', confirmed: true } }] },
      });
      const photo = product.images[0];
      assert.equal(photo.rights, 'OWN_PHOTO');
      const path = new URL(photo.url).pathname;
      const file = await call('GET', path, { token: alpha.key, raw: true });
      assert.equal(file.headers.get('content-type'), 'image/jpeg');
      assert.equal(sha(file.body), sha(bytes));
      assert.equal((await call('GET', path, { token: beta.key })).status, 404);
      assert.equal((await call('GET', path)).status, 401);
      const checked = await tool(client, 'check_image_authenticity', { image: { imageId: photo.id, productId: product.id } });
      assert.equal(checked.received.sha256, sha(bytes));
      const { body: published } = await call('POST', `/api/v1/products/${product.id}/publish`, { token: alpha.key, body: { confirm: true } });
      assert.equal(published.status, 'published');
      await client.close();
    });

    test('image generation runs as a job through both agents and waits for approval', async () => {
      world.reset();
      const started = Date.now();
      const { status, body: job } = await call('POST', '/api/v1/images/generate', {
        token: alpha.key,
        body: {
          product: { name: 'Aero X1', brand: 'Acme', colour: 'blue' }, instructions: 'On a wooden table', findReferences: true,
          referenceImages: [{ data: (await picture(1)).toString('base64'), rights: { basis: 'OWN_PHOTO', confirmed: true } }],
        },
      });
      assert.equal(status, 202, JSON.stringify(job));
      assert.ok(['queued', 'running'].includes(job.status) && Date.now() - started < 5000);
      assert.equal((await call('GET', `/api/v1/jobs/${job.id}`, { token: beta.key })).status, 404);
      const done = await waitForJob(alpha.key, job.id);
      assert.equal(done.status, 'succeeded', JSON.stringify(done));
      assert.ok(world.calls.image.length >= 1, 'the image model was called');
      assert.match(JSON.stringify(world.calls.image), /wooden table/);
      const image = done.result.images.find((i) => i.recommended);
      const file = await call('GET', new URL(image.url).pathname, { token: alpha.key, raw: true });
      assert.ok(file.body.length > 1000);
      assert.equal((await call('GET', new URL(image.url).pathname, { token: beta.key })).status, 404);
      const { body: product } = await call('POST', `/api/v1/jobs/${job.id}/approve`, { token: alpha.key, body: { imageIds: [image.id], confirm: true } });
      assert.equal(product.status, 'draft', JSON.stringify(product));
      assert.equal(product.images.length, 1);
      const client = await connect(alpha.key);
      const seen = await client.callTool({ name: 'get_image', arguments: { imageId: image.id, includePreview: true } });
      assert.equal(seen.content[1].type, 'image');
      assert.ok(Buffer.from(seen.content[1].data, 'base64').length > 500);
      await client.close();
    });

    test('a failed or cancelled job says so, and a failed one gives the credits back', async () => {
      world.reset();
      world.images = 'fail';
      const { body: key } = await makeKey(alpha.id, { dailyCredits: 3 }); // Exactly one image with its listing.
      const body = { product: { name: 'Aero X1' } };
      const { body: job } = await call('POST', '/api/v1/images/generate', { token: key.secret, body });
      const failed = await waitForJob(key.secret, job.id);
      assert.equal(failed.status, 'failed', JSON.stringify(failed));
      assert.ok(failed.error.message);
      world.reset();
      world.imageDelayMs = 300;
      const again = await call('POST', '/api/v1/images/generate', { token: key.secret, body });
      assert.equal(again.status, 202, JSON.stringify(again.body));
      assert.equal((await call('POST', `/api/v1/jobs/${again.body.id}/cancel`, { token: key.secret, body: {} })).status, 200);
      assert.equal((await waitForJob(key.secret, again.body.id)).status, 'cancelled');
      world.reset();
    });

    test('enhancement, references, licences and fidelity checks run on real services', async () => {
      world.reset();
      const data = (await picture(9)).toString('base64');
      const { status, body: job } = await call('POST', '/api/v1/images/enhance', { token: alpha.key, body: { image: { data }, instruction: 'softer shadow' } });
      assert.equal(status, 202, JSON.stringify(job));
      const done = await waitForJob(alpha.key, job.id);
      assert.equal(done.status, 'succeeded', JSON.stringify(done));
      assert.equal(done.result.images.length, 1);
      const { body: plain } = await call('POST', '/api/v1/images/enhance', { token: alpha.key, body: { image: { data } } });
      assert.equal((await waitForJob(alpha.key, plain.id)).status, 'succeeded');

      const client = await connect(alpha.key);
      const { references } = await tool(client, 'search_product_references', { product: { name: 'Aero X1', brand: 'Acme' } });
      assert.ok(references.length > 0);
      assert.ok(references.every((r) => r.sourceUrl && r.retrievedAt && r.extractionStatus));
      world.robots['forum.example.com'] = 'User-agent: *\nDisallow: /';
      const own = await tool(client, 'search_product_references', { product: { name: 'Aero X1' }, referenceUrls: ['https://shop.example.org/aero-x1'], searchWeb: false });
      assert.deepEqual([...new Set(own.references.map((r) => r.sourceDomain))], ['shop.example.org']);
      const page = await tool(client, 'scrape_product_page', { url: 'https://shop.example.org/aero-x1' });
      assert.equal(page.product.name, 'Aero X1');
      assert.equal(page.product.brand, null, 'what the page does not state stays empty');
      for (const [url, code] of [['http://127.0.0.1/admin', 'PAGE_NOT_READABLE'], ['https://nothing.example/x', 'PAGE_NOT_FOUND']]) {
        const refused = await call('POST', '/api/v1/references/page', { token: alpha.key, body: { url } });
        assert.equal(refused.body.error.code, code);
      }
      const licence = await tool(client, 'assess_image_licence', { sourceUrl: 'https://photos.example.net/aero-x1', imageUrl: 'https://photos.example.net/aero-x1.jpg' });
      assert.match(JSON.stringify(licence), /creativecommons/);
      const checked = await tool(client, 'validate_product_image', { image: { data }, product: { name: 'Aero X1' }, referenceImages: [{ data }] });
      assert.equal(checked.received.byteSize, Buffer.from(data, 'base64').length);
      assert.equal(checked.validation.checks.find((c) => c.id === 'defects').status, 'passed', JSON.stringify(checked));
      await client.close();
    });

    test('without a Gemini key the answer is "not configured", never a template', async () => {
      const saved = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      try {
        for (const [path, body] of [['/listings/generate', { product: { name: 'x' } }], ['/images/generate', { product: { name: 'x' } }]]) {
          const r = await call('POST', `/api/v1${path}`, { token: alpha.key, body });
          assert.equal(r.status, 503);
          assert.match(r.body.error.code, /NOT_CONFIGURED/);
        }
      } finally {
        process.env.GEMINI_API_KEY = saved;
      }
    });

    test('orders and exports stay in the workspace', async () => {
      const { body } = await call('GET', '/api/v1/orders', { token: beta.key });
      assert.equal(body.total, 1);
      const moved = await call('PATCH', `/api/v1/orders/${body.orders[0].id}`, { token: beta.key, body: { status: 'Shipped' } });
      assert.equal(moved.body.status, 'Shipped', JSON.stringify(moved.body));
      const csv = await call('GET', '/api/v1/exports/shopify.csv', { token: beta.key, raw: true });
      assert.match(csv.headers.get('content-type'), /text\/csv/);
      assert.match(csv.body.toString(), /^Handle|^"?Title/);
    });

    test('the log shows requests without keys or images, and a reset restores the samples', async () => {
      const { body: log } = await call('GET', `/api/developer/workspaces/${beta.id}/usage`, { token: admin });
      const entry = log.entries.find((e) => e.operation === 'export_shopify_csv');
      assert.deepEqual([entry.status, entry.via, entry.keyId], [200, 'rest', beta.keyId]);
      assert.ok(!JSON.stringify(log).includes(beta.key));
      await call('POST', '/api/v1/products', { token: beta.key, body: { name: 'Temporary' } });
      const reset = await call('POST', `/api/developer/workspaces/${beta.id}/reset`, { token: admin, body: {} });
      assert.equal(reset.status, 200, JSON.stringify(reset.body));
      const { body: list } = await call('GET', '/api/v1/products?search=Temporary', { token: beta.key });
      assert.equal(list.total, 0);
    });

    const OWN = { basis: 'OWN_PHOTO', confirmed: true };
    const startBulk = async (token, body, headers) => {
      const r = await call('POST', '/api/v1/bulk/jobs', { token, body, headers });
      assert.equal(r.status, 202, JSON.stringify(r.body));
      return r.body;
    };
    const stepOf = (item, id) => item.steps.find((s) => s.id === id);
    const creditsUsed = async (workspaceId) => {
      const { body } = await call('GET', `/api/developer/workspaces/${workspaceId}/usage`, { token: admin });
      return body.days[new Date().toISOString().slice(0, 10)].credits;
    };

    test('5 products, 1 with a bad price: 4 are saved, 1 says why, nothing is published until a person approves', async () => {
      world.reset();
      const shop = await makeCustomer('Bulk');
      const products = [1, 2, 3, 4, 5].map((n) => ({
        name: `Mug ${n}`, brand: 'Loom', sku: `MUG-${n}`, price: n === 3 ? '$20' : '₹1,999', stock: n === 1 ? 0 : n,
        variants: n === 2 ? [{ size: 'M', colour: 'Black', sku: 'MUG-2-M', priceCents: 199900, stock: 0 }] : undefined,
      }));
      const headers = { 'Idempotency-Key': 'bulk-1' };
      const started = await startBulk(shop.key, { products }, headers);
      assert.deepEqual([started.type, started.items.length], ['bulk', 5]);
      const job = await waitForJob(shop.key, started.id);
      assert.equal(job.status, 'succeeded', JSON.stringify(job));
      assert.deepEqual(job.items.map((i) => i.status), ['done', 'done', 'failed', 'done', 'done']);
      assert.match(job.items[2].reason, /\$20/);
      assert.equal(stepOf(job.items[2], 'details').status, 'failed');
      assert.equal(stepOf(job.items[0], 'listing').status, 'done');
      assert.deepEqual(job.progress, { done: 5, total: 5 });
      assert.equal(await creditsUsed(shop.id), 8, '2 credits for each listing that was written');

      const list = async () => (await call('GET', '/api/v1/products?search=Mug', { token: shop.key })).body;
      let saved = await list();
      assert.equal(saved.total, 4);
      assert.ok(saved.products.every((p) => p.status === 'draft' && p.brand === 'Loom' && p.priceCents === 199900));
      assert.equal(saved.products.find((p) => p.sku === 'MUG-1').stock, 0);
      assert.deepEqual(saved.products.find((p) => p.sku === 'MUG-2').variants.map((v) => [v.options.map((o) => o.value), v.stock]), [[['M', 'Black'], 0]]);

      assert.equal((await startBulk(shop.key, { products }, headers)).id, started.id);
      assert.equal((await list()).total, 4, 'the same key makes no duplicates');

      const path = `/api/v1/bulk/jobs/${started.id}`;
      const retried = await call('POST', `${path}/retry`, { token: shop.key, body: { items: [{ index: 2, changes: { price: '₹20' } }] } });
      assert.equal(retried.status, 202, JSON.stringify(retried.body));
      const fixed = await waitForJob(shop.key, started.id);
      assert.ok(fixed.items.every((i) => i.status === 'done'), JSON.stringify(fixed.items[2]));
      assert.equal((await list()).total, 5);
      assert.equal(await creditsUsed(shop.id), 10);
      assert.equal((await call('POST', `${path}/retry`, { token: shop.key, body: {} })).body.error.code, 'NOTHING_FAILED');

      assert.equal((await call('POST', `${path}/publish`, { token: shop.key, body: {} })).status, 400, 'approval must be explicit');
      const { body: published } = await call('POST', `${path}/publish`, { token: shop.key, body: { items: [0, 1], confirm: true } });
      assert.deepEqual(published.results.map((r) => r.published), [true, true], JSON.stringify(published));
      saved = await list();
      assert.equal(saved.products.filter((p) => p.status === 'published').length, 2);
      assert.equal((await call('GET', path, { token: beta.key })).status, 404, 'other customers cannot see the job');
      assert.equal((await call('GET', path, { token: shop.key })).body.items[0].steps.at(-1).status, 'done');
    });

    test('a bulk job makes images over MCP, waits for a person, and saves only what they chose', async () => {
      world.reset();
      const shop = await makeCustomer('Images');
      const client = await connect(shop.key);
      const started = await tool(client, 'run_catalog_workflow', {
        products: [{ name: 'Aero X1', brand: 'Acme', price: '999' }, { name: 'Aero X2', price: '999' }], mode: 'images', instructions: 'Use a marble table.',
      });
      const job = await waitForJob(shop.key, started.id);
      assert.equal(job.status, 'needs_review', JSON.stringify(job));
      assert.equal(world.calls.image.length, 2, 'the image model was called once per product');
      assert.ok(world.calls.image.every((c) => /Use a marble table/.test(JSON.stringify(c))));
      assert.deepEqual(job.items.map((i) => i.imageModelCalls), [1, 1]);
      const [image] = job.items[0].images;
      const file = await call('GET', `/api/v1/images/${image.id}/content`, { token: shop.key, raw: true });
      assert.ok(file.status === 200 && file.body.length > 1000);
      const { job: after, problems } = await tool(client, 'review_bulk_images', { jobId: job.id, approve: [{ index: 0, imageIds: [image.id] }], discard: [1], confirm: true });
      assert.deepEqual(problems, []);
      assert.equal(after.status, 'succeeded', JSON.stringify(after));
      const product = await tool(client, 'get_product', { productId: after.items[0].productId });
      assert.deepEqual([product.status, product.images.length], ['draft', 1]);
      assert.match(stepOf(after.items[0], 'authenticity').detail, /AI/);
      await client.close();
    });

    test('product pages are read by the job, and one bad page does not stop the others', async () => {
      world.reset();
      const shop = await makeCustomer('Pages');
      const started = await startBulk(shop.key, {
        products: [{ name: 'Own mug', price: '100' }], importUrls: ['https://shop.example.org/aero-x1', 'http://127.0.0.1/admin'], mode: 'import',
      });
      const job = await waitForJob(shop.key, started.id);
      assert.deepEqual(job.items.map((i) => i.status), ['done', 'done', 'failed'], JSON.stringify(job.items));
      assert.equal(job.items[1].name, 'Aero X1');
      assert.match(job.items[2].reason, /could not be read/);
      assert.deepEqual(job.items.map((i) => stepOf(i, 'import').status), ['skipped', 'done', 'failed']);
      assert.equal(await creditsUsed(shop.id), 0, 'importing uses no AI');
      const again = await call('POST', `/api/v1/bulk/jobs/${job.id}/retry`, { token: shop.key, body: {} });
      assert.equal(again.body.error.code, 'IMPORT_FAILED');
      await call('POST', `/api/v1/bulk/jobs/${job.id}/retry`, { token: shop.key, body: { items: [{ index: 2, changes: { name: 'Typed by hand' } }] } });
      assert.equal((await waitForJob(shop.key, job.id)).items[2].status, 'done');
    });

    test('a job without its AI pauses, goes on, and can be cancelled, and gives back unused credits', async () => {
      world.reset();
      const shop = await makeCustomer('Pause');
      const products = [1, 2, 3].map((n) => ({ name: `Lamp ${n}`, price: '100' }));
      world.listing = 'quota';
      const started = await startBulk(shop.key, { products });
      const paused = await waitForJob(shop.key, started.id);
      assert.equal(paused.status, 'paused', JSON.stringify(paused));
      assert.ok(paused.error.message);
      world.reset();
      const path = `/api/v1/bulk/jobs/${started.id}`;
      assert.equal((await call('POST', `${path}/resume`, { token: shop.key, body: {} })).status, 202);
      assert.equal((await waitForJob(shop.key, started.id)).status, 'succeeded');
      assert.equal(await creditsUsed(shop.id), 6);

      world.listing = 'quota';
      const second = await startBulk(shop.key, { products: products.map((p) => ({ ...p, name: `${p.name} B` })) });
      await waitForJob(shop.key, second.id);
      const cancelled = await call('POST', `/api/v1/bulk/jobs/${second.id}/cancel`, { token: shop.key, body: {} });
      assert.equal(cancelled.body.status, 'cancelled', JSON.stringify(cancelled.body));
      assert.equal(await creditsUsed(shop.id), 6);
      world.reset();
    });

    test('bulk work with AI needs the ai:run permission', async () => {
      const { body: key } = await makeKey(alpha.id, { scopes: ['catalog:read', 'catalog:write'] });
      const send = (mode) => call('POST', '/api/v1/bulk/jobs', { token: key.secret, body: { products: [{ name: 'Plain cup' }], mode } });
      assert.equal((await send('listings')).body.error.code, 'INSUFFICIENT_SCOPE');
      assert.equal((await send('import')).status, 202);
    });

    test('a rough description becomes suggestions, without invented facts', async () => {
      world.reset();
      world.copy = { name: 'Cotton T-shirt', brand: 'Nike', material: 'cotton', colour: ['black'], sizes: ['S', 'M'] };
      const { status, body } = await call('POST', '/api/v1/products/suggest', { token: alpha.key, body: { prompt: 'Black cotton T-shirt from Loom in S and M' } });
      assert.equal(status, 200, JSON.stringify(body));
      const got = Object.fromEntries(body.suggestions.map((s) => [s.field, s.value]));
      assert.equal(got.material, 'cotton');
      assert.notEqual(got.brand, 'Nike');
      world.reset();
    });

    test('the WooCommerce file keeps size and colour', async () => {
      const made = await call('POST', '/api/v1/products', {
        token: beta.key,
        body: {
          name: 'Woo tee', brand: 'Loom', sku: 'WT', price: '499',
          variants: ['S', 'M'].flatMap((size) => ['Black', 'White'].map((colour) => ({ size, colour, sku: `WT-${size}-${colour}`, priceCents: 49900, stock: 0 }))),
        },
      });
      const { body } = await call('GET', `/api/v1/exports/woocommerce.csv?productIds=${made.body.id}`, { token: beta.key, headers: { Accept: 'application/json' } });
      assert.equal(body.exportedCount, 1, JSON.stringify(body));
      for (const wanted of ['variable', 'Loom', 'Size', 'Colour', 'WT-S-Black', 'WT-M-White']) assert.ok(body.csv.includes(wanted), wanted);
    });

    test('only a live key with permission sends products to a store, and the answer of the store is kept', async () => {
      const sandbox = await makeKey(alpha.id, { scopes: ['stores:publish'] });
      assert.notEqual(sandbox.status, 201, 'a test key cannot get this permission');
      const { body: key } = await makeKey('live', { scopes: ['catalog:read', 'catalog:write', 'stores:publish'] });
      const { body: product } = await call('POST', '/api/v1/products', {
        token: key.secret, body: { name: 'Store tee', brand: 'Loom', price: '499', variants: [{ size: 'S', colour: 'Black', sku: `ST-${name.length}`, priceCents: 49900, stock: 0 }] },
      });
      const send = (store, extra = {}) =>
        call('POST', `/api/v1/stores/${store}/products`, { token: key.secret, body: { productIds: [product.id], confirm: true, ...extra } });
      assert.equal((await send('shopify')).body.error.code, 'STORE_NOT_CONFIGURED');
      assert.equal((await call('POST', '/api/v1/stores/shopify/products', { token: alpha.key, body: { productIds: ['x'], confirm: true } })).status, 403);

      const shopify = createFakeShopify();
      const woo = createFakeWoo();
      const before = globalThis.fetch;
      const env = {
        SHOPIFY_STORE_DOMAIN: 'demo.myshopify.com', SHOPIFY_ADMIN_TOKEN: 'test-token',
        WOOCOMMERCE_STORE_URL: woo.url, WOOCOMMERCE_CONSUMER_KEY: 'ck_test', WOOCOMMERCE_CONSUMER_SECRET: 'cs_test',
      };
      Object.assign(process.env, env);
      globalThis.fetch = (input, init) => {
        const fake = [shopify, woo].find((s) => s.owns(String(input)));
        return fake ? fake.handle(String(input), init) : before(input, init);
      };
      try {
        assert.equal((await send('shopify', { activate: true })).body.error.code, 'PRODUCT_NOT_PUBLISHED');
        for (const [store, fake] of [['shopify', shopify], ['woocommerce', woo], ['shopify', shopify]]) {
          const { status, body } = await send(store);
          assert.equal(status, 202, JSON.stringify(body));
          const job = await waitForJob(key.secret, body.id);
          assert.equal(job.status, 'succeeded', JSON.stringify(job));
          assert.ok(job.storeResults[0].storeProductId);
          assert.equal(fake.products.size, 1, 'sending again updates the same product');
        }
      } finally {
        globalThis.fetch = before;
        for (const k of Object.keys(env)) delete process.env[k];
      }
    });

    test('MCP follows the protocol for new and old clients', async () => {
      for (const mode of [undefined, 'legacy']) {
        const client = await connect(alpha.key, mode);
        const { tools } = await client.listTools();
        assert.ok(tools.length >= 20);
        for (const t of tools) assert.ok(t.description && t.inputSchema.additionalProperties === false && t.outputSchema && t.annotations.title, t.name);
        await client.close();
      }
      const rpc = (body, headers = {}, token = alpha.key) =>
        call('POST', '/api/mcp', { token, body, headers: { Accept: 'application/json, text/event-stream', ...headers }, raw: true });
      const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } };
      assert.match((await rpc(init)).body.toString(), /"protocolVersion":"2025-06-18"/);
      const note = await rpc({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 5 } });
      assert.deepEqual([note.status, note.body.length], [202, 0]);
      assert.equal((await call('GET', '/api/mcp', { token: alpha.key, headers: { Accept: 'text/event-stream' } })).status, 405);
      assert.equal((await rpc(init, { Origin: 'https://evil.example' })).status, 403);
      const anonymous = await rpc(init, {}, null);
      assert.equal(anonymous.status, 401);
      assert.match(anonymous.headers.get('www-authenticate'), /^Bearer/);
      assert.equal((await rpc('{broken')).status, 400);
      const { body: info } = await call('GET', '/api/mcp/info');
      assert.ok(info.endpoint.endsWith('/api/mcp') && info.tools.length >= 20);
    });

    test('the OpenAPI file describes every route', async () => {
      const { status, body } = await call('GET', '/api/v1/openapi.json');
      assert.equal(status, 200);
      for (const [method, path] of [['get', '/products'], ['delete', '/products/{productId}'], ['post', '/images/generate'], ['post', '/references/search'], ['post', '/jobs/{jobId}/cancel'], ['post', '/bulk/jobs'], ['get', '/bulk/jobs/{jobId}'], ['post', '/bulk/jobs/{jobId}/cancel'], ['post', '/stores/{store}/products']]) {
        assert.ok(body.paths[path][method], `${method} ${path}`);
      }
      assert.ok(!JSON.stringify(body.paths['/products'].post.requestBody).includes('idempotencyKey'));
    });
  });
}
