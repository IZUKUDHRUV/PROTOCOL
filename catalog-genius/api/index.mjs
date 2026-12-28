import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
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
  buildOrderLogistics,
  ensureOrderLogistics,
  prepareShopifyCsvImageMap,
  runAutomatedFulfilmentCycle,
  servePublishedProductImage,
} from '../server/orderAutomation.mjs';
import { INITIAL_SAMPLE_PRODUCTS, migrateProductToInr } from '../server/sampleCatalog.mjs';
import { runRedisUrlCommand } from '../server/redisResp.mjs';
import { exportProductsToShopify } from '../server/shopifyExport.mjs';
import { createStudioGeminiService } from '../server/studioGemini.mjs';
import { createStudioMediaStorage } from '../server/studioMedia.mjs';
import { handleStudioRoute } from '../server/studioRoutes.mjs';
import { getMcpDiscoveryMetadata, handleMcpJsonRpc } from '../server/mcpServer.mjs';
import { handlePlatformAdminRoute } from '../server/platformRoutes.mjs';
import {
  buildGoogleSignInUrl,
  exchangeGoogleAuthCode,
  getGoogleOAuthConfig,
  getGoogleRedirectUri,
} from '../server/googleAuth.mjs';
import { createStateStudioStore } from '../server/studioStore.mjs';

const COOKIE_NAME = 'cg_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const STORE_KEY = 'catalog_genius_state_v1';
const TMP_FILE = path.join('/tmp', 'catalog-genius-state.json');

const TOKEN_SECRET =
  process.env.AUTH_SECRET ||
  process.env.VERCEL_PROJECT_ID ||
  'catalog-genius-dev-hmac-secret-change-me';

let memoryState = null;
let lastKvStatus = { ok: true, mode: null, error: null };

function emptyState() {
  return {
    nextUserId: 1,
    users: [],
    products: JSON.parse(JSON.stringify(INITIAL_SAMPLE_PRODUCTS)),
    orders: [],
    reviews: [],
    inrMigrated: true,
  };
}

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  const readOnlyToken = process.env.KV_REST_API_READ_ONLY_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/$/, ''), token, readOnlyToken: readOnlyToken || null };
  }
  return null;
}

function getRedisTcpUrl() {
  const u = String(process.env.REDIS_URL || process.env.KV_URL || '').trim();
  return /^rediss?:\/\//i.test(u) ? u : null;
}

function getBlobStateConfig() {
  const token = String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
  if (!token) return null;
  const baseUrl = String(process.env.VERCEL_BLOB_API_URL || 'https://blob.vercel-storage.com')
    .trim()
    .replace(/\/$/, '');
  return { token, baseUrl };
}

async function migrateLoadedState(state) {
  if (!state || state.inrMigrated || !Array.isArray(state.products)) return state;
  let dirty = false;
  state.products = state.products.map((p) => {
    const { changed, product } = migrateProductToInr(p);
    if (changed) dirty = true;
    return product;
  });
  state.inrMigrated = true;
  if (dirty) {
    try {
      await saveState(state);
    } catch {
      // Persist best-effort
    }
  }
  return state;
}

function loadFromLocalFallback() {
  if (memoryState) return memoryState;
  try {
    if (fs.existsSync(TMP_FILE)) {
      const raw = fs.readFileSync(TMP_FILE, 'utf8');
      memoryState = JSON.parse(raw);
      return memoryState;
    }
  } catch {
    // Ignore read errors
  }
  memoryState = emptyState();
  return memoryState;
}

