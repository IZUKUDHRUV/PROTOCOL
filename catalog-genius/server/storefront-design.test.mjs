import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import vercelHandler from '../api/index.mjs';
import { createDatabase } from './db.mjs';
import {
  createSqliteStorefrontDesignStore,
  handleStorefrontDesignRoute,
} from './services/storefrontDesign.mjs';
import {
  DEFAULT_STOREFRONT_DESIGN,
  normalizeStorefrontDesign,
} from '../shared/storefrontDesign.mjs';

let server;
let baseUrl;

async function api(route, { token, method = 'GET', body } = {}) {
  const res = await fetch(`${baseUrl}/api/index?route=${route}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

describe('Storefront design', () => {
  before(async () => {
    process.env.ADMIN_USERNAME = 'design_admin';
    process.env.ADMIN_PASSWORD = 'password123';
    server = http.createServer(vercelHandler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    await new Promise((resolve) => server.close(resolve));
  });

  it('replaces unknown or invalid values with the defaults', () => {
    const design = normalizeStorefrontDesign({
      wordmark: '  ',
      serif: 'Comic Sans; } body { display: none',
      shadowSoftness: 900,
      badges: { ledgerSeal: false, sellerDeclared: 'no' },
      extra: 'x',
    });
    assert.equal(design.wordmark, DEFAULT_STOREFRONT_DESIGN.wordmark);
    assert.equal(design.serif, 'Playfair Display');
    assert.equal(design.shadowSoftness, 100);
    assert.equal(design.badges.ledgerSeal, false);
    assert.equal(design.badges.sellerDeclared, true);
    assert.equal('extra' in design, false);
  });

  it('lets an admin publish and a shopper read, but not publish', async () => {
    assert.equal((await api('storefront-design')).status, 401);

    const admin = await api('auth/login', {
      method: 'POST',
      body: { username: 'design_admin', password: 'password123' },
    });
    const shopper = await api('auth/register', {
      method: 'POST',
      body: { username: 'design_shopper', password: 'password123', displayName: 'Shopper' },
    });

    const published = await api('storefront-design', {
      method: 'PUT',
      token: admin.data.token,
      body: { design: { ...DEFAULT_STOREFRONT_DESIGN, wordmark: 'Northlight', pedestal: 'floating' } },
    });
    assert.equal(published.status, 200);
    assert.ok(published.data.design.publishedAt);

    const seen = await api('storefront-design', { token: shopper.data.token });
    assert.equal(seen.data.design.wordmark, 'Northlight');
    assert.equal(seen.data.design.pedestal, 'floating');

    const refused = await api('storefront-design', {
      method: 'PUT',
      token: shopper.data.token,
      body: { design: { wordmark: 'Hijacked' } },
    });
    assert.equal(refused.status, 403);
  });

  it('stores the design in SQLite for the local server', async () => {
    const store = createSqliteStorefrontDesignStore(createDatabase(':memory:'));
    const replies = [];
    const call = (method, body) =>
      handleStorefrontDesignRoute({
        method,
        pathName: '/api/storefront-design',
        req: {},
        res: {},
        user: { role: 'admin' },
        readBody: async () => body,
        sendJson: (_res, status, data) => replies.push({ status, data }),
        store,
      });
    await call('GET');
    await call('PUT', { design: { serif: 'Cormorant Garamond' } });
    await call('GET');
    assert.equal(replies[0].data.design.serif, 'Playfair Display');
    assert.equal(replies[2].data.design.serif, 'Cormorant Garamond');
  });
});
