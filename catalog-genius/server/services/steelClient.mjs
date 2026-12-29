import Steel from 'steel-sdk';
import { HttpError } from '../httpError.mjs';

/**
 * The only place that talks to Steel (https://steel.dev/docs). Server side only.
 * One page is read with the quick scrape. A browser session is used only to type into a site's
 * search box, and is always released. No proxies, CAPTCHA solving or stealth options are used.
 */
const SCRAPE_TIMEOUT_MS = 40_000;
const RENDER_DELAY_MS = 1500; // Time for scripts to fill in the product.
const SESSION_LIFE_MS = 60_000; // Steel ends the session itself after this, even if our process dies.
const SESSION_IDLE_MS = 25_000;
const RELEASE_TIMEOUT_MS = 10_000;
const MAX_WAIT_MS = 15_000;
const MAX_HTML = 3_000_000;
const PER_MINUTE = 18; // Steel accepts 20 quick actions a minute from one address. Several servers may share one.

export const getSteelApiKey = () => String(process.env.STEEL_API_KEY || '').trim();

const readLimit = (name, fallback, max) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;
};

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

/** Limits how many requests are open at once and how many start in a minute, for this server process. */
export function createLimiter({ concurrent, perMinute, now = Date.now, pause = wait }) {
  let open = 0;
  const waiting = [];
  const started = [];
  return async (work, signal) => {
    while (open >= concurrent) {
      signal?.throwIfAborted();
      await new Promise((resolve) => {
        const go = () => {
          signal?.removeEventListener('abort', go);
          resolve();
        };
        waiting.push(go);
        signal?.addEventListener('abort', go, { once: true });
      });
    }
    signal?.throwIfAborted();
    open += 1;
    try {
      for (;;) {
        while (started.length && started[0] <= now() - 60_000) started.shift();
        if (started.length < perMinute) break;
        await pause(started[0] + 60_000 - now() + 5, signal);
      }
      started.push(now());
      return await work();
    } finally {
      open -= 1;
      // Everyone looks again: one that gave up must not swallow the turn.
      waiting.splice(0).forEach((go) => go());
    }
  };
}

const problem = (status, code, message) => new HttpError(status, message, { code });

/** After one of these, another request would fail the same way. */
export const STEEL_STOPS = new Set(['STEEL_NOT_CONFIGURED', 'STEEL_AUTH_ERROR', 'STEEL_QUOTA_EXHAUSTED', 'STEEL_RATE_LIMITED']);

/** Turns an SDK error into one with a clear message. Steel's own text stays out: it can repeat the request. */
export function toSteelError(err) {
  if (err instanceof HttpError) return err;
  const status = err?.status;
  const code = err?.error?.code || err?.error?.error?.code || '';
  if (err?.name === 'TimeoutError' || err instanceof Steel.APIConnectionTimeoutError) {
    return problem(504, 'STEEL_TIMEOUT', 'Steel.dev did not finish the page in time.');
  }
  if (!status) return problem(502, 'STEEL_NETWORK_ERROR', 'Steel.dev could not be reached.');
  if (status === 402 || code === 'account_suspended') {
    return problem(429, 'STEEL_QUOTA_EXHAUSTED', 'The Steel.dev account has no credit left. Check its billing page.');
  }
  if (status === 401 || code === 'invalid_api_key' || code === 'missing_api_key') {
    return problem(502, 'STEEL_AUTH_ERROR', 'Steel.dev refused the API key. Check STEEL_API_KEY.');
  }
  if (status === 403) return problem(502, 'STEEL_AUTH_ERROR', 'Steel.dev does not allow this for the account behind STEEL_API_KEY.');
  if (status === 429) return problem(429, 'STEEL_RATE_LIMITED', 'Steel.dev is getting too many requests. Try again in a minute.');
  if (status === 422 || status === 400) return problem(422, 'STEEL_BAD_PAGE', 'Steel.dev could not open that address.');
  if (status === 504 || status === 408) return problem(504, 'STEEL_TIMEOUT', 'Steel.dev did not finish the page in time.');
  return problem(502, 'STEEL_UNAVAILABLE', 'Steel.dev is temporarily unavailable.');
}

const RETRYABLE = new Set(['STEEL_UNAVAILABLE', 'STEEL_NETWORK_ERROR', 'STEEL_RATE_LIMITED']);

function retryDelay(err, fallback) {
  const header = err?.headers?.['retry-after'] ?? err?.headers?.get?.('retry-after');
  const seconds = Number(err?.error?.retryAfterSeconds ?? header);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : fallback;
}

// Marks the site's own search box, so the next command can name it.
const FIND_SEARCH_BOX = `
const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 8 && getComputedStyle(el).visibility !== 'hidden'; };
const fits = (el) => el.type === 'search' || /search|^q$|query|keyword/i.test([el.name, el.id, el.placeholder, el.getAttribute('aria-label')].join(' '));
const box = [...document.querySelectorAll('input')].find((el) => ['search', 'text', ''].includes(el.type) && fits(el) && visible(el));
if (box) box.setAttribute('data-cg-search', '1');
return Boolean(box);`;
const READ_PAGE = `return { url: location.href, title: document.title, html: document.documentElement.outerHTML.slice(0, ${MAX_HTML}) };`;

