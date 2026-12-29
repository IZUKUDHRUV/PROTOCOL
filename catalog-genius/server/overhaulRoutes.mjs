import { endOAuth, isOAuthStateValid, startOAuth } from './oauthState.mjs';
import crypto from 'node:crypto';
import {
  buildGmailOAuthUrl,
  buildGmailSettingsSnapshot,
  buildShopifyEventEmail,
  dispatchShopifyGmailEvent,
  exchangeGmailOAuthCode,
  mapShopifyWebhookTopic,
  sendRawGmailNotification,
  verifyShopifyWebhookHmac,
} from './gmailManager.mjs';
import { analyzeImageForensics } from './imageForensics.mjs';
import {
  checkMarketplaceGuidelines,
  generateGroundedProductListing,
  summarizeProductReviews,
} from './listingGenerator.mjs';
import { parseStock } from '../shared/bulkRows.mjs';
import { formatPaise, parsePrice } from '../shared/price.mjs';
import { isProduction } from './runtimeEnv.mjs';
import { checkStudioRateLimit } from './studioSecurity.mjs';
import { checkImportedPhotos } from './services/imageRights.mjs';
import { scrapeProductFromUrl } from './urlImporter.mjs';

function getOriginFromReq(req) {
  const proto = String(req.headers?.['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'localhost:5174')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

export async function handlePublicOverhaulRoute({
  method,
  pathName,
  url,
  req,
  res,
  readRawBody,
  gmailStore,
  sendJson,
}) {
  // Google OAuth callback redirect from Google Identity Services
  if (method === 'GET' && pathName === '/api/admin/gmail/oauth/callback') {
    const code = String(url.searchParams.get('code') || '').trim();
    const errParam = url.searchParams.get('error');
    const expired = !isOAuthStateValid(req, 'gmail', url.searchParams.get('state'));
    if (errParam || !code || expired) {
      res.writeHead(302, {
        'Set-Cookie': endOAuth(req, 'gmail'),
        Location: `/admin?gmail_error=${encodeURIComponent(errParam || (code ? 'This Gmail connection has expired. Please try again.' : 'OAuth authorization canceled'))}`,
      });
      res.end();
      return true;
    }

    try {
      const origin = getOriginFromReq(req);
      const tokens = await exchangeGmailOAuthCode({ code, origin });
      await gmailStore.setOAuth({
        ...tokens,
        connectedAt: new Date().toISOString(),
      });
      const currentPrefs = gmailStore.getPreferences();
      if (!currentPrefs.recipientEmail && tokens.email) {
        await gmailStore.setPreferences({ ...currentPrefs, recipientEmail: tokens.email });
      }
      res.writeHead(302, { Location: '/admin?gmail=connected', 'Set-Cookie': endOAuth(req, 'gmail') });
      res.end();
    } catch (err) {
      res.writeHead(302, {
        Location: `/admin?gmail_error=${encodeURIComponent(
          err instanceof Error ? err.message : 'OAuth exchange failed'
        )}`,
      });
      res.end();
    }
    return true;
  }

  // Shopify Webhooks endpoint (authenticated via X-Shopify-Hmac-Sha256 ; SHOPIFY_WEBHOOK_SECRET is required in production)
  if (method === 'POST' && pathName === '/api/webhooks/shopify/orders') {
    if (isProduction() && !String(process.env.SHOPIFY_WEBHOOK_SECRET || '').trim()) {
      sendJson(res, 503, { error: 'Shopify webhooks are not configured: set SHOPIFY_WEBHOOK_SECRET.' });
      return true;
    }
    // The signature covers the exact bytes Shopify sent, never a re-serialised body.
    const rawBody = await readRawBody();
    if (rawBody === null) {
      sendJson(res, 400, { error: 'The raw webhook body is unavailable, so it cannot be verified.' });
      return true;
    }
    const hmac = req.headers?.['x-shopify-hmac-sha256'];
    const verification = verifyShopifyWebhookHmac(rawBody, hmac);
    if (!verification.skipped && !verification.verified) {
      sendJson(res, 401, { error: 'Invalid Shopify webhook HMAC signature.' });
      return true;
    }

    let payload = {};
    try {
      payload = JSON.parse(rawBody || '{}');
    } catch {
      sendJson(res, 400, { error: 'Malformed webhook payload.' });
      return true;
    }

    const topic = String(req.headers?.['x-shopify-topic'] || payload.topic || 'orders/create');
    const eventType = mapShopifyWebhookTopic(topic);
    const webhookId =
      String(req.headers?.['x-shopify-webhook-id'] || '').trim() ||
      `${eventType}:${payload.id || payload.order_number || Date.now()}`;

    const result = await dispatchShopifyGmailEvent({
      gmailStore,
      eventType,
      eventKey: webhookId,
      payload,
    });
    sendJson(res, 200, { ok: true, eventType, ...result });
    return true;
  }

  return false;
}

export async function handleAuthenticatedOverhaulRoute({
  method,
  pathName,
  req,
  res,
  user,
  readBody,
  gmailStore,
  listReviewsForProduct,
  listAllProducts,
  createOrUpdateProduct,
  sendJson,
  customVisionAssessor,
}) {
  // Public-to-authenticated product review sentiment summary
  const reviewSummaryMatch = /^\/api\/products\/([^/]+)\/review-summary$/.exec(pathName);
  if (reviewSummaryMatch && method === 'GET') {
    const productId = decodeURIComponent(reviewSummaryMatch[1]);
    const products = await listAllProducts();
    const product = products.find((p) => p.id === productId);
    if (!product || (!product.isPublished && user.role !== 'admin')) {
      sendJson(res, 404, { error: 'Product not found.' });
      return true;
    }
    const reviews = await listReviewsForProduct(productId);
    const summary = await summarizeProductReviews(
      reviews,
      product.generatedTitle || product.productNameInput
    );
    sendJson(res, 200, { summary });
    return true;
  }

  // Admin-only routes below
  const isOverhaulAdminPath =
    pathName === '/api/admin/listing-generate' ||
    pathName === '/api/admin/batch-listings' ||
    pathName === '/api/admin/forensics/analyze' ||
    pathName === '/api/admin/guidelines-check' ||
    pathName === '/api/admin/import-url' ||
    pathName.startsWith('/api/admin/gmail/');

  if (!isOverhaulAdminPath) return false;
  if (user.role !== 'admin') {
    sendJson(res, 403, { error: 'Admin privileges required.' });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/listing-generate') {
    const rate = checkStudioRateLimit(user.id, 'listing_generate');
    if (!rate.allowed) {
      sendJson(res, 429, { error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return true;
    }
    const body = await readBody(req, 2 * 1024 * 1024);
    const generated = await generateGroundedProductListing({
      productNameInput: body.productNameInput,
      sellerNotes: body.sellerNotes,
      category: body.category,
      vendor: body.vendor,
      askingPrice: body.askingPrice,
      sku: body.sku,
      attributes: body.attributes,
      images: body.images,
      targetLanguage: body.targetLanguage || 'en',
      sections: body.sections || null,
    });
    sendJson(res, 200, { listing: generated });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/batch-listings') {
    const rate = checkStudioRateLimit(user.id, 'batch_listings');
    if (!rate.allowed) {
      sendJson(res, 429, { error: `Batch rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return true;
    }
    const body = await readBody(req, 8 * 1024 * 1024);
    const items = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
    if (items.length === 0) {
      sendJson(res, 400, { error: 'Provide at least one product row to batch process.' });
      return true;
    }

    const targetLanguage = body.targetLanguage === 'hi' || body.targetLanguage === 'kn' ? body.targetLanguage : 'en';
    const createdProducts = [];
    const failedRows = [];
    const photosLeftOut = [];

    for (let i = 0; i < items.length; i++) {
      const row = items[i] || {};
      const name = String(row.name || row.title || '').trim();
      if (!name) {
        failedRows.push({ index: i + 1, name: '(empty row)', error: 'Missing product name/title.' });
        continue;
      }
      const rawPrice = String(row.price ?? row.askingPrice ?? '').trim();
      const parsedPrice = rawPrice ? parsePrice(rawPrice) : { ok: true, paise: 0 };
      if (!parsedPrice.ok) {
        failedRows.push({ index: i + 1, name, error: parsedPrice.error });
        continue;
      }
      const stock = parseStock(row.stock ?? row.stockQty);
      if (!stock.ok) {
        failedRows.push({ index: i + 1, name, error: stock.error });
        continue;
      }
      try {
        // Generate listing sequentially to avoid bursting external AI rate limits
        const gen = await generateGroundedProductListing({
          productNameInput: name,
          sellerNotes: String(row.description || row.notes || ''),
          category: String(row.category || ''),
          vendor: String(row.vendor || row.brand || ''),
          askingPrice: rawPrice,
          sku: String(row.sku || ''),
          targetLanguage,
        });

        const priceNum = parsedPrice.paise / 100;
        const productRecord = {
          id: `batch-${Date.now()}-${i}-${crypto.randomBytes(2).toString('hex')}`,
          productNameInput: name,
          sellerNotes: String(row.description || row.notes || ''),
          askingPrice: parsedPrice.paise ? formatPaise(parsedPrice.paise) : '',
          priceCents: parsedPrice.paise,
          stockQty: stock.qty,
          marketplace: 'shopify',
          tone: 'balanced',
          images: row.imageUrl
            ? [
                {
                  id: `img-batch-${i}`,
                  name: `${name.slice(0, 24)}.jpg`,
                  url: String(row.imageUrl),
                  angleLabel: 'Primary Photo',
                  isPrimary: true,
                },
              ]
            : [],
          generatedTitle: gen.generatedTitle,
          shortDescription: gen.shortDescription,
          generatedDescription: gen.generatedDescription,
          highlights: gen.highlights,
          generatedCategory: gen.generatedCategory,
          productType: gen.productType,
          vendor: gen.vendor,
          sku: String(row.sku || ''),
          generatedTags: gen.generatedTags,
          seoTitle: gen.seoTitle,
          seoDescription: gen.seoDescription,
          attributes: gen.attributes,
          translations: gen.translations,
          listingConfidenceNotes: gen.listingConfidenceNotes,
          approvalStatus: 'generated',
          suggestedPriceRange: priceNum ? `₹${Math.round(priceNum * 0.85)} – ₹${Math.round(priceNum * 1.15)}` : 'Not estimated',
          authenticity: {
            status: row.imageUrl ? 'Needs review' : 'Needs review',
            summary: 'Batch imported listing awaiting photo verification.',
            confidenceNote: 'Created via batch catalog workflow.',
            signals: [],
            checkedAt: new Date().toISOString(),
          },
          draftStatus: 'draft',
          isPublished: false,
          isEdited: false,
          updatedAt: new Date().toISOString(),
        };
        const saved = await createOrUpdateProduct(productRecord);
        createdProducts.push(saved);
        (saved.photosLeftOut || []).forEach(({ reason }) => photosLeftOut.push({ name, reason }));
      } catch (err) {
        failedRows.push({
          index: i + 1,
          name,
          error: err instanceof Error ? err.message : 'Batch generation failed.',
        });
      }
    }

    sendJson(res, 200, {
      processedCount: createdProducts.length,
      failedCount: failedRows.length,
      products: createdProducts,
      failedRows,
      photosLeftOut,
    });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/forensics/analyze') {
    const rate = checkStudioRateLimit(user.id, 'forensics_analyze');
    if (!rate.allowed) {
      sendJson(res, 429, { error: `Rate limit reached. Retry in ${rate.retryAfterSec}s.` });
      return true;
    }
    const body = await readBody(req, 20 * 1024 * 1024);
    const items = Array.isArray(body.images)
      ? body.images.slice(0, 12)
      : body.dataUrl
      ? [{ dataUrl: body.dataUrl, fileName: body.fileName || 'uploaded-image' }]
      : [];

    if (items.length === 0) {
      sendJson(res, 400, { error: 'Supply one or more images (JPEG, PNG, WebP) to analyze.' });
      return true;
    }

    const reports = [];
    for (const item of items) {
      const report = await analyzeImageForensics({
        dataUrl: item.dataUrl,
        mimeType: item.mimeType,
        fileName: item.fileName || 'uploaded-image',
        customVisionAssessor,
      });
      reports.push({ id: `rep-${crypto.randomBytes(4).toString('hex')}`, ...report });
    }
    sendJson(res, 200, { reports });
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/guidelines-check') {
    const body = await readBody(req, 2 * 1024 * 1024);
    const result = checkMarketplaceGuidelines(body.product || body);
    sendJson(res, 200, { guidelines: result });
    return true;
  }

  // ---- GMAIL OAUTH + NOTIFICATION SETTINGS ----
  if (method === 'GET' && pathName === '/api/admin/gmail/settings') {
    const snapshot = await buildGmailSettingsSnapshot(gmailStore, getOriginFromReq(req));
    sendJson(res, 200, snapshot);
    return true;
  }

  if (method === 'PUT' && pathName === '/api/admin/gmail/preferences') {
    const body = await readBody(req);
    const current = gmailStore.getPreferences();
    const next = {
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
      recipientEmail:
        body.recipientEmail !== undefined
          ? String(body.recipientEmail || '').trim()
          : current.recipientEmail,
      events: {
        ...current.events,
        ...(body.events && typeof body.events === 'object' ? body.events : {}),
      },
    };
    await gmailStore.setPreferences(next);
    const snapshot = await buildGmailSettingsSnapshot(gmailStore, getOriginFromReq(req));
    sendJson(res, 200, snapshot);
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/gmail/oauth/start') {
    const origin = getOriginFromReq(req);
    try {
      const { state, cookie } = startOAuth(req, 'gmail');
      const authUrl = buildGmailOAuthUrl({ origin, stateToken: state });
      sendJson(res, 200, { authUrl }, { 'Set-Cookie': cookie });
    } catch (err) {
      sendJson(res, err.statusCode || 400, {
        error: err instanceof Error ? err.message : 'Unable to start Gmail OAuth.',
      });
    }
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/gmail/disconnect') {
    await gmailStore.setOAuth(null);
    const snapshot = await buildGmailSettingsSnapshot(gmailStore, getOriginFromReq(req));
    sendJson(res, 200, snapshot);
    return true;
  }

  if (method === 'POST' && pathName === '/api/admin/gmail/test-event') {
    const body = await readBody(req);
    const eventType = String(body.eventType || 'new_order');
    const eventKey = body.eventKey
      ? String(body.eventKey)
      : `test:${eventType}:${crypto.randomBytes(3).toString('hex')}`;
    const samplePayload = {
      id: Date.now(),
      name: `#CG-${Math.floor(1000 + Math.random() * 9000)}`,
      total_price: '2999.00',
      currency: 'INR',
      financial_status: eventType === 'order_paid' ? 'paid' : 'pending',
      fulfillment_status: eventType === 'order_fulfilled' ? 'fulfilled' : 'unfulfilled',
      customer: { first_name: user.displayName },
    };
    const resDispatch = await dispatchShopifyGmailEvent({
      gmailStore,
      eventType,
      eventKey,
      payload: samplePayload,
    });
    const snapshot = await buildGmailSettingsSnapshot(gmailStore, getOriginFromReq(req));
    sendJson(res, 200, { result: resDispatch, settings: snapshot });
    return true;
  }

  const retryMatch = /^\/api\/admin\/gmail\/retry\/([^/]+)$/.exec(pathName);
  if (method === 'POST' && retryMatch) {
    const logId = decodeURIComponent(retryMatch[1]);
    const existing = gmailStore.findLogById(logId);
    if (!existing) {
      sendJson(res, 404, { error: 'Notification log entry not found.' });
      return true;
    }
    const prefs = gmailStore.getPreferences();
    const oauthState = gmailStore.getOAuth();
    const recipient = String(prefs.recipientEmail || existing.recipient || oauthState?.email || '').trim();
    const { subject, text, html } = buildShopifyEventEmail({
      eventType: existing.eventType,
      payload: existing.payload || {},
    });
    const sendRes = await sendRawGmailNotification({
      recipient,
      subject,
      text,
      html,
      oauthState,
    });
    await gmailStore.upsertLog({
      ...existing,
      recipient: recipient || existing.recipient,
      sent: Boolean(sendRes.sent),
      provider: sendRes.provider,
      error: sendRes.sent ? null : sendRes.reason || 'Retry failed',
      attempts: Number(existing.attempts || 1) + 1,
    });
    const snapshot = await buildGmailSettingsSnapshot(gmailStore, getOriginFromReq(req));
    sendJson(res, 200, { settings: snapshot });
    return true;
  }

  // ---- URL PRODUCT IMPORTER (WEB SCRAPER) ----
  if (method === 'POST' && pathName === '/api/admin/import-url') {
    if (user.role !== 'admin') {
      sendJson(res, 403, { error: 'Admin role required to import products from URL.' });
      return true;
    }
    const rate = checkStudioRateLimit(user.id, 'url_import');
    if (!rate.allowed) {
      sendJson(res, 429, { error: rate.error || 'Rate limit reached. Please wait briefly.' });
      return true;
    }
    const body = await readBody(req);
    const targetUrl = String(body?.url || '').trim();
    if (!targetUrl) {
      sendJson(res, 400, { error: 'Product URL is required.' });
      return true;
    }
    try {
      const imported = await checkImportedPhotos(await scrapeProductFromUrl(targetUrl));
      sendJson(res, 200, imported);
    } catch (err) {
      sendJson(res, 400, {
        error: err instanceof Error ? err.message : 'Unable to import product from URL.',
      });
    }
    return true;
  }

  return false;
}
