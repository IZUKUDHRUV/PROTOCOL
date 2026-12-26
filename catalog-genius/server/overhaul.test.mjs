import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import zlib from 'node:zlib';
import { createRequestHandler } from './app.mjs';
import { createDatabase, hashPassword } from './db.mjs';
import {
  createSqliteGmailStore,
  dispatchShopifyGmailEvent,
  verifyShopifyWebhookHmac,
} from './gmailManager.mjs';
import { analyzeImageForensics } from './imageForensics.mjs';
import { createStudioMediaStorage } from './studioMedia.mjs';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeTestPng(width, height, pixelFn) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter 0
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixelFn(x, y);
      const px = rowStart + 1 + x * 3;
      raw[px] = r & 0xff;
      raw[px + 1] = g & 0xff;
      raw[px + 2] = b & 0xff;
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('Catalog Genius 2.0 Overhaul Workflows (Listings, Forensics Heatmap, Batch, Reviews, Gmail Webhooks)', () => {
  let server;
  let baseUrl;
  let tmpDir;
  let db;
  let adminToken;
  let shopperToken;
  let visionMode = 'inconclusive';

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cg-overhaul-test-'));
    db = createDatabase(':memory:', { seedProducts: true });
    db.prepare(
      'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('overhaul_admin', hashPassword('Pass1234!'), 'Overhaul Admin', 'admin', new Date().toISOString());

    const handler = createRequestHandler(db, {
      studioMediaStorage: createStudioMediaStorage({ localDir: tmpDir }),
      visionAssessor: async ({ fileName }) => {
        if (visionMode === 'ai') {
          return {
            model: 'test-forensics-vision',
            assessment: 'ai_likely',
            confidence: 0.87,
            artefacts: ['Uniform synthetic lighting reflections detected around perimeter.'],
            suspectedPartialEdit: false,
            explanation: 'Visual inspection flagged synthetic surface smoothing consistent with AI rendering.',
          };
        }
        if (visionMode === 'authentic') {
          return {
            model: 'test-forensics-vision',
            assessment: 'authentic_likely',
            confidence: 0.84,
            artefacts: ['Natural ISO sensor grain preserved across edges.'],
            suspectedPartialEdit: false,
            explanation: `Observed natural optical depth and sensor grain in ${fileName}.`,
          };
        }
        return null;
      },
    });

    server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'overhaul_admin', password: 'Pass1234!' }),
    });
    adminToken = (await adminLogin.json()).token;

    const reg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'shopper_overhaul',
        password: 'password123',
        displayName: 'Test Shopper',
      }),
    });
    shopperToken = (await reg.json()).token;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('generates grounded multilingual listings without fabricating missing specs and persists extra fields', async () => {
    const genRes = await fetch(`${baseUrl}/api/admin/listing-generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        productNameInput: 'Chrono Field Watch',
        sellerNotes: 'Black dial quartz timepiece.',
        vendor: 'Atelier Chronos',
        askingPrice: '₹4,999.00',
        targetLanguage: 'hi',
      }),
    });
    assert.equal(genRes.status, 200);
    const { listing } = await genRes.json();
    assert.ok(listing.generatedTitle.includes('Chrono Field Watch'));
    assert.ok(Array.isArray(listing.highlights) && listing.highlights.length >= 2);
    assert.ok(listing.translations?.hi?.title);
    assert.ok(
      listing.listingConfidenceNotes.some((n) => /material|dimension|sku/i.test(n)),
      'Must flag unspecified dimensions/material rather than inventing them'
    );

    const createRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        id: 'prod-canonical-test',
        productNameInput: 'Chrono Field Watch',
        sellerNotes: 'Black dial quartz timepiece.',
        askingPrice: '₹4,999.00',
        vendor: listing.vendor,
        sku: 'CHRONO-01',
        shortDescription: listing.shortDescription,
        highlights: listing.highlights,
        seoTitle: listing.seoTitle,
        seoDescription: listing.seoDescription,
        translations: listing.translations,
        approvalStatus: 'approved',
        generatedTitle: listing.generatedTitle,
        generatedDescription: listing.generatedDescription,
        generatedCategory: listing.generatedCategory,
        generatedTags: listing.generatedTags,
        attributes: listing.attributes,
        isPublished: true,
        images: [],
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).product;
    assert.equal(created.vendor, 'Atelier Chronos');
    assert.equal(created.sku, 'CHRONO-01');
    assert.equal(created.approvalStatus, 'approved');
    assert.ok(created.translations?.hi?.title);
  });

  it('analyzes PNG pixels, localized manipulation variance, tiny thumbnails, and missing C2PA honestly', async () => {
    // 1. Small cropped thumbnail -> Inconclusive with low-res warning
    const tinyPng = makeTestPng(96, 96, (x, y) => [((x * 13) % 255), ((y * 7) % 255), 140]);
    const tinyReport = await analyzeImageForensics({
      buffer: tinyPng,
      mimeType: 'image/png',
      fileName: 'cropped-thumb.png',
    });
    assert.equal(tinyReport.classification, 'Inconclusive');
    assert.ok(tinyReport.insufficientEvidenceWarning);
    assert.equal(tinyReport.visualEvidence.heatmapGrid.length, 4);

    // 2. Spliced / high variance patch image -> flags localized variance divergence
    const splicedPng = makeTestPng(160, 160, (x, y) => {
      if (x >= 80 && y >= 80) {
        // High-frequency salt/pepper texture block inside smooth frame
        return [((x * y * 37) % 255), ((x * 53 + y) % 255), ((y * 41) % 255)];
      }
      return [120, 122, 124];
    });
    const spliceReport = await analyzeImageForensics({
      buffer: splicedPng,
      mimeType: 'image/png',
      fileName: 'neutral-crop-upload.png',
    });
    assert.ok(spliceReport.manipulationSignals.localizedVarianceRatio >= 2.6);
    assert.equal(
      spliceReport.classification,
      'Potentially manipulated or partially AI-edited image'
    );

    // 3. HTTP endpoint test (authenticated admin) with calibrated AI vision
    visionMode = 'ai';
    const syntheticPng = makeTestPng(512, 512, () => [200, 200, 202]);
    const dataUrl = `data:image/png;base64,${syntheticPng.toString('base64')}`;
    const apiRes = await fetch(`${baseUrl}/api/admin/forensics/analyze`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        images: [{ dataUrl, mimeType: 'image/png', fileName: 'studio_output_no_hint.png' }],
      }),
    });
    assert.equal(apiRes.status, 200);
    const { reports } = await apiRes.json();
    assert.equal(reports.length, 1);
    assert.equal(reports[0].classification, 'Likely AI-generated image');
    assert.ok(reports[0].confidencePercent >= 65);
    assert.ok(reports[0].humanExplanation.includes('%'));
    assert.equal(reports[0].stockAssessment.status, 'No verified stock match found');
  });

  it('processes batch CSV listings sequentially, tracks failures, and persists valid rows', async () => {
    const batchRes = await fetch(`${baseUrl}/api/admin/batch-listings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        items: [
          { name: 'Minimalist Ceramic Vase', category: 'Home Decor', price: '1499', sku: 'VASE-01' },
          { name: '', price: '500' }, // Missing title -> should fail cleanly
          { name: 'Heavy Canvas Tote', category: 'Bags', price: '899', sku: 'TOTE-02' },
        ],
      }),
    });
    assert.equal(batchRes.status, 200);
    const batchData = await batchRes.json();
    assert.equal(batchData.processedCount, 2);
    assert.equal(batchData.failedCount, 1);
    assert.equal(batchData.failedRows[0].index, 2);
  });

  it('computes real customer review sentiment summaries without fabrication', async () => {
    await fetch(`${baseUrl}/api/products/prod-canonical-test/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${shopperToken}`,
      },
      body: JSON.stringify({ rating: 5, comment: 'Build quality and finish match the photos accurately.' }),
    });
    await fetch(`${baseUrl}/api/products/prod-canonical-test/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${shopperToken}`,
      },
      body: JSON.stringify({ rating: 2, comment: 'Outer packaging box arrived slightly dented.' }),
    });

    const sumRes = await fetch(`${baseUrl}/api/products/prod-canonical-test/review-summary`, {
      headers: { Authorization: `Bearer ${shopperToken}` },
    });
    assert.equal(sumRes.status, 200);
    const { summary } = await sumRes.json();
    assert.equal(summary.reviewsAnalyzed, 2);
    assert.equal(summary.overallSentiment, 'Mixed');
    assert.ok(summary.positiveThemes.length >= 1);
    assert.ok(summary.concernThemes.length >= 1);
  });

  it('verifies Shopify webhook HMAC signatures and deduplicates Gmail order alerts', async () => {
    const gmailStore = createSqliteGmailStore(db);
    await gmailStore.setPreferences({
      enabled: true,
      recipientEmail: 'merchant@example.com',
      events: {
        new_order: true,
        order_paid: true,
        order_fulfilled: true,
        order_cancelled: true,
        refund_issued: true,
      },
    });

    const sentSubjects = [];
    const first = await dispatchShopifyGmailEvent({
      gmailStore,
      eventType: 'order_paid',
      eventKey: 'wh-evt-1001',
      payload: { name: '#1001', total_price: '4999.00', currency: 'INR' },
      customTransport: async ({ subject }) => {
        sentSubjects.push(subject);
      },
    });
    assert.equal(first.deduplicated, false);
    assert.equal(first.log.sent, true);

    const dup = await dispatchShopifyGmailEvent({
      gmailStore,
      eventType: 'order_paid',
      eventKey: 'wh-evt-1001',
      payload: { name: '#1001', total_price: '4999.00', currency: 'INR' },
      customTransport: async ({ subject }) => {
        sentSubjects.push(subject);
      },
    });
    assert.equal(dup.deduplicated, true);
    assert.equal(sentSubjects.length, 1, 'Duplicate Shopify webhook ID must not send a second email');

    const secret = 'test_webhook_secret';
    const body = JSON.stringify({ id: 99, name: '#1099' });
    const goodSig = crypto.createHmac('sha256', secret).update(body).digest('base64');
    assert.equal(verifyShopifyWebhookHmac(body, goodSig, secret).verified, true);
    assert.equal(verifyShopifyWebhookHmac(body, 'invalid', secret).verified, false);
  });
});