export function createSteelClient({
  getApiKey = getSteelApiKey,
  fetchImpl = (...args) => globalThis.fetch(...args),
  limiter = createLimiter({ concurrent: readLimit('STEEL_MAX_CONCURRENCY', 3, 10), perMinute: readLimit('STEEL_MAX_PER_MINUTE', PER_MINUTE, 1000) }),
  scrapeTimeoutMs = SCRAPE_TIMEOUT_MS,
  retryBaseMs = 1500,
  settleMs = 2500,
  log = (fields) => console.info(JSON.stringify({ event: 'steel.request', ...fields })),
} = {}) {
  function connect() {
    const steelAPIKey = getApiKey();
    if (!steelAPIKey) throw problem(503, 'STEEL_NOT_CONFIGURED', 'Steel.dev is not configured. Set STEEL_API_KEY on the server.');
    return new Steel({ steelAPIKey, fetch: fetchImpl, maxRetries: 0 });
  }

  /** One request to Steel, logged without the key or the full address. */
  async function request({ kind, host, timeoutMs, signal, attempts = 2 }, send) {
    for (let attempt = 1; ; attempt++) {
      const startedAt = Date.now();
      const timeout = AbortSignal.timeout(timeoutMs);
      try {
        const result = await send({ timeout: timeoutMs + 1000, maxRetries: 0, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
        log({ kind, host, ok: true, ms: Date.now() - startedAt });
        return result;
      } catch (raw) {
        signal?.throwIfAborted();
        const err = timeout.aborted ? problem(504, 'STEEL_TIMEOUT', 'Steel.dev did not finish the page in time.') : toSteelError(raw);
        log({ kind, host, ok: false, code: err.code, ms: Date.now() - startedAt });
        const delay = retryDelay(raw, retryBaseMs * attempt);
        if (!RETRYABLE.has(err.code) || attempt >= attempts || delay > MAX_WAIT_MS) throw err;
        await wait(delay, signal);
      }
    }
  }

  async function runCommands(client, session, host, commands, signal) {
    const context = { kind: 'commands', host, timeoutMs: 30_000, signal, attempts: 1 };
    let run = await request(context, (options) => client.sessions.commands(session.id, { commands }, options));
    // Steel answers after 20 seconds even when the commands still run.
    for (let polls = 0; run.state === 'running' && polls < 2; polls++) {
      run = await request(context, (options) => client.sessions.commandExecutions.retrieve(session.id, run.id, options));
    }
    const failed = run.results?.find((r) => !r.ok);
    if (run.state !== 'completed' || failed) {
      const timedOut = run.state === 'running' || run.state === 'timeout' || failed?.error?.code === 'timeout';
      throw timedOut
        ? problem(504, 'STEEL_TIMEOUT', 'The page did not react in time.')
        : problem(502, 'STEEL_PAGE_FAILED', 'The search box of the site could not be used.');
    }
    return run.results;
  }

  async function release(client, id, host) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const startedAt = Date.now();
      try {
        // Not tied to the caller's signal: a cancelled run must still close its browser.
        await client.sessions.release(id, { timeout: RELEASE_TIMEOUT_MS, maxRetries: 0 });
        log({ kind: 'release', host, session: id, ok: true, ms: Date.now() - startedAt });
        return true;
      } catch (err) {
        if (err?.status === 404 || err?.status === 410) return true;
        log({ kind: 'release', host, session: id, ok: false, code: toSteelError(err).code, ms: Date.now() - startedAt });
      }
    }
    return false;
  }

  return {
    isConfigured: () => Boolean(getApiKey()),

    /** Reads one page after its scripts ran. `status` is what the site answered. */
    async scrape(address, { signal, usage } = {}) {
      const client = connect();
      const host = new URL(address).hostname;
      const page = await limiter(
        () =>
          request({ kind: 'scrape', host, timeoutMs: scrapeTimeoutMs, signal }, (options) => {
            if (usage) usage.scrapes += 1;
            return client.scrape({ url: address, format: ['html'], delay: RENDER_DELAY_MS }, options);
          }),
        signal
      );
      const { statusCode, title, urlSource } = page?.metadata || {};
      return {
        url: /^https?:/i.test(urlSource || '') ? urlSource : address,
        status: Number.isInteger(statusCode) ? statusCode : null,
        title: String(title || ''),
        html: String(page?.content?.html || '').slice(0, MAX_HTML),
      };
    },

    /** Types a query into a site's own search box. Returns the page it leads to, or null without a search box. */
    async searchSite(home, query, { signal, usage } = {}) {
      const client = connect();
      const host = new URL(home).hostname;
      return limiter(async () => {
        const session = await request({ kind: 'session', host, timeoutMs: 30_000, signal, attempts: 1 }, (options) =>
          client.sessions.create({ timeout: SESSION_LIFE_MS, inactivityTimeout: SESSION_IDLE_MS, blockAds: true, recording: false }, options)
        );
        if (usage) usage.sessions += 1;
        try {
          const [, found] = await runCommands(client, session, host, [{ command: 'navigate', url: home }, { command: 'eval', script: FIND_SEARCH_BOX }], signal);
          if (!found.value) return null;
          const target = '[data-cg-search="1"]';
          const results = await runCommands(
            client, session, host,
            [
              { command: 'fill', target, value: query },
              { command: 'press', key: 'Enter', target },
              { command: 'wait', ms: settleMs },
              { command: 'eval', script: READ_PAGE },
            ],
            signal
          );
          const page = results.at(-1).value || {};
          return { url: String(page.url || home), status: null, title: String(page.title || ''), html: String(page.html || '') };
        } finally {
          const released = await release(client, session.id, host);
          if (released && usage) usage.sessionsReleased += 1;
        }
      }, signal);
    },
  };
}
