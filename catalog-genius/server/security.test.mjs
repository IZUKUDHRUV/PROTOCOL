import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import vercelHandler from '../api/index.mjs';
import { POST as webhookPost } from '../api/webhooks/shopify/orders.mjs';
import { parsePrice, resolvePriceCents } from '../shared/price.mjs';
import { createRequestHandler } from './app.mjs';
import { createDatabase, hashPassword } from './db.mjs';
import { buildShopifyCsv } from './shopifyExport.mjs';
import { getStorageStatus, mergeChanges, openState, transaction } from './stateStore.mjs';
import { scrapeProductFromUrl } from './urlImporter.mjs';
import { readAnswer } from './testing/readAnswer.mjs';

const listen = async (handler) => {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
};

/** Minimal Upstash REST stand-in: SET NX PX, GET, DEL and this app's EVAL scripts. */
function createFakeUpstash() {
  const data = new Map();
  const live = (key) => {
    const entry = data.get(key);
    if (entry?.expires && entry.expires <= Date.now()) data.delete(key);
    return data.get(key)?.value ?? null;
  };
  const run = ([cmd, ...a]) => {
    if (cmd === 'GET') return live(a[0]);
    if (cmd === 'DEL') return data.delete(a[0]) ? 1 : 0;
    if (cmd === 'SET') {
      if (a.includes('NX') && live(a[0]) !== null) return null;
      const px = a.indexOf('PX');
      data.set(a[0], { value: a[1], expires: px > 0 ? Date.now() + Number(a[px + 1]) : 0 });
      return 'OK';
    }
    assert.equal(cmd, 'EVAL');
    const [script, , k1, k2, k3, k4] = a;
    if (script.includes('INCR')) {
      const count = Number(live(k1) || 0) + 1;
      data.set(k1, { value: String(count), expires: Date.now() + Number(k2) });
      return `${count}:${k2}`;
    }
    if (script.includes('DECR')) {
      const count = Math.max(0, Number(live(k1) || 0) - 1);
      data.set(k1, { ...data.get(k1), value: String(count) });
      return count;
    }
    if (script.includes("'SET'")) {
      if (live(k1) !== k3) return 0;
      data.set(k2, { value: k4 });
      return 1;
    }
    return live(k1) === k2 && data.delete(k1) ? 1 : 0;
  };
  return {
    data,
    handler: (req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        // Random delays interleave concurrent requests the way a network does.
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ result: run(JSON.parse(body)) }));
        }, Math.random() * 4);
      });
    },
  };
}

describe('price parser', () => {
  it('reads one rupee amount exactly', () => {
    for (const [text, paise] of [
      ['Rs. 1,999', 199900],
      ['Rs.500', 50000],
      ['₹1,23,456.50', 12345650],
      ['INR 1,234,567', 123456700],
      ['1499', 149900],
      [899, 89900],
      ['19.9', 1990],
      ['500/-', 50000],
      ['₹0.00', 0],
    ]) {
      assert.deepEqual(parsePrice(text), { ok: true, paise, error: null }, String(text));
    }
  });

  it('rejects negatives, ranges, other currencies, text and odd grouping', () => {
    for (const text of ['-50', '₹-50', '100-200', '₹100 – ₹200', '$20', '€20', 'abc', 'free', '', null, '1,99', '1.999', '1e5', 'Rs', '12 34', NaN]) {
      assert.equal(parsePrice(text).ok, false, String(text));
    }
  });

  it('sells at the displayed price when a stored priceCents is stale', () => {
    assert.equal(resolvePriceCents({ askingPrice: '₹1,500', priceCents: 100 }), 150000);
    assert.equal(resolvePriceCents({ askingPrice: '$15.00', priceCents: 124500 }), 124500);
    assert.equal(resolvePriceCents({ askingPrice: 'free' }), 0);
  });
});

