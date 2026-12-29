import crypto from 'node:crypto';
import { runAdminReviewChat, runCustomerSupportChat } from '../server/customerChat.mjs';
import { checkStudioRateLimit } from '../server/studioSecurity.mjs';
import { handleDisclosureRoute, syncProductDisclosures } from '../server/disclosureRoutes.mjs';
import { createStateDisclosureStore } from '../server/disclosureStore.mjs';
import { getGmailConfigStatus, sendOrderStatusGmail } from '../server/emailNotifier.mjs';
import { createStateGmailStore } from '../server/gmailManager.mjs';
import {
  handleAuthenticatedOverhaulRoute,
  handlePublicOverhaulRoute,
} from '../server/overhaulRoutes.mjs';
import { runImageGenerationAgent } from '../server/imageAgent.mjs';
import { classifyImageOrigin } from '../server/imageClassifier.mjs';
import { analyzeImageForProcessing } from '../server/imageProcessor.mjs';
import {
  applyOrderStatusTransition,
  ensureOrderLogistics,
  prepareShopifyCsvImageMap,
  runAutomatedFulfilmentCycle,
  servePublishedProductImage,
} from '../server/orderAutomation.mjs';
import { HttpError } from '../server/httpError.mjs';
import {
  beginLoginAttempt,
  createMemoryCounters,
  createRedisCounters,
} from '../server/loginLimiter.mjs';
import { getAuthSecret, hasAuthSecret } from '../server/runtimeEnv.mjs';
import { prepareOrder } from '../server/services/orders.mjs';
import { prepareProductImages, toShopperProduct } from '../server/services/imageRights.mjs';
import { applyProductPatch, buildProductRecord } from '../server/services/products.mjs';
import {
  getRedisCommand,
  getStorageStatus,
  openState,
  transaction,
} from '../server/stateStore.mjs';
import { exportProductsToShopify } from '../server/shopifyExport.mjs';
import { createStudioGeminiService } from '../server/studioGemini.mjs';
import { createStudioMediaStorage } from '../server/studioMedia.mjs';
import { handleStudioRoute } from '../server/studioRoutes.mjs';
import { getSerpApiKey } from '../server/services/serpApiImages.mjs';
import { getMcpDiscoveryMetadata, handleMcpJsonRpc } from '../server/mcpServer.mjs';
import { handlePlatformAdminRoute } from '../server/platformRoutes.mjs';
import {
  createStateStorefrontDesignStore,
  handleStorefrontDesignRoute,
} from '../server/services/storefrontDesign.mjs';
import {
  buildGoogleSignInUrl,
  exchangeGoogleAuthCode,
  getGoogleOAuthConfig,
  getGoogleRedirectUri,
} from '../server/googleAuth.mjs';
import { createStateStudioStore } from '../server/studioStore.mjs';
import { createStateWorkflowStore } from '../server/services/workflowStore.mjs';
import { createStateBatchStore } from '../server/services/batchStore.mjs';
import { handleBulkBatchRoute } from '../server/bulkBatchRoutes.mjs';

const COOKIE_NAME = 'cg_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const loginCounters = createMemoryCounters();

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function signToken(user) {
  const payload = {
    uid: user.id,
    username: user.username,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload || typeof payload.uid !== 'number' || payload.exp <= Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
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

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    return JSON.parse(req.body || '{}');
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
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

/** The exact body bytes, or null when something upstream has already consumed them. */
async function readRawBodyText(req) {
  if (typeof req.rawBody === 'string' || Buffer.isBuffer(req.rawBody)) return String(req.rawBody);
  if (req.readableEnded || req.readableDidRead) return null;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

/** Vercel sets x-real-ip itself; anywhere else the header could be forged. */
function getClientAddress(req) {
  const forwarded = process.env.VERCEL ? req.headers['x-real-ip'] : null;
  return String(forwarded || req.socket?.remoteAddress || 'unknown');
}

function resolveApiPath(req) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const routeParam = url.searchParams.get('route');
  if (routeParam !== null) {
    const cleaned = routeParam.replace(/^\/+/, '');
    return `/api/${cleaned}`;
  }
  return url.pathname;
}

function sanitizeUser(u) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
  };
}

