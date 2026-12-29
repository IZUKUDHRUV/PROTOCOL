import { HttpError } from '../httpError.mjs';

/**
 * Brave Image Search client.
 * Docs: https://api-dashboard.search.brave.com/documentation/services/image-search
 *
 * Brave's terms allow only transient storage of results, so the cache below lives in
 * memory for a few minutes and is never written to the database.
 */
const ENDPOINT = 'https://api.search.brave.com/res/v1/images/search';
const TIMEOUT_MS = 8000;
const MAX_ATTEMPTS = 3;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 100;
const sharedCache = new Map();

export function getBraveApiKey() {
  return String(process.env.BRAVE_SEARCH_API_KEY || '').trim();
}

export function normalizeQuery(query) {
  // Brave rejects queries above 400 characters or 50 words.
  const words = String(query || '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 50);
  return words.join(' ').slice(0, 400).trim();
}

const text = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function httpUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

const size = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : null);

/** Results without a usable image or source page are dropped: neither can be checked or credited. */
export function parseBraveImages(payload) {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  return results
    .map((item) => ({
      title: text(item?.title, 200),
      imageUrl: httpUrl(item?.properties?.url),
      sourceUrl: httpUrl(item?.url),
      thumbnailUrl: httpUrl(item?.thumbnail?.src),
      width: size(item?.properties?.width),
      height: size(item?.properties?.height),
      providerConfidence: ['low', 'medium', 'high'].includes(item?.confidence) ? item.confidence : null,
    }))
    .filter((item) => item.imageUrl && item.sourceUrl);
}

function errorFor(status, code) {
  if (status === 429 && code !== 'RATE_LIMITED') {
    return new HttpError(429, 'The monthly Brave Search quota is used up.', { code: 'BRAVE_QUOTA_EXHAUSTED' });
  }
  if (status === 429) {
    return new HttpError(429, 'Brave Search is rate limited. Try again shortly.', { code: 'BRAVE_RATE_LIMITED' });
  }
  if (status === 402) {
    return new HttpError(402, 'The Brave Search account has no credit left or reached its usage limit.', {
      code: 'BRAVE_QUOTA_EXHAUSTED',
    });
  }
  if (status === 401 || status === 403 || code === 'OPTION_NOT_IN_PLAN') {
    return new HttpError(502, 'Brave Search refused the API key. Check BRAVE_SEARCH_API_KEY and its plan.', {
      code: 'BRAVE_AUTH_ERROR',
    });
  }
  if (status >= 500) {
    return new HttpError(502, 'Brave Search is temporarily unavailable.', { code: 'BRAVE_UNAVAILABLE' });
  }
  return new HttpError(502, `Brave Search rejected the request (HTTP ${status}).`, { code: 'BRAVE_BAD_REQUEST' });
}

const RETRYABLE = new Set(['BRAVE_RATE_LIMITED', 'BRAVE_UNAVAILABLE', 'BRAVE_TIMEOUT', 'BRAVE_NETWORK_ERROR']);

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createBraveImageSearch({
  fetchImpl = (...args) => globalThis.fetch(...args),
  getApiKey = getBraveApiKey,
  cache = sharedCache,
  timeoutMs = TIMEOUT_MS,
  retryBaseMs = 1000,
  now = Date.now,
} = {}) {
  async function requestOnce(url, apiKey, signal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    let res;
    let body;
    try {
      res = await fetchImpl(url, {
        headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      body = await res.json().catch(() => null);
    } catch (err) {
      if (signal?.aborted) throw err;
      throw timeout.aborted
        ? new HttpError(504, 'Brave Search did not answer in time.', { code: 'BRAVE_TIMEOUT' })
        : new HttpError(502, 'Brave Search could not be reached.', { code: 'BRAVE_NETWORK_ERROR' });
    }
    if (res.ok) return body;
    const err = errorFor(res.status, body?.error?.code);
    // The first X-RateLimit-Reset value is the per-second window; Brave sends no Retry-After.
    const reset = Number(String(res.headers.get('x-ratelimit-reset') || '').split(',')[0]);
    if (reset > 0) err.retryAfterMs = Math.min(5000, reset * 1000);
    throw err;
  }

  return {
    isConfigured: () => Boolean(getApiKey()),

    async search({ query, count = 20, signal } = {}) {
      const apiKey = getApiKey();
      if (!apiKey) {
        throw new HttpError(503, 'Brave Search is not configured. Set BRAVE_SEARCH_API_KEY on the server.', {
          code: 'BRAVE_NOT_CONFIGURED',
        });
      }
      const q = normalizeQuery(query);
      if (!q) throw new HttpError(400, 'A search query is required.', { code: 'BRAVE_BAD_REQUEST' });
      const country = String(process.env.BRAVE_SEARCH_COUNTRY || 'ALL').trim().toUpperCase();
      const limit = Math.min(50, Math.max(1, Math.floor(count) || 20));

      const key = `${country}|${limit}|${q.toLowerCase()}`;
      const hit = cache.get(key);
      if (hit && hit.expiresAt > now()) return { query: q, cached: true, results: structuredClone(hit.results) };

      const url = `${ENDPOINT}?${new URLSearchParams({
        q,
        count: String(limit),
        country,
        safesearch: 'strict',
      })}`;

      let payload;
      for (let attempt = 1; ; attempt++) {
        try {
          payload = await requestOnce(url, apiKey, signal);
          break;
        } catch (err) {
          if (!RETRYABLE.has(err?.code) || attempt >= MAX_ATTEMPTS) throw err;
          await wait(err.retryAfterMs ?? retryBaseMs * 2 ** (attempt - 1), signal);
        }
      }

      const results = parseBraveImages(payload);
      cache.delete(key);
      cache.set(key, { results, expiresAt: now() + CACHE_TTL_MS });
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      return { query: q, cached: false, results: structuredClone(results) };
    },
  };
}

export function clearBraveCacheForTest() {
  sharedCache.clear();
}
