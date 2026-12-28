import crypto from 'node:crypto';
import { runAdminReviewChat, runCustomerSupportChat } from './customerChat.mjs';
import {
  extractProductExtra,
  hashPassword,
  parsePriceToCents,
  rowToOrder,
  rowToProduct,
  rowToReview,
  verifyPassword,
} from './db.mjs';
import { createSqliteGmailStore } from './gmailManager.mjs';
import {
  handleAuthenticatedOverhaulRoute,
  handlePublicOverhaulRoute,
} from './overhaulRoutes.mjs';
import { handleDisclosureRoute, syncProductDisclosures } from './disclosureRoutes.mjs';
import { getMcpDiscoveryMetadata, handleMcpJsonRpc } from './mcpServer.mjs';
import { createSqliteDisclosureStore } from './disclosureStore.mjs';
import { getGmailConfigStatus, sendOrderStatusGmail } from './emailNotifier.mjs';
import { runImageGenerationAgent } from './imageAgent.mjs';
import { classifyImageOrigin } from './imageClassifier.mjs';
import { analyzeImageForProcessing } from './imageProcessor.mjs';
import {
  applyOrderStatusTransition,
  buildOrderLogistics,
  ensureOrderLogistics,
  prepareShopifyCsvImageMap,
  runAutomatedFulfilmentCycle,
  servePublishedProductImage,
} from './orderAutomation.mjs';
import { exportProductsToShopify } from './shopifyExport.mjs';
import { createStudioGeminiService } from './studioGemini.mjs';
import { createStudioMediaStorage } from './studioMedia.mjs';
import { handleStudioRoute } from './studioRoutes.mjs';
import { handlePlatformAdminRoute } from './platformRoutes.mjs';
import {
  buildGoogleSignInUrl,
  exchangeGoogleAuthCode,
  getGoogleOAuthConfig,
  getGoogleRedirectUri,
} from './googleAuth.mjs';
import { checkStudioRateLimit } from './studioSecurity.mjs';
import { createSqliteStudioStore } from './studioStore.mjs';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const COOKIE_NAME = 'cg_session';

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readRawBodyText(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

function getSessionToken(req) {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[COOKIE_NAME] || null;
}

function isHttpsRequest(req) {
  if (!req) return false;
  const proto = String(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

function createSessionCookie(token, clear = false, req = null) {
  const securePart = isHttpsRequest(req) ? '; Secure' : '';
  if (clear) {
    return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${securePart}`;
  }
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${securePart}`;
}

export function createRequestHandler(db, options = {}) {
  const studioStore = createSqliteStudioStore(db);
  const disclosureStore = createSqliteDisclosureStore(db);
  const gmailStore = createSqliteGmailStore(db);
  const studioMediaStorage = options.studioMediaStorage || createStudioMediaStorage();
  const studioGeminiService = options.studioGeminiService || createStudioGeminiService();
  const customDetector = options.disclosureDetector;
  const customVisionAssessor = options.visionAssessor;
  function getAuthenticatedUser(req) {
    const token = getSessionToken(req);
    if (!token) return null;

    const row = db
      .prepare(
        `SELECT s.token, s.expires_at, u.id, u.username, u.display_name, u.role
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ?`
      )
      .get(token);

    if (!row) return null;

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return null;
    }

    return {
      token: row.token,
      user: {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
      },
    };
  }

  function createSessionForUser(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + SESSION_TTL_MS);
    db.prepare(
      'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
    ).run(token, userId, now.toISOString(), expires.toISOString());
    return token;
  }

  return async function handleRequest(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const path = url.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      if (method === 'GET' && path === '/api/health') {
        return sendJson(res, 200, { ok: true, database: 'sqlite' });
      }

      // ---- AUTHENTICATION ----
      if (method === 'GET' && path === '/api/auth/session') {
        const auth = getAuthenticatedUser(req);
        return sendJson(res, 200, {
          user: auth ? auth.user : null,
        });
      }

      if (method === 'POST' && path === '/api/auth/register') {
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const displayName = String(body.displayName || username).trim() || username;

        if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
          return sendJson(res, 400, {
            error: 'Username must be 3–30 characters (letters, numbers, _, ., -).',
          });
        }
        if (password.length < 6) {
          return sendJson(res, 400, {
            error: 'Password must be at least 6 characters long.',
          });
        }

        const existing = db
          .prepare('SELECT id FROM users WHERE username = ?')
          .get(username);
        if (existing) {
          return sendJson(res, 409, { error: 'That username is already taken.' });
        }

        const now = new Date().toISOString();
        const result = db
          .prepare(
            'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
          )
          .run(username, hashPassword(password), displayName, 'user', now);

        const userId = Number(result.lastInsertRowid);
        const token = createSessionForUser(userId);
        const user = { id: userId, username, displayName, role: 'user' };

        return sendJson(
          res,
          201,
          { user, token },
          { 'Set-Cookie': createSessionCookie(token, false, req) }
        );
      }

      if (method === 'POST' && path === '/api/auth/login') {
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');

        if (!username || !password) {
          return sendJson(res, 400, { error: 'Username and password are required.' });
        }

        const row = db
          .prepare('SELECT id, username, password_hash, display_name, role FROM users WHERE username = ?')
          .get(username);

        if (!row || !verifyPassword(password, row.password_hash)) {
          return sendJson(res, 401, { error: 'Invalid username or password.' });
        }

        const token = createSessionForUser(row.id);
        const user = {
          id: row.id,
          username: row.username,
          displayName: row.display_name,
          role: row.role,
        };

        return sendJson(
          res,
          200,
          { user, token },
          { 'Set-Cookie': createSessionCookie(token, false, req) }
        );
      }

      if (method === 'POST' && path === '/api/auth/logout') {
        const token = getSessionToken(req);
        if (token) {
          db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
        }
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': createSessionCookie('', true, req) }
        );
      }

      if (method === 'GET' && path === '/api/auth/me') {
        const auth = getAuthenticatedUser(req);
        if (!auth) {
          return sendJson(res, 401, { error: 'Not authenticated.' });
        }
        return sendJson(res, 200, { user: auth.user });
      }

      // Public product media for published listings (Shopify CSV & Storefront)
      const prodMediaMatch = /^\/api\/media\/product\/([^/]+)\/([^/]+)$/.exec(path);
      if (method === 'GET' && prodMediaMatch) {
        const row = db
          .prepare('SELECT * FROM products WHERE id = ?')
          .get(decodeURIComponent(prodMediaMatch[1]));
        return servePublishedProductImage({
          req,
          res,
          product: row ? rowToProduct(row) : null,
          imageId: decodeURIComponent(prodMediaMatch[2]),
        });
      }

      if (method === 'GET' && path.startsWith('/api/studio/media/')) {
        const optionalAuth = getAuthenticatedUser(req);
        const handled = await handleStudioRoute({
          method,
          pathName: path,
          url,
          req,
          res,
          user: optionalAuth?.user || null,
          readBody: readJsonBody,
          store: studioStore,
          mediaStorage: studioMediaStorage,
          geminiService: studioGeminiService,
          disclosureStore,
          customDetector,
        });
        if (handled) return;
      }

      if (path === '/api/mcp') {
        if (method === 'GET') {
          const proto = String(req.headers?.['x-forwarded-proto'] || 'http').split(',')[0].trim();
          const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim();
          return sendJson(res, 200, getMcpDiscoveryMetadata(host ? `${proto}://${host}` : ''));
        }
        if (method === 'POST') {
          const optionalAuth = getAuthenticatedUser(req);
          const rpcPayload = await readJsonBody(req);
          const rpcRes = await handleMcpJsonRpc(rpcPayload, {
            user: optionalAuth?.user || null,
            listAllProducts: async () =>
              db.prepare('SELECT * FROM products ORDER BY rowid DESC').all().map(rowToProduct),
          });
          return sendJson(res, rpcRes.status, rpcRes.body);
        }
      }

      if (method === 'GET' && path === '/api/auth/google/status') {
        const { configured } = getGoogleOAuthConfig();
        return sendJson(res, 200, {
          configured,
          redirectUri: getGoogleRedirectUri(req),
          requiredEnvVars: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
        });
      }

      if (method === 'GET' && path === '/api/auth/google/start') {
        try {
          res.writeHead(302, { Location: buildGoogleSignInUrl(req) });
          res.end();
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Google OAuth not configured.';
          res.writeHead(302, { Location: `/?auth_error=${encodeURIComponent(msg)}` });
          res.end();
          return;
        }
      }

      if (method === 'GET' && path === '/api/auth/google/callback') {
        const code = url.searchParams.get('code');
        if (!code) {
          res.writeHead(302, { Location: '/?auth_error=Google+sign-in+canceled.' });
          res.end();
          return;
        }
        try {
          const profile = await exchangeGoogleAuthCode({
            code,
            redirectUri: getGoogleRedirectUri(req),
          });
          const cleanUsername = profile.email.replace(/[^a-zA-Z0-9_.@-]/g, '_').slice(0, 40);
          let row = db
            .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
            .get(cleanUsername);
          if (!row) {
            const ins = db
              .prepare(
                'INSERT INTO users (username, password_hash, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)'
              )
              .run(
                cleanUsername,
                hashPassword(crypto.randomBytes(24).toString('hex')),
                profile.name || cleanUsername,
                'user',
                new Date().toISOString()
              );
            row = db.prepare('SELECT * FROM users WHERE id = ?').get(ins.lastInsertRowid);
          }
          const token = signToken(row);
          res.writeHead(302, { Location: `/?oauth_token=${encodeURIComponent(token)}` });
          res.end();
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Google authentication failed.';
          res.writeHead(302, { Location: `/?auth_error=${encodeURIComponent(msg)}` });
          res.end();
          return;
        }
      }

      const publicOverhaulHandled = await handlePublicOverhaulRoute({
        method,
        pathName: path,
        url,
        req,
        res,
        readRawBody: () => readRawBodyText(req),
        gmailStore,
        sendJson,
      });
      if (publicOverhaulHandled) return;

      // Require auth for all product, studio & order routes
      const auth = getAuthenticatedUser(req);
      if (!auth) {
        if (path.startsWith('/api/studio/')) {
          return sendJson(res, 401, { error: 'Authentication required.' });
        }
        return sendJson(res, 401, { error: 'Authentication required.' });
      }
      const { user } = auth;

      const platformState = {
        platform: (() => {
          try {
            db.exec('CREATE TABLE IF NOT EXISTS platform_state (key TEXT PRIMARY KEY, value_json TEXT)');
            const row = db.prepare("SELECT value_json FROM platform_state WHERE key = 'main'").get();
            return row?.value_json ? JSON.parse(row.value_json) : {};
          } catch {
            return {};
          }
        })(),
      };
      const savePlatformState = async (s) => {
        db.exec('CREATE TABLE IF NOT EXISTS platform_state (key TEXT PRIMARY KEY, value_json TEXT)');
        db.prepare("INSERT OR REPLACE INTO platform_state (key, value_json) VALUES ('main', ?)").run(
          JSON.stringify(s.platform || {})
        );
      };
      const platformHandled = await handlePlatformAdminRoute({
        method,
        pathName: path,
        req,
        res,
        user,
        readBody: readJsonBody,
        sendJson,
        state: platformState,
        saveState: savePlatformState,
        listAllProducts: async () =>
          db.prepare('SELECT * FROM products ORDER BY rowid DESC').all().map(rowToProduct),
        createOrUpdateProduct: async (prod) => {
          const id = String(prod.id || `product-${Date.now()}`);
          db.prepare(`
            INSERT OR REPLACE INTO products (
              id, product_name_input, seller_notes, asking_price, price_cents, stock_qty,
              marketplace, tone, images_json, generated_title, generated_description,
              generated_bullets_json, generated_category, generated_tags_json,
              authenticity_json, is_published, draft_status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            id,
            prod.productNameInput || '',
            prod.sellerNotes || '',
            prod.askingPrice || '₹0.00',
            typeof prod.priceCents === 'number' ? prod.priceCents : parsePriceToCents(prod.askingPrice),
            typeof prod.stockQty === 'number' ? prod.stockQty : 1,
            prod.marketplace || 'shopify',
            prod.tone || 'luxury',
            JSON.stringify(prod.images || []),
            prod.generatedTitle || prod.productNameInput || '',
            prod.generatedDescription || '',
            JSON.stringify(prod.generatedBullets || []),
            prod.generatedCategory || '',
            JSON.stringify(prod.generatedTags || []),
            JSON.stringify(prod.authenticity || { status: 'No obvious concerns', notes: [] }),
            prod.isPublished ? 1 : 0,
            prod.draftStatus || 'draft',
            prod.createdAt || new Date().toISOString()
          );
          return { ...prod, id };
        },
        restoreProductSnapshot: async (snapshot) => snapshot,
      });
      if (platformHandled) return;

      // ---- AI PRODUCT STUDIO (Gemini SDK) ----
      if (path.startsWith('/api/studio/')) {
        const handled = await handleStudioRoute({
          method,
          pathName: path,
          url,
          req,
          res,
          user,
          readBody: readJsonBody,
          store: studioStore,
          mediaStorage: studioMediaStorage,
          geminiService: studioGeminiService,
          disclosureStore,
          customDetector,
        });
        if (handled) return;
      }

      const overhaulHandled = await handleAuthenticatedOverhaulRoute({
        method,
        pathName: path,
        req,
        res,
        user,
        readBody: readJsonBody,
        gmailStore,
        customVisionAssessor,
        sendJson,
        listReviewsForProduct: async (prodId) =>
          db
            .prepare("SELECT * FROM reviews WHERE product_id = ? AND status = 'published' ORDER BY created_at DESC")
            .all(prodId)
            .map(rowToReview),
        listAllProducts: async () =>
          db.prepare('SELECT * FROM products ORDER BY rowid DESC').all().map(rowToProduct),
        createOrUpdateProduct: async (prod) => {
          const id = String(prod.id || `product-${Date.now()}`);
          const priceCents =
            typeof prod.priceCents === 'number' && prod.priceCents >= 0
              ? Math.round(prod.priceCents)
              : parsePriceToCents(prod.askingPrice);
          const stockQty =
            typeof prod.stockQty === 'number' && prod.stockQty >= 0 ? Math.floor(prod.stockQty) : 1;
          db.prepare(`
            INSERT INTO products (
              id, product_name_input, seller_notes, asking_price, price_cents, stock_qty,
              marketplace, tone, images_json, generated_title, generated_description,
              generated_category, generated_tags_json, attributes_json, suggested_price_range,
              authenticity_json, draft_status, is_published, is_edited, extra_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            id,
            String(prod.productNameInput || 'New Product'),
            String(prod.sellerNotes || ''),
            String(prod.askingPrice || '₹0.00'),
            priceCents,
            stockQty,
            String(prod.marketplace || 'shopify'),
            String(prod.tone || 'balanced'),
            JSON.stringify(Array.isArray(prod.images) ? prod.images : []),
            String(prod.generatedTitle || 'New Product Listing'),
            String(prod.generatedDescription || ''),
            String(prod.generatedCategory || 'Featured Catalog'),
            JSON.stringify(Array.isArray(prod.generatedTags) ? prod.generatedTags : []),
            JSON.stringify(Array.isArray(prod.attributes) ? prod.attributes : []),
            String(prod.suggestedPriceRange || '₹3,800 – ₹7,999'),
            JSON.stringify(prod.authenticity || {}),
            String(prod.draftStatus || 'draft'),
            prod.isPublished ? 1 : 0,
            prod.isEdited ? 1 : 0,
            JSON.stringify(extractProductExtra(prod)),
            String(prod.updatedAt || 'Just now')
          );
          const created = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
          const [hydrated] = await syncProductDisclosures({
            store: disclosureStore,
            products: [rowToProduct(created)],
            actorUser: user,
            customDetector,
            mediaStorage: studioMediaStorage,
          });
          return hydrated;
        },
      });
      if (overhaulHandled) return;

      // ---- CUSTOMER AI SUPPORT ASSISTANT ----
      if (method === 'POST' && path === '/api/assistant/chat') {
        const rate = checkStudioRateLimit(user.id, 'customer_chat');
        if (!rate.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many chat messages. Try again in ${rate.retryAfterSec}s.` },
            { 'Retry-After': String(rate.retryAfterSec) }
          );
        }
        const body = await readJsonBody(req, 1024 * 1024);
        const pubRows = db
          .prepare('SELECT * FROM products WHERE is_published = 1 ORDER BY rowid DESC')
          .all();
        const publishedProducts = await syncProductDisclosures({
          store: disclosureStore,
          products: pubRows.map(rowToProduct),
          actorUser: user,
          customDetector,
          mediaStorage: studioMediaStorage,
        });
        const orderRows = db
          .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
          .all(user.id);
        const pubIds = new Set(publishedProducts.map((p) => p.id));
        const publishedReviews = db
          .prepare("SELECT * FROM reviews WHERE status = 'published' ORDER BY created_at DESC")
          .all()
          .map(rowToReview)
          .filter((r) => pubIds.has(r.productId));
        try {
          const out = await runCustomerSupportChat({
            message: body.message,
            history: body.history,
            publishedProducts,
            publishedReviews,
            customerOrders: orderRows.map(rowToOrder),
            customerDisplayName: user.displayName,
            currentProductId: body.currentProductId || null,
          });
          return sendJson(res, 200, out);
        } catch (chatErr) {
          const statusCode =
            chatErr && typeof chatErr === 'object' && 'statusCode' in chatErr
              ? Number(chatErr.statusCode)
              : 500;
          return sendJson(res, statusCode, {
            error: chatErr instanceof Error ? chatErr.message : 'Assistant request failed.',
          });
        }
      }

      // ---- ADMIN CUSTOMER REVIEW AI COPILOT & REVIEWS ----
      if (method === 'POST' && path === '/api/admin/review-chat') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const rate = checkStudioRateLimit(user.id, 'admin_review_chat');
        if (!rate.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many chat messages. Try again in ${rate.retryAfterSec}s.` },
            { 'Retry-After': String(rate.retryAfterSec) }
          );
        }
        const body = await readJsonBody(req, 1024 * 1024);
        const products = await syncProductDisclosures({
          store: disclosureStore,
          products: db.prepare('SELECT * FROM products ORDER BY rowid DESC').all().map(rowToProduct),
          actorUser: user,
          customDetector,
          mediaStorage: studioMediaStorage,
        });
        const reviews = db.prepare('SELECT * FROM reviews ORDER BY created_at DESC').all().map(rowToReview);
        const orders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all().map(rowToOrder);
        const disclosures = await disclosureStore.listDisclosures();
        try {
          const out = await runAdminReviewChat({
            message: body.message,
            history: body.history,
            products,
            reviews,
            orders,
            disclosures,
            adminDisplayName: user.displayName,
          });
          return sendJson(res, 200, out);
        } catch (chatErr) {
          const statusCode =
            chatErr && typeof chatErr === 'object' && 'statusCode' in chatErr
              ? Number(chatErr.statusCode)
              : 500;
          return sendJson(res, statusCode, {
            error: chatErr instanceof Error ? chatErr.message : 'Admin review chat failed.',
          });
        }
      }

      if (method === 'GET' && path === '/api/reviews') {
        const productIdFilter = String(url.searchParams.get('productId') || '').trim();
        const productRows = db.prepare('SELECT id, generated_title, product_name_input, is_published FROM products').all();
        const productMap = new Map(productRows.map((r) => [r.id, r]));
        const allRows = productIdFilter
          ? db.prepare('SELECT * FROM reviews WHERE product_id = ? ORDER BY created_at DESC').all(productIdFilter)
          : db.prepare('SELECT * FROM reviews ORDER BY created_at DESC').all();
        const reviews = allRows
          .map(rowToReview)
          .filter((r) => {
            const p = productMap.get(r.productId);
            if (!p) return false;
            if (user.role === 'admin') return true;
            return Boolean(p.is_published) && r.status === 'published';
          })
          .map((r) => {
            const p = productMap.get(r.productId);
            return {
              ...r,
              productTitle: p?.generated_title || p?.product_name_input || r.productId,
            };
          });
        return sendJson(res, 200, { reviews });
      }

      const productReviewMatch = /^\/api\/products\/([^/]+)\/reviews$/.exec(path);
      if (productReviewMatch && method === 'POST') {
        const productId = decodeURIComponent(productReviewMatch[1]);
        const prodRow = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
        if (!prodRow || (!prodRow.is_published && user.role !== 'admin')) {
          return sendJson(res, 404, { error: 'Product not found.' });
        }
        const body = await readJsonBody(req);
        const rating = Math.round(Number(body.rating || 0));
        const comment = String(body.comment || '').trim();
        if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
          return sendJson(res, 400, { error: 'Rating must be between 1 and 5 stars.' });
        }
        if (comment.length < 3 || comment.length > 1200) {
          return sendJson(res, 400, { error: 'Review comment must be between 3 and 1200 characters.' });
        }
        const userOrders = db
          .prepare('SELECT items_json FROM orders WHERE user_id = ?')
          .all(user.id)
          .map((o) => JSON.parse(o.items_json));
        const verifiedPurchase = userOrders.some((items) =>
          Array.isArray(items) && items.some((i) => i.productId === productId)
        );
        const now = new Date().toISOString();
        const id = `rev-${crypto.randomBytes(6).toString('hex')}`;
        db.prepare(`
          INSERT INTO reviews (
            id, product_id, user_id, username, display_name, rating, comment,
            verified_purchase, admin_reply, admin_replied_at, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'published', ?, ?)
        `).run(
          id,
          productId,
          user.id,
          user.username,
          user.displayName,
          rating,
          comment,
          verifiedPurchase ? 1 : 0,
          now,
          now
        );
        const created = db.prepare('SELECT * FROM reviews WHERE id = ?').get(id);
        return sendJson(res, 201, {
          review: {
            ...rowToReview(created),
            productTitle: prodRow.generated_title || prodRow.product_name_input,
          },
        });
      }

      if (path.startsWith('/api/admin/reviews/')) {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const reviewId = decodeURIComponent(path.slice('/api/admin/reviews/'.length));
        const existing = db.prepare('SELECT * FROM reviews WHERE id = ?').get(reviewId);
        if (!existing) {
          return sendJson(res, 404, { error: 'Review not found.' });
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const nextReply =
            body.adminReply !== undefined
              ? String(body.adminReply || '').trim().slice(0, 1200) || null
              : existing.admin_reply;
          const nextStatus =
            body.status === 'published' || body.status === 'hidden'
              ? body.status
              : existing.status;
          const now = new Date().toISOString();
          const repliedAt =
            body.adminReply !== undefined
              ? nextReply
                ? now
                : null
              : existing.admin_replied_at;
          db.prepare(
            'UPDATE reviews SET admin_reply = ?, admin_replied_at = ?, status = ?, updated_at = ? WHERE id = ?'
          ).run(nextReply, repliedAt, nextStatus, now, reviewId);
          const updated = db.prepare('SELECT * FROM reviews WHERE id = ?').get(reviewId);
          const prod = db.prepare('SELECT generated_title, product_name_input FROM products WHERE id = ?').get(updated.product_id);
          return sendJson(res, 200, {
            review: {
              ...rowToReview(updated),
              productTitle: prod?.generated_title || prod?.product_name_input || updated.product_id,
            },
          });
        }
        if (method === 'DELETE') {
          db.prepare('DELETE FROM reviews WHERE id = ?').run(reviewId);
          return sendJson(res, 200, { ok: true });
        }
      }

      // ---- IMAGE TRANSPARENCY & DISCLOSURES ----
      if (path.startsWith('/api/disclosures') || path.startsWith('/api/admin/disclosures')) {
        const handled = await handleDisclosureRoute({
          method,
          pathName: path,
          url,
          req,
          res,
          user,
          readBody: readJsonBody,
          store: disclosureStore,
          customDetector,
          mediaStorage: studioMediaStorage,
        });
        if (handled) return;
      }

      // ---- PRODUCTS ----
      if (method === 'GET' && path === '/api/products') {
        const rows =
          user.role === 'admin'
            ? db.prepare('SELECT * FROM products ORDER BY rowid DESC').all()
            : db
                .prepare('SELECT * FROM products WHERE is_published = 1 ORDER BY rowid DESC')
                .all();
        const products = await syncProductDisclosures({
          store: disclosureStore,
          products: rows.map(rowToProduct),
          actorUser: user,
          customDetector,
          mediaStorage: studioMediaStorage,
        });
        return sendJson(res, 200, { products });
      }

      if (method === 'POST' && path === '/api/products') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const p = await readJsonBody(req);
        const id = String(p.id || `product-${Date.now()}`);
        const priceCents =
          typeof p.priceCents === 'number' && p.priceCents >= 0
            ? Math.round(p.priceCents)
            : parsePriceToCents(p.askingPrice);
        const stockQty =
          typeof p.stockQty === 'number' && p.stockQty >= 0 ? Math.floor(p.stockQty) : 1;

        db.prepare(`
          INSERT INTO products (
            id, product_name_input, seller_notes, asking_price, price_cents, stock_qty,
            marketplace, tone, images_json, generated_title, generated_description,
            generated_category, generated_tags_json, attributes_json, suggested_price_range,
            authenticity_json, draft_status, is_published, is_edited, extra_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          String(p.productNameInput || 'New Product'),
          String(p.sellerNotes || ''),
          String(p.askingPrice || '₹0.00'),
          priceCents,
          stockQty,
          String(p.marketplace || 'shopify'),
          String(p.tone || 'balanced'),
          JSON.stringify(Array.isArray(p.images) ? p.images : []),
          String(p.generatedTitle || 'New Product Listing'),
          String(p.generatedDescription || ''),
          String(p.generatedCategory || 'Featured Catalog'),
          JSON.stringify(Array.isArray(p.generatedTags) ? p.generatedTags : []),
          JSON.stringify(Array.isArray(p.attributes) ? p.attributes : []),
          String(p.suggestedPriceRange || '₹3,800 – ₹7,999'),
          JSON.stringify(p.authenticity || {}),
          String(p.draftStatus || 'draft'),
          p.isPublished ? 1 : 0,
          p.isEdited ? 1 : 0,
          JSON.stringify(extractProductExtra(p)),
          String(p.updatedAt || 'Just now')
        );

        const created = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
        const [hydratedCreated] = await syncProductDisclosures({
          store: disclosureStore,
          products: [rowToProduct(created)],
          actorUser: user,
          customDetector,
          mediaStorage: studioMediaStorage,
        });
        return sendJson(res, 201, { product: hydratedCreated });
      }

      if (path.startsWith('/api/products/')) {
        const productId = decodeURIComponent(path.slice('/api/products/'.length));
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }

        const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
        if (!existing) {
          return sendJson(res, 404, { error: 'Product not found.' });
        }

        if (method === 'PUT') {
          const p = await readJsonBody(req);
          const askingPrice = p.askingPrice !== undefined ? String(p.askingPrice) : existing.asking_price;
          const priceCents =
            typeof p.priceCents === 'number' && p.priceCents >= 0
              ? Math.round(p.priceCents)
              : p.askingPrice !== undefined
              ? parsePriceToCents(askingPrice)
              : existing.price_cents;
          const stockQty =
            typeof p.stockQty === 'number' && p.stockQty >= 0
              ? Math.floor(p.stockQty)
              : existing.stock_qty;

          const mergedExtra = {
            ...rowToProduct(existing),
            ...p,
          };
          db.prepare(`
            UPDATE products SET
              product_name_input = ?,
              seller_notes = ?,
              asking_price = ?,
              price_cents = ?,
              stock_qty = ?,
              marketplace = ?,
              tone = ?,
              images_json = ?,
              generated_title = ?,
              generated_description = ?,
              generated_category = ?,
              generated_tags_json = ?,
              attributes_json = ?,
              suggested_price_range = ?,
              authenticity_json = ?,
              draft_status = ?,
              is_published = ?,
              is_edited = ?,
              extra_json = ?,
              updated_at = ?
            WHERE id = ?
          `).run(
            p.productNameInput !== undefined ? String(p.productNameInput) : existing.product_name_input,
            p.sellerNotes !== undefined ? String(p.sellerNotes) : existing.seller_notes,
            askingPrice,
            priceCents,
            stockQty,
            p.marketplace !== undefined ? String(p.marketplace) : existing.marketplace,
            p.tone !== undefined ? String(p.tone) : existing.tone,
            p.images !== undefined ? JSON.stringify(p.images) : existing.images_json,
            p.generatedTitle !== undefined ? String(p.generatedTitle) : existing.generated_title,
            p.generatedDescription !== undefined ? String(p.generatedDescription) : existing.generated_description,
            p.generatedCategory !== undefined ? String(p.generatedCategory) : existing.generated_category,
            p.generatedTags !== undefined ? JSON.stringify(p.generatedTags) : existing.generated_tags_json,
            p.attributes !== undefined ? JSON.stringify(p.attributes) : existing.attributes_json,
            p.suggestedPriceRange !== undefined ? String(p.suggestedPriceRange) : existing.suggested_price_range,
            p.authenticity !== undefined ? JSON.stringify(p.authenticity) : existing.authenticity_json,
            p.draftStatus !== undefined ? String(p.draftStatus) : existing.draft_status,
            p.isPublished !== undefined ? (p.isPublished ? 1 : 0) : existing.is_published,
            p.isEdited !== undefined ? (p.isEdited ? 1 : 0) : existing.is_edited,
            JSON.stringify(extractProductExtra(mergedExtra)),
            p.updatedAt !== undefined ? String(p.updatedAt) : 'Just now',
            productId
          );

          const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
          const [hydratedUpdated] = await syncProductDisclosures({
            store: disclosureStore,
            products: [rowToProduct(updated)],
            actorUser: user,
            customDetector,
            mediaStorage: studioMediaStorage,
          });
          return sendJson(res, 200, { product: hydratedUpdated });
        }

        if (method === 'DELETE') {
          db.prepare('DELETE FROM products WHERE id = ?').run(productId);
          return sendJson(res, 200, { ok: true });
        }
      }

      // ---- ORDERS ----
      // ---- ORDERS & AUTOMATED FULFILMENT + GMAIL NOTIFICATIONS ----
      if (method === 'GET' && path === '/api/orders/gmail-status') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        return sendJson(res, 200, getGmailConfigStatus());
      }

      if (method === 'POST' && path === '/api/orders/automate') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const rows = db.prepare('SELECT * FROM orders ORDER BY created_at ASC').all();
        const loadedOrders = rows.map(rowToOrder);
        const { progressed, emailLogs } = await runAutomatedFulfilmentCycle({
          orders: loadedOrders,
          forceAdvance: true,
        });
        const updateStmt = db.prepare(
          'UPDATE orders SET status = ?, metadata_json = ? WHERE id = ?'
        );
        for (const o of loadedOrders) {
          if (progressed.some((p) => p.orderId === o.id)) {
            const { id, userId, username, items, totalCents, shippingName, shippingAddress, status, createdAt, ...meta } = o;
            updateStmt.run(status, JSON.stringify(meta), id);
          }
        }
        return sendJson(res, 200, {
          progressedCount: progressed.length,
          progressed,
          emailLogs,
          orders: [...loadedOrders].reverse().map(ensureOrderLogistics),
          gmailConfigured: getGmailConfigStatus().configured,
        });
      }

      if (method === 'GET' && path === '/api/orders') {
        const rows =
          user.role === 'admin'
            ? db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all()
            : db
                .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
                .all(user.id);
        const loaded = rows.map(rowToOrder);
        const { progressed } = await runAutomatedFulfilmentCycle({
          orders: loaded,
          forceAdvance: false,
        });
        if (progressed.length > 0) {
          const updateStmt = db.prepare(
            'UPDATE orders SET status = ?, metadata_json = ? WHERE id = ?'
          );
          for (const o of loaded) {
            if (progressed.some((p) => p.orderId === o.id)) {
              const { id, userId, username, items, totalCents, shippingName, shippingAddress, status, createdAt, ...meta } = o;
              updateStmt.run(status, JSON.stringify(meta), id);
            }
          }
        }
        return sendJson(res, 200, { orders: loaded.map(ensureOrderLogistics) });
      }

      if (method === 'POST' && path === '/api/orders') {
        const body = await readJsonBody(req);
        const requestedItems = Array.isArray(body.items) ? body.items : [];
        const shippingName = String(body.shippingName || user.displayName || '').trim();
        const shippingAddress = String(body.shippingAddress || '').trim();
        const customerEmail = String(body.customerEmail || '').trim();
        const autoFulfill = body.autoFulfill !== false;

        if (requestedItems.length === 0) {
          return sendJson(res, 400, { error: 'Cart is empty.' });
        }
        if (!shippingName || !shippingAddress) {
          return sendJson(res, 400, { error: 'Shipping name and address are required.' });
        }

        db.exec('BEGIN IMMEDIATE;');
        try {
          let totalCents = 0;
          const resolvedItems = [];

          for (const entry of requestedItems) {
            const productId = String(entry.productId || '');
            const qty = Math.floor(Number(entry.quantity || 0));
            if (!productId || !Number.isFinite(qty) || qty < 1) {
              throw new Error('INVALID_ITEM');
            }

            const row = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
            if (!row || !row.is_published) {
              throw new Error(`UNAVAILABLE:${productId}`);
            }
            if (row.stock_qty < qty) {
              throw new Error(`OUT_OF_STOCK:${row.generated_title}`);
            }

            const unitPriceCents = row.price_cents > 0 ? row.price_cents : parsePriceToCents(row.asking_price);
            const lineTotalCents = unitPriceCents * qty;
            totalCents += lineTotalCents;

            db.prepare('UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?').run(qty, productId);

            const images = JSON.parse(row.images_json);
            const cover = images.find((i) => i.isPrimary) || images[0];

            resolvedItems.push({
              productId,
              title: row.generated_title,
              quantity: qty,
              unitPriceCents,
              lineTotalCents,
              imageUrl: cover?.url || '',
            });
          }

          const orderId = `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          const createdAt = new Date().toISOString();
          const logistics = buildOrderLogistics({
            orderId,
            shippingAddress,
            customerEmail,
            autoFulfill,
            createdAt,
          });

          db.prepare(`
            INSERT INTO orders (id, user_id, username, items_json, total_cents, shipping_name, shipping_address, status, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            orderId,
            user.id,
            user.username,
            JSON.stringify(resolvedItems),
            totalCents,
            shippingName,
            shippingAddress,
            'Confirmed',
            JSON.stringify(logistics),
            createdAt
          );

          db.exec('COMMIT;');
          const createdRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
          let createdOrder = rowToOrder(createdRow);
          if (createdOrder.customerEmail) {
            const emailResult = await sendOrderStatusGmail({
              order: createdOrder,
              recipientEmail: createdOrder.customerEmail,
            });
            logistics.emailNotifications.push(emailResult);
            db.prepare('UPDATE orders SET metadata_json = ? WHERE id = ?').run(
              JSON.stringify(logistics),
              orderId
            );
            createdOrder = { ...createdOrder, emailNotifications: logistics.emailNotifications };
          }
          return sendJson(res, 201, { order: createdOrder });
        } catch (err) {
          db.exec('ROLLBACK;');
          const msg = err instanceof Error ? err.message : '';
          if (msg.startsWith('OUT_OF_STOCK:')) {
            return sendJson(res, 409, { error: `Insufficient stock for ${msg.slice(13)}.` });
          }
          if (msg.startsWith('UNAVAILABLE:')) {
            return sendJson(res, 400, { error: 'One or more items are no longer available for purchase.' });
          }
          return sendJson(res, 400, { error: 'Invalid order items.' });
        }
      }

      if (method === 'PATCH' && path.startsWith('/api/orders/')) {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const orderId = decodeURIComponent(path.slice('/api/orders/'.length));
        const body = await readJsonBody(req);
        const nextStatus = body.status !== undefined ? String(body.status || '') : undefined;
        if (nextStatus !== undefined && !['Confirmed', 'Packed', 'Shipped', 'Delivered'].includes(nextStatus)) {
          return sendJson(res, 400, { error: 'Invalid order status.' });
        }
        const existingRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
        if (!existingRow) {
          return sendJson(res, 404, { error: 'Order not found.' });
        }
        const { order: updated, emailResult } = await applyOrderStatusTransition({
          order: rowToOrder(existingRow),
          nextStatus,
          note: body.note ? String(body.note).slice(0, 240) : undefined,
          autoFulfill: typeof body.autoFulfill === 'boolean' ? body.autoFulfill : undefined,
          customerEmail: body.customerEmail,
          automated: false,
        });
        const { id, userId, username, items, totalCents, shippingName, shippingAddress, status, createdAt, ...meta } = updated;
        db.prepare('UPDATE orders SET status = ?, metadata_json = ? WHERE id = ?').run(
          status,
          JSON.stringify(meta),
          orderId
        );
        return sendJson(res, 200, { order: updated, emailResult });
      }

      // ---- ADMIN USER MANAGEMENT ----
      if (method === 'GET' && path === '/api/users') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const rows = db
          .prepare('SELECT id, username, display_name, role, created_at FROM users ORDER BY id ASC')
          .all();
        return sendJson(res, 200, {
          users: rows.map((r) => ({
            id: r.id,
            username: r.username,
            displayName: r.display_name,
            role: r.role,
            createdAt: r.created_at,
          })),
        });
      }

      if (method === 'PATCH' && path.startsWith('/api/users/') && path.endsWith('/role')) {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const targetId = Number(path.slice('/api/users/'.length, -'/role'.length));
        if (!Number.isFinite(targetId)) {
          return sendJson(res, 400, { error: 'Invalid user ID.' });
        }
        if (targetId === user.id) {
          return sendJson(res, 400, { error: 'You cannot change your own admin role.' });
        }
        const body = await readJsonBody(req);
        const role = String(body.role || '');
        if (role !== 'admin' && role !== 'user') {
          return sendJson(res, 400, { error: 'Role must be admin or user.' });
        }
        const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
        if (!existing) {
          return sendJson(res, 404, { error: 'User not found.' });
        }
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, targetId);
        const updated = db
          .prepare('SELECT id, username, display_name, role, created_at FROM users WHERE id = ?')
          .get(targetId);
        return sendJson(res, 200, {
          user: {
            id: updated.id,
            username: updated.username,
            displayName: updated.display_name,
            role: updated.role,
            createdAt: updated.created_at,
          },
        });
      }

      if (method === 'DELETE' && path.startsWith('/api/users/')) {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const targetId = Number(path.slice('/api/users/'.length));
        if (!Number.isFinite(targetId)) {
          return sendJson(res, 400, { error: 'Invalid user ID.' });
        }
        if (targetId === user.id) {
          return sendJson(res, 400, { error: 'You cannot delete your own active admin account.' });
        }
        const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
        if (!existing) {
          return sendJson(res, 404, { error: 'User not found.' });
        }
        db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
        return sendJson(res, 200, { ok: true });
      }

      // ---- ADMIN IMAGE GENERATION AGENT ----
      if (method === 'POST' && path === '/api/admin/image-agent') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const body = await readJsonBody(req, 20 * 1024 * 1024);
        try {
          const out = await runImageGenerationAgent({
            prompt: body.prompt,
            referenceImages: body.referenceImages,
            history: body.history,
          });
          return sendJson(res, 200, out);
        } catch (agentErr) {
          const statusCode =
            agentErr && typeof agentErr === 'object' && 'statusCode' in agentErr
              ? Number(agentErr.statusCode)
              : 502;
          return sendJson(res, statusCode, {
            error: agentErr instanceof Error ? agentErr.message : 'Image generation failed.',
          });
        }
      }

      // ---- ADMIN GEMINI IMAGE PROCESSING ----
      if (method === 'POST' && path === '/api/admin/image-process') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const rate = checkStudioRateLimit(user.id, 'image_process');
        if (!rate.allowed) {
          return sendJson(
            res,
            429,
            { error: `Too many image processing requests. Retry in ${rate.retryAfterSec}s.` },
            { 'Retry-After': String(rate.retryAfterSec) }
          );
        }
        const body = await readJsonBody(req, 20 * 1024 * 1024);
        try {
          const analysis = await analyzeImageForProcessing({
            dataUrl: body.dataUrl,
            imageUrl: body.imageUrl,
            fileName: body.fileName,
            goal: body.goal,
            productContext: body.productContext,
            studioStore,
            mediaStorage: studioMediaStorage,
          });
          return sendJson(res, 200, { analysis });
        } catch (procErr) {
          const statusCode =
            procErr && typeof procErr === 'object' && 'statusCode' in procErr
              ? Number(procErr.statusCode)
              : 502;
          return sendJson(res, statusCode, {
            error: procErr instanceof Error ? procErr.message : 'Image processing failed.',
          });
        }
      }

      // ---- ADMIN IMAGE ORIGIN CLASSIFIER ----
      if (method === 'POST' && path === '/api/admin/classify-image') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const body = await readJsonBody(req, 15 * 1024 * 1024);
        const result = await classifyImageOrigin({
          dataUrl: body.dataUrl,
          fileName: body.fileName,
        });
        return sendJson(res, 200, result);
      }

      // ---- ADMIN SHOPIFY CSV SIGNED URL MAPPER ----
      if (method === 'POST' && path === '/api/admin/shopify/prepare-csv') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const body = await readJsonBody(req);
        const productIds = Array.isArray(body.productIds) ? body.productIds : [];
        const rows = db.prepare('SELECT * FROM products').all().map(rowToProduct);
        const selectedProducts =
          productIds.length > 0 ? rows.filter((p) => productIds.includes(p.id)) : rows;
        const signedUrlMap = prepareShopifyCsvImageMap({
          products: selectedProducts,
          origin: String(body.origin || ''),
        });
        return sendJson(res, 200, { signedUrlMap });
      }

      // ---- ADMIN SHOPIFY EXPORT ----
      if (method === 'POST' && path === '/api/admin/export-shopify') {
        if (user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin privileges required.' });
        }
        const body = await readJsonBody(req, 20 * 1024 * 1024);
        const productIds = Array.isArray(body.productIds) ? body.productIds : [];
        const rows = db.prepare('SELECT * FROM products').all().map(rowToProduct);
        const selectedProducts =
          productIds.length > 0 ? rows.filter((p) => productIds.includes(p.id)) : rows;

        try {
          const out = await exportProductsToShopify({
            storeDomain: body.storeDomain,
            accessToken: body.accessToken,
            products: selectedProducts,
            publishStatus: body.publishStatus,
          });
          return sendJson(res, 200, out);
        } catch (expErr) {
          const statusCode =
            expErr && typeof expErr === 'object' && 'statusCode' in expErr
              ? Number(expErr.statusCode)
              : 502;
          return sendJson(res, statusCode, {
            error: expErr instanceof Error ? expErr.message : 'Shopify export failed.',
          });
        }
      }

      return sendJson(res, 404, { error: 'Endpoint not found.' });
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_JSON') {
        return sendJson(res, 400, { error: 'Malformed JSON body.' });
      }
      if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { error: 'Payload too large.' });
      }
      console.error('Server error:', err);
      return sendJson(res, 500, { error: 'Internal server error.' });
    }
  };
}
