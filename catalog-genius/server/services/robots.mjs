import { fetchPublicPage, readLimitedBytes, validatePublicHttpUrl } from '../urlImporter.mjs';

/** Reads and follows robots.txt (RFC 9309) before a page is opened automatically. */
export const ROBOT_NAME = 'CatalogGeniusBot';
const TIMEOUT_MS = 6000;
const MAX_BYTES = 500 * 1024;
const TTL_MS = 60 * 60 * 1000;
const MAX_CACHED = 200;

/** The rules for one robot: its own group when there is one, otherwise the group for everyone. */
export function parseRobots(text, robot = ROBOT_NAME) {
  const groups = [];
  let current = null;
  let readingAgents = false;
  for (const line of String(text || '').split(/\r\n|\r|\n/)) {
    const match = /^\s*([\w-]+)\s*:\s*(.*)$/.exec(line.replace(/#.*$/, ''));
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === 'user-agent') {
      if (!readingAgents) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      readingAgents = true;
    } else if (key === 'allow' || key === 'disallow') {
      readingAgents = false;
      if (current && value) current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  const own = groups.filter((g) => g.agents.includes(robot.toLowerCase()));
  return (own.length ? own : groups.filter((g) => g.agents.includes('*'))).flatMap((g) => g.rules);
}

/** Matches with `*` and a final `$`, without a regular expression a site could make slow. */
function matches(pattern, path) {
  const toEnd = pattern.endsWith('$');
  const parts = (toEnd ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  if (parts.length === 1) return !toEnd || at === path.length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  const last = parts.at(-1);
  if (toEnd) return path.length - last.length >= at && path.endsWith(last);
  return path.indexOf(last, at) >= 0;
}

/** The longest matching rule decides, and Allow wins a tie. */
export function isPathAllowed(rules, path) {
  let best = null;
  for (const rule of rules) {
    if (!matches(rule.path, path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best ? best.allow : true;
}

export function createRobots({ now = Date.now, cache = new Map() } = {}) {
  async function load(origin, { fetchFn, signal, allowLocalHttp } = {}) {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const { response } = await fetchPublicPage(
      await validatePublicHttpUrl(`${origin}/robots.txt`, { allowLocalHttp }),
      { fetchFn, allowLocalHttp, accept: 'text/plain,*/*;q=0.5' },
      signal ? AbortSignal.any([signal, timeout]) : timeout
    );
    if (response.ok) return parseRobots((await readLimitedBytes(response, MAX_BYTES)).toString('utf8'));
    await response.body?.cancel();
    if (response.status >= 500 || response.status === 429) throw new Error(`HTTP ${response.status}`);
    return []; // No robots.txt means no rules.
  }

  return {
    /** Resolves with null when the page may be opened, or with the reason why not. */
    async refusal(address, network = {}) {
      const url = new URL(address);
      const hit = cache.get(url.origin);
      let rules = hit && hit.expiresAt > now() ? hit.rules : null;
      if (!rules) {
        try {
          rules = await load(url.origin, network);
        } catch {
          network.signal?.throwIfAborted();
          return 'Its robots.txt could not be read, so the site was left alone.';
        }
        cache.delete(url.origin);
        cache.set(url.origin, { rules, expiresAt: now() + TTL_MS });
        while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
      }
      return isPathAllowed(rules, `${url.pathname}${url.search}`) ? null : 'Its robots.txt does not allow automated visits to this page.';
    },
  };
}
