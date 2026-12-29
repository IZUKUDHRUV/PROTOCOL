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

const OWN_PHOTO = { basis: 'OWN_PHOTO', confirmed: true };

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
        askingPrice: '₹240.00',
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
            rightsConfirmation: OWN_PHOTO,
          },
          {
            id: 'img-mod',
            name: 'handbag-relit.png',
            url: toDataUrl(VALID_PNG_BYTES, 'image/png'),
            angleLabel: 'Background Edited Photo',
            isPrimary: false,
            rightsConfirmation: OWN_PHOTO,
          },
          {
            id: 'img-susp',
            name: 'suspected-photo.png',
            url: toDataUrl(VALID_PNG_BYTES, 'image/png'),
            angleLabel: 'Listing Angle 3',
            isPrimary: false,
            rightsConfirmation: OWN_PHOTO,
          },
          {
            id: 'img-inconc',
            name: 'inconclusive-photo.png',
            url: toDataUrl(VALID_PNG_BYTES, 'image/png'),
            angleLabel: 'Listing Angle 4',
            isPrimary: false,
            rightsConfirmation: OWN_PHOTO,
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
            rightsConfirmation: OWN_PHOTO,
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

    // 13. Atomic upload + declaration appends newImage cleanly without bogus legacy migration history
    detectorMode = 'unavailable';
    const atomicOriginal = await api('/api/disclosures/declare', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        imageId: 'img-atomic-orig',
        sellerDeclaration: 'original',
        dataUrl: toDataUrl(VALID_JPEG_BYTES, 'image/jpeg'),
        fileName: 'studio-detail.jpg',
        rights: OWN_PHOTO,
        newImage: {
          id: 'img-atomic-orig',
          name: 'studio-detail.jpg',
          url: toDataUrl(VALID_JPEG_BYTES, 'image/jpeg'),
          angleLabel: 'Detail Shot',
          isPrimary: false,
        },
      }),
    });
    assert.equal(atomicOriginal.status, 200);
    assert.equal(atomicOriginal.data.disclosure.disclosureStatus, 'SELLER_DECLARED_ORIGINAL');

    const atomicOrigHist = await api(
      '/api/admin/disclosures/prod-mixed-1/img-atomic-orig/history',
      adminToken
    );
    assert.equal(atomicOrigHist.status, 200);
    assert.ok(
      !atomicOrigHist.data.history.some((h) => h.eventType === 'legacy_migrated'),
      'Atomic upload + declaration must not record a spurious legacy_migrated entry'
    );

    // 14. Re-running AI detection promotes ORIGIN_UNVERIFIED -> AI_SUSPECTED and syncs to catalog product images
    const atomicUnsure = await api('/api/disclosures/declare', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        productId: 'prod-mixed-1',
        imageId: 'img-rerun-check',
        sellerDeclaration: 'unsure',
        dataUrl: toDataUrl(VALID_PNG_BYTES, 'image/png'),
        fileName: 'neutral-check.png',
        rights: OWN_PHOTO,
        newImage: {
          id: 'img-rerun-check',
          name: 'neutral-check.png',
          url: toDataUrl(VALID_PNG_BYTES, 'image/png'),
          angleLabel: 'Uncertain Upload',
          isPrimary: false,
        },
      }),
    });
    assert.equal(atomicUnsure.status, 200);
    assert.equal(atomicUnsure.data.disclosure.disclosureStatus, 'ORIGIN_UNVERIFIED');

    detectorMode = 'suspected';
    const rerunRes = await api('/api/admin/disclosures/prod-mixed-1/img-rerun-check', adminToken, {
      method: 'PATCH',
      body: JSON.stringify({ action: 'rerun_detection' }),
    });
    assert.equal(rerunRes.status, 200);
    assert.equal(rerunRes.data.disclosure.detectorResult, 'ai_likely');
    assert.equal(rerunRes.data.disclosure.disclosureStatus, 'AI_SUSPECTED');
    assert.equal(rerunRes.data.disclosure.automatedDecision.disclosureStatus, 'AI_SUSPECTED');

    const refreshedProducts = await api('/api/products', shopperToken);
    assert.equal(refreshedProducts.status, 200);
    const updatedMixed = refreshedProducts.data.products.find((p) => p.id === 'prod-mixed-1');
    const syncedImg = updatedMixed.images.find((i) => i.id === 'img-rerun-check');
    assert.equal(syncedImg.disclosure.disclosureStatus, 'AI_SUSPECTED');

    // Manual admin override must remain authoritative even after subsequent rerun_detection
    const manualKeep = await api('/api/admin/disclosures/prod-mixed-1/img-rerun-check', adminToken, {
      method: 'PATCH',
      body: JSON.stringify({
        action: 'mark_origin_unverified',
        reason: 'Verified studio fixture only; do not label suspected.',
      }),
    });
    assert.equal(manualKeep.status, 200);
    assert.equal(manualKeep.data.disclosure.disclosureStatus, 'ORIGIN_UNVERIFIED');

    const rerunAfterOverride = await api(
      '/api/admin/disclosures/prod-mixed-1/img-rerun-check',
      adminToken,
      {
        method: 'PATCH',
        body: JSON.stringify({ action: 'rerun_detection' }),
      }
    );
    assert.equal(rerunAfterOverride.status, 200);
    assert.equal(
      rerunAfterOverride.data.disclosure.disclosureStatus,
      'ORIGIN_UNVERIFIED',
      'rerun_detection must preserve explicit adminDecision while refreshing automatedDecision'
    );
    assert.equal(
      rerunAfterOverride.data.disclosure.automatedDecision.disclosureStatus,
      'AI_SUSPECTED'
    );
  });

  it('provides authenticated customer navigation chatbot grounded only in published products and caller orders', async () => {
    const unauthChat = await api('/api/assistant/chat', null, {
      method: 'POST',
      body: JSON.stringify({ message: 'Hello?' }),
    });
    assert.equal(unauthChat.status, 401);

    // Create an unpublished secret draft product and verify it is never surfaced to shopper assistant
    const draftRes = await api('/api/products', adminToken, {
      method: 'POST',
      body: JSON.stringify({
        id: 'prod-secret-draft',
        productNameInput: 'Unreleased Phantom Prototype',
        askingPrice: '₹999.00',
        generatedTitle: 'Unreleased Phantom Prototype',
        isPublished: false,
        draftStatus: 'draft',
      }),
    });
    assert.equal(draftRes.status, 201);

    const chatProductsRes = await api('/api/assistant/chat', shopperToken, {
      method: 'POST',
      body: JSON.stringify({
        message: 'Tell me about Heritage Leather Satchel and any phantom products or AI labels.',
      }),
    });
    assert.equal(chatProductsRes.status, 200);
    assert.ok(typeof chatProductsRes.data.reply === 'string' && chatProductsRes.data.reply.length > 0);
    assert.ok(
      !/Unreleased Phantom Prototype/i.test(chatProductsRes.data.reply),
      'Customer assistant must not expose unpublished draft products'
    );
    assert.ok(
      Array.isArray(chatProductsRes.data.suggestedActions) &&
        chatProductsRes.data.suggestedActions.some(
          (a) => a.type === 'open_product' && a.productId === 'prod-mixed-1'
        )
    );

    const chatOrdersRes = await api('/api/assistant/chat', shopperToken, {
      method: 'POST',
      body: JSON.stringify({
        message: 'How do I check my orders and shopping bag?',
      }),
    });
    assert.equal(chatOrdersRes.status, 200);
    assert.ok(
      chatOrdersRes.data.suggestedActions.some((a) => a.type === 'open_orders')
    );
    assert.ok(
      chatOrdersRes.data.suggestedActions.some((a) => a.type === 'open_cart')
    );
  });

  it('supports product customer reviews, seller moderation/replies, and admin-only AI Review Copilot', async () => {
    const revCreate = await api('/api/products/prod-mixed-1/reviews', shopperToken, {
      method: 'POST',
      body: JSON.stringify({
        rating: 2,
        comment: 'Leather looks good, though one studio photo felt overly polished.',
      }),
    });
    assert.equal(revCreate.status, 201);
    const revId = revCreate.data.review.id;
    assert.equal(revCreate.data.review.rating, 2);

    // Shopper cannot call admin review-chat or reply endpoint
    const shopperReviewChat = await api('/api/admin/review-chat', shopperToken, {
      method: 'POST',
      body: JSON.stringify({ message: 'Summarize all reviews' }),
    });
    assert.equal(shopperReviewChat.status, 403);

    const shopperMod = await api(`/api/admin/reviews/${revId}`, shopperToken, {
      method: 'PATCH',
      body: JSON.stringify({ adminReply: 'Unauthorized reply' }),
    });
    assert.equal(shopperMod.status, 403);

    // Admin review AI copilot returns grounded summary / draft reply
    const adminChatRes = await api('/api/admin/review-chat', adminToken, {
      method: 'POST',
      body: JSON.stringify({ message: 'Draft a reply to the latest customer review' }),
    });
    assert.equal(adminChatRes.status, 200);
    assert.ok(typeof adminChatRes.data.reply === 'string' && adminChatRes.data.reply.length > 0);

    // Admin saves reply and toggles hidden visibility
    const replyRes = await api(`/api/admin/reviews/${revId}`, adminToken, {
      method: 'PATCH',
      body: JSON.stringify({
        adminReply: 'Thanks for flagging! Check the individual image badges for full origin info.',
      }),
    });
    assert.equal(replyRes.status, 200);
    assert.match(replyRes.data.review.adminReply, /individual image badges/i);

    const hideRes = await api(`/api/admin/reviews/${revId}`, adminToken, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'hidden' }),
    });
    assert.equal(hideRes.status, 200);
    assert.equal(hideRes.data.review.status, 'hidden');

    const shopperList = await api('/api/reviews?productId=prod-mixed-1', shopperToken);
    assert.equal(shopperList.status, 200);
    assert.ok(!shopperList.data.reviews.some((r) => r.id === revId));

    const adminList = await api('/api/reviews?productId=prod-mixed-1', adminToken);
    assert.equal(adminList.status, 200);
    assert.ok(adminList.data.reviews.some((r) => r.id === revId));
  });
});
