import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { HttpError } from './httpError.mjs';
import { runRedisUrlCommand } from './redisResp.mjs';
import { isProduction } from './runtimeEnv.mjs';
import { INITIAL_SAMPLE_PRODUCTS, migrateProductToInr, migrateSampleImages } from './sampleCatalog.mjs';

/**
 * Storage for the Vercel backend: one JSON document in KV, Redis or Blob.
 *
 * A request loads its own copy, and every save is a merge: take the lock, reload
 * the latest document, apply only what this request changed, save, release. The
 * lock therefore never spans an AI or email call. Work that must see the latest
 * values first (stock, unique usernames) runs inside transaction().
 */
// Preview deployments share the project's storage credentials, so they get their own document.
const ENV_SUFFIX = process.env.VERCEL_ENV === 'preview' ? '-preview' : '';
const STORE_KEY = `catalog_genius_state_v1${ENV_SUFFIX}`;
const LOCK_KEY = `${STORE_KEY}:lock`;
const BLOB_PATH = `catalog-genius-state${ENV_SUFFIX}/state.json`;
const TMP_FILE = process.env.CATALOG_STATE_FILE || path.join('/tmp', 'catalog-genius-state.json');
const LOCK_TTL_MS = 15_000;
const LOCK_WAIT_MS = 10_000;

const SAVE_IF_LOCKED =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('SET', KEYS[2], ARGV[2]) return 1 end return 0";
const RELEASE_IF_LOCKED =
  "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";

let localRaw = null;
let status = { ok: true, mode: null, error: null };

/** The catalog document. createDocuments() makes more of them, each with its own key and lock. */
const MAIN = {
  key: STORE_KEY,
  lockKey: LOCK_KEY,
  empty: emptyState,
  parse: parseState,
  readLocal,
  writeLocal,
  usesBlob: true,
  queue: createQueue(),
};

function emptyState() {
  return {
    nextUserId: 1,
    users: [],
    products: structuredClone(INITIAL_SAMPLE_PRODUCTS),
    orders: [],
    reviews: [],
    inrMigrated: true,
    sampleImagesMigrated: true,
  };
}

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ''), token } : null;
}

function getRedisTcpUrl() {
  const url = String(process.env.REDIS_URL || process.env.KV_URL || '').trim();
  return /^rediss?:\/\//i.test(url) ? url : null;
}

function getBlobConfig() {
  const token = String(process.env.BLOB_READ_WRITE_TOKEN || '').trim();
  if (!token) return null;
  const baseUrl = String(process.env.VERCEL_BLOB_API_URL || 'https://blob.vercel-storage.com')
    .trim()
    .replace(/\/$/, '');
  return { token, baseUrl };
}

