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
    server = http.createServer(vercelHandler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('handles rewritten ?route=auth/session and ?route=auth/setup-admin', async () => {
    const sess = await api('/api/index?route=auth/session');
    assert.equal(sess.status, 200);
    assert.equal(sess.data.user, null);
    assert.equal(sess.data.hasAdmin, false);

    const adminRes = await api('/api/index?route=auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({
        username: 'vercel_admin',
        password: 'password123',
        displayName: 'Vercel Admin',
      }),
    });
    assert.equal(adminRes.status, 201);
    assert.equal(adminRes.data.user.role, 'admin');
    adminToken = adminRes.data.token;
  });

  it('allows admin product creation and shopper registration + order', async () => {
    const prodRes = await api('/api/index?route=products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'v-prod-1',
        productNameInput: 'Vintage Camera',
        askingPrice: '$150.00',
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
      }),
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.data.order.totalCents, 15000);
  });
});
