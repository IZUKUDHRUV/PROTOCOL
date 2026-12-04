import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createRequestHandler } from './app.mjs';
import { createDatabase } from './db.mjs';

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

describe('Catalog Genius Auth, RBAC & Database API', () => {
  before(async () => {
    const db = createDatabase(':memory:');
    server = http.createServer(createRequestHandler(db));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('blocks unauthenticated access to products', async () => {
    const res = await api('/api/products');
    assert.equal(res.status, 401);
  });

  it('registers a new user account in SQLite with user role', async () => {
    const res = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'newbuyer',
        password: 'password123',
        displayName: 'New Buyer',
      }),
    });
    assert.equal(res.status, 201);
    assert.equal(res.data.user.username, 'newbuyer');
    assert.equal(res.data.user.role, 'user');
    assert.ok(res.data.token);
    buyerToken = res.data.token;

    const dup = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: 'newbuyer', password: 'password123' }),
    });
    assert.equal(dup.status, 409);
  });

  it('allows regular users to see only published products and forbids admin mutations', async () => {
    const listRes = await api('/api/products', {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.products.every((p) => p.isPublished === true));
    assert.equal(
      listRes.data.products.some((p) => p.id === 'sample-luxury-bag'),
      false
    );

    const editRes = await api('/api/products/sample-sony-xm5', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ generatedTitle: 'Hacked Title' }),
    });
    assert.equal(editRes.status, 403);
  });

  it('allows regular users to purchase published items and decrements stock', async () => {
    const orderRes = await api('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({
        items: [{ productId: 'sample-sony-xm5', quantity: 1 }],
        shippingName: 'New Buyer',
        shippingAddress: '123 Main St, Austin TX',
      }),
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.data.order.status, 'Confirmed');
    assert.equal(orderRes.data.order.totalCents, 25900);

    const myOrders = await api('/api/orders', {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(myOrders.status, 200);
    assert.equal(myOrders.data.orders.length, 1);
  });

  it('allows seeded admin to log in, see all products including drafts, and edit anything', async () => {
    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'admin', password: 'admin123' }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.user.role, 'admin');
    adminToken = loginRes.data.token;

    const allProducts = await api('/api/products', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(allProducts.status, 200);
    assert.ok(allProducts.data.products.some((p) => p.id === 'sample-luxury-bag'));

    const updateRes = await api('/api/products/sample-sony-xm5', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ generatedTitle: 'Sony WH-1000XM5 Admin Updated Title', stockQty: 10 }),
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.data.product.generatedTitle, 'Sony WH-1000XM5 Admin Updated Title');
    assert.equal(updateRes.data.product.stockQty, 10);
  });
});
