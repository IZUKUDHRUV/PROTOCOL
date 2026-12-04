import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createRequestHandler } from './app.mjs';
import { createDatabase, hashPassword } from './db.mjs';
import { inspectImageProvenance } from './provenance.mjs';
import { createStudioGeminiService } from './studioGemini.mjs';
import { createStudioMediaStorage } from './studioMedia.mjs';

const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63606060000000040001f61738550000000049454e44ae426082',
  'hex'
);
const VALID_JPEG_BYTES = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');

function toDataUrl(buf, mimeType) {
  return `data:${mimeType};base64,${buf.toString('base64')}`;
}

describe('Customer-Facing AI Image Transparency & Disclosure System', () => {
  let server;
  let baseUrl;
  let tmpDir;
  let adminToken;
  let shopperToken;
  let detectorMode = 'unavailable';

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cg-disclosure-test-'));
    const db = createDatabase(':memory:', { seedProducts: true });
    db.prepare(
      'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run('disc_admin', hashPassword('password123'), 'Transparency Admin', 'admin', new Date().toISOString());

    const mediaStorage = createStudioMediaStorage({ localRoot: tmpDir });
    const mockGemini = createStudioGeminiService({
      clientFactory: () => ({
        models: {
          async generateContent(req) {
            if (req.config?.responseMimeType === 'application/json') {
              return {
                text: JSON.stringify({
                  shapeConsistency: 92,
                  colorConsistency: 90,
                  brandingConsistency: 88,
                  textConsistency: 85,
                  materialConsistency: 91,
                  detectedDifferences: [],
                  requiresManualReview: false,
                  explanation: 'Matches specs.',
                }),
              };
            }
            return {
              candidates: [
                {
                  content: {
                    parts: [
                      { text: 'Studio shot generated.' },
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
        studioGeminiService: mockGemini,
        disclosureDetector: async ({ fileName }) => {
          if (detectorMode === 'suspected' || /suspected/i.test(String(fileName || ''))) {
            return {
              detectorResult: 'ai_likely',
              detectorModel: 'gemini-3.5-flash-lite',
              detectorScore: 0.88,
              calibrationStatus: 'uncalibrated_llm_indicator',
              explanation: 'Overly uniform synthetic studio lighting detected.',
            };
          }
          if (detectorMode === 'inconclusive' || /inconclusive/i.test(String(fileName || ''))) {
            return {
              detectorResult: 'inconclusive',
              detectorModel: 'gemini-3.5-flash-lite',
              detectorScore: 0.51,
              calibrationStatus: 'uncalibrated_llm_indicator',
              explanation: 'Visual features are ambiguous.',
            };
          }
          if (detectorMode === 'original') {
            return {
              detectorResult: 'original_likely',
              detectorModel: 'gemini-3.5-flash-lite',
              detectorScore: 0.14,
              calibrationStatus: 'uncalibrated_llm_indicator',
              explanation: 'Natural lens noise and imperfections observed.',
            };
          }
          return {
            detectorResult: 'unavailable',
            detectorModel: null,
            detectorScore: null,
            calibrationStatus: 'unavailable',
            explanation: 'Detector unavailable.',
          };
        },
      })
    );

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'disc_admin', password: 'password123' }),
    });
    adminToken = (await adminLogin.json()).token;

    const regShopper = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'disc_buyer',
        password: 'password123',
        displayName: 'Transparency Buyer',
      }),
    });
    shopperToken = (await regShopper.json()).token;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  });

  async function api(route, token, options = {}) {
    const res = await fetch(`${baseUrl}${route}`, {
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

  it('migrates legacy seeded images to ORIGIN_UNVERIFIED without assuming originality', async () => {
    const list = await api('/api/products', shopperToken);
    assert.equal(list.status, 200);
    const sample = list.data.products.find((p) => p.id === 'sample-sony-xm5');
    assert.ok(sample);
    assert.equal(sample.images[0].disclosure.disclosureStatus, 'ORIGIN_UNVERIFIED');
    assert.equal(sample.images[0].disclosure.customerLabel, 'Image origin unverified');
  });

  it('verifies C2PA Content Credentials without mistaking plain EXIF for verified provenance', () => {
    const exifOnly = Buffer.concat([
      VALID_JPEG_BYTES.subarray(0, 4),
      Buffer.from('Exif\0\0Canon EOS R5', 'latin1'),
      VALID_JPEG_BYTES.subarray(4),
    ]);
    const resExif = inspectImageProvenance({
      buffer: exifOnly,
      mimeType: 'image/jpeg',
      fileName: 'camera.jpg',
    });
    assert.equal(resExif.hasExif, true);
    assert.equal(resExif.status, 'c2pa_not_present');

    const c2paAi = Buffer.concat([
      VALID_PNG_BYTES,
      Buffer.from('caBXc2pa.claim c2pa.signature trainedAlgorithmicMedia claim_generator="ImagenStudio"', 'latin1'),
    ]);
    const resC2pa = inspectImageProvenance({
      buffer: c2paAi,
      mimeType: 'image/png',
      fileName: 'c2pa-ai.png',
    });
    assert.equal(resC2pa.c2paPresent, true);
    assert.equal(resC2pa.status, 'c2pa_verified_ai');
    assert.equal(resC2pa.digitalSourceType, 'trainedAlgorithmicMedia');
  });

  it('assigns all 5 individual-image statuses, enforces seller declarations, blocks unauthorized edits, and preserves override + replacement history', async () => {
    // 1. Create a published multi-image product
    const pRes = await api('/api/products', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        id: 'prod-mixed-1',
        productNameInput: 'Heritage Leather Satchel',
        askingPrice: '$240.00',
        generatedTitle: 'Heritage Leather Satchel',
        isPublished: true,
        draftStatus: 'published',
        images: [
          {
            id: 'img-orig',
            name: 'handbag-real.jpg',
            url: toDataUrl(VALID_JPEG_BYTES, 'image/jpeg'),
            angleLabel: 'Primary Camera Photo',
            isPrimary: true,
          },
          {
            id: 'img-mod',
            name: 'handbag-relit.png',
            url: toDataUrl(VALID_PNG_BYTES, 'image/png'),
            angleLabel: 'Background Edited Photo',
            isPrimary: false,
          },
          {
            id: 'img-susp',
            name: 'suspected-photo.png',
            url: toDataUrl(VALID_PNG_BYTES, 'image/png'),
            angleLabel: 'Listing Angle 3',
            isPrimary: false,
          },
          {
            id: 'img-inconc',
            name: 'inconclusive-photo.png',
            url: toDataUrl(VALID_PNG_BYTES, 'image/png'),
            angleLabel: 'Listing Angle 4',
            isPrimary: false,
          },
        ],
      }),
    });
    assert.equal(pRes.status, 201);

    // 2. Verify missing declaration is rejected (mandatory at upload/declare)
    const missingDecl = await api('/api/disclosures/declare', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        imageId: 'img-orig',
        sellerDeclaration: '',
      }),
    });
    assert.equal(missingDecl.status, 400);

    // 3. Seller declares img-orig as original (with low detector indicator) -> SELLER_DECLARED_ORIGINAL
    detectorMode = 'original';
    const dOrig = await api('/api/disclosures/declare', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        imageId: 'img-orig',
        sellerDeclaration: 'original',
        dataUrl: toDataUrl(VALID_JPEG_BYTES, 'image/jpeg'),
        mimeType: 'image/jpeg',
        fileName: 'handbag-real.jpg',
      }),
    });
    assert.equal(dOrig.status, 200);
    assert.equal(dOrig.data.publicDisclosure.disclosureStatus, 'SELLER_DECLARED_ORIGINAL');
    assert.equal(dOrig.data.publicDisclosure.customerLabel, 'Seller-declared original');
    assert.equal(dOrig.data.publicDisclosure.isIndependentlySupported, false);

    // 4. AI-modified photo receives AI_MODIFIED
    const dMod = await api('/api/disclosures/declare', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        imageId: 'img-mod',
        sellerDeclaration: 'ai_modified',
        modificationOperation: 'Background replaced cleanly via studio tool',
        dataUrl: toDataUrl(VALID_PNG_BYTES, 'image/png'),
        mimeType: 'image/png',
        fileName: 'handbag-relit.png',
      }),
    });
    assert.equal(dMod.status, 200);
    assert.equal(dMod.data.publicDisclosure.disclosureStatus, 'AI_MODIFIED');
    assert.equal(dMod.data.publicDisclosure.customerLabel, 'AI-modified image');

    // 5. Suspected AI photo receives cautious AI_SUSPECTED (never AI_GENERATED!)
    detectorMode = 'suspected';
    const dSusp = await api('/api/disclosures/declare', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        imageId: 'img-susp',
        sellerDeclaration: 'unsure',
        dataUrl: toDataUrl(VALID_PNG_BYTES, 'image/png'),
        mimeType: 'image/png',
        fileName: 'suspected-photo.png',
      }),
    });
    assert.equal(dSusp.status, 200);
    assert.equal(dSusp.data.publicDisclosure.disclosureStatus, 'AI_SUSPECTED');
    assert.equal(dSusp.data.publicDisclosure.customerLabel, 'Possible AI-generated image');

    // 6. Inconclusive detection & missing metadata -> ORIGIN_UNVERIFIED
    detectorMode = 'inconclusive';
    const dInconc = await api('/api/disclosures/declare', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        imageId: 'img-inconc',
        sellerDeclaration: 'unsure',
        dataUrl: toDataUrl(VALID_PNG_BYTES, 'image/png'),
        mimeType: 'image/png',
        fileName: 'inconclusive-photo.png',
      }),
    });
    assert.equal(dInconc.status, 200);
    assert.equal(dInconc.data.publicDisclosure.disclosureStatus, 'ORIGIN_UNVERIFIED');
    assert.equal(dInconc.data.publicDisclosure.customerLabel, 'Image origin unverified');

    // 7. Internally generated AI Product Studio image saved to same product receives AI_GENERATED
    const studioSess = await api('/api/studio/sessions', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        productInfo: { name: 'Heritage Leather Satchel' },
      }),
    });
    assert.equal(studioSess.status, 201);
    const studioGen = await api(
      `/api/studio/sessions/${studioSess.data.session.id}/generate`,
      adminToken,
      {
        method: 'POST',
        body: JSON.stringify({
          prompt: 'Clean white studio shot of leather satchel',
          viewTypes: ['white-background'],
          outputCount: 1,
        }),
      }
    );
    assert.equal(studioGen.status, 200);
    const studioImgId = studioGen.data.generatedImages[0].id;
    const savedStudio = await api(
      `/api/studio/images/${studioImgId}/save-to-product`,
      adminToken,
      { method: 'POST', body: JSON.stringify({ productId: 'prod-mixed-1' }) }
    );
    assert.equal(savedStudio.status, 200);
    const galleryStudioImg = savedStudio.data.product.images.find(
      (i) => i.id === `studio-gallery-${studioImgId}`
    );
    assert.ok(galleryStudioImg);
    assert.equal(galleryStudioImg.disclosure.disclosureStatus, 'AI_GENERATED');
    assert.equal(galleryStudioImg.disclosure.customerLabel, 'AI-generated image');
    assert.equal(galleryStudioImg.disclosure.hasGenerationRecord, true);

    // 8. Different images of the same product carry distinct individual labels
    const shopperProducts = await api('/api/products', shopperToken);
    const mixed = shopperProducts.data.products.find((p) => p.id === 'prod-mixed-1');
    const statusesById = Object.fromEntries(
      mixed.images.map((img) => [img.id, img.disclosure.disclosureStatus])
    );
    assert.equal(statusesById['img-orig'], 'SELLER_DECLARED_ORIGINAL');
    assert.equal(statusesById['img-mod'], 'AI_MODIFIED');
    assert.equal(statusesById['img-susp'], 'AI_SUSPECTED');
    assert.equal(statusesById['img-inconc'], 'ORIGIN_UNVERIFIED');
    assert.equal(statusesById[`studio-gallery-${studioImgId}`], 'AI_GENERATED');

    // 9. Public customer disclosure endpoint returns sanitized info without private fields
    const pubDetail = await api('/api/disclosures/public/prod-mixed-1/img-susp', shopperToken);
    assert.equal(pubDetail.status, 200);
    assert.equal(pubDetail.data.disclosure.disclosureStatus, 'AI_SUSPECTED');
    assert.equal('detectorScore' in pubDetail.data.disclosure, false);
    assert.equal('detectorModel' in pubDetail.data.disclosure, false);
    assert.equal('adminReviewReason' in pubDetail.data.disclosure, false);

    // 10. Unauthorized disclosure access & mutation rejected (403 for shopper)
    const shopperAdminList = await api('/api/admin/disclosures', shopperToken);
    assert.equal(shopperAdminList.status, 403);
    const shopperOverride = await api('/api/admin/disclosures/prod-mixed-1/img-susp', shopperToken, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'mark_origin_unverified', reason: 'Spoof attempt' }),
    });
    assert.equal(shopperOverride.status, 403);

    // 11. Admin override requires reason & preserves original automated decision in history
    const overrideNoReason = await api(
      '/api/admin/disclosures/prod-mixed-1/img-susp',
      adminToken,
      {
        method: 'PATCH',
        body: JSON.stringify({ action: 'mark_origin_unverified', reason: '' }),
      }
    );
    assert.equal(overrideNoReason.status, 400);

    const overrideOk = await api(
      '/api/admin/disclosures/prod-mixed-1/img-susp',
      adminToken,
      {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'mark_origin_unverified',
          reason: 'Confirmed studio lighting only; insufficient proof either way.',
        }),
      }
    );
    assert.equal(overrideOk.status, 200);
    assert.equal(overrideOk.data.disclosure.disclosureStatus, 'ORIGIN_UNVERIFIED');
    assert.equal(
      overrideOk.data.disclosure.automatedDecision.disclosureStatus,
      'AI_SUSPECTED',
      'Original automated result must stay intact after admin override'
    );

    const hist = await api(
      '/api/admin/disclosures/prod-mixed-1/img-susp/history',
      adminToken
    );
    assert.equal(hist.status, 200);
    assert.ok(hist.data.history.some((h) => h.eventType === 'admin_override'));

    // 12. Replacing image URL triggers new image version, resets stale adminDecision, and preserves v1 history
    const replacedImages = mixed.images.map((i) =>
      i.id === 'img-susp'
        ? {
            ...i,
            url: 'https://cdn.example.com/completely-different-photo.jpg',
          }
        : i
    );
    detectorMode = 'inconclusive';
    const replaceRes = await api('/api/products/prod-mixed-1', adminToken, {
      method: 'PUT',
      body: JSON.stringify({ images: replacedImages }),
    });
    assert.equal(replaceRes.status, 200);

    const postReplaceHist = await api(
      '/api/admin/disclosures/prod-mixed-1/img-susp/history',
      adminToken
    );
    assert.equal(postReplaceHist.status, 200);
    assert.equal(postReplaceHist.data.disclosure.imageVersion, 2);
    assert.equal(postReplaceHist.data.disclosure.adminDecision, null);
    assert.ok(postReplaceHist.data.history.some((h) => h.eventType === 'image_replaced'));
  });
});
