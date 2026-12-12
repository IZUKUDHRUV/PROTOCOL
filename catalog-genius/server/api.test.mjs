import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createRequestHandler } from './app.mjs';
import { createDatabase, hashPassword } from './db.mjs';
import { analyzeImageForProcessing } from './imageProcessor.mjs';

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

describe('Catalog Genius Auth, RBAC & SQLite Database API', () => {
  before(async () => {
    const db = createDatabase(':memory:', { seedProducts: false });
    db.prepare(
      'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('owner_admin', hashPassword('strongpassword'), 'Store Owner', 'admin', new Date().toISOString());

    server = http.createServer(createRequestHandler(db));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('does not expose public admin setup over HTTP', async () => {
    const setupRes = await api('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify({ username: 'attacker', password: 'password123' }),
    });
    assert.equal(setupRes.status, 401);
  });

  it('allows local DB admin to log in and create published and draft products', async () => {
    const loginRes = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'owner_admin', password: 'strongpassword' }),
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.user.role, 'admin');
    adminToken = loginRes.data.token;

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

    const listRes = await api('/api/products', {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.data.products.length, 1);
    assert.equal(listRes.data.products[0].id, publishedProductId);

    const editRes = await api(`/api/products/${publishedProductId}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ generatedTitle: 'Tampered' }),
    });
    assert.equal(editRes.status, 403);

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

  it('restricts image generation agent endpoint to admins and validates prompt', async () => {
    const regBuyer2 = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'shopper_check',
        password: 'password123',
        displayName: 'Shopper Check',
      }),
    });
    assert.equal(regBuyer2.status, 201);

    const forbiddenImg = await api('/api/admin/image-agent', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regBuyer2.data.token}` },
      body: JSON.stringify({ prompt: 'Studio shot' }),
    });
    assert.equal(forbiddenImg.status, 403);

    const emptyPrompt = await api('/api/admin/image-agent', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ prompt: '   ' }),
    });
    assert.equal(emptyPrompt.status, 400);
  });

  it('classifies AI vs original images for admins and blocks shoppers', async () => {
    const regShopper = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'shopper_classify',
        password: 'password123',
        displayName: 'Shopper Classify',
      }),
    });
    assert.equal(regShopper.status, 201);

    const forbidden = await api('/api/admin/classify-image', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regShopper.data.token}` },
      body: JSON.stringify({
        dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        fileName: 'midjourney-lamp.png',
      }),
    });
    assert.equal(forbidden.status, 403);

    const aiRes = await api('/api/admin/classify-image', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        fileName: 'midjourney-lamp.png',
      }),
    });
    assert.equal(aiRes.status, 200);
    assert.equal(aiRes.data.originType, 'ai-generated');

    const origRes = await api('/api/admin/classify-image', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        fileName: 'desk-photo.jpg',
      }),
    });
    assert.equal(origRes.status, 200);
    assert.equal(origRes.data.originType, 'original');
  });

  it('restricts Shopify export endpoint to admins and validates credentials', async () => {
    const regShopper = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'shopper_export',
        password: 'password123',
        displayName: 'Shopper Export',
      }),
    });
    assert.equal(regShopper.status, 201);

    const forbidden = await api('/api/admin/export-shopify', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regShopper.data.token}` },
      body: JSON.stringify({
        storeDomain: 'demo-shop.myshopify.com',
        accessToken: 'shpat_demo',
        productIds: [publishedProductId],
      }),
    });
    assert.equal(forbidden.status, 403);

    const badDomain = await api('/api/admin/export-shopify', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        storeDomain: 'not-shopify.example.com',
        accessToken: 'shpat_demo',
        productIds: [publishedProductId],
      }),
    });
    assert.equal(badDomain.status, 400);

    const missingToken = await api('/api/admin/export-shopify', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        storeDomain: 'demo-shop.myshopify.com',
        accessToken: '',
        productIds: [publishedProductId],
      }),
    });
    assert.equal(missingToken.status, 400);
  });

  it('restricts Gemini Image Processing endpoint to admins and returns structured analysis', async () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

    const unauth = await api('/api/admin/image-process', {
      method: 'POST',
      body: JSON.stringify({ dataUrl: validPng }),
    });
    assert.equal(unauth.status, 401);

    const regShopper = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username: 'shopper_proc',
        password: 'password123',
        displayName: 'Shopper Proc',
      }),
    });
    assert.equal(regShopper.status, 201);

    const shopper = await api('/api/admin/image-process', {
      method: 'POST',
      headers: { Authorization: `Bearer ${regShopper.data.token}` },
      body: JSON.stringify({ dataUrl: validPng }),
    });
    assert.equal(shopper.status, 403);

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const noKey = await api('/api/admin/image-process', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ dataUrl: validPng }),
      });
      assert.equal(noKey.status, 503);
      assert.match(noKey.data.error, /GEMINI_API_KEY/i);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }

    const analysis = await analyzeImageForProcessing({
      dataUrl: validPng,
      fileName: 'wallet.png',
      goal: 'Prepare 1:1 white packshot',
      clientFactory: () => ({
        models: {
          async generateContent() {
            return {
              text: JSON.stringify({
                qualityScore: 88,
                readinessStatus: 'ready',
                lightingAssessment: 'Even studio daylight.',
                backgroundAssessment: 'Clean neutral backdrop.',
                detectedAttributes: {
                  category: 'Wallets',
                  primaryColor: 'Black',
                  material: 'Leather',
                  conditionNote: 'Clean surface grain.',
                },
                recommendedAdjustments: {
                  brightness: 105,
                  contrast: 108,
                  saturation: 102,
                  padToSquareWhite: true,
                  targetWidth: 1024,
                },
                suggestedAltText: 'Black leather bifold wallet studio shot',
                processingSteps: ['Apply slight contrast boost (+8%)'],
                warnings: [],
              }),
            };
          },
        },
      }),
    });

    assert.equal(analysis.qualityScore, 88);
    assert.equal(analysis.readinessStatus, 'ready');
    assert.equal(analysis.recommendedAdjustments.padToSquareWhite, true);
    assert.equal(analysis.recommendedAdjustments.targetWidth, 1024);
  });

  it('runs real image forensics, bulk delete/duplicate, multilingual listing gen, 52-row batch CSV, integrations, activity & settings', async () => {
    const validPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';

    // 1. Forensics RBAC + real analysis (missing metadata must yield Inconclusive / Unknown, never false AI-generated)
    const unauthForensics = await api('/api/admin/forensics/analyze', {
      method: 'POST',
      body: JSON.stringify({ dataUrl: validPng, fileName: 'studio-sample.png' }),
    });
    assert.equal(unauthForensics.status, 401);

    const forensicsRes = await api('/api/admin/forensics/analyze', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        dataUrl: validPng,
        mimeType: 'image/png',
        fileName: 'clean-packshot.png',
        productId: publishedProductId,
      }),
    });
    assert.equal(forensicsRes.status, 200);
    assert.equal(forensicsRes.data.report.exif.structure.format, 'PNG');
    assert.equal(forensicsRes.data.report.exif.structure.width, 1);
    assert.equal(typeof forensicsRes.data.report.perceptualHash, 'string');
    assert.equal(forensicsRes.data.report.perceptualHash.length, 16);
    assert.equal(forensicsRes.data.report.overallStatus, 'Inconclusive');
    assert.equal(forensicsRes.data.report.stockAssessment.externalLookupConfigured, false);

    const listForensics = await api('/api/admin/forensics/reports', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listForensics.status, 200);
    assert.ok(listForensics.data.reports.length >= 1);

    // 2. Multilingual structured listing generation (fallback deterministic structured generation when GEMINI_API_KEY absent or offline)
    const genRes = await api('/api/admin/generate-listing', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        productName: 'Artisan Terracotta Vase',
        category: 'Home Decor',
        brand: 'KoraLiving',
        color: 'Terracotta',
        marketplace: 'shopify',
        language: 'hi',
      }),
    });
    assert.equal(genRes.status, 200);
    assert.equal(genRes.data.listing.language, 'hi');
    assert.ok(genRes.data.listing.seoTitle.length > 0);
    assert.ok(Array.isArray(genRes.data.listing.inferredFields));
    assert.ok(genRes.data.listing.inferredFields.includes('material'));

    // 3. Batch job with 52 CSV rows
    const csvLines = ['title,sku,category,brand,priceInr,stock,description'];
    for (let i = 1; i <= 52; i += 1) {
      csvLines.push(`"Batch Item ${i}","BATCH-${i}","Electronics","CatalogCo",${499 + i},5,"Compact electronic unit #${i}"`);
    }
    const batchRes = await api('/api/admin/batches', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        csvText: csvLines.join('\n'),
        fileName: 'test-52-items.csv',
        marketplace: 'shopify',
        language: 'en',
      }),
    });
    assert.equal(batchRes.status, 201);
    assert.equal(batchRes.data.batch.totalCount, 52);
    assert.equal(batchRes.data.batch.successCount, 52);
    assert.equal(batchRes.data.batch.status, 'completed');

    // 4. Duplicate & bulk delete products
    const dupRes = await api(`/api/admin/products/${publishedProductId}/duplicate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dupRes.status, 201);
    const clonedId = dupRes.data.product.id;
    const dupTitle = dupRes.data.product.generatedTitle || dupRes.data.product.productNameInput;
    assert.ok(dupTitle.includes('(Copy)'));

    const bulkDelRes = await api('/api/admin/products/bulk-delete', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ ids: [clonedId] }),
    });
    assert.equal(bulkDelRes.status, 200);
    assert.equal(bulkDelRes.data.deletedCount, 1);

    // 5. Integration validation (reject bad domain, never fake connected state)
    const badShopify = await api('/api/admin/integrations/shopify/connect', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ storeDomain: 'bad-domain.example.com', accessToken: 'shpat_123' }),
    });
    assert.equal(badShopify.status, 400);

    // 6. Settings & Activity History persistence
    const saveSettingsRes = await api('/api/admin/settings', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        merchantName: 'Jaipur Craft Co',
        defaultMarketplace: 'shopify',
        defaultImageRatio: '1:1',
        defaultExportFormat: 'shopify-csv',
        defaultLanguage: 'en',
      }),
    });
    assert.equal(saveSettingsRes.status, 200);
    assert.equal(saveSettingsRes.data.settings.merchantName, 'Jaipur Craft Co');

    const activityRes = await api('/api/admin/activity', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(activityRes.status, 200);
    assert.ok(activityRes.data.activities.length >= 3);
  });
});
