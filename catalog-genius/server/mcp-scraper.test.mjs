import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import vercelHandler from '../api/index.mjs';
import { handleMcpJsonRpc } from './mcpServer.mjs';
import { extractProductFromHtml, scrapeProductFromUrl, validatePublicHttpUrl } from './urlImporter.mjs';

let server;
let baseUrl;
let adminToken = '';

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
    const disc = await api('/api/index?route=mcp');
    assert.equal(disc.status, 200);
    assert.equal(disc.data.name, 'catalog-genius-mcp');
    assert.equal(disc.data.tools.length, 4);

    const init = await api('/api/index?route=mcp', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    assert.equal(init.status, 200);
    assert.equal(init.data.result.serverInfo.name, 'catalog-genius-mcp');

    const toolsList = await api('/api/index?route=mcp', {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    assert.equal(toolsList.status, 200);
    assert.equal(toolsList.data.result.tools.length, 4);

    const unauthExport = await api('/api/index?route=mcp', {
      method: 'POST',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'export_shopify_csv', arguments: {} },
      }),
    });
    assert.equal(unauthExport.status, 401);

    const adminExport = await api('/api/index?route=mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'export_shopify_csv', arguments: {} },
      }),
    });
    assert.equal(adminExport.status, 200);
    assert.ok(adminExport.data.result.structuredContent.csv.includes('Handle,Title,Body (HTML)'));

    const tinyPngBase64 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const authCheck = await handleMcpJsonRpc(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'check_image_authenticity',
          arguments: { imageDataUrl: tinyPngBase64, sellerDeclaration: 'unsure' },
        },
      },
      { user: { id: 1, role: 'admin' }, listAllProducts: async () => [] }
    );
    assert.equal(authCheck.status, 200);
    assert.ok(authCheck.body.result.structuredContent.disclosureStatus);
  });
});