describe('URL importer', () => {
  const html = (body, headers = {}) =>
    new Response(body, { headers: { 'content-type': 'text/html', ...headers } });
  const redirect = (location) => new Response(null, { status: 302, headers: { location } });

  it('never contacts a private redirect target', async () => {
    for (const target of ['http://169.254.169.254/latest', 'http://127.0.0.1/', 'http://[::1]/', 'file:///etc/passwd']) {
      const contacted = [];
      await assert.rejects(
        scrapeProductFromUrl('http://93.184.216.34/p', {
          fetchFn: async (url, init) => {
            contacted.push(url);
            assert.equal(init.redirect, 'manual');
            return redirect(target);
          },
        })
      );
      assert.deepEqual(contacted, ['http://93.184.216.34/p'], target);
    }
  });

  it('follows safe relative redirects and gives up on loops', async () => {
    const out = await scrapeProductFromUrl('http://93.184.216.34/a', {
      fetchFn: async (url) => (url.endsWith('/a') ? redirect('/b') : html('<h1>Lamp</h1>')),
    });
    assert.equal(out.product.name, 'Lamp');
    assert.equal(out.sourceUrl, 'http://93.184.216.34/b');
    let calls = 0;
    await assert.rejects(
      scrapeProductFromUrl('http://93.184.216.34/a', {
        fetchFn: async () => (calls++, redirect('/a')),
      }),
      /too many times/
    );
    assert.equal(calls, 6);
  });

  it('stops reading once the size limit is passed', async () => {
    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        sent += 100_000;
        controller.enqueue(new Uint8Array(100_000));
      },
    });
    await assert.rejects(
      scrapeProductFromUrl('http://93.184.216.34/', { fetchFn: async () => html(endless) }),
      /size limit/
    );
    assert.ok(sent < 2_000_000, `read ${sent} bytes`);
  });
});

describe('Shopify CSV', () => {
  it('exports drafts and unpriced products as draft, with the generated category', () => {
    const rows = buildShopifyCsv([
      { generatedTitle: 'A', askingPrice: '₹10', isPublished: false, generatedCategory: 'Lamps' },
      { generatedTitle: 'B', askingPrice: '₹10', isPublished: true },
      { generatedTitle: 'C', askingPrice: '', isPublished: true },
    ]).split('\n');
    assert.match(rows[1], /Lamps,Lamps,.*,false,.*,draft$/);
    assert.match(rows[2], /,true,.*,active$/);
    assert.match(rows[3], /,false,.*,draft$/);
  });
});

describe('merging simultaneous changes', () => {
  it('keeps both sides: edits, additions, removals and credit counters', () => {
    const base = {
      products: [{ id: 'a', stockQty: 5, title: 'A' }, { id: 'b' }],
      billing: { remainingCredits: 100 },
      logs: [{ id: 1 }],
    };
    const mine = {
      products: [{ id: 'a', stockQty: 5, title: 'New' }, { id: 'c' }],
      billing: { remainingCredits: 90 },
      logs: [{ id: 2 }, { id: 1 }],
    };
    const latest = {
      products: [{ id: 'a', stockQty: 3, title: 'A' }, { id: 'b' }, { id: 'd' }],
      billing: { remainingCredits: 95 },
      logs: [{ id: 3 }, { id: 1 }],
    };
    assert.deepEqual(mergeChanges(base, mine, latest), {
      products: [{ id: 'a', stockQty: 3, title: 'New' }, { id: 'd' }, { id: 'c' }],
      billing: { remainingCredits: 85 },
      logs: [{ id: 2 }, { id: 3 }, { id: 1 }],
    });
  });
});

