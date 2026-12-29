const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 5;
const MAX_PER_ADDRESS = 30;

/** Counters for one server process. Vercel uses the Redis version so instances share them. */
export function createMemoryCounters() {
  const entries = new Map();
  return {
    async hit(key, windowMs, amount = 1) {
      const now = Date.now();
      if (entries.size > 10_000) {
        for (const [k, v] of entries) if (v.resetAt <= now) entries.delete(k);
      }
      let entry = entries.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        entries.set(key, entry);
      }
      entry.count += amount;
      return { count: entry.count, retryAfterMs: entry.resetAt - now };
    },
    async clear(key) {
      entries.delete(key);
    },
    async undo(key, amount = 1) {
      const entry = entries.get(key);
      if (entry) entry.count = Math.max(0, entry.count - amount);
    },
  };
}

const HIT_SCRIPT =
  "local c = redis.call('INCRBY', KEYS[1], ARGV[2]) if redis.call('PTTL', KEYS[1]) < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end return c .. ':' .. redis.call('PTTL', KEYS[1])";
const UNDO_SCRIPT =
  "if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then return redis.call('DECRBY', KEYS[1], ARGV[1]) end return 0";

/** Shares counters between Vercel instances; if Redis fails, this instance still counts. */
export function createRedisCounters(command, fallback) {
  const orFallback = (run, method) => async (...args) => {
    try {
      return await run(...args);
    } catch (err) {
      console.error('Shared login counter failed:', err instanceof Error ? err.message : err);
      return fallback[method](...args);
    }
  };
  return {
    hit: orFallback(async (key, windowMs, amount = 1) => {
      const reply = await command(['EVAL', HIT_SCRIPT, '1', key, String(windowMs), String(amount)]);
      const [count, ttl] = String(reply).split(':').map(Number);
      return { count, retryAfterMs: Math.max(0, ttl) };
    }, 'hit'),
    clear: orFallback((key) => command(['DEL', key]), 'clear'),
    undo: orFallback((key, amount = 1) => command(['EVAL', UNDO_SCRIPT, '1', key, String(amount)]), 'undo'),
  };
}

/**
 * Counts an attempt before the password is checked, so parallel guesses cannot
 * slip through. Call succeeded() after a correct password to give it back.
 */
export async function beginLoginAttempt(counters, { address, username }) {
  const accountKey = `cg_login:account:${address}:${String(username).toLowerCase().slice(0, 80)}`;
  const addressKey = `cg_login:address:${address}`;
  const [account, fromAddress] = await Promise.all([
    counters.hit(accountKey, WINDOW_MS),
    counters.hit(addressKey, WINDOW_MS),
  ]);
  const blocked =
    account.count > MAX_PER_ACCOUNT
      ? account
      : fromAddress.count > MAX_PER_ADDRESS
      ? fromAddress
      : null;
  return {
    allowed: !blocked,
    retryAfterSec: blocked ? Math.max(1, Math.ceil(blocked.retryAfterMs / 1000)) : 0,
    async succeeded() {
      await Promise.all([counters.clear(accountKey), counters.undo(addressKey)]);
    },
  };
}
