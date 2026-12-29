import crypto from 'node:crypto';
import { HttpError } from '../httpError.mjs';
import { readLimitedBytes, validatePublicHttpUrl } from '../urlImporter.mjs';
import { readPageLicence } from './licensing.mjs';
import { readPage, refusalOf, searchAddress, webAddress, words, wordShare } from './pageExtraction.mjs';
import { buildReferenceQueries, classifySource, registeredName, toReference } from './references.mjs';
import { createRobots } from './robots.mjs';
import { createSteelClient, STEEL_STOPS } from './steelClient.mjs';

/**
 * Step 2 of the AI Studio agent: finds candidate reference photos on product pages with Steel.
 * Order: the seller's links, source pages the catalog already knows, the brand's own site, shops and
 * other pages from a public web search, then openly licensed photos on Wikimedia Commons.
 * It only finds photos. Whether one may be used is licensing.mjs's decision.
 */
export const MAX_REFERENCE_URLS = 5;
const MAX_SCRAPES = 8;
const MAX_WEB_PAGES = 4;
const MAX_BRAND_PAGES = 2;
const ENOUGH_PAGES = 3;
const BUDGET_MS = 75_000;
const LAST_START_MS = 15_000; // A page that starts later than this before the end would not finish.
const CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_CACHED = 100;
const NAME_MATCH = 0.6;
const DIRECT_IMAGE = /\.(?:jpe?g|png|webp|avif)$/i;
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

const joinWords = (...parts) => [...new Map(parts.flatMap(words).map((w) => [w, w])).values()].join(' ');
const siteOf = (url) => registeredName(new URL(url).hostname);
const hostOf = (url) => new URL(url).hostname.replace(/^www\./, '');

