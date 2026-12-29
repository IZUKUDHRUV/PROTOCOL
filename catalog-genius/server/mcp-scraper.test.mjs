import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import vercelHandler from '../api/index.mjs';
import { readAnswer } from './testing/readAnswer.mjs';
import { extractProductFromHtml, scrapeProductFromUrl, validatePublicHttpUrl } from './urlImporter.mjs';

let server;
let baseUrl;
let adminToken = '';

async function api(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(options.headers || {}),
    },
  });
  const data = readAnswer(await res.text());
  return { status: res.status, data };
}

describe('URL Product Importer & Catalog Genius MCP Server', () => {
  before(async () => {
    process.env.ADMIN_USERNAME = 'mcp_admin';
    process.env.ADMIN_PASSWORD = 'password123';
    server = http.createServer(vercelHandler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const login = await api('/api/index?route=auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'mcp_admin', password: 'password123' }),
    });
    assert.equal(login.status, 200);
    adminToken = login.data.token;
  });

  after(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    await new Promise((resolve) => server.close(resolve));
  });

  it('blocks SSRF targets like localhost, private IPs, and non-http protocols', async () => {
    await assert.rejects(() => validatePublicHttpUrl('http://localhost:8080/item'), /blocked/i);
    await assert.rejects(() => validatePublicHttpUrl('http://127.0.0.1/admin'), /blocked/i);
    await assert.rejects(
      () => validatePublicHttpUrl('http://169.254.169.254/latest/meta-data/'),
      /blocked/i
    );
    await assert.rejects(() => validatePublicHttpUrl('ftp://example.com/file'), /supported/i);
  });

  it('extracts JSON-LD Product data and falls back to OpenGraph cleanly', async () => {
    const jsonLdHtml = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org/",
              "@type": "Product",
              "name": "Artisan Brass Desk Lamp",
              "sku": "LAMP-009",
              "category": "Home Lighting",
              "brand": { "@type": "Brand", "name": "Lumina Craft" },
              "description": "<p>Handcrafted matte brass desk lamp with warm LED.</p>",
              "image": ["/images/lamp-front.jpg", "https://cdn.example.com/lamp-side.png"],
              "offers": { "@type": "Offer", "price": "3499", "priceCurrency": "INR" }
            }
          </script>
        </head>
        <body><h1>Fallback Title</h1></body>
      </html>
    `;
    const parsed = extractProductFromHtml(jsonLdHtml, 'https://shop.example.com/products/lamp');
    assert.equal(parsed.extractionMethod, 'json-ld');
    assert.equal(parsed.product.name, 'Artisan Brass Desk Lamp');
    assert.equal(parsed.product.vendor, 'Lumina Craft');
    assert.equal(parsed.product.sku, 'LAMP-009');
    assert.equal(parsed.product.askingPrice, '₹3499');
    assert.deepEqual(parsed.product.imageUrls, [
      'https://shop.example.com/images/lamp-front.jpg',
      'https://cdn.example.com/lamp-side.png',
    ]);

    const ogHtml = `
      <html>
        <head>
          <meta property="og:title" content="Canvas Tote Bag" />
          <meta property="og:description" content="Heavyweight organic cotton tote" />
          <meta property="og:image" content="https://shop.example.com/tote.webp" />
          <meta property="product:price:amount" content="899" />
          <meta property="product:price:currency" content="INR" />
        </head>
      </html>
    `;
    const ogRes = await scrapeProductFromUrl('http://127.0.0.1/tote', {
      allowLocalHttp: true,
      fetchFn: async () =>
        new Response(ogHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
    });
    assert.equal(ogRes.extractionMethod, 'opengraph');
    assert.equal(ogRes.product.name, 'Canvas Tote Bag');
    assert.equal(ogRes.product.askingPrice, '₹899');
  });

  it('enforces admin auth and SSRF checks on POST /api/admin/import-url', async () => {
    const unauth = await api('/api/index?route=admin/import-url', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://example.com' }),
    });
    assert.equal(unauth.status, 401);

    const ssrf = await api('/api/index?route=admin/import-url', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ url: 'http://127.0.0.1:5174/secret' }),
    });
    assert.equal(ssrf.status, 400);
    assert.match(ssrf.data.error, /blocked/i);
  });

  it('exposes MCP discovery, tools/list, and authenticated Shopify CSV & authenticity tools', async () => {
    const rpc = (method, params, token) =>
      api('/api/index?route=mcp', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
    const disc = await api('/api/index?route=mcp/info');
    assert.equal(disc.status, 200);
    assert.equal(disc.data.name, 'Catalog Genius');

    const hello = { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } };
    const init = await rpc('initialize', hello, adminToken);
    assert.equal(init.status, 200);
    assert.equal(init.data.result.serverInfo.name, 'catalog-genius');
    assert.equal(init.data.result.protocolVersion, '2025-11-25');

    const toolsList = await rpc('tools/list', {}, adminToken);
    assert.equal(toolsList.status, 200);
    assert.deepEqual(toolsList.data.result.tools.map((t) => t.name), disc.data.tools.map((t) => t.name));

    for (const [method, params] of [['initialize', hello], ['tools/list', {}], ['tools/call', { name: 'export_shopify_csv', arguments: {} }]]) {
      assert.equal((await rpc(method, params)).status, 401, method);
    }

    const adminExport = await rpc('tools/call', { name: 'export_shopify_csv', arguments: {} }, adminToken);
    assert.equal(adminExport.status, 200);
    assert.ok(adminExport.data.result.structuredContent.csv.includes('Handle,Title,Body (HTML)'));

    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const check = await rpc('tools/call', { name: 'check_image_authenticity', arguments: { image: { data: tinyPngBase64 }, sellerDeclaration: 'unsure' } }, adminToken);
    assert.equal(check.status, 200);
    assert.ok(check.data.result.structuredContent.disclosureStatus);
    assert.equal(check.data.result.structuredContent.received.byteSize, Buffer.from(tinyPngBase64, 'base64').length);
  });
});
