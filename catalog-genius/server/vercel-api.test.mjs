import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import vercelHandler from '../api/index.mjs';

let server;
let baseUrl;
let adminToken = '';
let buyerToken = '';

async function api(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe('Vercel Serverless Handler (/api/index?route=...)', () => {
  before(async () => {
    process.env.ADMIN_USERNAME = 'vercel_admin';
    process.env.ADMIN_PASSWORD = 'password123';
    server = http.createServer(vercelHandler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    await new Promise((resolve) => server.close(resolve));
  });

  it('blocks public admin setup and authenticates env-configured admin', async () => {
    const sess = await api('/api/index?route=auth/session');
    assert.equal(sess.status, 200);
    assert.equal(sess.data.user, null);

    const setupRes = await api('/api/index?route=auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({ username: 'attacker', password: 'password123' }),
    });
    assert.equal(setupRes.status, 401);

    const loginRes = await api('/api/index?route=auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'vercel_admin', password: 'password123' }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.user.role, 'admin');
    adminToken = loginRes.data.token;
  });

  it('allows admin product creation and shopper registration + order', async () => {
    const prodRes = await api('/api/index?route=products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'v-prod-1',
        productNameInput: 'Vintage Camera',
        askingPrice: '₹150.00',
        stockQty: 2,
        generatedTitle: 'Vintage Film Camera',
        isPublished: true,
        draftStatus: 'published',
      }),
    });
    assert.equal(prodRes.status, 201);

    const regRes = await api('/api/index?route=auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'vercel_buyer',
        password: 'password123',
        displayName: 'Vercel Buyer',
      }),
    });
    assert.equal(regRes.status, 201);
    buyerToken = regRes.data.token;

    const orderRes = await api('/api/index?route=orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({
        items: [{ productId: 'v-prod-1', quantity: 1 }],
        shippingName: 'Vercel Buyer',
        shippingAddress: '500 Market St, SF CA',
        customerEmail: 'buyer@gmail.com',
      }),
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.data.order.totalCents, 15000 + 14900);
    assert.ok(orderRes.data.order.trackingNumber.startsWith('CG-TRK-'));
    assert.equal(orderRes.data.order.customerEmail, 'buyer@gmail.com');

    // Run automated fulfilment cycle -> advances order to Packed and records Gmail status
    const autoRes = await api('/api/index?route=orders/automate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(autoRes.status, 200);
    assert.equal(autoRes.data.progressedCount, 1);
    assert.equal(autoRes.data.progressed[0].status, 'Packed');
    assert.equal(autoRes.data.orders[0].timeline.length, 2);

    // Also verify realistic sample products are pre-populated for buyers
    const listRes = await api('/api/index?route=products', {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.products.some((p) => p.id === 'sample-sony-xm5'));

    // Verify AI Product Studio RBAC + unconfigured GEMINI_API_KEY handling in Vercel handler
    const buyerStudio = await api('/api/index?route=studio/config', {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(buyerStudio.status, 403);

    const adminStudio = await api('/api/index?route=studio/config', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminStudio.status, 200);
    assert.equal(adminStudio.data.configured, false);

    const sessRes = await api('/api/index?route=studio/sessions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ productId: 'v-prod-1', productInfo: { name: 'Vintage Camera' } }),
    });
    assert.equal(sessRes.status, 201);

    // Draft product with inline data:image/png gets signed HTTPS URL via Shopify prepare-csv
    const draftImgProd = await api('/api/index?route=products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'v-draft-img',
        productNameInput: 'Draft Signed Media Watch',
        askingPrice: '₹2,500.00',
        generatedTitle: 'Draft Signed Media Watch',
        isPublished: false,
        draftStatus: 'draft',
        images: [
          {
            id: 'inline-draft-1',
            name: 'watch.png',
            url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
            angleLabel: 'Primary',
            isPrimary: true,
          },
        ],
      }),
    });
    assert.equal(draftImgProd.status, 201);

    const prepCsv = await api('/api/index?route=admin/shopify/prepare-csv', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ productIds: ['v-draft-img'], origin: 'https://catalog-genius.vercel.app' }),
    });
    assert.equal(prepCsv.status, 200);
    const signedUrl = prepCsv.data.signedUrlMap['v-draft-img::inline-draft-1'];
    assert.ok(signedUrl.startsWith('https://catalog-genius.vercel.app/api/media/product/v-draft-img/inline-draft-1.png?sig='));

    const signedPath = signedUrl.replace('https://catalog-genius.vercel.app', '');
    const unsignedDraftFetch = await fetch(`${baseUrl}/api/media/product/v-draft-img/inline-draft-1`);
    assert.equal(unsignedDraftFetch.status, 404);
    const signedDraftFetch = await fetch(`${baseUrl}${signedPath}`);
    assert.equal(signedDraftFetch.status, 200);
  });

  it('gracefully falls back to /tmp & memory when external Upstash KV returns 403 instead of crashing with 500', async () => {
    const kvErrServer = http.createServer((_req, res) => {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'quota exceeded or forbidden' }));
    });
    await new Promise((resolve) => kvErrServer.listen(0, '127.0.0.1', resolve));
    const kvAddr = kvErrServer.address();
    process.env.KV_REST_API_URL = `http://127.0.0.1:${kvAddr.port}`;
    process.env.KV_REST_API_TOKEN = 'test-token';
    try {
      const healthRes = await api('/api/index?route=health');
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.data.storageMode, 'kv-fallback-tmp');

      const loginRes = await api('/api/index?route=auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'vercel_admin', password: 'password123' }),
      });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.data.user.role, 'admin');
    } finally {
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
      await new Promise((resolve) => kvErrServer.close(resolve));
    }
  });

  it('persists catalog state in Vercel Blob when BLOB_READ_WRITE_TOKEN is configured', async () => {
    let savedBlobJson = null;
    let blobBaseUrl = '';
    const blobServer = http.createServer((req, res) => {
      if (req.method === 'PUT' && req.url?.startsWith('/catalog-genius-state/state.json')) {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          savedBlobJson = Buffer.concat(chunks).toString('utf8');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              url: `${blobBaseUrl}/download/state.json`,
              pathname: 'catalog-genius-state/state.json',
            })
          );
        });
        return;
      }
      if (req.method === 'GET' && req.url?.startsWith('/download/state.json')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(savedBlobJson || '{}');
        return;
      }
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            blobs: savedBlobJson
              ? [
                  {
                    pathname: 'catalog-genius-state/state.json',
                    url: `${blobBaseUrl}/download/state.json`,
                    downloadUrl: `${blobBaseUrl}/download/state.json`,
                  },
                ]
              : [],
          })
        );
        return;
      }
      res.writeHead(404).end();
    });

    await new Promise((resolve) => blobServer.listen(0, '127.0.0.1', resolve));
    const addr = blobServer.address();
    blobBaseUrl = `http://127.0.0.1:${addr.port}`;
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test';
    process.env.VERCEL_BLOB_API_URL = blobBaseUrl;
    try {
      const healthRes = await api('/api/index?route=health');
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.data.storageMode, 'vercel-blob');
      assert.equal(healthRes.data.kvWarning, null);

      const loginRes = await api('/api/index?route=auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: 'vercel_admin', password: 'password123' }),
      });
      assert.equal(loginRes.status, 200);

      const regRes = await api('/api/index?route=auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: 'vercel_blob_user',
          password: 'password123',
          name: 'Blob User',
        }),
      });
      assert.equal(regRes.status, 201);
      assert.ok(savedBlobJson && savedBlobJson.includes('vercel_blob_user'));

      const productsRes = await api('/api/index?route=products', {
        headers: { Authorization: `Bearer ${loginRes.data.token}` },
      });
      assert.equal(productsRes.status, 200);
      assert.ok(Array.isArray(productsRes.data.products));
    } finally {
      delete process.env.BLOB_READ_WRITE_TOKEN;
      delete process.env.VERCEL_BLOB_API_URL;
      await new Promise((resolve) => blobServer.close(resolve));
    }
  });
});