for (const backend of ['sqlite', 'vercel']) {
  describe(`API safety (${backend})`, () => {
    let app;
    let upstash;
    let fake;
    let admin;
    const saved = {};

    const call = async (method, path, body, token) => {
      const res = await fetch(`${app.url}${path}`, {
        method,
        headers: {
          Accept: 'application/json, text/event-stream',
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      });
      return { status: res.status, headers: res.headers, data: readAnswer(await res.text()) };
    };
    const login = (username, password) =>
      call('POST', '/api/auth/login', { username, password });
    const create = (product) => call('POST', '/api/products', product, admin);
    const stockOf = async (id) =>
      (await call('GET', '/api/products', undefined, admin)).data.products.find((p) => p.id === id)
        .stockQty;
    const order = (items) =>
      call('POST', '/api/orders', { items, shippingName: 'B', shippingAddress: 'Pune' }, admin);

    before(async () => {
      for (const key of ['ADMIN_USERNAME', 'ADMIN_PASSWORD', 'KV_REST_API_URL', 'KV_REST_API_TOKEN', 'SHOPIFY_WEBHOOK_SECRET']) {
        saved[key] = process.env[key];
      }
      if (backend === 'sqlite') {
        const db = createDatabase(':memory:', { seedProducts: false });
        db.prepare(
          "INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, 'Admin', 'admin', '')"
        ).run('sec_admin', hashPassword('password123'));
        app = await listen(createRequestHandler(db));
      } else {
        fake = createFakeUpstash();
        upstash = await listen(fake.handler);
        process.env.KV_REST_API_URL = upstash.url;
        process.env.KV_REST_API_TOKEN = 'test-token';
        process.env.ADMIN_USERNAME = 'sec_admin';
        process.env.ADMIN_PASSWORD = 'password123';
        app = await listen(vercelHandler);
      }
      admin = (await login('sec_admin', 'password123')).data.token;
      assert.ok(admin);
    });

    after(async () => {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await new Promise((resolve) => app.server.close(resolve));
      if (upstash) await new Promise((resolve) => upstash.server.close(resolve));
    });

    it('refuses anonymous MCP callers and shows drafts to an admin only', async () => {
      await create({ id: 'draft-1', generatedTitle: 'SECRET DRAFT', askingPrice: '₹10' });
      await create({ id: 'pub-1', generatedTitle: 'Public', generatedCategory: 'Lamps', askingPrice: '₹10', isPublished: true });
      const list = async (token) =>
        (
          await call('POST', '/api/mcp', {
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'list_products', arguments: { limit: 100 } },
          }, token)
        );
      const anonymous = await list();
      assert.equal(anonymous.status, 401);
      assert.ok(!JSON.stringify(anonymous.data).includes('SECRET DRAFT'));
      const seenByAdmin = (await list(admin)).data.result.structuredContent.products;
      assert.equal(seenByAdmin.find((p) => p.id === 'draft-1').status, 'draft');
      const live = seenByAdmin.find((p) => p.id === 'pub-1');
      assert.deepEqual([live.status, live.category], ['published', 'Lamps']);
    });

    it('rejects bad prices and will not publish or sell at ₹0', async () => {
      for (const askingPrice of ['$20', '-5', '100-200', 'cheap']) {
        assert.equal((await create({ askingPrice })).status, 400, askingPrice);
      }
      assert.equal((await create({ askingPrice: '₹0', isPublished: true })).status, 400);
      const ok = await create({ id: 'price-1', askingPrice: 'Rs. 1,999' });
      assert.equal(ok.data.product.priceCents, 199900);

      // The admin UI sends the whole listing, including the old priceCents.
      const edited = await call('PUT', '/api/products/price-1', { ...ok.data.product, askingPrice: '₹2,500' }, admin);
      assert.equal(edited.data.product.priceCents, 250000);
      const byCents = await call('PUT', '/api/products/price-1', { priceCents: 5000 }, admin);
      assert.equal(byCents.data.product.askingPrice, '₹50.00');
      assert.equal((await call('PUT', '/api/products/price-1', { askingPrice: '₹0', isPublished: true }, admin)).status, 400);
    });

    it('bulk create reports a bad price and still saves the rest', async () => {
      const res = await call('POST', '/api/admin/bulk-jobs', {
        items: [{ name: 'Good', price: 'Rs.500' }, { name: 'Bad', price: '$5' }],
      }, admin);
      assert.equal(res.status, 201);
      assert.equal(res.data.job.succeededCount, 1);
      assert.match(res.data.job.items[1].error, /not a valid price/);
    });

    it('adds up duplicate order lines before checking stock', async () => {
      await create({ id: 'one-left', askingPrice: '₹10', stockQty: 1, isPublished: true });
      const line = { productId: 'one-left', quantity: 1 };
      assert.equal((await order([line, line])).status, 409);
      assert.equal(await stockOf('one-left'), 1);
    });

    it('sells a stock-1 item exactly once to 5 simultaneous buyers', async () => {
      const line = { productId: 'one-left', quantity: 1 };
      const results = await Promise.all(Array.from({ length: 5 }, () => order([line])));
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409]);
      assert.equal(await stockOf('one-left'), 0);
    });

    it('keeps every one of 8 simultaneous product saves', async () => {
      const ids = Array.from({ length: 8 }, (_, i) => `parallel-${i}`);
      await Promise.all(ids.map((id) => create({ id, askingPrice: '₹10' })));
      const { products } = (await call('GET', '/api/products', undefined, admin)).data;
      for (const id of ids) assert.ok(products.some((p) => p.id === id), id);
    });

    it('rejects webhooks without a secret in production and with a wrong signature', async () => {
      const path = '/api/webhooks/shopify/orders';
      process.env.SHOPIFY_WEBHOOK_SECRET = 'hook-secret';
      assert.equal((await call('POST', path, '{"id": 1}')).status, 401);
      // Spacing that JSON.stringify would change must still verify.
      const raw = '{"id":  77, "total_price": "10.00"}';
      const signature = crypto.createHmac('sha256', 'hook-secret').update(raw).digest('base64');
      const signed = await fetch(`${app.url}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Hmac-Sha256': signature },
        body: raw,
      });
      assert.equal(signed.status, 200);
      delete process.env.SHOPIFY_WEBHOOK_SECRET;
    });

    it('limits failed logins, and a correct login resets the count', async () => {
      for (let i = 0; i < 4; i++) assert.equal((await login('sec_admin', 'wrong')).status, 401);
      assert.equal((await login('sec_admin', 'password123')).status, 200);
      for (let i = 0; i < 5; i++) assert.equal((await login('sec_admin', 'wrong')).status, 401);
      const blocked = await login('sec_admin', 'password123');
      assert.equal(blocked.status, 429);
      assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    });

    if (backend === 'vercel') {
      it('releases the lock and saves nothing when a change fails', async () => {
        await assert.rejects(
          transaction((state) => {
            state.products.length = 0;
            throw new Error('stop');
          }),
          /stop/
        );
        assert.equal(fake.data.has('catalog_genius_state_v1:lock'), false);
        const { state } = await openState();
        assert.ok(state.products.length > 0);
        assert.equal(getStorageStatus().lock, 'redis');
      });

      it('serves the webhook function with the exact signed bytes', async () => {
        const raw = '{"id":  78}';
        const send = (signature) =>
          webhookPost(
            new Request('https://example.com/api/webhooks/shopify/orders', {
              method: 'POST',
              headers: { 'x-shopify-hmac-sha256': signature },
              body: raw,
            })
          );
        process.env.SHOPIFY_WEBHOOK_SECRET = 'hook-secret';
        const good = crypto.createHmac('sha256', 'hook-secret').update(raw).digest('base64');
        assert.equal((await send(good)).status, 200);
        assert.equal((await send('bad')).status, 401);
        delete process.env.SHOPIFY_WEBHOOK_SECRET;
      });
    }
  });
}

describe('Blob storage without Redis', () => {
  it('keeps every save although downloads return an old copy', async () => {
    let first = null;
    let latest = null;
    let uploadedAt = '';
    const blob = await listen((req, res) => {
      if (req.method === 'PUT') {
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          latest = body;
          first ||= body;
          uploadedAt = new Date().toISOString();
          res.end('{}');
        });
      } else if (req.url.startsWith('/file')) {
        res.end(first);
      } else {
        const entry = { pathname: 'catalog-genius-state/state.json', url: `${blob.url}/file`, uploadedAt };
        res.end(JSON.stringify({ blobs: latest ? [entry] : [] }));
      }
    });
    process.env.BLOB_READ_WRITE_TOKEN = 'test-token';
    process.env.VERCEL_BLOB_API_URL = blob.url;
    try {
      const { state, commit } = await openState();
      for (const id of ['one', 'two', 'three']) {
        state.orders.push({ id });
        await commit();
      }
      assert.deepEqual(JSON.parse(latest).orders.map((o) => o.id), ['one', 'two', 'three']);
    } finally {
      delete process.env.BLOB_READ_WRITE_TOKEN;
      delete process.env.VERCEL_BLOB_API_URL;
      await new Promise((resolve) => blob.server.close(resolve));
    }
  });
});

describe('production configuration', () => {
  const runInProduction = (env, code) => {
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      env: { PATH: process.env.PATH, NODE_ENV: 'production', ...env },
      encoding: 'utf8',
    });
    assert.equal(out.status, 0, out.stderr);
    return out.stdout.trim();
  };
  const request = `
    import http from 'node:http';
    const { default: handler } = await import('./api/index.mjs');
    const server = http.createServer(handler);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const res = await fetch(base + PATH, { method: METHOD });
    console.log(res.status, await res.text());
    server.close(); server.closeAllConnections();`;
  const send = (env, method, path) =>
    runInProduction(env, `const METHOD='${method}', PATH='${path}';${request}`);

  it('refuses to run without AUTH_SECRET, even when VERCEL_PROJECT_ID is set', () => {
    assert.match(send({ VERCEL_PROJECT_ID: 'prj_x' }, 'GET', '/api/auth/session'), /^503 .*AUTH_SECRET/);
    assert.match(send({ AUTH_SECRET: 'x'.repeat(32) }, 'GET', '/api/auth/session'), /^200 /);
  });

  it('returns 503 instead of old local data when the real store fails', () => {
    const env = { AUTH_SECRET: 'x'.repeat(32), KV_REST_API_URL: 'http://127.0.0.1:1', KV_REST_API_TOKEN: 't' };
    assert.match(send(env, 'GET', '/api/auth/session'), /^503 .*temporarily unavailable/);
  });

  it('rejects webhooks when no secret is set', () => {
    assert.match(
      send({ AUTH_SECRET: 'x'.repeat(32) }, 'POST', '/api/webhooks/shopify/orders'),
      /^503 .*SHOPIFY_WEBHOOK_SECRET/
    );
  });
});