/** Reads links typed by a seller: one per line, or separated by spaces, commas or semicolons. */
export function readReferenceUrls(raw) {
  const list = (Array.isArray(raw) ? raw : [raw]).flatMap((v) => String(v ?? '').split(/[\s;|]+|,(?=\s*https?:)/i));
  const urls = list.map((v) => v.trim()).filter((v) => /^https?:\/\//i.test(v) && v.length <= 2000).map((v) => webAddress(v)).filter(Boolean);
  return [...new Set(urls)].slice(0, MAX_REFERENCE_URLS);
}

/** Addresses out of DuckDuckGo's plain HTML results. Adverts are left out. */
export function parseSearchResults(html) {
  const found = [];
  for (const [tag] of String(html || '').matchAll(/<a\b[^>]*class=["'][^"']*result__a[^"']*["'][^>]*>/gi)) {
    const href = webAddress(/href=["']([^"']+)["']/i.exec(tag)?.[1], 'https://html.duckduckgo.com/');
    if (!href) continue;
    const url = new URL(href);
    const target = registeredName(url.hostname) === 'duckduckgo' ? webAddress(url.searchParams.get('uddg')) : href;
    if (target && registeredName(new URL(target).hostname) !== 'duckduckgo' && !found.includes(target)) found.push(target);
  }
  return found;
}

export function createReferenceResearch({
  steel = createSteelClient(),
  robots = createRobots(),
  cache = new Map(),
  now = Date.now,
  budgetMs = BUDGET_MS,
  webSearch = () => String(process.env.REFERENCE_WEB_SEARCH || '').toLowerCase() !== 'off',
} = {}) {
  /** Opens one page politely: public address, robots.txt, then Steel. Throws with a reason. */
  async function openPage(address, { network, signal, usage, wantedName }) {
    const url = (await validatePublicHttpUrl(address, network)).href;
    const refused = await robots.refusal(url, { ...network, signal });
    if (refused) throw new HttpError(403, refused, { code: 'ROBOTS_DISALLOWED' });
    const page = await steel.scrape(url, { signal, usage });
    return checkPage(page, url, { network, signal, wantedName });
  }

  async function checkPage(page, asked, { network, signal, wantedName }) {
    const blocked = refusalOf(page);
    if (blocked) throw new HttpError(403, blocked, { code: 'SITE_BLOCKED' });
    if (page.status >= 400) throw new HttpError(404, `The page answered with HTTP ${page.status}.`, { code: 'PAGE_NOT_FOUND' });
    if (!page.html) throw new HttpError(502, 'The page came back empty.', { code: 'PAGE_EMPTY' });
    if (new URL(page.url).origin !== new URL(asked).origin) {
      // The page moved to another site, whose own rules apply.
      await validatePublicHttpUrl(page.url, network);
      const refused = await robots.refusal(page.url, { ...network, signal });
      if (refused) throw new HttpError(403, refused, { code: 'ROBOTS_DISALLOWED' });
    }
    return { ...readPage(page, wantedName), html: page.html };
  }

  async function searchCommons(query, { network, signal }) {
    const url = `${COMMONS_API}?${new URLSearchParams({
      action: 'query', generator: 'search', gsrsearch: `${query} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '5',
      prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: '1280', format: 'json', formatversion: '2',
    })}`;
    const timeout = AbortSignal.timeout(8000);
    const res = await (network?.fetchFn || globalThis.fetch)(url, {
      headers: { 'User-Agent': 'CatalogGeniusBot/1.0' },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new HttpError(502, `Wikimedia Commons answered with HTTP ${res.status}.`, { code: 'COMMONS_UNAVAILABLE' });
    }
    const data = JSON.parse((await readLimitedBytes(res, 1_000_000)).toString('utf8'));
    return (data?.query?.pages || []).flatMap((page) => {
      const info = page.imageinfo?.[0];
      if (!info?.url || !/^image\/(?:jpeg|png|webp)$/.test(info.mime || '')) return [];
      return [{
        title: String(page.title || '').replace(/^File:|\.\w+$/g, ''),
        sourceUrl: info.descriptionurl,
        imageUrl: info.thumburl || info.url,
        thumbnailUrl: info.thumburl || null,
        width: info.thumbwidth || info.width || null,
        height: info.thumbheight || info.height || null,
      }];
    });
  }

  /**
   * @param referenceUrls links the seller gave, opened first
   * @param savedUrls source pages already recorded on the product
   * @param searchWeb false opens only those links
   */
  async function discover({ info, referenceUrls = [], savedUrls = [], searchWeb = true, productId = null, network = {}, signal }) {
    const key = crypto.createHash('sha256').update(JSON.stringify([info.name, info.brand, info.model, info.colour, info.variant, info.category, referenceUrls, savedUrls, searchWeb].map((v) => v || ''))).digest('hex');
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now()) {
      const copy = structuredClone(hit.value);
      copy.references.forEach((ref) => Object.assign(ref, { productId }));
      return { ...copy, research: { ...copy.research, scrapes: 0, sessions: 0, sessionsReleased: 0, cached: true } };
    }

    const usage = { scrapes: 0, sessions: 0, sessionsReleased: 0 };
    const sources = [];
    const queries = [];
    const references = new Map();
    const opened = new Set();
    const deadline = now() + budgetMs;
    const budget = AbortSignal.timeout(budgetMs);
    const inner = signal ? AbortSignal.any([signal, budget]) : budget;
    const wantedName = info.name || '';
    const wanted = joinWords(info.brand, info.name, info.model);
    const [{ query } = {}, { query: commonsQuery } = {}] = buildReferenceQueries(info);
    const context = { network, signal: inner, usage, wantedName };
    let stop = null; // An error that makes every further Steel request pointless.
    let pagesWithPhotos = 0;
    let planned = 0;

    const mayOpen = () => !stop && planned < MAX_SCRAPES && deadline - now() > LAST_START_MS;
    const note = (address, stage, outcome, detail) =>
      sources.push({ domain: hostOf(address), url: address, stage, outcome, detail });

    /** Runs one step. A failure is recorded and the search goes on with the next source. */
    async function attempt(address, stage, work) {
      try {
        return await work();
      } catch (err) {
        signal?.throwIfAborted();
        if (STEEL_STOPS.has(err?.code)) stop ||= err;
        const known = err instanceof HttpError;
        const outcome = { ROBOTS_DISALLOWED: 'not_allowed', SITE_BLOCKED: 'blocked' }[err?.code] || 'failed';
        note(address, stage, outcome, budget.aborted ? 'There was no time left to open it.' : known ? err.message : String(err?.message || 'The page could not be read.').slice(0, 160));
        return null;
      }
    }

    async function open(address, stage) {
      const id = address.replace(/#.*$/, '');
      if (opened.has(id) || !mayOpen()) return null;
      opened.add(id);
      planned += 1;
      return attempt(address, stage, () => openPage(address, context));
    }

    async function keep(page, stage, provider = 'steel') {
      const added = [];
      for (const image of page.images) {
        const refused = page.licence ? null : await robots.refusal(image.imageUrl, { ...network, signal: inner }).catch(() => 'Not reachable.');
        if (refused) continue;
        const { product = {} } = page;
        const ref = toReference(
          {
            provider,
            origin: stage,
            productId,
            title: product.name || image.alt || page.title || hostOf(page.url),
            pageTitle: page.title || null,
            sourceUrl: page.url,
            imageUrl: image.imageUrl,
            thumbnailUrl: image.thumbnailUrl || null,
            width: image.width,
            height: image.height,
            imageAlt: image.alt || null,
            extractedName: product.name || null,
            extractedBrand: product.brand || null,
            extractedModel: product.model || null,
            extractedColour: product.colour || null,
            extractionStatus: page.isProduct ? 'product_data' : product.name || image.alt || page.title ? 'page_only' : 'image_only',
            pageEvidence: page.html ? readPageLicence(page.html, page.url, image.imageUrl) : page.pageEvidence || null,
          },
          info
        );
        if (!references.has(ref.id)) {
          references.set(ref.id, ref);
          added.push(ref);
        }
      }
      return added.length;
    }

    /** Opens a product page and keeps its photos when it shows this product. */
    async function readProductPage(address, stage) {
      const page = await open(address, stage);
      if (!page) return;
      const trusted = stage === 'seller_link' || stage === 'saved_source';
      const match = wordShare(wantedName, `${page.product.name || ''} ${page.title || ''} ${decodeURI(new URL(page.url).pathname)}`);
      if (!trusted && match !== null && match < NAME_MATCH) {
        note(address, stage, 'other_product', 'The page shows another product.');
        return;
      }
      const added = await attempt(address, stage, () => keep(page, stage));
      if (added === null) return;
      if (added) pagesWithPhotos += 1;
      note(address, stage, added ? 'found' : 'no_photos', added ? `${added} photo${added === 1 ? '' : 's'} found.` : 'The page has no usable product photo.');
    }

    /** Links on a page that lead to this product, best match first. */
    function productLinks(page) {
      const here = siteOf(page.url);
      const scored = new Map();
      for (const link of page.links) {
        if (siteOf(link.url) !== here || opened.has(link.url) || link.url === page.url) continue;
        const path = new URL(link.url).pathname;
        if (path === '/' || /\/(?:search|cart|login|account|help|blog|news|stores?)\b/i.test(path)) continue;
        const found = new Set(words(`${link.text} ${path}`));
        const name = wordShare(joinWords(info.name, info.model), found) || 0;
        if (name < NAME_MATCH) continue;
        const score = name + 0.3 * (wordShare(`${info.colour || ''} ${info.variant || ''}`, found) || 0);
        if (score > (scored.get(link.url) || 0)) scored.set(link.url, score);
      }
      return [...scored].sort((a, b) => b[1] - a[1]).slice(0, MAX_BRAND_PAGES).map(([url]) => url);
    }

    async function researchBrandSite() {
      const slug = words(info.brand).join('').normalize('NFKD').replace(/[^a-z0-9]/g, '');
      if (slug.length < 2) return;
      // A guess, kept only when the page itself names the brand.
      const home = `https://www.${slug}.com/`;
      const page = await open(home, 'brand_site');
      if (!page) return;
      if (!(wordShare(info.brand, `${page.title || ''} ${page.siteName || ''}`) >= 0.5)) {
        note(home, 'brand_site', 'other_site', 'This address does not seem to belong to the brand.');
        return;
      }
      let links = productLinks(page);
      const siteQuery = joinWords(info.name, info.model, info.colour);
      const address = !links.length && searchAddress(page.search, siteQuery, page.url);
      if (address) {
        const results = await open(address, 'brand_search');
        if (results) links = productLinks(results);
      } else if (!links.length && page.search.hasBox && mayOpen()) {
        // The only case that needs a real browser session: typing into a search box.
        const results = await attempt(home, 'brand_search', async () => {
          const found = await steel.searchSite(page.url, siteQuery, { signal: inner, usage });
          return found && checkPage(found, page.url, context);
        });
        if (results) links = productLinks(results);
      }
      if (!links.length) note(home, 'brand_site', 'no_match', 'This product was not found on the brand’s site.');
      await Promise.all(links.map((url) => readProductPage(url, 'brand_site')));
    }

    async function researchWeb() {
      const address = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
      queries.push(query);
      const page = await open(address, 'web_search');
      if (!page) return;
      const order = { official_brand: 0, retailer: 1, open_licence: 2, other: 3 };
      const perSite = new Set();
      const pages = parseSearchResults(page.html)
        .map((url) => ({ url, type: classifySource(url, info.brand).type }))
        .filter(({ url, type }) => type in order && !opened.has(url))
        .sort((a, b) => order[a.type] - order[b.type])
        .filter(({ url }) => !perSite.has(hostOf(url)) && perSite.add(hostOf(url)))
        .slice(0, MAX_WEB_PAGES);
      note(address, 'web_search', pages.length ? 'found' : 'no_match', `${pages.length} page${pages.length === 1 ? '' : 's'} to look at.`);
      await Promise.all(pages.map(({ url }) => readProductPage(url, 'web_search')));
    }

    async function researchCommons() {
      queries.push(commonsQuery);
      await attempt('https://commons.wikimedia.org/', 'open_licence', async () => {
        const results = (await searchCommons(commonsQuery, { network, signal: inner })).filter((r) => (wordShare(wanted, r.title) || 0) >= NAME_MATCH);
        for (const r of results) {
          const ref = toReference({ provider: 'wikimedia_commons', origin: 'open_licence', productId, extractionStatus: 'page_only', pageTitle: r.title, ...r }, info);
          references.set(ref.id, ref);
        }
        note('https://commons.wikimedia.org/', 'open_licence', results.length ? 'found' : 'no_match', `${results.length} openly licensed photo${results.length === 1 ? '' : 's'} found.`);
      });
    }

    async function readLink(address, stage) {
      if (!DIRECT_IMAGE.test(new URL(address).pathname)) return readProductPage(address, stage);
      const refused = await robots.refusal(address, { ...network, signal: inner });
      if (refused) return note(address, stage, 'not_allowed', refused);
      // A link to the picture itself needs no browser, and says nothing about its licence.
      const pageEvidence = { scope: 'none', licence: null, licenceUrl: null, notice: null, credit: null, ambiguous: false };
      const image = { imageUrl: address, width: null, height: null, alt: null };
      await keep({ url: address, title: null, images: [image], pageEvidence }, stage, 'seller_link');
      note(address, stage, 'found', 'A direct link to a photo.');
    }

    await Promise.all(referenceUrls.map((url) => readLink(url, 'seller_link')));
    if (searchWeb && query) {
      if (pagesWithPhotos < ENOUGH_PAGES) await Promise.all(savedUrls.slice(0, 2).map((url) => readProductPage(url, 'saved_source')));
      if (pagesWithPhotos < ENOUGH_PAGES) await researchBrandSite();
      if (pagesWithPhotos < ENOUGH_PAGES && webSearch()) await researchWeb();
      await researchCommons();
    }
    signal?.throwIfAborted();

    const found = [...references.values()];
    if (!found.length && stop) throw stop;
    const result = {
      references: found,
      queries,
      research: { ...usage, cached: false, problem: stop ? { code: stop.code, message: stop.message } : null, sources },
    };
    if (found.length && !stop) {
      cache.set(key, { value: structuredClone(result), expiresAt: now() + CACHE_TTL_MS });
      while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
    }
    return result;
  }

  return {
    isConfigured: () => steel.isConfigured(),
    discover,
    clearCache: () => cache.clear(),
    /** Reads one page the caller names, for the API. */
    async readPage(address, { network = {}, signal } = {}) {
      const usage = { scrapes: 0, sessions: 0, sessionsReleased: 0 };
      const { html: _html, links: _links, search: _search, ...page } = await openPage(address, { network, signal, usage, wantedName: '' });
      return { ...page, scrapes: usage.scrapes };
    },
    /** One real request, for the "Test connection" button. */
    async test({ signal } = {}) {
      const page = await steel.scrape('https://example.com/', { signal });
      if (page.status !== 200 || !page.html) throw new HttpError(502, 'Steel answered, but without the test page.', { code: 'STEEL_UNAVAILABLE' });
      return page;
    },
  };
}

/** One per server process, so its short cache and its request limits are shared between requests. */
export const referenceResearch = createReferenceResearch();
/** Stands in while an admin has switched Steel off. */
export const NO_RESEARCH = { isConfigured: () => false };