export default async function handler(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  const pathName = resolveApiPath(req);

  if (method === 'GET' && pathName === '/api/health') {
    await openState().catch(() => null);
    const storage = getStorageStatus();
    return sendJson(res, 200, {
      ok: true,
      storageMode: storage.mode,
      kvWarning: storage.warning,
      stateLock: storage.lock,
      authSecretConfigured: hasAuthSecret(),
      photoSearchConfigured: Boolean(getSerpApiKey()),
      geminiConfigured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
    });
  }

  try {
    getAuthSecret(); // Fails here, before any data is read, when production has no secret.
    const { state, commit } = await openState();
    const storageMode = getStorageStatus().mode;

    // Optional private env-configured admin (set only in private Vercel/server env)
    const envAdminUser = String(process.env.ADMIN_USERNAME || '').trim();
    const envAdminPass = String(process.env.ADMIN_PASSWORD || '');
    const envAdminDisplay = String(process.env.ADMIN_DISPLAY_NAME || 'Catalog Admin').trim();
    if (envAdminUser && envAdminPass.length >= 6) {
      const isEnvAdmin = (u) => u.username.toLowerCase() === envAdminUser.toLowerCase();
      const displayChanged = (u) =>
        Boolean(process.env.ADMIN_DISPLAY_NAME) && u.displayName !== envAdminDisplay;
      const current = state.users.find(isEnvAdmin);
      if (!current || current.role !== 'admin' || displayChanged(current)) {
        const passwordHash = current ? null : hashPassword(envAdminPass);
        state.users = await transaction((latest) => {
          const existing = latest.users.find(isEnvAdmin);
          if (existing) {
            existing.role = 'admin';
            if (displayChanged(existing)) existing.displayName = envAdminDisplay;
          } else {
            latest.users.push({
              id: latest.nextUserId++,
              username: envAdminUser,
              passwordHash: passwordHash || hashPassword(envAdminPass),
              displayName: envAdminDisplay,
              role: 'admin',
              createdAt: new Date().toISOString(),
            });
          }
          return latest.users;
        });
      }
    }

    const getAuthUser = () => {
      const token = getSessionToken(req);
      const claims = verifyToken(token);
      if (!claims) return null;
      const found = state.users.find((u) => u.id === claims.uid);
      return found ? sanitizeUser(found) : null;
    };

    // ---- CATALOG GENIUS MCP SERVER (Streamable HTTP / JSON-RPC 2.0) ----
    if (pathName === '/api/mcp') {
      if (method === 'GET') {
        const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
        const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim();
        return sendJson(res, 200, getMcpDiscoveryMetadata(host ? `${proto}://${host}` : ''));
      }
      if (method === 'POST') {
        const mcpUser = getAuthUser();
        const rpcPayload = await readJsonBody(req);
        const rpcRes = await handleMcpJsonRpc(rpcPayload, {
          user: mcpUser,
          listAllProducts: async () => [...state.products].reverse(),
        });
        return sendJson(res, rpcRes.status, rpcRes.body);
      }
    }

    // ---- GOOGLE OAUTH 2.0 SIGN-IN ----
    if (method === 'GET' && pathName === '/api/auth/google/status') {
      const { configured } = getGoogleOAuthConfig();
      return sendJson(res, 200, {
        configured,
        redirectUri: getGoogleRedirectUri(req),
        requiredEnvVars: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      });
    }

    if (method === 'GET' && pathName === '/api/auth/google/start') {
      try {
        const authUrl = buildGoogleSignInUrl(req);
        res.writeHead(302, { Location: authUrl });
        res.end();
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google OAuth not configured.';
        res.writeHead(302, { Location: `/?auth_error=${encodeURIComponent(msg)}` });
        res.end();
        return;
      }
    }

    if (method === 'GET' && pathName === '/api/auth/google/callback') {
      const code = url.searchParams.get('code');
      const errParam = url.searchParams.get('error');
      if (errParam || !code) {
        res.writeHead(302, {
          Location: `/?auth_error=${encodeURIComponent(errParam || 'Google sign-in canceled.')}`,
        });
        res.end();
        return;
      }
      try {
        const profile = await exchangeGoogleAuthCode({
          code,
          redirectUri: getGoogleRedirectUri(req),
        });
        const cleanUsername = profile.email.replace(/[^a-zA-Z0-9_.@-]/g, '_').slice(0, 40);
        const passwordHash = hashPassword(crypto.randomBytes(24).toString('hex'));
        const user = await transaction((latest) => {
          const existing = latest.users.find(
            (u) => u.username.toLowerCase() === cleanUsername.toLowerCase()
          );
          if (existing) return existing;
          const created = {
            id: latest.nextUserId++,
            username: cleanUsername,
            passwordHash,
            displayName: profile.name || cleanUsername,
            role: 'user',
            createdAt: new Date().toISOString(),
          };
          latest.users.push(created);
          return created;
        });
        const token = signToken(user);
        res.writeHead(302, {
          Location: `/?oauth_token=${encodeURIComponent(token)}`,
        });
        res.end();
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google authentication failed.';
        res.writeHead(302, { Location: `/?auth_error=${encodeURIComponent(msg)}` });
        res.end();
        return;
      }
    }

    // ---- AUTH ----
    if (method === 'GET' && pathName === '/api/auth/session') {
      const user = getAuthUser();
      return sendJson(res, 200, { user, storageMode });
    }

    if (method === 'POST' && pathName === '/api/auth/register') {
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
        return sendJson(res, 400, { error: 'Password must be at least 6 characters long.' });
      }
      const passwordHash = hashPassword(password);
      const newUser = await transaction((latest) => {
        if (latest.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
          throw new HttpError(409, 'That username is already taken.');
        }
        const created = {
          id: latest.nextUserId++,
          username,
          passwordHash,
          displayName,
          role: 'user',
          createdAt: new Date().toISOString(),
        };
        latest.users.push(created);
        return created;
      });

      const user = sanitizeUser(newUser);
      const token = signToken(user);
      return sendJson(
        res,
        201,
        { user, token },
        { 'Set-Cookie': createSessionCookie(token, false, req) }
      );
    }

    if (method === 'POST' && pathName === '/api/auth/login') {
      const body = await readJsonBody(req);
      const username = String(body.username || '').trim();
      const password = String(body.password || '');

      if (!username || !password) {
        return sendJson(res, 400, { error: 'Username and password are required.' });
      }

      const redis = getRedisCommand();
      const attempt = await beginLoginAttempt(
        redis ? createRedisCounters(redis, loginCounters) : loginCounters,
        { address: getClientAddress(req), username }
      );
      if (!attempt.allowed) {
        return sendJson(
          res,
          429,
          { error: `Too many sign-in attempts. Try again in ${Math.ceil(attempt.retryAfterSec / 60)} min.` },
          { 'Retry-After': String(attempt.retryAfterSec) }
        );
      }
      const found = state.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
      if (!found || !verifyPassword(password, found.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid username or password.' });
      }
      await attempt.succeeded();

      const user = sanitizeUser(found);
      const token = signToken(user);
      return sendJson(
        res,
        200,
        { user, token },
        { 'Set-Cookie': createSessionCookie(token, false, req) }
      );
    }

    if (method === 'POST' && pathName === '/api/auth/logout') {
      return sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': createSessionCookie('', true, req) }
      );
    }

    if (method === 'GET' && pathName === '/api/auth/me') {
      const user = getAuthUser();
      if (!user) return sendJson(res, 401, { error: 'Not authenticated.' });
      return sendJson(res, 200, { user });
    }

    const studioMediaStorage = createStudioMediaStorage();
    const disclosureStore = createStateDisclosureStore(state, commit);

    // ---- PUBLIC MEDIA FOR PUBLISHED PRODUCTS (Shopify CSV & Storefront) ----
    const prodMediaMatch = /^\/api\/media\/product\/([^/]+)\/([^/]+)$/.exec(pathName);
    if (method === 'GET' && prodMediaMatch) {
      const prod = state.products.find((p) => p.id === decodeURIComponent(prodMediaMatch[1]));
      return servePublishedProductImage({
        req,
        res,
        product: prod,
        imageId: decodeURIComponent(prodMediaMatch[2]),
      });
    }

    if (method === 'GET' && pathName.startsWith('/api/studio/media/')) {
      const optionalUser = getAuthUser();
      const studioStore = createStateStudioStore(state, commit);
      const studioGeminiService = createStudioGeminiService();
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const handled = await handleStudioRoute({
        method,
        pathName,
        url: urlObj,
        req,
        res,
        user: optionalUser,
        readBody: readJsonBody,
        store: studioStore,
        mediaStorage: studioMediaStorage,
        geminiService: studioGeminiService,
        disclosureStore,
      });
      if (handled) return;
    }

    const gmailStore = createStateGmailStore(state, commit);
    const urlObjPublic = new URL(req.url || '/', 'http://127.0.0.1');
    const publicOverhaulHandled = await handlePublicOverhaulRoute({
      method,
      pathName,
      url: urlObjPublic,
      req,
      res,
      readRawBody: () => readRawBodyText(req),
      gmailStore,
      sendJson,
    });
    if (publicOverhaulHandled) return;

    // ---- PROTECTED ROUTES ----
    const user = getAuthUser();
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }

    const designHandled = await handleStorefrontDesignRoute({
      method,
      pathName,
      req,
      res,
      user,
      readBody: readJsonBody,
      sendJson,
      store: createStateStorefrontDesignStore(state, commit),
    });
    if (designHandled) return;

    const settleImages = (args) =>
      prepareProductImages({ ...args, user, studioStore: createStateStudioStore(state, commit), products: state.products });

    const createProduct = async (input, { leaveOutRestricted = false } = {}) => {
      const incoming = Array.isArray(input?.images) ? input.images : [];
      const { images, leftOut } = await settleImages({ incoming, leaveOutRestricted });
      const product = buildProductRecord({ ...input, images });
      if (state.products.some((p) => p.id === product.id)) {
        throw new HttpError(409, 'A product with this ID already exists.');
      }
      state.products.push(product);
      await commit();
      const [hydrated] = await syncProductDisclosures({
        store: disclosureStore,
        products: [product],
        actorUser: user,
        mediaStorage: studioMediaStorage,
      });
      return leftOut.length ? { ...hydrated, photosLeftOut: leftOut } : hydrated;
    };

    const updateProduct = async (productId, patch, { leaveOutRestricted = false } = {}) => {
      const find = () => {
        const index = state.products.findIndex((p) => p.id === productId);
        if (index === -1) throw new HttpError(404, 'Product not found.');
        return index;
      };
      const { images: incoming, ...fields } = patch || {};
      let leftOut = [];
      if (Array.isArray(incoming)) {
        ({ images: fields.images, leftOut } = await settleImages({
          existing: state.products[find()].images,
          incoming,
          leaveOutRestricted,
        }));
      }
      const idx = find();
      const updated = applyProductPatch(state.products[idx], fields);
      state.products[idx] = updated;
      await commit();
      const [hydrated] = await syncProductDisclosures({
        store: disclosureStore,
        products: [updated],
        actorUser: user,
        mediaStorage: studioMediaStorage,
      });
      return leftOut.length ? { ...hydrated, photosLeftOut: leftOut } : hydrated;
    };

    if (pathName.startsWith('/api/admin/bulk-batches')) {
      await handleBulkBatchRoute({
        method,
        pathName,
        req,
        res,
        user,
        readBody: readJsonBody,
        sendJson,
        services: {
          batchStore: createStateBatchStore(),
          workflowStore: createStateWorkflowStore(state),
          studioStore: createStateStudioStore(state, commit),
          mediaStorage: studioMediaStorage,
          geminiService: createStudioGeminiService(),
          disclosureStore,
          // A run can take minutes, so products are read again and not from this request's copy.
          listProducts: async () => [...(await openState()).state.products].reverse(),
          createProduct: (input) => createProduct(input, { leaveOutRestricted: true }),
          updateProduct: (id, patch) => updateProduct(id, patch, { leaveOutRestricted: true }),
        },
      });
      return;
    }

    // ---- AI PRODUCT STUDIO (Gemini SDK) ----
    if (pathName.startsWith('/api/studio/')) {
      const studioStore = createStateStudioStore(state, commit);
      const studioGeminiService = createStudioGeminiService();
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const handled = await handleStudioRoute({
        method,
        pathName,
        url: urlObj,
        req,
        res,
        user,
        readBody: readJsonBody,
        store: studioStore,
        mediaStorage: studioMediaStorage,
        geminiService: studioGeminiService,
        disclosureStore,
        workflowServices: {
          workflowStore: createStateWorkflowStore(state),
          createProduct,
          updateProduct,
        },
      });
      if (handled) return;
    }

    const overhaulHandled = await handleAuthenticatedOverhaulRoute({
      method,
      pathName,
      req,
      res,
      user,
      readBody: readJsonBody,
      gmailStore,
      sendJson,
      listReviewsForProduct: async (prodId) =>
        (Array.isArray(state.reviews) ? state.reviews : []).filter(
          (r) => r.productId === prodId && r.status === 'published'
        ),
      listAllProducts: async () => [...state.products].reverse(),
      createOrUpdateProduct: (prod) => createProduct(prod, { leaveOutRestricted: true }),
    });
    if (overhaulHandled) return;

    const platformHandled = await handlePlatformAdminRoute({
      method,
      pathName,
      req,
      res,
      user,
      readBody: readJsonBody,
      sendJson,
      state,
      saveState: commit,
      listAllProducts: async () => [...state.products].reverse(),
      createOrUpdateProduct: (prod) => createProduct(prod, { leaveOutRestricted: true }),
      updateProduct: (id, patch) => updateProduct(id, patch, { leaveOutRestricted: true }),
      restoreProductSnapshot: async (snapshot) => {
        const idx = state.products.findIndex((p) => p.id === snapshot.id);
        if (idx >= 0) {
          state.products[idx] = snapshot;
        } else {
          state.products.push(snapshot);
        }
        await commit();
        return snapshot;
      },
    });
    if (platformHandled) return;

    // ---- CUSTOMER AI SUPPORT ASSISTANT ----
    if (method === 'POST' && pathName === '/api/assistant/chat') {
      const rate = checkStudioRateLimit(user.id, 'customer_chat');
      if (!rate.allowed) {
        return sendJson(
          res,
          429,
          { error: `Too many chat messages. Try again in ${rate.retryAfterSec}s.` },
          { 'Retry-After': String(rate.retryAfterSec) }
        );
      }
      const body = await readJsonBody(req);
      const publishedProducts = await syncProductDisclosures({
        store: disclosureStore,
        products: [...state.products].reverse().filter((p) => Boolean(p.isPublished)),
        actorUser: user,
        mediaStorage: studioMediaStorage,
      });
      const customerOrders = [...state.orders]
        .reverse()
        .filter((o) => o.userId === user.id);
      const stateReviews = Array.isArray(state.reviews) ? state.reviews : [];
      const pubIds = new Set(publishedProducts.map((p) => p.id));
      const publishedReviews = [...stateReviews]
        .reverse()
        .filter((r) => pubIds.has(r.productId) && r.status === 'published');
      try {
        const out = await runCustomerSupportChat({
          message: body.message,
          history: body.history,
          publishedProducts,
          publishedReviews,
          customerOrders,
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
    if (method === 'POST' && pathName === '/api/admin/review-chat') {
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
      const body = await readJsonBody(req);
      const products = await syncProductDisclosures({
        store: disclosureStore,
        products: [...state.products].reverse(),
        actorUser: user,
        mediaStorage: studioMediaStorage,
      });
      const reviews = Array.isArray(state.reviews) ? [...state.reviews].reverse() : [];
      const orders = [...state.orders].reverse();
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

    if (method === 'GET' && pathName === '/api/reviews') {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const productIdFilter = String(urlObj.searchParams.get('productId') || '').trim();
      const productMap = new Map(state.products.map((p) => [p.id, p]));
      const allReviews = Array.isArray(state.reviews) ? [...state.reviews].reverse() : [];
      const reviews = allReviews
        .filter((r) => (!productIdFilter || r.productId === productIdFilter))
        .filter((r) => {
          const p = productMap.get(r.productId);
          if (!p) return false;
          if (user.role === 'admin') return true;
          return Boolean(p.isPublished) && r.status === 'published';
        })
        .map((r) => {
          const p = productMap.get(r.productId);
          return {
            ...r,
            productTitle: p?.generatedTitle || p?.productNameInput || r.productId,
          };
        });
      return sendJson(res, 200, { reviews });
    }

    const productReviewMatch = /^\/api\/products\/([^/]+)\/reviews$/.exec(pathName);
    if (productReviewMatch && method === 'POST') {
      const productId = decodeURIComponent(productReviewMatch[1]);
      const prod = state.products.find((p) => p.id === productId);
      if (!prod || (!prod.isPublished && user.role !== 'admin')) {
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
      const verifiedPurchase = state.orders.some(
        (o) => o.userId === user.id && Array.isArray(o.items) && o.items.some((i) => i.productId === productId)
      );
      const now = new Date().toISOString();
      const review = {
        id: `rev-${crypto.randomBytes(6).toString('hex')}`,
        productId,
        userId: user.id,
        username: user.username,
        displayName: user.displayName,
        rating,
        comment,
        verifiedPurchase,
        adminReply: null,
        adminRepliedAt: null,
        status: 'published',
        createdAt: now,
        updatedAt: now,
      };
      if (!Array.isArray(state.reviews)) {
        state.reviews = [];
      }
      state.reviews.push(review);
      await commit();
      return sendJson(res, 201, {
        review: {
          ...review,
          productTitle: prod.generatedTitle || prod.productNameInput,
        },
      });
    }

    if (pathName.startsWith('/api/admin/reviews/')) {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const reviewId = decodeURIComponent(pathName.slice('/api/admin/reviews/'.length));
      const stateReviews = Array.isArray(state.reviews) ? state.reviews : [];
      const idx = stateReviews.findIndex((r) => r.id === reviewId);
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Review not found.' });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        const existing = stateReviews[idx];
        const nextReply =
          body.adminReply !== undefined
            ? String(body.adminReply || '').trim().slice(0, 1200) || null
            : existing.adminReply;
        const nextStatus =
          body.status === 'published' || body.status === 'hidden'
            ? body.status
            : existing.status;
        const now = new Date().toISOString();
        const updated = {
          ...existing,
          adminReply: nextReply,
          adminRepliedAt:
            body.adminReply !== undefined ? (nextReply ? now : null) : existing.adminRepliedAt,
          status: nextStatus,
          updatedAt: now,
        };
        stateReviews[idx] = updated;
        await commit();
        const prod = state.products.find((p) => p.id === updated.productId);
        return sendJson(res, 200, {
          review: {
            ...updated,
            productTitle: prod?.generatedTitle || prod?.productNameInput || updated.productId,
          },
        });
      }
      if (method === 'DELETE') {
        stateReviews.splice(idx, 1);
        await commit();
        return sendJson(res, 200, { ok: true });
      }
    }

    // ---- IMAGE TRANSPARENCY & DISCLOSURES ----
    if (pathName.startsWith('/api/disclosures') || pathName.startsWith('/api/admin/disclosures')) {
      const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
      const handled = await handleDisclosureRoute({
        method,
        pathName,
        url: urlObj,
        req,
        res,
        user,
        readBody: readJsonBody,
        store: disclosureStore,
        mediaStorage: studioMediaStorage,
      });
      if (handled) return;
    }

    // ---- PRODUCTS ----
    if (method === 'GET' && pathName === '/api/products') {
      const rawProducts =
        user.role === 'admin'
          ? [...state.products].reverse()
          : [...state.products].reverse().filter((p) => Boolean(p.isPublished));
      const products = await syncProductDisclosures({
        store: disclosureStore,
        products: rawProducts,
        actorUser: user,
        mediaStorage: studioMediaStorage,
      });
      return sendJson(res, 200, { products: user.role === 'admin' ? products : products.map(toShopperProduct) });
    }

    if (method === 'POST' && pathName === '/api/products') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      return sendJson(res, 201, { product: await createProduct(await readJsonBody(req)) });
    }

    if (pathName.startsWith('/api/products/')) {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const productId = decodeURIComponent(pathName.slice('/api/products/'.length));
      const idx = state.products.findIndex((p) => p.id === productId);
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Product not found.' });
      }

      if (method === 'PUT') {
        return sendJson(res, 200, { product: await updateProduct(productId, await readJsonBody(req)) });
      }

      if (method === 'DELETE') {
        state.products.splice(idx, 1);
        await commit();
        return sendJson(res, 200, { ok: true });
      }
    }

    // ---- ORDERS & AUTOMATED FULFILMENT + GMAIL NOTIFICATIONS ----
    if (method === 'GET' && pathName === '/api/orders/gmail-status') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      return sendJson(res, 200, getGmailConfigStatus());
    }

    if (method === 'POST' && pathName === '/api/orders/automate') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const { progressed, emailLogs } = await runAutomatedFulfilmentCycle({
        orders: state.orders,
        forceAdvance: true,
      });
      if (progressed.length > 0) {
        await commit();
      }
      return sendJson(res, 200, {
        progressedCount: progressed.length,
        progressed,
        emailLogs,
        orders: [...state.orders].reverse().map(ensureOrderLogistics),
        gmailConfigured: getGmailConfigStatus().configured,
      });
    }

    if (method === 'GET' && pathName === '/api/orders') {
      const { progressed } = await runAutomatedFulfilmentCycle({
        orders: state.orders,
        forceAdvance: false,
      });
      if (progressed.length > 0) {
        await commit();
      }
      const normalized = state.orders.map(ensureOrderLogistics);
      const orders =
        user.role === 'admin'
          ? [...normalized].reverse()
          : [...normalized].reverse().filter((o) => o.userId === user.id);
      return sendJson(res, 200, { orders });
    }

    if (method === 'POST' && pathName === '/api/orders') {
      const body = await readJsonBody(req);
      const order = await transaction((latest) => {
        const findProduct = (id) => latest.products.find((p) => p.id === id);
        const prepared = prepareOrder({ body, user, findProduct });
        for (const { productId, quantity } of prepared.lines) {
          findProduct(productId).stockQty -= quantity;
        }
        latest.orders.push(prepared.order);
        return prepared.order;
      });

      // The order is saved. Email runs outside the lock and cannot undo it.
      if (order.customerEmail) {
        const emailResult = await sendOrderStatusGmail({
          order,
          recipientEmail: order.customerEmail,
        });
        order.emailNotifications.push(emailResult);
        await transaction((latest) => {
          const saved = latest.orders.find((o) => o.id === order.id);
          if (saved) saved.emailNotifications = [...(saved.emailNotifications || []), emailResult];
        }).catch((err) => console.error('Could not record the order email result:', err.message));
      }
      return sendJson(res, 201, { order });
    }

    if (method === 'PATCH' && pathName.startsWith('/api/orders/')) {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const orderId = decodeURIComponent(pathName.slice('/api/orders/'.length));
      const body = await readJsonBody(req);
      const nextStatus = body.status !== undefined ? String(body.status || '') : undefined;
      if (nextStatus !== undefined && !['Confirmed', 'Packed', 'Shipped', 'Delivered'].includes(nextStatus)) {
        return sendJson(res, 400, { error: 'Invalid order status.' });
      }
      const idx = state.orders.findIndex((o) => o.id === orderId);
      if (idx === -1) {
        return sendJson(res, 404, { error: 'Order not found.' });
      }
      const { order: updated, emailResult } = await applyOrderStatusTransition({
        order: state.orders[idx],
        nextStatus,
        note: body.note ? String(body.note).slice(0, 240) : undefined,
        autoFulfill: typeof body.autoFulfill === 'boolean' ? body.autoFulfill : undefined,
        customerEmail: body.customerEmail,
        automated: false,
      });
      state.orders[idx] = updated;
      await commit();
      return sendJson(res, 200, { order: updated, emailResult });
    }

    // ---- ADMIN USER MANAGEMENT ----
    if (method === 'GET' && pathName === '/api/users') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      return sendJson(res, 200, {
        users: state.users.map((u) => ({
          ...sanitizeUser(u),
          createdAt: u.createdAt,
        })),
      });
    }

    if (method === 'PATCH' && pathName.startsWith('/api/users/') && pathName.endsWith('/role')) {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const targetId = Number(pathName.slice('/api/users/'.length, -'/role'.length));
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
      const target = state.users.find((u) => u.id === targetId);
      if (!target) {
        return sendJson(res, 404, { error: 'User not found.' });
      }
      target.role = role;
      await commit();
      return sendJson(res, 200, {
        user: { ...sanitizeUser(target), createdAt: target.createdAt },
      });
    }

    if (method === 'DELETE' && pathName.startsWith('/api/users/')) {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const targetId = Number(pathName.slice('/api/users/'.length));
      if (!Number.isFinite(targetId)) {
        return sendJson(res, 400, { error: 'Invalid user ID.' });
      }
      if (targetId === user.id) {
        return sendJson(res, 400, { error: 'You cannot delete your own active admin account.' });
      }
      const idx = state.users.findIndex((u) => u.id === targetId);
      if (idx === -1) {
        return sendJson(res, 404, { error: 'User not found.' });
      }
      state.users.splice(idx, 1);
      await commit();
      return sendJson(res, 200, { ok: true });
    }

    // ---- ADMIN IMAGE GENERATION AGENT ----
    if (method === 'POST' && pathName === '/api/admin/image-agent') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const body = await readJsonBody(req);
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
    if (method === 'POST' && pathName === '/api/admin/image-process') {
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
      const body = await readJsonBody(req);
      const studioStore = createStateStudioStore(state, commit);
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
    if (method === 'POST' && pathName === '/api/admin/classify-image') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const body = await readJsonBody(req);
      const result = await classifyImageOrigin({
        dataUrl: body.dataUrl,
        fileName: body.fileName,
      });
      return sendJson(res, 200, result);
    }

    // ---- ADMIN SHOPIFY CSV SIGNED URL MAPPER ----
    if (method === 'POST' && pathName === '/api/admin/shopify/prepare-csv') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const body = await readJsonBody(req);
      const productIds = Array.isArray(body.productIds) ? body.productIds : [];
      const selectedProducts =
        productIds.length > 0
          ? state.products.filter((p) => productIds.includes(p.id))
          : state.products;
      const signedUrlMap = prepareShopifyCsvImageMap({
        products: selectedProducts,
        origin: String(body.origin || ''),
      });
      return sendJson(res, 200, { signedUrlMap });
    }

    // ---- ADMIN SHOPIFY EXPORT ----
    if (method === 'POST' && pathName === '/api/admin/export-shopify') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const body = await readJsonBody(req);
      const productIds = Array.isArray(body.productIds) ? body.productIds : [];
      const selectedProducts =
        productIds.length > 0
          ? state.products.filter((p) => productIds.includes(p.id))
          : state.products;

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
    if (err instanceof HttpError) {
      return sendJson(res, err.statusCode, { error: err.message, code: err.code }, err.headers);
    }
    console.error('Vercel API error:', err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
