import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import vercelHandler from '../api/index.mjs';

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

describe('Catalog Genius Platform Upgrade (Smart Match, MCP Connectors, Brand Assets, Bulk Create, Plans)', () => {
  before(async () => {
    process.env.ADMIN_USERNAME = 'platform_admin';
    process.env.ADMIN_PASSWORD = 'password123';
    server = http.createServer(vercelHandler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const login = await api('/api/index?route=auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'platform_admin', password: 'password123' }),
    });
    assert.equal(login.status, 200);
    adminToken = login.data.token;
  });

  after(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    await new Promise((resolve) => server.close(resolve));
  });

  it('identifies products by SKU/name and toggles MCP integrations with logs', async () => {
    const createRes = await api('/api/index?route=products', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productNameInput: 'Heritage Leather Wallet',
        sku: 'HLW-900',
        askingPrice: '₹1499',
      }),
    });
    assert.equal(createRes.status, 201);

    const matchRes = await api('/api/index?route=admin/products/smart-match', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ sku: 'HLW-900' }),
    });
    assert.equal(matchRes.status, 200);
    assert.ok(matchRes.data.matches.length >= 1);
    assert.equal(matchRes.data.matches[0].confidence, 98);
    assert.equal(matchRes.data.requiresManualSelection, false);

    const toggleRes = await api('/api/index?route=admin/mcp/integrations/woocommerce', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.data.integration.enabled, true);
    assert.ok(toggleRes.data.logs.length >= 1);
  });

  it('persists brand assets, runs Bulk Create jobs with credits, and updates configurable plans', async () => {
    const assetRes = await api('/api/index?route=admin/brand-assets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        type: 'palette',
        name: 'Primary Copper',
        value: '#A85D35',
      }),
    });
    assert.equal(assetRes.status, 201);
    assert.equal(assetRes.data.assets[0].name, 'Primary Copper');

    const bulkRes = await api('/api/index?route=admin/bulk-jobs', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        styleTemplate: 'white-background',
        items: [
          { name: 'Minimalist Ceramic Mug', price: '₹599', category: 'Home' },
          { name: '', price: '₹100' },
        ],
      }),
    });
    assert.equal(bulkRes.status, 201);
    assert.equal(bulkRes.data.job.totalCount, 2);
    assert.equal(bulkRes.data.job.succeededCount, 1);
    assert.equal(bulkRes.data.job.failedCount, 1);
    assert.equal(bulkRes.data.job.creditsConsumed, 2);

    const billingRes = await api('/api/index?route=admin/billing', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(billingRes.status, 200);
    assert.equal(billingRes.data.plans.length, 4);

    const updatedPlans = billingRes.data.plans.map((p) =>
      p.id === 'starter' ? { ...p, monthlyPriceInr: 799 } : p
    );
    const planUpdateRes = await api('/api/index?route=admin/plans', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ plans: updatedPlans, activePlanId: 'starter', billingCycle: 'yearly' }),
    });
    assert.equal(planUpdateRes.status, 200);
    assert.equal(planUpdateRes.data.billing.activePlanId, 'starter');
    assert.equal(
      planUpdateRes.data.plans.find((p) => p.id === 'starter').monthlyPriceInr,
      799
    );

    const topupRes = await api('/api/index?route=admin/credits/allocate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ credits: 50 }),
    });
    assert.equal(topupRes.status, 200);
    assert.equal(topupRes.data.billing.remainingCredits, 1048);

    const refRes = await api('/api/index?route=admin/references/discover', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ productName: "Nike Air Force 1 Low '07 Triple White" }),
    });
    assert.equal(refRes.status, 200);
    assert.equal(refRes.data.awaitingCredentials, true);
    assert.ok(Array.isArray(refRes.data.references));

    const orchRes = await api('/api/index?route=admin/orchestrate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        instruction:
          'Find suitable product references, generate three images, create SEO descriptions, and prepare for Shopify.',
        styleTemplate: 'white-background',
        items: [{ name: 'Studio Canvas Sneaker', price: '₹2499', category: 'Footwear' }],
      }),
    });
    assert.equal(orchRes.status, 201);
    assert.equal(orchRes.data.executed, true);
    assert.ok(orchRes.data.steps.some((s) => s.toolGroup === 'Product Research'));
    assert.ok(orchRes.data.steps.some((s) => s.toolGroup === 'E-commerce Integration'));

    const qualRes = await api('/api/index?route=admin/quality-check', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        width: 300,
        height: 300,
      }),
    });
    assert.equal(qualRes.status, 200);
    assert.equal(qualRes.data.passed, false);

    const physRes = await api('/api/index?route=admin/product-authenticity/assess', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ barcode: '8901234567890', serialNumber: 'SN-001' }),
    });
    assert.equal(physRes.status, 200);
    assert.equal(physRes.data.status, 'UNVERIFIED_NO_BRAND_REGISTRY');
    assert.equal(physRes.data.independentlyVerified, false);
  });
});
