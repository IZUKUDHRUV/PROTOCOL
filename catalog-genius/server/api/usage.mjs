import crypto from 'node:crypto';
import { HttpError } from '../httpError.mjs';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const KEEP_ENTRIES = 200;
const KEEP_DAYS = 31;

const today = () => new Date().toISOString().slice(0, 10);
const untilMidnight = () => Math.ceil((DAY_MS - (Date.now() % DAY_MS)) / 1000);

/** Request limits, AI credit limits and the request log of each workspace. */
export function createUsage({ documents, counters }) {
  const open = (workspaceId) => documents.open(`api-usage:${workspaceId}`, () => ({ entries: [], days: {} }));

  /** Counts one request. Returns the limit headers, or refuses with 429. */
  async function countRequest(caller) {
    const limit = caller.key?.ratePerMinute ?? 120;
    const { count, retryAfterMs } = await counters.hit(`cg_api:rate:${caller.id}`, MINUTE_MS);
    const reset = Math.max(1, Math.ceil(retryAfterMs / 1000));
    const headers = {
      'RateLimit-Limit': String(limit),
      'RateLimit-Remaining': String(Math.max(0, limit - count)),
      'RateLimit-Reset': String(reset),
    };
    if (count > limit) {
      throw new HttpError(429, `Too many requests: this key may send ${limit} a minute. Try again in ${reset} seconds.`, {
        code: 'RATE_LIMITED',
        headers: { ...headers, 'Retry-After': String(reset) },
      });
    }
    return headers;
  }

  /** Takes credits before the work starts, so parallel requests cannot pass the limit together. */
  async function takeCredits(caller, amount) {
    const none = { refund: async () => {} };
    if (!amount || !caller.key) return none;
    const { workspace, key } = caller;
    const day = today();
    const limits = [
      workspace.dailyCredits !== null && ['workspace', `cg_api:credits:${workspace.id}:${day}`, workspace.dailyCredits],
      key.dailyCredits !== null && ['key', `cg_api:credits:${key.id}:${day}`, key.dailyCredits],
    ].filter(Boolean);
    const taken = [];
    const refund = () => Promise.all(taken.map((name) => counters.undo(name, amount)));
    for (const [owner, name, limit] of limits) {
      const { count } = await counters.hit(name, 2 * DAY_MS, amount);
      taken.push(name);
      if (count > limit) {
        await refund();
        if (limit === 0) {
          throw new HttpError(403, 'AI is not turned on for this workspace. Ask the Catalog Genius team for AI credits.', { code: 'AI_NOT_ENABLED' });
        }
        const wait = untilMidnight();
        throw new HttpError(429, `This needs ${amount} AI credits, and the ${owner} has ${Math.max(0, limit - count + amount)} of ${limit} left today. The limit resets at 00:00 UTC.`, {
          code: 'CREDIT_LIMIT_REACHED',
          headers: { 'Retry-After': String(wait) },
        });
      }
    }
    return { refund };
  }

  /** Logs what happened, never what was sent: no keys, arguments or image data. */
  async function record(caller, { operation, status, code = null, ms, credits = 0 }) {
    const entry = {
      id: `req_${crypto.randomBytes(6).toString('hex')}`,
      at: new Date().toISOString(),
      keyId: caller.key?.id || null,
      via: caller.via,
      operation, status, code, ms, credits,
    };
    try {
      await open(caller.workspace.id).transaction((doc) => {
        doc.entries.unshift(entry);
        doc.entries.length = Math.min(doc.entries.length, KEEP_ENTRIES);
        const day = (doc.days[today()] ||= { requests: 0, errors: 0, credits: 0, byKey: {} });
        const totals = [day, ...(entry.keyId ? [(day.byKey[entry.keyId] ||= { requests: 0, errors: 0, credits: 0 })] : [])];
        for (const total of totals) {
          total.requests += 1;
          total.credits += credits;
          if (status >= 400) total.errors += 1;
        }
        for (const old of Object.keys(doc.days).sort().slice(0, -KEEP_DAYS)) delete doc.days[old];
      });
    } catch (err) {
      console.error('api.usage could not be saved:', err instanceof Error ? err.message : err);
    }
  }

  async function refundLogged(workspaceId, keyId, credits, day) {
    await open(workspaceId).transaction((doc) => {
      const total = doc.days[day];
      if (!total) return;
      for (const t of [total, total.byKey[keyId]].filter(Boolean)) t.credits = Math.max(0, t.credits - credits);
    });
  }

  return {
    countRequest,
    takeCredits,
    record,
    read: async (workspaceId) => (await open(workspaceId).openState()).state,
    /** Gives back the credits of a job that failed without a result. */
    async refundJob({ workspaceId, keyId, credits, createdAt }) {
      if (!credits || !keyId) return;
      const day = createdAt.slice(0, 10);
      await Promise.all([
        counters.undo(`cg_api:credits:${workspaceId}:${day}`, credits),
        counters.undo(`cg_api:credits:${keyId}:${day}`, credits),
        refundLogged(workspaceId, keyId, credits, day),
      ]);
    },
  };
}
