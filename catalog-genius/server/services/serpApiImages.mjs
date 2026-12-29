import { HttpError } from '../httpError.mjs';

/**
 * Reference photo search through SerpApi's Bing Images engine.
 * Docs: https://serpapi.com/bing-images-api
 *
 * SerpApi accepts the key only in the address, so request addresses must never be
 * logged or put in an error message. Results stay in memory for a few minutes.
 */
const ENDPOINT = 'https://serpapi.com/search.json';
// A search is made live and can take several seconds.
const TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 2;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 100;
const sharedCache = new Map();

export function getSerpApiKey() {
  return String(process.env.SERPAPI_API_KEY || '').trim();
}

export function normalizeQuery(query) {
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

/** "1920×1278" -> [1920, 1278] */
function dimensions(value) {
  const match = /^\s*(\d+)\s*[×x]\s*(\d+)/i.exec(String(value || ''));
  const [width, height] = match ? [Number(match[1]), Number(match[2])] : [0, 0];
  return width > 0 && height > 0 ? { width, height } : { width: null, height: null };
}

/** Results without a usable image or source page are dropped: neither can be checked or credited. */
export function parseSerpApiImages(payload) {
  const results = Array.isArray(payload?.images_results) ? payload.images_results : [];
  return results
    .map((item) => ({
      title: text(item?.title, 200),
      imageUrl: httpUrl(item?.original),
      sourceUrl: httpUrl(item?.source),
      thumbnailUrl: httpUrl(item?.thumbnail),
      ...dimensions(item?.size),
      providerConfidence: null,
    }))
    .filter((item) => item.imageUrl && item.sourceUrl);
}

/** SerpApi sends only a sentence, so a used-up account and the hourly limit are told apart by its words. */
function errorFor(status, message) {
  if (status === 429 && /run out|out of searches/i.test(message)) {
    return new HttpError(429, 'The SerpApi account has no searches left.', { code: 'SERPAPI_QUOTA_EXHAUSTED' });
  }
  if (status === 429) {
    return new HttpError(429, 'The hourly SerpApi limit is reached. Try again later.', { code: 'SERPAPI_RATE_LIMITED' });
  }
  if (status === 401 || status === 403) {
    return new HttpError(502, 'SerpApi refused the API key. Check SERPAPI_API_KEY.', { code: 'SERPAPI_AUTH_ERROR' });
  }
  if (status >= 500) {
    return new HttpError(502, 'SerpApi is temporarily unavailable.', { code: 'SERPAPI_UNAVAILABLE' });
  }
  return new HttpError(502, `SerpApi rejected the request (HTTP ${status}).`, { code: 'SERPAPI_BAD_REQUEST' });
}

const RETRYABLE = new Set(['SERPAPI_UNAVAILABLE', 'SERPAPI_TIMEOUT', 'SERPAPI_NETWORK_ERROR']);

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

export function createSerpApiImageSearch({
  fetchImpl = (...args) => globalThis.fetch(...args),
  getApiKey = getSerpApiKey,
  cache = sharedCache,
  timeoutMs = TIMEOUT_MS,
  retryBaseMs = 1000,
  now = Date.now,
} = {}) {
  async function requestOnce(url, signal) {
    const timeout = AbortSignal.timeout(timeoutMs);
    let res;
    let body;
    try {
      res = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      body = await res.json().catch(() => null);
    } catch (err) {
      if (signal?.aborted) throw err;
      throw timeout.aborted
        ? new HttpError(504, 'SerpApi did not answer in time.', { code: 'SERPAPI_TIMEOUT' })
        : new HttpError(502, 'SerpApi could not be reached.', { code: 'SERPAPI_NETWORK_ERROR' });
    }
    const message = typeof body?.error === 'string' ? body.error : '';
    if (!res.ok) throw errorFor(res.status, message);
    // "No results" also arrives as an error sentence, but with a successful status.
    if (!body || body.search_metadata?.status === 'Error') throw errorFor(503, message);
    return body;
  }

  return {
    isConfigured: () => Boolean(getApiKey()),

    async search({ query, count = 20, freeToUse = false, signal } = {}) {
      const apiKey = getApiKey();
      if (!apiKey) {
        throw new HttpError(503, 'SerpApi is not configured. Set SERPAPI_API_KEY on the server.', {
          code: 'SERPAPI_NOT_CONFIGURED',
        });
      }
      const q = normalizeQuery(query);
      if (!q) throw new HttpError(400, 'A search query is required.', { code: 'SERPAPI_BAD_REQUEST' });
      const country = String(process.env.SERPAPI_COUNTRY || '').trim().toLowerCase();
      const limit = Math.min(50, Math.max(1, Math.floor(count) || 20));

      const key = `${country}|${limit}|${freeToUse}|${q.toLowerCase()}`;
      const hit = cache.get(key);
      if (hit && hit.expiresAt > now()) return { query: q, cached: true, results: structuredClone(hit.results) };

      const params = new URLSearchParams({
        engine: 'bing_images',
        q,
        count: String(limit),
        photo: 'photo',
        safeSearch: 'strict',
        api_key: apiKey,
      });
      if (country) params.set('cc', country);
      // Bing's "free to modify, share and use commercially" filter. A hint only: the copyright agent still checks each page.
      if (freeToUse) params.set('license', 'L2_L3');
      const url = `${ENDPOINT}?${params}`;

      let payload;
      for (let attempt = 1; ; attempt++) {
        try {
          payload = await requestOnce(url, signal);
          break;
        } catch (err) {
          if (!RETRYABLE.has(err?.code) || attempt >= MAX_ATTEMPTS) throw err;
          await wait(retryBaseMs * 2 ** (attempt - 1), signal);
        }
      }

      const results = parseSerpApiImages(payload).slice(0, limit);
      cache.delete(key);
      cache.set(key, { results, expiresAt: now() + CACHE_TTL_MS });
      while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      return { query: q, cached: false, results: structuredClone(results) };
    },
  };
}

export function clearSearchCacheForTest() {
  sharedCache.clear();
}
