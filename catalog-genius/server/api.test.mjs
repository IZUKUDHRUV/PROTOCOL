import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createRequestHandler } from './app.mjs';
import { createDatabase } from './db.mjs';

let server;
let baseUrl;
let adminToken = '';
let buyerToken = '';
let publishedProductId = '';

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

describe('Catalog Genius Auth, RBAC & Empty SQLite Database API', () => {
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

  it('starts with an empty database and allows initial admin setup once', async () => {
    const statusBefore = await api('/api/auth/status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.hasAdmin, false);

    const setupRes = await api('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({
        username: 'owner_admin',
        password: 'strongpassword',
        displayName: 'Store Owner',
      }),
    });
    assert.equal(setupRes.status, 201);
    assert.equal(setupRes.data.user.role, 'admin');
    adminToken = setupRes.data.token;

    const statusAfter = await api('/api/auth/status');
    assert.equal(statusAfter.data.hasAdmin, true);

    // Second setup-admin attempt must be forbidden
    const secondSetup = await api('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({ username: 'attacker', password: 'password123' }),
    });
    assert.equal(secondSetup.status, 403);
  });

  it('allows admin to create published and draft products in the empty database', async () => {
    const emptyList = await api('/api/products', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(emptyList.status, 200);
    assert.equal(emptyList.data.products.length, 0);

    const pubRes = await api('/api/products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'prod-1',
        productNameInput: 'Studio Headphones',
        askingPrice: '$199.00',
        stockQty: 3,
        generatedTitle: 'Studio Headphones Pro',
        isPublished: true,
        draftStatus: 'published',
      }),
    });
    assert.equal(pubRes.status, 201);
    publishedProductId = pubRes.data.product.id;

    const draftRes = await api('/api/products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'prod-hidden',
        productNameInput: 'Hidden Draft Bag',
        askingPrice: '$120.00',
        stockQty: 1,
        generatedTitle: 'Hidden Draft Bag',
        isPublished: false,
        draftStatus: 'draft',
      }),
    });
    assert.equal(draftRes.status, 201);
  });

  it('registers a new user account with user role and restricts them to published products & purchasing', async () => {
    const regRes = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'newbuyer',
        password: 'password123',
        displayName: 'New Buyer',
      }),
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.data.user.role, 'user');
    buyerToken = regRes.data.token;

    // Regular user only sees published items
    const listRes = await api('/api/products', {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.products.length, 1);
    assert.equal(listRes.data.products[0].id, publishedProductId);

    // Regular user cannot edit products
    const editRes = await api(`/api/products/${publishedProductId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ generatedTitle: 'Tampered' }),
    });
    assert.equal(editRes.status, 403);

    // Regular user can purchase published product
    const orderRes = await api('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({
        items: [{ productId: publishedProductId, quantity: 1 }],
        shippingName: 'New Buyer',
        shippingAddress: '123 Main St, Austin TX',
      }),
    });
    assert.equal(orderRes.status, 201);
    assert.equal(orderRes.data.order.totalCents, 19900);
  });

  it('allows admin to list users and manage roles while blocking regular users', async () => {
    const forbiddenUsers = await api('/api/users', {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(forbiddenUsers.status, 403);

    const usersRes = await api('/api/users', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(usersRes.status, 200);
    assert.equal(usersRes.data.users.length, 2);

    const buyer = usersRes.data.users.find((u) => u.username === 'newbuyer');
    const roleRes = await api(`/api/users/${buyer.id}/role`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(roleRes.status, 200);
    assert.equal(roleRes.data.user.role, 'admin');

    const delRes = await api(`/api/users/${buyer.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delRes.status, 200);
  });
});