async function loadState() {
  const kv = getKvConfig();
  if (kv) {
    for (const authTok of [kv.token, kv.readOnlyToken].filter(Boolean)) {
      try {
        const res = await fetch(`${kv.url}/get/${encodeURIComponent(STORE_KEY)}`, {
          headers: { Authorization: `Bearer ${authTok}` },
        });
        if (res.ok) {
          lastKvStatus = { ok: true, mode: 'vercel-kv', error: null };
          const payload = await res.json();
          if (payload && typeof payload.result === 'string' && payload.result) {
            const parsed = JSON.parse(payload.result);
            const stateObj = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
            memoryState = stateObj;
            return await migrateLoadedState(stateObj);
          }
          return await migrateLoadedState(loadFromLocalFallback());
        }
        const errBody = await res.text().catch(() => '');
        lastKvStatus = {
          ok: false,
          mode: 'kv-fallback-tmp',
          error: `KV read HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`,
        };
      } catch (err) {
        lastKvStatus = {
          ok: false,
          mode: 'kv-fallback-tmp',
          error: err instanceof Error ? err.message : 'KV read network error',
        };
      }
    }
  }

  const redisUrl = getRedisTcpUrl();
  if (redisUrl) {
    try {
      const raw = await runRedisUrlCommand(redisUrl, ['GET', STORE_KEY]);
      if (typeof raw === 'string' && raw) {
        lastKvStatus = { ok: true, mode: 'redis-tcp', error: null };
        const parsed = JSON.parse(raw);
        const stateObj = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
        memoryState = stateObj;
        return await migrateLoadedState(stateObj);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Redis TCP GET failed';
      lastKvStatus = {
        ok: false,
        mode: 'kv-fallback-tmp',
        error: `${lastKvStatus.error ? `${lastKvStatus.error} | ` : ''}Redis TCP: ${msg}`,
      };
    }
  }

  const blobCfg = getBlobStateConfig();
  if (blobCfg) {
    try {
      const listRes = await fetch(
        `${blobCfg.baseUrl}?prefix=${encodeURIComponent('catalog-genius-state/state.json')}&limit=1`,
        {
          headers: {
            Authorization: `Bearer ${blobCfg.token}`,
            'x-api-version': '7',
          },
          cache: 'no-store',
        }
      );
      if (listRes.ok) {
        const listData = await listRes.json();
        const entry = Array.isArray(listData?.blobs)
          ? listData.blobs.find((b) => b.pathname === 'catalog-genius-state/state.json') || listData.blobs[0]
          : null;
        lastKvStatus = { ok: true, mode: 'vercel-blob', error: null };
        if (entry?.url) {
          const blobRes = await fetch(`${entry.downloadUrl || entry.url}?ts=${Date.now()}`, {
            cache: 'no-store',
          });
          if (blobRes.ok) {
            const stateObj = await blobRes.json();
            memoryState = stateObj;
            return await migrateLoadedState(stateObj);
          }
        }
        return await migrateLoadedState(loadFromLocalFallback());
      }
      const errBody = await listRes.text().catch(() => '');
      lastKvStatus = {
        ok: false,
        mode: 'blob-fallback-tmp',
        error: `Blob read HTTP ${listRes.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`,
      };
    } catch (err) {
      lastKvStatus = {
        ok: false,
        mode: 'blob-fallback-tmp',
        error: err instanceof Error ? err.message : 'Blob read error',
      };
    }
  }

  return await migrateLoadedState(loadFromLocalFallback());
}

async function saveState(state) {
  memoryState = state;
  try {
    fs.writeFileSync(TMP_FILE, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore /tmp write failures in restricted environments
  }

  const kv = getKvConfig();
  if (kv) {
    try {
      const res = await fetch(kv.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(['SET', STORE_KEY, JSON.stringify(state)]),
      });
      if (res.ok) {
        lastKvStatus = { ok: true, mode: 'vercel-kv', error: null };
        return;
      }
      const errBody = await res.text().catch(() => '');
      lastKvStatus = {
        ok: false,
        mode: 'kv-fallback-tmp',
        error: `KV write HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`,
      };
    } catch (err) {
      lastKvStatus = {
        ok: false,
        mode: 'kv-fallback-tmp',
        error: err instanceof Error ? err.message : 'KV write network error',
      };
    }
  }

  const redisUrl = getRedisTcpUrl();
  if (redisUrl) {
    try {
      await runRedisUrlCommand(redisUrl, ['SET', STORE_KEY, JSON.stringify(state)]);
      lastKvStatus = { ok: true, mode: 'redis-tcp', error: null };
      return;
    } catch {
      // Fall through cleanly to Blob or /tmp
    }
  }

  const blobCfg = getBlobStateConfig();
  if (blobCfg) {
    try {
      const putRes = await fetch(`${blobCfg.baseUrl}/catalog-genius-state/state.json`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${blobCfg.token}`,
          'Content-Type': 'application/json',
          'x-add-random-suffix': '0',
          'x-allow-overwrite': '1',
          'x-api-version': '7',
          'x-cache-control-max-age': '0',
        },
        body: JSON.stringify(state),
      });
      if (putRes.ok) {
        lastKvStatus = { ok: true, mode: 'vercel-blob', error: null };
      } else {
        const errBody = await putRes.text().catch(() => '');
        lastKvStatus = {
          ok: false,
          mode: 'blob-fallback-tmp',
          error: `Blob write HTTP ${putRes.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`,
        };
      }
    } catch (err) {
      lastKvStatus = {
        ok: false,
        mode: 'blob-fallback-tmp',
        error: err instanceof Error ? err.message : 'Blob write error',
      };
    }
  }
}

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

function parsePriceToCents(priceStr) {
  const num = Number(String(priceStr || '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * 100);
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
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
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
  const hasPersistentBackend = Boolean(getKvConfig() || getRedisTcpUrl() || getBlobStateConfig());
  const configuredStorageMode = hasPersistentBackend
    ? lastKvStatus.ok
      ? lastKvStatus.mode || 'vercel-kv'
      : lastKvStatus.mode || 'kv-fallback-tmp'
    : 'ephemeral-tmp';

  if (method === 'GET' && pathName === '/api/health') {
    await loadState().catch(() => null);
    return sendJson(res, 200, {
      ok: true,
      storageMode:
        getKvConfig() || getRedisTcpUrl() || getBlobStateConfig()
          ? lastKvStatus.ok
            ? lastKvStatus.mode || (getBlobStateConfig() ? 'vercel-blob' : 'vercel-kv')
            : lastKvStatus.mode || 'kv-fallback-tmp'
          : 'ephemeral-tmp',
      kvWarning: lastKvStatus.ok ? null : lastKvStatus.error,
    });
  }

  try {
    const state = await loadState();
    const storageMode =
      getKvConfig() || getRedisTcpUrl() || getBlobStateConfig()
        ? lastKvStatus.ok
          ? lastKvStatus.mode || (getBlobStateConfig() ? 'vercel-blob' : 'vercel-kv')
          : lastKvStatus.mode || 'kv-fallback-tmp'
        : configuredStorageMode;

    // Optional private env-configured admin (set only in private Vercel/server env)
    const envAdminUser = String(process.env.ADMIN_USERNAME || '').trim();
    const envAdminPass = String(process.env.ADMIN_PASSWORD || '');
    const envAdminDisplay = String(process.env.ADMIN_DISPLAY_NAME || 'Catalog Admin').trim();
    if (envAdminUser && envAdminPass.length >= 6) {
      const existingEnvAdmin = state.users.find(
        (u) => u.username.toLowerCase() === envAdminUser.toLowerCase()
      );
      if (!existingEnvAdmin) {
        state.users.push({
          id: state.nextUserId++,
          username: envAdminUser,
          passwordHash: hashPassword(envAdminPass),
          displayName: envAdminDisplay,
          role: 'admin',
          createdAt: new Date().toISOString(),
        });
        await saveState(state);
      } else if (
        existingEnvAdmin.role !== 'admin' ||
        (process.env.ADMIN_DISPLAY_NAME && existingEnvAdmin.displayName !== envAdminDisplay)
      ) {
        existingEnvAdmin.role = 'admin';
        existingEnvAdmin.displayName = envAdminDisplay;
        await saveState(state);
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
        let user = state.users.find((u) => u.username.toLowerCase() === cleanUsername.toLowerCase());
        if (!user) {
          user = {
            id: state.nextUserId++,
            username: cleanUsername,
            passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
            displayName: profile.name || cleanUsername,
            role: 'user',
            createdAt: new Date().toISOString(),
          };
          state.users.push(user);
          await saveState(state);
        }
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
      if (state.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
        return sendJson(res, 409, { error: 'That username is already taken.' });
      }

      const newUser = {
        id: state.nextUserId++,
        username,
        passwordHash: hashPassword(password),
        displayName,
        role: 'user',
        createdAt: new Date().toISOString(),
      };
      state.users.push(newUser);
      await saveState(state);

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

      const found = state.users.find((u) => u.username.toLowerCase() === username.toLowerCase());
      if (!found || !verifyPassword(password, found.passwordHash)) {
        return sendJson(res, 401, { error: 'Invalid username or password.' });
      }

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
    const disclosureStore = createStateDisclosureStore(state, () => saveState(state));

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
      const studioStore = createStateStudioStore(state, () => saveState(state));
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

    const gmailStore = createStateGmailStore(state, () => saveState(state));
    const urlObjPublic = new URL(req.url || '/', 'http://127.0.0.1');
    const publicOverhaulHandled = await handlePublicOverhaulRoute({
      method,
      pathName,
      url: urlObjPublic,
      req,
      res,
      readRawBody: async () =>
        typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}),
      gmailStore,
      sendJson,
    });
    if (publicOverhaulHandled) return;

    // ---- PROTECTED ROUTES ----
    const user = getAuthUser();
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }

    // ---- AI PRODUCT STUDIO (Gemini SDK) ----
    if (pathName.startsWith('/api/studio/')) {
      const studioStore = createStateStudioStore(state, () => saveState(state));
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
      createOrUpdateProduct: async (prod) => {
        state.products.push(prod);
        await saveState(state);
        const [hydrated] = await syncProductDisclosures({
          store: disclosureStore,
          products: [prod],
          actorUser: user,
          mediaStorage: studioMediaStorage,
        });
        return hydrated;
      },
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
      saveState,
      listAllProducts: async () => [...state.products].reverse(),
      createOrUpdateProduct: async (prod) => {
        state.products.push(prod);
        await saveState(state);
        const [hydrated] = await syncProductDisclosures({
          store: disclosureStore,
          products: [prod],
          actorUser: user,
          mediaStorage: studioMediaStorage,
        });
        return hydrated;
      },
      restoreProductSnapshot: async (snapshot) => {
        const idx = state.products.findIndex((p) => p.id === snapshot.id);
        if (idx >= 0) {
          state.products[idx] = snapshot;
        } else {
          state.products.push(snapshot);
        }
        await saveState(state);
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
      await saveState(state);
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
        await saveState(state);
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
        await saveState(state);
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
      return sendJson(res, 200, { products });
    }

    if (method === 'POST' && pathName === '/api/products') {
      if (user.role !== 'admin') {
        return sendJson(res, 403, { error: 'Admin privileges required.' });
      }
      const p = await readJsonBody(req);
      const product = {
        ...p,
        id: String(p.id || `product-${Date.now()}`),
        productNameInput: String(p.productNameInput || 'New Product'),
        sellerNotes: String(p.sellerNotes || ''),
        askingPrice: String(p.askingPrice || '₹0.00'),
        priceCents:
          typeof p.priceCents === 'number' && p.priceCents >= 0
            ? Math.round(p.priceCents)
            : parsePriceToCents(p.askingPrice),
        stockQty: typeof p.stockQty === 'number' && p.stockQty >= 0 ? Math.floor(p.stockQty) : 1,
        marketplace: String(p.marketplace || 'shopify'),
        tone: String(p.tone || 'balanced'),
        images: Array.isArray(p.images) ? p.images : [],
        generatedTitle: String(p.generatedTitle || 'New Product Listing'),
        generatedDescription: String(p.generatedDescription || ''),
        generatedCategory: String(p.generatedCategory || 'Featured Catalog'),
        generatedTags: Array.isArray(p.generatedTags) ? p.generatedTags : [],
        attributes: Array.isArray(p.attributes) ? p.attributes : [],
        suggestedPriceRange: String(p.suggestedPriceRange || '₹3,800 – ₹7,999'),
        authenticity: p.authenticity || {},
        draftStatus: String(p.draftStatus || 'draft'),
        isPublished: Boolean(p.isPublished),
        isEdited: Boolean(p.isEdited),
        updatedAt: String(p.updatedAt || 'Just now'),
      };
      state.products.push(product);
      await saveState(state);
      const [hydratedProduct] = await syncProductDisclosures({
        store: disclosureStore,
        products: [product],
        actorUser: user,
        mediaStorage: studioMediaStorage,
      });
      return sendJson(res, 201, { product: hydratedProduct });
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
        const patch = await readJsonBody(req);
        const existing = state.products[idx];
        const askingPrice =
          patch.askingPrice !== undefined ? String(patch.askingPrice) : existing.askingPrice;
        const priceCents =
          typeof patch.priceCents === 'number' && patch.priceCents >= 0
            ? Math.round(patch.priceCents)
            : patch.askingPrice !== undefined
            ? parsePriceToCents(askingPrice)
            : existing.priceCents;
        const updated = {
          ...existing,
          ...patch,
          id: existing.id,
          askingPrice,
          priceCents,
          stockQty:
            typeof patch.stockQty === 'number' && patch.stockQty >= 0
              ? Math.floor(patch.stockQty)
              : existing.stockQty,
          updatedAt: patch.updatedAt !== undefined ? String(patch.updatedAt) : 'Just now',
        };
        state.products[idx] = updated;
        await saveState(state);
        const [hydratedUpdated] = await syncProductDisclosures({
          store: disclosureStore,
          products: [updated],
          actorUser: user,
          mediaStorage: studioMediaStorage,
        });
        return sendJson(res, 200, { product: hydratedUpdated });
      }

      if (method === 'DELETE') {
        state.products.splice(idx, 1);
        await saveState(state);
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
        await saveState(state);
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
        await saveState(state);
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

      let totalCents = 0;
      const resolvedItems = [];
      const stockUpdates = [];

      for (const entry of requestedItems) {
        const productId = String(entry.productId || '');
        const qty = Math.floor(Number(entry.quantity || 0));
        if (!productId || !Number.isFinite(qty) || qty < 1) {
          return sendJson(res, 400, { error: 'Invalid order items.' });
        }
        const product = state.products.find((p) => p.id === productId);
        if (!product || !product.isPublished) {
          return sendJson(res, 400, {
            error: 'One or more items are no longer available for purchase.',
          });
        }
        if ((product.stockQty ?? 0) < qty) {
          return sendJson(res, 409, {
            error: `Insufficient stock for ${product.generatedTitle}.`,
          });
        }
        const unitPriceCents =
          product.priceCents > 0 ? product.priceCents : parsePriceToCents(product.askingPrice);
        const lineTotalCents = unitPriceCents * qty;
        totalCents += lineTotalCents;
        stockUpdates.push({ product, qty });

        const cover = product.images?.find((i) => i.isPrimary) || product.images?.[0];
        resolvedItems.push({
          productId,
          title: product.generatedTitle,
          quantity: qty,
          unitPriceCents,
          lineTotalCents,
          imageUrl: cover?.url || '',
        });
      }

      for (const { product, qty } of stockUpdates) {
        product.stockQty -= qty;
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

      const order = {
        id: orderId,
        userId: user.id,
        username: user.username,
        items: resolvedItems,
        totalCents,
        shippingName,
        shippingAddress,
        status: 'Confirmed',
        createdAt,
        ...logistics,
      };
      if (order.customerEmail) {
        const emailResult = await sendOrderStatusGmail({
          order,
          recipientEmail: order.customerEmail,
        });
        order.emailNotifications.push(emailResult);
      }
      state.orders.push(order);
      await saveState(state);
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
      await saveState(state);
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
      await saveState(state);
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
      await saveState(state);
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
      const studioStore = createStateStudioStore(state, () => saveState(state));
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
    console.error('Vercel API error:', err);
    return sendJson(res, 500, { error: 'Internal server error.' });
  }
}
