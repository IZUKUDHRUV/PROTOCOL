import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createRequestHandler } from './app.mjs';
import { createDatabase, hashPassword } from './db.mjs';
import {
  buildBudgetedQwenPrompt,
  createStudioGeminiService,
  getGeminiImageSize,
  getImageModelCapabilities,
} from './studioGemini.mjs';
import { createStudioMediaStorage } from './studioMedia.mjs';
import { resetStudioRateLimitsForTest } from './studioSecurity.mjs';

const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082',
  'hex'
);
const VALID_JPEG_BYTES = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

function toDataUrl(buf, mimeType) {
  return `data:${mimeType};base64,${buf.toString('base64')}`;
}

const OWN_PHOTO = { basis: 'OWN_PHOTO', confirmed: true };

describe('AI Product Studio End-to-End Backend Workflows', () => {
  let server;
  let unconfiguredServer;
  let baseUrl;
  let unconfiguredUrl;
  let tmpDir;
  let adminToken;
  let shopperToken;
  let unconfiguredAdminToken;
  let generatedCalls = [];
  let simulatedMode = 'ok';
  let db;

  before(async () => {
    resetStudioRateLimitsForTest();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cg-studio-test-'));

    db = createDatabase(':memory:', { seedProducts: false });
    const adminRes = db
      .prepare(
        'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run('studio_admin', hashPassword('password123'), 'Studio Admin', 'admin', new Date().toISOString());
    assert.ok(adminRes.lastInsertRowid);

    const mediaStorage = createStudioMediaStorage({ localRoot: tmpDir });
    const mockGeminiService = createStudioGeminiService({
      clientFactory: () => ({
        models: {
          async generateContent(req) {
            generatedCalls.push(req);
            if (simulatedMode === 'rate_limit') {
              throw Object.assign(new Error('RESOURCE_EXHAUSTED rate limit exceeded'), { status: 429 });
            }
            if (simulatedMode === 'network_fail') {
              throw new Error('fetch failed ETIMEDOUT');
            }
            if (simulatedMode === 'invalid_mime') {
              return {
                candidates: [
                  {
                    content: {
                      parts: [
                        {
                          inlineData: {
                            mimeType: 'text/plain',
                            data: Buffer.from('not-an-image-at-all').toString('base64'),
                          },
                        },
                      ],
                    },
                  },
                ],
              };
            }

            // Fidelity review JSON call
            if (req.config?.responseMimeType === 'application/json') {
              return {
                text: JSON.stringify({
                  shapeConsistency: 94,
                  colorConsistency: 91,
                  brandingConsistency: 72,
                  textConsistency: 88,
                  materialConsistency: 93,
                  detectedDifferences: ['Subtle embossed logo shift near lower right corner'],
                  requiresManualReview: true,
                  explanation: 'Overall geometry matches reference well; logo placement warrants human inspection.',
                }),
              };
            }

            // Image generation call
            return {
              candidates: [
                {
                  content: {
                    parts: [
                      { text: 'Generated high-craft product visual preserving reference materials.' },
                      {
                        inlineData: {
                          mimeType: 'image/png',
                          data: VALID_PNG_BYTES.toString('base64'),
                        },
                      },
                    ],
                  },
                },
              ],
            };
          },
        },
      }),
    });

    server = http.createServer(
      createRequestHandler(db, {
        studioMediaStorage: mediaStorage,
        studioGeminiService: mockGeminiService,
      })
    );
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    // Real service instance without GEMINI_API_KEY to verify missing-key error behavior
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const unconfDb = createDatabase(':memory:', { seedProducts: false });
    unconfDb
      .prepare(
        'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run('unconf_admin', hashPassword('password123'), 'Admin', 'admin', new Date().toISOString());
    unconfiguredServer = http.createServer(createRequestHandler(unconfDb));
    await new Promise((resolve) => unconfiguredServer.listen(0, '127.0.0.1', resolve));
    unconfiguredUrl = `http://127.0.0.1:${unconfiguredServer.address().port}`;
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;

    // Sign in users
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'studio_admin', password: 'password123' }),
    });
    adminToken = (await loginRes.json()).token;

    const regShopper = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'studio_shopper',
        password: 'password123',
        displayName: 'Shopper',
      }),
    });
    shopperToken = (await regShopper.json()).token;

    const unconfLogin = await fetch(`${unconfiguredUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'unconf_admin', password: 'password123' }),
    });
    unconfiguredAdminToken = (await unconfLogin.json()).token;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => unconfiguredServer.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  async function reqJson(urlBase, route, token, options = {}) {
    const res = await fetch(`${urlBase}${route}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  it('blocks unauthorized users and returns clear error when GEMINI_API_KEY is missing', async () => {
    const unauth = await reqJson(baseUrl, '/api/studio/config', null);
    assert.equal(unauth.status, 401);

    const forbidden = await reqJson(baseUrl, '/api/studio/config', shopperToken);
    assert.equal(forbidden.status, 403);

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const cfg = await reqJson(unconfiguredUrl, '/api/studio/config', unconfiguredAdminToken);
      assert.equal(cfg.status, 200);
      assert.equal(cfg.data.configured, false);

      const sess = await reqJson(unconfiguredUrl, '/api/studio/sessions', unconfiguredAdminToken, {
        method: 'POST',
        body: JSON.stringify({ productInfo: { name: 'Black Wallet' } }),
      });
      assert.equal(sess.status, 201);

      const gen = await reqJson(
        unconfiguredUrl,
        `/api/studio/sessions/${sess.data.session.id}/generate`,
        unconfiguredAdminToken,
        {
          method: 'POST',
          body: JSON.stringify({ prompt: 'Studio shot', viewTypes: ['white-background'] }),
        }
      );
      assert.equal(gen.status, 503);
      assert.match(gen.data.error, /GEMINI_API_KEY/i);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('validates file MIME magic signatures and size limits cleanly', async () => {
    const sess = await reqJson(baseUrl, '/api/studio/sessions', adminToken, {
      method: 'POST',
      body: JSON.stringify({ productInfo: { name: 'Leather Wallet' } }),
    });
    assert.equal(sess.status, 201);
    const sid = sess.data.session.id;

    // Spoofed text bytes claiming PNG
    const spoofed = await reqJson(baseUrl, `/api/studio/sessions/${sid}/references`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        rights: OWN_PHOTO,
        fileName: 'evil.png',
        mimeType: 'image/png',
        dataUrl: toDataUrl(Buffer.from('not really a png file bytes'), 'image/png'),
      }),
    });
    assert.equal(spoofed.status, 400);

    // Unsupported GIF MIME
    const badMime = await reqJson(baseUrl, `/api/studio/sessions/${sid}/references`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        rights: OWN_PHOTO,
        fileName: 'anim.gif',
        mimeType: 'image/gif',
        dataUrl: toDataUrl(Buffer.from('GIF89a0000000000'), 'image/gif'),
      }),
    });
    assert.equal(badMime.status, 400);

    // Oversized file > 7MB
    const bigBuf = Buffer.concat([VALID_PNG_BYTES, Buffer.alloc(7 * 1024 * 1024 + 64)]);
    const tooBig = await reqJson(baseUrl, `/api/studio/sessions/${sid}/references`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        rights: OWN_PHOTO,
        fileName: 'huge.png',
        mimeType: 'image/png',
        dataUrl: toDataUrl(bigBuf, 'image/png'),
      }),
    });
    assert.equal(tooBig.status, 413);
  });

  it('supports text-to-image, multiple reference uploads, multi-view generation, fidelity review, conversational editing, media security & gallery save', async () => {
    // 1. Create catalog product (unpublished first)
    const prodRes = await reqJson(baseUrl, '/api/products', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        id: 'wallet-01',
        productNameInput: 'Bifold Leather Wallet',
        askingPrice: '₹85.00',
        generatedTitle: 'Obsidian Bifold Leather Wallet',
        isPublished: false,
        draftStatus: 'draft',
      }),
    });
    assert.equal(prodRes.status, 201);

    // 2. Create studio session
    const sess = await reqJson(baseUrl, '/api/studio/sessions', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'wallet-01',
        productInfo: {
          name: 'Obsidian Bifold Leather Wallet',
          brand: 'Bell Atelier',
          colour: 'Matte Black',
          material: 'Full-grain leather',
        },
      }),
    });
    assert.equal(sess.status, 201);
    const sid = sess.data.session.id;

    // 3. Text-to-image (no references yet -> fidelityReview should be null)
    generatedCalls = [];
    const txtGen = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        prompt: 'Clean white-background studio packshot of a black leather bifold wallet',
        viewTypes: ['white-background'],
        outputCount: 1,
      }),
    });
    assert.equal(txtGen.status, 200);
    assert.equal(txtGen.data.generatedImages.length, 1);
    assert.equal(txtGen.data.generatedImages[0].fidelityReview, null);
    assert.equal(txtGen.data.generatedImages[0].approvalStatus, 'pending');

    // 4. Upload multiple reference images (PNG + JPEG)
    const uploadRes = await reqJson(baseUrl, `/api/studio/sessions/${sid}/references`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        rights: OWN_PHOTO,
        files: [
          {
            fileName: 'wallet-front.png',
            mimeType: 'image/png',
            dataUrl: toDataUrl(VALID_PNG_BYTES, 'image/png'),
          },
          {
            fileName: 'wallet-inside.jpg',
            mimeType: 'image/jpeg',
            dataUrl: toDataUrl(VALID_JPEG_BYTES, 'image/jpeg'),
          },
        ],
      }),
    });
    assert.equal(uploadRes.status, 201);
    assert.equal(uploadRes.data.references.length, 2);
    assert.equal(uploadRes.data.references[0].isPrimary, true);

    // Switch primary to second image
    const primRes = await reqJson(
      baseUrl,
      `/api/studio/sessions/${sid}/references/${uploadRes.data.references[1].id}/primary`,
      adminToken,
      { method: 'PATCH' }
    );
    assert.equal(primRes.status, 200);
    assert.equal(primRes.data.references[1].isPrimary, true);

    // 5. Generate multiple consistent views with reference images attached -> triggers Gemini fidelity review
    generatedCalls = [];
    const multiGen = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        prompt: 'Preserve the exact black leather texture, stitching, and card slot shape.',
        viewTypes: ['white-background', 'lifestyle', 'three-quarter'],
        outputCount: 3,
        aspectRatio: '1:1',
      }),
    });
    assert.equal(multiGen.status, 200);
    assert.equal(multiGen.data.generatedImages.length, 3);
    // 3 generation calls + 3 fidelity review calls = 6 total Gemini calls
    assert.equal(generatedCalls.length, 6);

    const firstGenCall = generatedCalls[0];
    const inlineParts = firstGenCall.contents[0].parts.filter((p) => p.inlineData);
    assert.equal(inlineParts.length, 2, 'Both actual reference image buffers must be sent');

    const img0 = multiGen.data.generatedImages[0];
    assert.equal(img0.viewType, 'white-background');
    assert.ok(img0.fidelityReview);
    assert.equal(img0.fidelityReview.shapeConsistency, 94);
    assert.equal(img0.fidelityReview.requiresManualReview, true);

    // 6. Conversational edit referencing generated image + preserving original references
    generatedCalls = [];
    const editRes = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        prompt: 'Make the background light grey and keep the wallet completely unchanged.',
        viewTypes: ['custom'],
        outputCount: 1,
        targetImageId: img0.id,
      }),
    });
    assert.equal(editRes.status, 200);
    const editImg = editRes.data.generatedImages[0];
    assert.equal(editImg.parentImageId, img0.id);
    const editInlineParts = generatedCalls[0].contents[0].parts.filter((p) => p.inlineData);
    assert.equal(
      editInlineParts.length,
      3,
      'Conversational edit must include 2 original references + 1 target generated image'
    );

    // 7. Reject image blocks saving to gallery; Approve allows saving to gallery
    const rejectRes = await reqJson(
      baseUrl,
      `/api/studio/images/${img0.id}/approval`,
      adminToken,
      { method: 'PATCH', body: JSON.stringify({ approvalStatus: 'rejected' }) }
    );
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.data.image.approvalStatus, 'rejected');

    const blockedSave = await reqJson(
      baseUrl,
      `/api/studio/images/${img0.id}/save-to-product`,
      adminToken,
      { method: 'POST', body: JSON.stringify({ productId: 'wallet-01' }) }
    );
    assert.equal(blockedSave.status, 400);

    const approveRes = await reqJson(
      baseUrl,
      `/api/studio/images/${editImg.id}/approval`,
      adminToken,
      { method: 'PATCH', body: JSON.stringify({ approvalStatus: 'approved' }) }
    );
    assert.equal(approveRes.status, 200);

    const saveRes = await reqJson(
      baseUrl,
      `/api/studio/images/${editImg.id}/save-to-product`,
      adminToken,
      { method: 'POST', body: JSON.stringify({ productId: 'wallet-01' }) }
    );
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.data.image.savedToProduct, true);
    assert.equal(saveRes.data.product.images.length, 1);

    // 8. Media authorization: shopper cannot fetch private reference photo or draft product image
    const refMediaDenied = await fetch(
      `${baseUrl}${uploadRes.data.references[0].publicUrl}`,
      { headers: { Authorization: `Bearer ${shopperToken}` } }
    );
    assert.equal(refMediaDenied.status, 403);

    const draftGenMediaDenied = await fetch(`${baseUrl}${editImg.publicUrl}`, {
      headers: { Authorization: `Bearer ${shopperToken}` },
    });
    assert.equal(draftGenMediaDenied.status, 403);

    // Once product is published, shopper CAN view the published product's saved studio image
    await reqJson(baseUrl, '/api/products/wallet-01', adminToken, {
      method: 'PUT',
      body: JSON.stringify({ isPublished: true, draftStatus: 'published' }),
    });
    const pubGenMediaOk = await fetch(`${baseUrl}${editImg.publicUrl}`, {
      headers: { Authorization: `Bearer ${shopperToken}` },
    });
    assert.equal(pubGenMediaOk.status, 200);
    assert.equal(pubGenMediaOk.headers.get('content-type'), 'image/png');

    // Public CSV importers (Shopify) can also fetch published studio media without cookies
    const publicCsvMediaOk = await fetch(`${baseUrl}${editImg.publicUrl}`);
    assert.equal(publicCsvMediaOk.status, 200);
    assert.equal(publicCsvMediaOk.headers.get('content-type'), 'image/png');

    // Original reference remains strictly private to admins even after publish
    const refStillDenied = await fetch(
      `${baseUrl}${uploadRes.data.references[0].publicUrl}`,
      { headers: { Authorization: `Bearer ${shopperToken}` } }
    );
    assert.equal(refStillDenied.status, 403);

    // 9. Verify session persistence rehydration (messages, references, generated images)
    const rehydrated = await reqJson(
      baseUrl,
      `/api/studio/sessions/${sid}`,
      adminToken
    );
    assert.equal(rehydrated.status, 200);
    assert.equal(rehydrated.data.references.length, 2);
    assert.equal(rehydrated.data.images.length, 5);
    assert.equal(rehydrated.data.messages.length, 6);
  });

  it('handles Gemini API rate limits, network failures, and invalid MIME output cleanly', async () => {
    const sess = await reqJson(baseUrl, '/api/studio/sessions', adminToken, {
      method: 'POST',
      body: JSON.stringify({ productInfo: { name: 'Error Handling Item' } }),
    });
    const sid = sess.data.session.id;

    try {
      simulatedMode = 'rate_limit';
      const rl = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
        method: 'POST',
        body: JSON.stringify({ prompt: 'Test rate limit' }),
      });
      assert.equal(rl.status, 429);
      assert.match(rl.data.error, /rate limit|quota/i);

      simulatedMode = 'network_fail';
      const net = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
        method: 'POST',
        body: JSON.stringify({ prompt: 'Test network failure' }),
      });
      assert.equal(net.status, 503);
      assert.match(net.data.error, /network/i);

      simulatedMode = 'invalid_mime';
      const inv = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
        method: 'POST',
        body: JSON.stringify({ prompt: 'Test invalid image output' }),
      });
      assert.equal(inv.status, 502);
    } finally {
      simulatedMode = 'ok';
    }
  });

  it('supports Alibaba Cloud Qwen-Image-3.0 text-to-image and reference-image modification via DashScope', async () => {
    const prevKey = process.env.DASHSCOPE_API_KEY;
    const prevProvider = process.env.IMAGE_PROVIDER;
    const qwenPayloads = [];
    process.env.DASHSCOPE_API_KEY = 'sk-test-singapore-qwen';
    process.env.IMAGE_PROVIDER = 'qwen';

    try {
      const qwenService = createStudioGeminiService({
        fetchImpl: async (url, init) => {
          if (String(url).includes('multimodal-generation')) {
            qwenPayloads.push(JSON.parse(init.body));
            return {
              ok: true,
              status: 200,
              async json() {
                return {
                  output: {
                    choices: [
                      {
                        message: {
                          content: [{ image: 'https://dashscope-result.test/out.png' }],
                        },
                      },
                    ],
                  },
                };
              },
            };
          }
          return {
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'image/png']]),
            async arrayBuffer() {
              return VALID_PNG_BYTES;
            },
          };
        },
      });

      assert.equal(qwenService.getConfigSummary().provider, 'qwen');
      assert.equal(qwenService.getConfigSummary().imageModel, 'qwen-image-3.0');
      assert.equal(qwenService.getConfigSummary().configured, true);

      // Text-to-image generation
      const t2i = await qwenService.generateStudioImage({
        prompt: 'Studio leather cardholder on pure white background',
        viewType: 'white-background',
        aspectRatio: '1:1',
      });
      assert.equal(t2i.model, 'qwen-image-3.0');
      assert.equal(t2i.images.length, 1);
      assert.equal(qwenPayloads[0].model, 'qwen-image-3.0');
      assert.equal(qwenPayloads[0].parameters.n, 1);

      // Reference-image edit/modification
      const edit = await qwenService.generateStudioImage({
        prompt: 'Place this exact cardholder on a warm walnut desk in morning light',
        viewType: 'lifestyle',
        referenceBuffers: [{ buffer: VALID_JPEG_BYTES, mimeType: 'image/jpeg', isPrimary: true }],
        previousGenerated: { buffer: VALID_PNG_BYTES, mimeType: 'image/png' },
      });
      assert.equal(edit.images.length, 1);
      const editImages = qwenPayloads[1].input.messages[0].content.filter((c) => c.image);
      assert.equal(editImages.length, 2);
    } finally {
      if (prevKey === undefined) delete process.env.DASHSCOPE_API_KEY;
      else process.env.DASHSCOPE_API_KEY = prevKey;
      if (prevProvider === undefined) delete process.env.IMAGE_PROVIDER;
      else process.env.IMAGE_PROVIDER = prevProvider;
    }
  });

  it('deletes individual studio images and full sessions cleanly across media storage and saved product galleries', async () => {
    const prodRes = await reqJson(baseUrl, '/api/products', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        id: 'cleanup-prod-01',
        productNameInput: 'Studio Cleanup Product',
        askingPrice: '₹49.00',
        generatedTitle: 'Studio Cleanup Product',
        isPublished: true,
        draftStatus: 'published',
      }),
    });
    assert.equal(prodRes.status, 201);

    const sessRes = await reqJson(baseUrl, '/api/studio/sessions', adminToken, {
      method: 'POST',
      body: JSON.stringify({ productId: 'cleanup-prod-01', productInfo: { name: 'Cleanup' } }),
    });
    assert.equal(sessRes.status, 201);
    const sid = sessRes.data.session.id;

    const genRes = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        prompt: 'White background packshot',
        viewTypes: ['white-background', 'lifestyle'],
        outputCount: 2,
      }),
    });
    assert.equal(genRes.status, 200);
    assert.equal(genRes.data.generatedImages.length, 2);

    const [imgA, imgB] = genRes.data.generatedImages;
    const saveA = await reqJson(baseUrl, `/api/studio/images/${imgA.id}/save-to-product`, adminToken, {
      method: 'POST',
      body: JSON.stringify({ productId: 'cleanup-prod-01' }),
    });
    assert.equal(saveA.status, 200);
    assert.equal(saveA.data.product.images.length, 1);

    // Deleting imgA removes it from studio, product gallery, and media storage
    const delImg = await reqJson(baseUrl, `/api/studio/images/${imgA.id}`, adminToken, {
      method: 'DELETE',
    });
    assert.equal(delImg.status, 200);
    assert.equal(delImg.data.images.length, 1);
    assert.equal(delImg.data.updatedProducts.length, 1);
    assert.equal(delImg.data.updatedProducts[0].images.length, 0);

    const mediaGone = await fetch(`${baseUrl}${imgA.publicUrl}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(mediaGone.status, 404);

    // Saving imgB then deleting the whole session removes imgB from both session & product gallery
    await reqJson(baseUrl, `/api/studio/images/${imgB.id}/save-to-product`, adminToken, {
      method: 'POST',
      body: JSON.stringify({ productId: 'cleanup-prod-01' }),
    });
    const delSess = await reqJson(baseUrl, `/api/studio/sessions/${sid}`, adminToken, {
      method: 'DELETE',
    });
    assert.equal(delSess.status, 200);
    assert.equal(delSess.data.deletedImagesCount, 1);

    const prodAfter = await reqJson(baseUrl, '/api/products', adminToken);
    const reloaded = prodAfter.data.products.find((p) => p.id === 'cleanup-prod-01');
    assert.equal(reloaded.images.length, 0);
  });

  it('returns manual review fallback when GEMINI_API_KEY is missing during fidelity review', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const svc = createStudioGeminiService();
      const review = await svc.reviewProductFidelity({
        referenceBuffers: [{ buffer: VALID_PNG_BYTES, mimeType: 'image/png', isPrimary: true }],
        generatedBuffer: VALID_PNG_BYTES,
        generatedMimeType: 'image/png',
        productInfo: { name: 'Leather Wallet' },
      });
      assert.equal(review.requiresManualReview, true);
      assert.equal(review.shapeConsistency, 0);
      assert.match(review.explanation, /Manual visual inspection/i);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  it('preserves full admin instruction in Qwen prompt budget, labels image roles, and toggles prompt_extend', async () => {
    const longDesc = 'D'.repeat(2500);
    const longHist = 'H'.repeat(1500);
    const adminInst = 'KEEP_THIS_FULL_ADMIN_INSTRUCTION_INTACT_12345';
    const budgeted = buildBudgetedQwenPrompt(
      {
        adminInstruction: `Instruction: ${adminInst}`,
        identityRules: 'FIDELITY RULES: Preserve exact silhouette.',
        viewDirective: 'REQUESTED VIEW: Side view.',
        keySpecs: 'Product: Wallet | Brand: Noir',
        longDescription: `Description: ${longDesc}`,
        history: `Session context: ${longHist}`,
      },
      3800
    );
    assert.ok(budgeted.length <= 3800);
    assert.ok(budgeted.includes(adminInst));

    const prevEnv = {
      IMAGE_PROVIDER: process.env.IMAGE_PROVIDER,
      DASHSCOPE_API_KEY: process.env.DASHSCOPE_API_KEY,
      QWEN_IMAGE_MODEL: process.env.QWEN_IMAGE_MODEL,
    };
    process.env.IMAGE_PROVIDER = 'qwen';
    process.env.DASHSCOPE_API_KEY = 'sk-mock-qwen';
    process.env.QWEN_IMAGE_MODEL = 'qwen-image-3.0';

    const capturedBodies = [];
    const qwenSvc = createStudioGeminiService({
      fetchImpl: async (_url, init) => {
        if (init?.method === 'POST') {
          capturedBodies.push(JSON.parse(init.body));
        }
        return new Response(
          JSON.stringify({
            output: {
              choices: [
                { message: { content: [{ image: toDataUrl(VALID_PNG_BYTES, 'image/png') }] } },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    try {
      // No reference -> prompt_extend: true
      await qwenSvc.generateStudioImage({ prompt: 'Studio shot', referenceBuffers: [] });
      assert.equal(capturedBodies[0].parameters.prompt_extend, true);

      // With reference + previous output -> prompt_extend: false & explicit image roles
      await qwenSvc.generateStudioImage({
        prompt: 'Fix logo position',
        referenceBuffers: [{ buffer: VALID_PNG_BYTES, mimeType: 'image/png', isPrimary: true }],
        previousGenerated: { buffer: VALID_PNG_BYTES, mimeType: 'image/png' },
      });
      assert.equal(capturedBodies[1].parameters.prompt_extend, false);
      const textPart = capturedBodies[1].input.messages[0].content.find((c) => typeof c.text === 'string').text;
      assert.match(textPart, /Image 1 is the PRIMARY original product\./);
      assert.match(textPart, /Image 2 is the previous output to edit\./);
      assert.match(textPart, /FIDELITY RULES:/);
    } finally {
      Object.entries(prevEnv).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });

  it('sends correct imageSize and reference limits per Gemini model and supports Fix Differences edits', async () => {
    assert.equal(getImageModelCapabilities('gemini-3.1-flash-image').maxReferenceImages, 10);
    assert.equal(getImageModelCapabilities('gemini-3-pro-image').maxReferenceImages, 6);
    assert.equal(getGeminiImageSize('gemini-3.1-flash-image'), '2K');
    assert.equal(getGeminiImageSize('gemini-3.1-flash-lite-image'), '1K');
    assert.equal(getGeminiImageSize('gemini-2.5-flash-image'), undefined);

    const prevModel = process.env.GEMINI_IMAGE_MODEL;
    process.env.GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-image';
    const seenConfigs = [];
    const geminiSvc = createStudioGeminiService({
      clientFactory: () => ({
        models: {
          async generateContent(req) {
            seenConfigs.push(req.config);
            return {
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        inlineData: {
                          mimeType: 'image/png',
                          data: VALID_PNG_BYTES.toString('base64'),
                        },
                      },
                    ],
                  },
                },
              ],
            };
          },
        },
      }),
    });

    try {
      await geminiSvc.generateStudioImage({ prompt: 'High res packshot', aspectRatio: '1:1' });
      assert.equal(seenConfigs[0].imageConfig.imageSize, '2K');

      process.env.GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
      await geminiSvc.generateStudioImage({ prompt: 'Lite packshot', aspectRatio: '1:1' });
      assert.equal(seenConfigs[1].imageConfig.imageSize, '1K');
    } finally {
      if (prevModel === undefined) delete process.env.GEMINI_IMAGE_MODEL;
      else process.env.GEMINI_IMAGE_MODEL = prevModel;
    }

    // Fix Differences flow keeps original + edited image with approvalStatus pending
    const sessRes = await reqJson(baseUrl, '/api/studio/sessions', adminToken, {
      method: 'POST',
      body: JSON.stringify({ productInfo: { name: 'Fix Diff Bag' } }),
    });
    const sid = sessRes.data.session.id;
    const refRes = await reqJson(baseUrl, `/api/studio/sessions/${sid}/references`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        rights: OWN_PHOTO,
        fileName: 'front.png',
        mimeType: 'image/png',
        dataUrl: toDataUrl(VALID_PNG_BYTES, 'image/png'),
        isPrimary: true,
      }),
    });
    assert.equal(refRes.status, 201);

    const firstGen = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        prompt: 'Studio front view',
        viewTypes: ['front'],
        outputCount: 1,
        aspectRatio: '3:4',
      }),
    });
    assert.equal(firstGen.status, 200);
    const firstImg = firstGen.data.generatedImages[0];

    const fixGen = await reqJson(baseUrl, `/api/studio/sessions/${sid}/generate`, adminToken, {
      method: 'POST',
      body: JSON.stringify({
        prompt: `Correct only these visual differences: ${firstImg.fidelityReview.detectedDifferences.join('; ')}`,
        viewTypes: [firstImg.viewType],
        outputCount: 1,
        aspectRatio: firstImg.aspectRatio,
        targetImageId: firstImg.id,
      }),
    });
    assert.equal(fixGen.status, 200);
    assert.equal(fixGen.data.generatedImages.length, 1);
    assert.equal(fixGen.data.generatedImages[0].approvalStatus, 'pending');
    const sessAfterFix = await reqJson(baseUrl, `/api/studio/sessions/${sid}`, adminToken);
    assert.equal(sessAfterFix.status, 200);
    assert.equal(sessAfterFix.data.images.length, 2);
  });
});