/** Runs one Redis command over Upstash REST or TCP, or returns null when neither is configured. */
export function getRedisCommand() {
  const kv = getKvConfig();
  if (kv) {
    return async (args) => {
      const res = await fetch(kv.url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${kv.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
        cache: 'no-store',
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`KV ${args[0]} HTTP ${res.status}: ${text.slice(0, 140)}`);
      const payload = JSON.parse(text);
      if (payload.error) throw new Error(`KV ${args[0]}: ${String(payload.error).slice(0, 140)}`);
      return payload.result;
    };
  }
  const redisUrl = getRedisTcpUrl();
  return redisUrl ? (args) => runRedisUrlCommand(redisUrl, args) : null;
}

// Blob downloads can serve an overwritten file from cache for a while, but the listing is
// current. When the listing shows no write after ours, our own copy is the latest one.
let lastBlobWrite = null;

async function readBlob({ token, baseUrl }) {
  const listRes = await fetch(`${baseUrl}?prefix=${encodeURIComponent(BLOB_PATH)}&limit=1`, {
    headers: { Authorization: `Bearer ${token}`, 'x-api-version': '7' },
    cache: 'no-store',
  });
  if (!listRes.ok) {
    throw new Error(`Blob read HTTP ${listRes.status}: ${(await listRes.text()).slice(0, 120)}`);
  }
  const { blobs = [] } = await listRes.json();
  const entry = blobs.find((b) => b.pathname === BLOB_PATH);
  if (!entry) return null;
  if (lastBlobWrite && Date.parse(entry.uploadedAt) <= lastBlobWrite.finishedAt + 1000) {
    return lastBlobWrite.raw;
  }
  const res = await fetch(`${entry.downloadUrl || entry.url}?ts=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Blob download HTTP ${res.status}`);
  return res.text();
}

async function writeBlob({ token, baseUrl }, raw) {
  const res = await fetch(`${baseUrl}/${BLOB_PATH}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-add-random-suffix': '0',
      'x-allow-overwrite': '1',
      'x-api-version': '7',
      'x-cache-control-max-age': '0',
    },
    body: raw,
  });
  if (!res.ok) {
    throw new Error(`Blob write HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
  }
  lastBlobWrite = { raw, finishedAt: Date.now() };
}

function getBackend(doc = MAIN) {
  if (doc.localOnly) return null;
  const command = getRedisCommand();
  const blob = doc.usesBlob ? getBlobConfig() : null;
  if (command) {
    return {
      mode: getKvConfig() ? 'vercel-kv' : 'redis-tcp',
      fallbackMode: 'kv-fallback-tmp',
      lock: 'redis',
      command,
      async read() {
        const raw = await command(['GET', doc.key]);
        // First run after moving from Blob to Redis: carry the existing data over.
        return raw || (blob ? readBlob(blob) : null);
      },
    };
  }
  if (blob) {
    return {
      mode: 'vercel-blob',
      fallbackMode: 'blob-fallback-tmp',
      lock: 'process',
      read: () => readBlob(blob),
      write: (raw) => writeBlob(blob, raw),
    };
  }
  return null;
}

function readLocal() {
  if (localRaw) return localRaw;
  try {
    if (fs.existsSync(TMP_FILE)) localRaw = fs.readFileSync(TMP_FILE, 'utf8');
  } catch {
    // No readable local copy: start from the sample catalog.
  }
  localRaw ||= JSON.stringify(emptyState());
  return localRaw;
}

function writeLocal(raw) {
  localRaw = raw;
  try {
    fs.writeFileSync(TMP_FILE, raw, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Read-only filesystem: this process keeps the copy in memory.
  }
}

/**
 * Production never falls back to a local copy when the real store fails: that
 * would show old data and later overwrite the store with it.
 */
function storageFailed(backend, err) {
  const message = err instanceof Error ? err.message : 'Storage error';
  status = { ok: false, mode: backend.fallbackMode, error: message };
  if (isProduction()) {
    console.error('State storage error:', message);
    throw new HttpError(503, 'Storage is temporarily unavailable. Please try again.', {
      headers: { 'Retry-After': '5' },
    });
  }
}

function parseState(raw) {
  const parsed = JSON.parse(raw);
  const state = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
  if (!state.inrMigrated && Array.isArray(state.products)) {
    state.products = state.products.map((p) => migrateProductToInr(p).product);
    state.inrMigrated = true;
  }
  if (!state.sampleImagesMigrated && Array.isArray(state.products)) {
    state.products = state.products.map((p) => migrateSampleImages(p).product);
    state.sampleImagesMigrated = true;
  }
  return state;
}

async function readLatest(backend, doc) {
  if (backend) {
    try {
      const raw = await backend.read();
      const state = raw ? doc.parse(raw) : doc.empty();
      status = { ok: true, mode: backend.mode, error: null };
      return state;
    } catch (err) {
      storageFailed(backend, err);
    }
  }
  if (doc.needsStore && isProduction()) {
    throw new HttpError(503, 'API access needs a Redis database. Connect one to this project first.', { code: 'STORAGE_NOT_CONFIGURED' });
  }
  return doc.parse(doc.readLocal());
}

/** Runs one change at a time in this process. */
function createQueue() {
  let last = Promise.resolve();
  return (fn) => {
    const run = last.then(fn);
    last = run.catch(() => {});
    return run;
  };
}

async function acquireRedisLock(command, lockKey) {
  const token = crypto.randomUUID();
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    if ((await command(['SET', lockKey, token, 'NX', 'PX', String(LOCK_TTL_MS)])) === 'OK') {
      return token;
    }
    if (Date.now() >= deadline) {
      throw new HttpError(503, 'The catalog is busy. Please try again.', {
        headers: { 'Retry-After': '2' },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 40 + Math.random() * 80));
  }
}

/** Runs fn on the latest document and saves the document it returns (null: save nothing). */
async function updateLatest(fn, doc) {
  return doc.queue(async () => {
    const backend = getBackend(doc);
    let token = null;
    if (backend?.command) {
      try {
        token = await acquireRedisLock(backend.command, doc.lockKey);
      } catch (err) {
        if (err instanceof HttpError) throw err;
        storageFailed(backend, err);
      }
    }
    try {
      const { next, result } = fn(await readLatest(backend, doc));
      if (next) {
        const raw = JSON.stringify(next);
        if (backend) {
          try {
            if (!backend.command) {
              await backend.write(raw);
            } else if (
              // Checked and written in one step, so an expired lock can never overwrite newer data.
              !token ||
              Number(
                await backend.command(['EVAL', SAVE_IF_LOCKED, '2', doc.lockKey, doc.key, token, raw])
              ) !== 1
            ) {
              throw new Error('State lock was lost before saving');
            }
            status = { ok: true, mode: backend.mode, error: null };
          } catch (err) {
            storageFailed(backend, err);
          }
        }
        if (doc.localOnly || !isProduction() || !backend) doc.writeLocal(raw);
      }
      return result;
    } finally {
      if (token) {
        await backend
          .command(['EVAL', RELEASE_IF_LOCKED, '1', doc.lockKey, token])
          .catch(() => {}); // The lock expires by itself.
      }
    }
  });
}

const COUNTERS = new Set(['remainingCredits', 'usedCredits']);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function indexById(list) {
  const map = new Map();
  for (const item of list) {
    if (!isPlainObject(item) || item.id === undefined || map.has(item.id)) return null;
    map.set(item.id, item);
  }
  return map;
}

/** Applies the change base -> mine on top of latest. */
export function mergeChanges(base, mine, latest, key = '') {
  if (isDeepStrictEqual(base, mine)) return latest;
  if (isDeepStrictEqual(base, latest)) return mine;
  if (isPlainObject(mine) && isPlainObject(latest)) {
    const from = isPlainObject(base) ? base : {};
    const out = {};
    for (const k of new Set([...Object.keys(latest), ...Object.keys(mine)])) {
      const value = mergeChanges(from[k], mine[k], latest[k], k);
      if (value !== undefined) out[k] = value;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(latest)) {
    const baseById = indexById(Array.isArray(base) ? base : []);
    const mineById = indexById(mine);
    const latestById = indexById(latest);
    if (baseById && mineById && latestById) {
      const merged = latest
        .filter((item) => mineById.has(item.id) || !baseById.has(item.id))
        .map((item) =>
          mineById.has(item.id)
            ? mergeChanges(baseById.get(item.id), mineById.get(item.id), item)
            : item
        );
      const isNew = (item) => !baseById.has(item.id) && !latestById.has(item.id);
      const firstKnown = mine.findIndex((item) => !isNew(item));
      const lead = firstKnown === -1 ? 0 : firstKnown;
      return [...mine.slice(0, lead).filter(isNew), ...merged, ...mine.slice(lead).filter(isNew)];
    }
  }
  if (COUNTERS.has(key) && [base, mine, latest].every((n) => typeof n === 'number')) {
    return Math.max(0, latest + (mine - base));
  }
  return mine;
}

function openDocument(doc) {
  return {
    /** Loads this request's copy. `commit` saves whatever the request has changed on it since. */
    async openState() {
      const state = await readLatest(getBackend(doc), doc);
      let baseRaw = JSON.stringify(state);
      return {
        state,
        async commit() {
          const mineRaw = JSON.stringify(state);
          if (mineRaw === baseRaw) return;
          await updateLatest((latest) => ({
            next: mergeChanges(JSON.parse(baseRaw), JSON.parse(mineRaw), latest),
          }), doc);
          baseRaw = mineRaw;
        },
      };
    },

    /**
     * Runs a synchronous change against the latest data while holding the lock.
     * If fn throws, nothing is saved.
     */
    async transaction(fn) {
      return updateLatest((latest) => {
        const result = fn(latest);
        if (result instanceof Promise) throw new Error('transaction() callbacks must be synchronous');
        return { next: latest, result };
      }, doc);
    },
  };
}

export const { openState, transaction } = openDocument(MAIN);

// Shared by every createDocuments() of this process, so its requests see and wait for each other.
const memory = new Map();
const sharedQueues = new Map();

/**
 * Separate documents next to the catalog, such as one per API customer. Each has its own
 * key and lock, so a customer's data is never loaded together with anyone else's.
 * `local` ({ read(name), write(name, raw) }) replaces Redis for the SQLite backend.
 */
export function createDocuments({ local = null } = {}) {
  const storage = local || { read: (name) => memory.get(name), write: (name, raw) => memory.set(name, raw) };
  const queues = local ? new Map() : sharedQueues;
  return {
    open(name, empty) {
      if (!queues.has(name)) queues.set(name, createQueue());
      const key = `cg_doc_v1${ENV_SUFFIX}:${name}`;
      return openDocument({
        key,
        lockKey: `${key}:lock`,
        empty,
        parse: JSON.parse,
        readLocal: () => storage.read(name) || JSON.stringify(empty()),
        writeLocal: (raw) => storage.write(name, raw),
        localOnly: Boolean(local),
        needsStore: !local,
        queue: queues.get(name),
      });
    },
  };
}

export function getStorageStatus() {
  const backend = getBackend();
  if (!backend) return { mode: 'ephemeral-tmp', warning: null, lock: 'process' };
  return {
    mode: status.mode || backend.mode,
    warning: status.ok ? null : status.error,
    lock: backend.lock,
  };
}
