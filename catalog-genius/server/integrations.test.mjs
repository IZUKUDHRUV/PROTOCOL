import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { usernameFor } from './googleSignIn.mjs';
import { createFakeShopify } from './testing/fakeStores.mjs';
import { BACKENDS } from './testing/backends.mjs';

const ENV = ['ADMIN_USERNAME', 'ADMIN_PASSWORD', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ADMIN_TOKEN', 'GEMINI_API_KEY', 'STEEL_API_KEY'];
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;
let google = {};
let shopify;
let shopifyStatus = 200;
let steelStatus = 200;

before(() => {
  Object.assign(process.env, { ADMIN_USERNAME: 'owner_admin', ADMIN_PASSWORD: 'password123', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' });
  for (const k of ['SHOPIFY_STORE_DOMAIN', 'SHOPIFY_ADMIN_TOKEN', 'GEMINI_API_KEY', 'STEEL_API_KEY']) delete process.env[k];
  shopify = createFakeShopify();
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
    if (url.startsWith('https://oauth2.googleapis.com/')) return Response.json({ access_token: 'token' });
    if (url.startsWith('https://www.googleapis.com/')) return Response.json(google);
    if (url === 'https://api.steel.dev/v1/scrape') {
      return steelStatus === 200 ? Response.json({ content: { html: '<h1>Example Domain</h1>' }, metadata: { statusCode: 200 } }) : Response.json({ code: 'invalid_api_key', message: 'secret detail' }, { status: steelStatus });
    }
    if (shopify.owns(url)) return shopifyStatus === 200 ? Response.json({ data: { shop: { name: 'Demo' } } }) : Response.json({ errors: 'no' }, { status: shopifyStatus });
    return new Response('gone', { status: 404 });
  };
});
after(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});

it('gives two different addresses two different user names', () => {
  assert.equal(usernameFor('asha@example.com'), 'asha@example.com');
  assert.notEqual(usernameFor('a+b@example.com'), usernameFor('a_b@example.com'));
  assert.ok(usernameFor(`${'x'.repeat(60)}@example.com`).length <= 40);
});

for (const [label, start] of Object.entries(BACKENDS)) {
  describe(`Integrations, history and sign-in on the ${label}`, () => {
    let backend;
    let origin;
    let token;

    const call = async (path, { method = 'GET', body, as = token, headers = {} } = {}) => {
      const res = await realFetch(origin + backend.toUrl(path), {
        method, redirect: 'manual',
        headers: { 'Content-Type': 'application/json', ...(as && { Authorization: `Bearer ${as}` }), ...headers },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
    };
    const login = (password) => call('/api/auth/login', { method: 'POST', body: { username: 'owner_admin', password }, as: null });
    const integration = async (id) => (await call('/api/admin/mcp/integrations')).data.integrations.find((i) => i.id === id);
    const toggle = (id, enabled) => call(`/api/admin/mcp/integrations/${id}`, { method: 'PATCH', body: { enabled } });
    const testIt = (id) => call(`/api/admin/mcp/integrations/${id}/test`, { method: 'POST', body: {} });

    before(async () => {
      backend = await start();
      origin = `http://127.0.0.1:${backend.server.address().port}`;
      token = (await login('password123')).data.token;
      assert.ok(token);
    });
    after(() => backend.server.close());

    it('says "connected" only after the service answered with the credentials that are set now', async () => {
      assert.equal((await integration('gemini_studio')).status, 'not_configured');
      assert.equal((await integration('shopify')).status, 'not_configured');
      assert.equal((await testIt('shopify')).status, 409);
      Object.assign(process.env, { SHOPIFY_STORE_DOMAIN: 'demo.myshopify.com', SHOPIFY_ADMIN_TOKEN: 'one' });
      try {
        assert.equal((await integration('shopify')).status, 'configured');
        shopifyStatus = 401;
        assert.equal((await testIt('shopify')).data.integration.status, 'error');
        shopifyStatus = 200;
        const { integration: tested } = (await testIt('shopify')).data;
        assert.equal(tested.status, 'connected', JSON.stringify(tested));
        assert.ok(tested.lastTestedAt);
        process.env.SHOPIFY_ADMIN_TOKEN = 'two';
        assert.equal((await integration('shopify')).status, 'configured', 'new credentials need a new test');
        assert.ok(!JSON.stringify((await call('/api/admin/mcp/integrations')).data).includes('demo.myshopify.com'));
      } finally {
        delete process.env.SHOPIFY_STORE_DOMAIN;
        delete process.env.SHOPIFY_ADMIN_TOKEN;
      }
    });

    it('tests Steel with a real request, and can switch it off', async () => {
      assert.equal((await integration('steel')).status, 'not_configured');
      process.env.STEEL_API_KEY = 'steel-secret';
      try {
        steelStatus = 401;
        const refused = (await testIt('steel')).data;
        assert.equal(refused.integration.status, 'error');
        assert.match(refused.integration.message, /STEEL_API_KEY/);
        assert.ok(!/secret/.test(JSON.stringify(refused)));
        steelStatus = 200;
        assert.equal((await testIt('steel')).data.integration.status, 'connected');
        const configured = async () => (await call('/api/admin/bulk-batches')).data.searchConfigured;
        assert.equal(await configured(), true);
        await toggle('steel', false);
        assert.equal(await configured(), false);
        assert.equal((await call('/api/studio/workflows')).data.searchConfigured, false);
        assert.equal((await call('/api/admin/references/discover', { method: 'POST', body: { productName: 'Mug' } })).data.code, 'INTEGRATION_OFF');
        await toggle('steel', true);
      } finally {
        delete process.env.STEEL_API_KEY;
      }
    });

    it('refuses the tools of an integration that is switched off, in the app and in the API', async () => {
      const { data: space } = await call('/api/developer/workspaces', { method: 'POST', body: { name: 'Off', dailyCredits: 50 } });
      const { data: key } = await call(`/api/developer/workspaces/${space.workspace.id}/keys`, { method: 'POST', body: { name: 'k', scopes: ['catalog:read', 'catalog:write', 'ai:run', 'export:read'] } });
      const send = (path, body) => call(path, { method: 'POST', body, as: key.secret });
      for (const id of ['web_importer', 'gemini_studio', 'woocommerce']) assert.equal((await toggle(id, false)).data.integration.status, 'off');
      const refused = [
        await call('/api/admin/import-url', { method: 'POST', body: { url: 'https://example.com' } }),
        await call('/api/studio/copywriting/suggest', { method: 'POST', body: { prompt: 'A mug' } }),
        await call('/api/admin/export-woocommerce', { method: 'POST', body: {} }),
      ];
      assert.deepEqual(refused.map((r) => [r.status, r.data.code]), Array(3).fill([403, 'INTEGRATION_OFF']));
      const inApi = [
        await send('/api/v1/products/import', { url: 'https://example.com' }),
        await send('/api/v1/listings/generate', { product: { name: 'Mug' } }),
        await send('/api/v1/bulk/jobs', { products: [{ name: 'Mug' }] }),
        await call('/api/v1/exports/woocommerce.csv', { as: key.secret }),
      ];
      assert.deepEqual(inApi.map((r) => r.data.error.code), Array(4).fill('INTEGRATION_OFF'));
      assert.equal((await send('/api/v1/bulk/jobs', { products: [{ name: 'Mug' }], mode: 'import' })).status, 202, 'work without AI goes on');
      for (const id of ['web_importer', 'gemini_studio', 'woocommerce']) await toggle(id, true);
      assert.equal((await call('/api/v1/exports/woocommerce.csv', { as: key.secret, headers: { Accept: 'application/json' } })).status, 200);
    });

    it('enforces the features of the plan on the server', async () => {
      const { data } = await call('/api/admin/billing');
      const choose = (activePlanId) => call('/api/admin/plans', { method: 'PUT', body: { plans: data.plans, activePlanId } });
      await choose('free');
      const bulk = await call('/api/admin/bulk-batches', { method: 'POST', body: { rows: [{ name: 'Mug' }], settings: { mode: 'import' } } });
      assert.deepEqual([bulk.status, bulk.data.code], [403, 'PLAN_REQUIRED']);
      await choose(data.billing.activePlanId);
      assert.equal((await call('/api/admin/bulk-batches', { method: 'POST', body: { rows: [{ name: 'Mug' }], settings: { mode: 'import' } } })).status, 201);
    });

    it('restores an earlier version, and a deleted product as a draft, without touching the stock', async () => {
      const id = `history-${label.length}`;
      await call('/api/products', { method: 'POST', body: { id, generatedTitle: 'First title', askingPrice: '₹100', stockQty: 5 } });
      const edit = (body) => call(`/api/products/${id}`, { method: 'PUT', body });
      await edit({ generatedTitle: 'Second title' });
      await edit({ stockQty: 2 });
      const history = async () => (await call('/api/admin/activity')).data.activity.filter((a) => a.productId === id);
      const [entry, ...more] = await history();
      assert.equal(more.length, 0, 'a stock change is not a version');
      assert.equal(entry.snapshot, true);
      const read = async () => (await call('/api/products')).data.products.find((p) => p.id === id);
      assert.equal((await call(`/api/admin/activity/${entry.id}/restore`, { method: 'POST', body: {} })).status, 200);
      assert.deepEqual([(await read()).generatedTitle, (await read()).stockQty], ['First title', 2]);
      await edit({ isPublished: true });
      await call(`/api/products/${id}`, { method: 'DELETE' });
      assert.equal(await read(), undefined);
      const removed = (await history()).find((a) => a.action === 'product_deleted');
      await call(`/api/admin/activity/${removed.id}/restore`, { method: 'POST', body: {} });
      assert.deepEqual([(await read()).generatedTitle, (await read()).isPublished], ['First title', false]);
    });

    it('signs in with Google only in the browser that started, with a verified address', async () => {
      google = { email: 'Asha@Example.com', name: 'Asha', verified_email: true };
      const begin = async () => {
        const r = await call('/api/auth/google/start', { as: null });
        return { cookie: r.headers.get('set-cookie').split(';')[0], state: new URL(r.headers.get('location')).searchParams.get('state') };
      };
      const finish = (state, cookie) => call(`/api/auth/google/callback?code=x&state=${state}`, { as: null, headers: cookie ? { Cookie: cookie } : {} });
      const { cookie, state } = await begin();
      assert.ok(state.length > 20);
      assert.match((await finish(state)).headers.get('location'), /auth_error/);
      assert.match((await finish('wrong', cookie)).headers.get('location'), /auth_error/);
      const location = (await finish(state, cookie)).headers.get('location');
      const session = decodeURIComponent(/^\/#oauth_token=(.+)$/.exec(location)[1]);
      assert.deepEqual((await call('/api/auth/me', { as: session })).data.user.username, 'asha@example.com');
      google = { ...google, verified_email: false };
      assert.match((await finish(state, cookie)).headers.get('location'), /auth_error/);
      const gmail = await call('/api/admin/gmail/oauth/callback?code=x&state=forged', { as: null });
      assert.match(gmail.headers.get('location'), /gmail_error/);
    });

    if (label === 'Vercel backend') {
      it('makes a changed ADMIN_PASSWORD work, and ends the old sessions', async () => {
        const old = token;
        process.env.ADMIN_PASSWORD = 'a-new-password';
        assert.equal((await login('a-new-password')).status, 200);
        assert.equal((await login('password123')).status, 401);
        assert.equal((await call('/api/auth/me', { as: old })).status, 401);
        process.env.ADMIN_PASSWORD = 'password123';
        token = (await login('password123')).data.token;
        assert.equal((await call('/api/auth/me')).status, 200);
      });
    }
  });
}
