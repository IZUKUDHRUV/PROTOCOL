import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { ensurePlatformState } from './platformEngine.mjs';
import { inspectSource } from './services/licensing.mjs';
import { readPage, searchAddress } from './services/pageExtraction.mjs';
import { rankReferences, toReference } from './services/references.mjs';
import { createRobots, isPathAllowed, parseRobots } from './services/robots.mjs';
import { createLimiter, createSteelClient } from './services/steelClient.mjs';
import { createReferenceResearch, parseSearchResults, readReferenceUrls } from './services/steelReferences.mjs';
import { picture } from './testing/outsideWorld.mjs';

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const INFO = { name: 'Aero X1', brand: 'Acme', category: 'Shoes', model: 'AX-100', description: '', colour: 'Black', variant: '' };
const product = (name, image, extra = {}) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name, image: [image].flat(), brand: { name: 'Acme' }, color: 'Black', mpn: 'AX-100', ...extra })}</script>`;

/**
 * A small web behind the real Steel SDK. Only the network answers are simulated, so requests,
 * retries, limits and the release of sessions are the app's own.
 */
function fakeWeb({ pages = {}, robots = {}, images = {}, commons = [], session = {}, failWith = null, releaseFails = 0 } = {}) {
  const calls = { scrape: [], sessions: [], commands: [], released: [], images: [], robots: [], headers: [] };
  const missing = { status: 404, html: '<p>gone</p>' };
  const fetchFn = async (input, init = {}) => {
    const url = new URL(String(input));
    if (url.hostname === 'api.steel.dev') {
      const body = init.body ? JSON.parse(init.body) : {};
      calls.headers.push(new Headers(init.headers).get('steel-api-key'));
      if (url.pathname === '/v1/scrape') {
        calls.scrape.push(body);
        if (failWith) return failWith(calls.scrape.length, init);
        const page = pages[body.url] || missing;
        if (page.hang) return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
        return json({ content: { html: page.html }, metadata: { statusCode: page.status || 200, title: page.title || '', urlSource: page.movedTo || body.url }, links: [] });
      }
      if (url.pathname === '/v1/sessions') {
        calls.sessions.push(body);
        return json({ id: `s${calls.sessions.length}`, status: 'live' });
      }
      if (url.pathname.endsWith('/release')) {
        if (releaseFails-- > 0) return json({ message: 'busy' }, 500);
        calls.released.push(url.pathname.split('/')[3]);
        return json({ success: true, message: 'released' });
      }
      if (url.pathname.endsWith('/commands')) {
        calls.commands.push(body.commands);
        if (session.fail) return json({ id: 'e1', state: 'failed', results: [{ ok: false, error: { code: session.fail } }] });
        const last = body.commands.at(-1);
        const value = body.commands.length === 2 ? session.hasBox !== false : { url: session.url, title: session.title, html: session.html };
        return json({ id: 'e1', state: 'completed', results: body.commands.map((c) => ({ ok: true, ...(c === last && { value }) })) });
      }
    }
    if (url.pathname === '/robots.txt') {
      calls.robots.push(url.hostname);
      const rules = robots[url.hostname];
      return typeof rules === 'number' ? new Response('', { status: rules }) : rules ? new Response(rules) : new Response('', { status: 404 });
    }
    if (url.hostname === 'commons.wikimedia.org') return json({ query: { pages: commons } });
    calls.images.push(url.href);
    const image = images[url.href];
    return image ? image() : new Response('no', { status: 404 });
  };
  const steel = (options = {}) =>
    createSteelClient({ getApiKey: () => 'secret-key', fetchImpl: fetchFn, retryBaseMs: 1, log: () => {}, limiter: (work) => work(), ...options });
  const research = (options = {}, client = steel()) => createReferenceResearch({ steel: client, robots: createRobots(), webSearch: () => false, ...options });
  return { calls, fetchFn, steel, research, network: { fetchFn } };
}
const photo = (seed, size) => async () => new Response(await picture(seed, size), { headers: { 'Content-Type': 'image/jpeg' } });
const sourceOf = (result, domain) => result.research.sources.find((s) => s.domain === domain);

let keepAlive;
before(() => {
  mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  keepAlive = setInterval(() => {}, 1000); // Timeout signals do not keep Node running by themselves.
});
after(() => {
  clearInterval(keepAlive);
  mock.restoreAll();
});

describe('robots.txt', () => {
  it('follows the most specific group and rule', () => {
    const rules = parseRobots('User-agent: *\nDisallow: /search\nAllow: /search/about\nDisallow: /*?q=\nDisallow: /*.pdf$\n\nUser-agent: OtherBot\nDisallow: /');
    assert.equal(isPathAllowed(rules, '/shoes'), true);
    assert.equal(isPathAllowed(rules, '/search?x=1'), false);
    assert.equal(isPathAllowed(rules, '/search/about'), true);
    assert.equal(isPathAllowed(rules, '/list?q=shoe'), false);
    assert.equal(isPathAllowed(rules, '/a.pdf'), false);
    assert.equal(isPathAllowed(rules, '/a.pdf.html'), true);
    assert.equal(isPathAllowed(parseRobots('User-agent: *\nDisallow: /\nUser-agent: CatalogGeniusBot\nDisallow:'), '/x'), true, 'our own group wins');
  });

  it('reads the file once per site, and leaves a site alone when it cannot be read', async () => {
    const web = fakeWeb({ robots: { 'closed.example': 'User-agent: *\nDisallow: /', 'down.example': 503 } });
    const robots = createRobots();
    assert.equal(await robots.refusal('https://open.example/a', web.network), null);
    assert.equal(await robots.refusal('https://open.example/b', web.network), null);
    assert.equal(web.calls.robots.length, 1);
    assert.match(await robots.refusal('https://closed.example/a', web.network), /does not allow/);
    assert.match(await robots.refusal('https://down.example/a', web.network), /could not be read/);
  });
});

describe('Steel client', () => {
  const fail = (status, code, headers) => () => json({ error: 'secret detail', code, message: 'secret detail' }, status, headers);

  it('maps failures to clear errors, retries only what can recover, and never shows the key', async () => {
    for (const [answer, code, attempts] of [
      [fail(401, 'invalid_api_key'), 'STEEL_AUTH_ERROR', 1],
      [fail(402, 'insufficient_funds'), 'STEEL_QUOTA_EXHAUSTED', 1],
      [fail(429, 'rate_limited'), 'STEEL_RATE_LIMITED', 2],
      [fail(429, 'rate_limited', { 'retry-after': '60' }), 'STEEL_RATE_LIMITED', 1],
      [fail(500, 'internal_error'), 'STEEL_UNAVAILABLE', 2],
      [() => { throw new TypeError('fetch failed secret-key'); }, 'STEEL_NETWORK_ERROR', 2],
    ]) {
      const web = fakeWeb({ failWith: answer });
      await assert.rejects(web.steel().scrape('https://a.example/p'), (err) => {
        assert.equal(err.code, code);
        assert.ok(!/secret/.test(err.message));
        return true;
      });
      assert.equal(web.calls.scrape.length, attempts, code);
    }
    const once = fakeWeb({ failWith: (n) => (n === 1 ? json({}, 503) : json({ content: { html: 'ok' }, metadata: { statusCode: 200 } })) });
    assert.equal((await once.steel().scrape('https://a.example/p')).html, 'ok');
    assert.ok(once.calls.headers.every((k) => k === 'secret-key'));
    await assert.rejects(once.steel({ getApiKey: () => '' }).scrape('https://a.example/p'), { code: 'STEEL_NOT_CONFIGURED' });
  });

  it('gives up on a page that takes too long, and logs no key and no address', async () => {
    const web = fakeWeb({ pages: { 'https://slow.example/private-path': { hang: true } } });
    const lines = [];
    await assert.rejects(web.steel({ scrapeTimeoutMs: 20, log: (l) => lines.push(l) }).scrape('https://slow.example/private-path'), { code: 'STEEL_TIMEOUT' });
    assert.equal(lines[0].host, 'slow.example');
    assert.ok(!/secret-key|private-path/.test(JSON.stringify(lines)));
  });

  it('releases the browser session after success, failure and cancellation, and tries again when that fails', async () => {
    const page = { url: 'https://a.example/s', title: 'Results', html: '<p>x</p>' };
    const run = async (web, options) => {
      const usage = { scrapes: 0, sessions: 0, sessionsReleased: 0 };
      const result = await web.steel().searchSite('https://a.example/', 'aero', { usage, ...options }).catch((err) => err);
      return { result, usage };
    };
    const good = fakeWeb({ session: page });
    const { result, usage } = await run(good);
    assert.equal(result.html, '<p>x</p>');
    assert.deepEqual(good.calls.released, ['s1']);
    assert.deepEqual(usage, { scrapes: 0, sessions: 1, sessionsReleased: 1 });
    assert.ok(good.calls.sessions[0].timeout <= 60_000, 'Steel ends a forgotten session itself');
    for (const option of ['solveCaptcha', 'useProxy', 'stealthConfig']) assert.ok(!(option in good.calls.sessions[0]), `${option} is not used`);

    const noBox = fakeWeb({ session: { hasBox: false } });
    assert.equal((await run(noBox)).result, null);
    assert.equal(noBox.calls.released.length, 1);

    const timedOut = fakeWeb({ session: { fail: 'timeout' }, releaseFails: 1 });
    const slow = await run(timedOut);
    assert.equal(slow.result.code, 'STEEL_TIMEOUT');
    assert.equal(slow.usage.sessionsReleased, 1);

    const cancelled = fakeWeb({ session: page });
    const abort = new AbortController();
    const client = cancelled.steel({ log: (l) => l.kind === 'session' && abort.abort(new Error('stop')) });
    await assert.rejects(client.searchSite('https://a.example/', 'aero', { signal: abort.signal }));
    assert.equal(cancelled.calls.released.length, 1);
  });

  it('limits open requests and requests per minute, and frees the place of one that failed', async () => {
    let time = 0;
    let open = 0;
    let most = 0;
    const waits = [];
    const limit = createLimiter({ concurrent: 2, perMinute: 4, now: () => time, pause: async (ms) => { waits.push(ms); time += ms; } });
    const job = (i) => limit(async () => {
      most = Math.max(most, ++open);
      await new Promise((r) => setTimeout(r, 2));
      open -= 1;
      if (i === 1) throw new Error('x');
      return i;
    });
    const results = await Promise.allSettled([0, 1, 2, 3, 4, 5].map(job));
    assert.equal(most, 2);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 5);
    assert.ok(waits.length >= 1 && time >= 60_000, 'the fifth request waits for the next minute');
  });
});

describe('Reading product pages', () => {
  it('takes facts and photos from structured data, and leaves out what is not stated', () => {
    const page = readPage({ url: 'https://www.acme.com/p/x', title: 'Aero', html: product('Aero X1', ['/a.jpg', '/a.jpg', '/logo.png'], { mpn: undefined }) }, 'Aero X1');
    assert.deepEqual(page.images.map((i) => i.imageUrl), ['https://www.acme.com/a.jpg']);
    assert.deepEqual([page.product.name, page.product.brand, page.product.colour, page.product.model], ['Aero X1', 'Acme', 'Black', null]);
    assert.equal(page.images[0].width, null, 'an unknown size stays unknown');
  });

  it('falls back to pictures that name the product, and finds none on a page without them', () => {
    const html = '<img src="/banner.jpg" alt="Sale"><img srcset="/s.jpg 300w, /l.jpg 1200w" alt="Aero X1 side"><img src="/tiny.jpg" alt="Aero X1" width="40">';
    assert.deepEqual(readPage({ url: 'https://a.example/', html }, 'Aero X1').images.map((i) => i.imageUrl), ['https://a.example/l.jpg']);
    assert.deepEqual(readPage({ url: 'https://a.example/', html: '<p>text only</p>' }, 'Aero X1').images, []);
  });

  it('finds how a site can be searched, on that site only', () => {
    const read = (html) => readPage({ url: 'https://www.acme.com/', html }).search;
    const form = read('<form action="/find"><input type="search" name="q"></form>');
    assert.equal(searchAddress(form, 'aero x1', 'https://www.acme.com/'), 'https://www.acme.com/find?q=aero%20x1');
    const elsewhere = read('<script type="application/ld+json">{"@type":"WebSite","potentialAction":{"target":"https://evil.example/?q={q}"}}</script>');
    assert.equal(searchAddress(elsewhere, 'aero', 'https://www.acme.com/'), null);
    assert.deepEqual(read('<input placeholder="Search shoes">'), { template: null, hasBox: true });
  });

  it('reads seller links and search results', () => {
    assert.deepEqual(readReferenceUrls('https://a.example/p, https://b.example/q\nnot-a-link https://a.example/p'), ['https://a.example/p', 'https://b.example/q']);
    const html = '<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.example%2Fp&amp;rut=1">A</a><a class="result__a" href="https://duckduckgo.com/y.js?ad_domain=x">Ad</a>';
    assert.deepEqual(parseSearchResults(html), ['https://a.example/p']);
  });
});

describe('Finding product references', () => {
  let web;
  beforeEach(() => { web = null; });
  const discover = (input, options) => web.research(options).discover({ info: INFO, network: web.network, ...input });

  it('opens the seller’s page first and records where each photo is from', async () => {
    const url = 'https://shop.example/aero';
    web = fakeWeb({ pages: { [url]: { title: 'Aero X1 | Shop', html: product('Aero X1', 'https://cdn.example/a.jpg') } } });
    const { references, research } = await discover({ referenceUrls: [url], searchWeb: false, productId: 'p1' });
    assert.equal(web.calls.scrape.length, 1);
    assert.equal(web.calls.sessions.length, 0, 'a known page needs no browser session');
    assert.equal(references.length, 1);
    const { sourceUrl, sourceDomain, productId, origin, extractedName, extractedModel, extractedColour, extractionStatus, width, retrievedAt } = references[0];
    assert.deepEqual([sourceUrl, sourceDomain, productId, origin, extractedName, extractedModel, extractedColour, extractionStatus, width],
      [url, 'shop.example', 'p1', 'seller_link', 'Aero X1', 'AX-100', 'Black', 'product_data', null]);
    assert.ok(Date.parse(retrievedAt));
    assert.deepEqual([research.scrapes, research.sessions, research.problem], [1, 0, null]);
  });

  it('looks on the brand’s site through its own search page, then on shops, and skips other products', async () => {
    const found = 'https://www.acme.com/find?q=aero%20x1%20ax%20100%20black';
    const results = ['https://www.flipkart.com/aero-x1', 'https://www.pinterest.com/pin/1', 'https://www.gettyimages.com/x', 'https://other.example/boots']
      .map((u) => `<a class="result__a" href="${u}">r</a>`).join('');
    web = fakeWeb({
      pages: {
        'https://www.acme.com/': { title: 'Acme official', html: '<form action="/find"><input type="search" name="q"></form>' },
        [found]: { title: 'Results', html: '<a href="/p/aero-x1-ax-100-black">Aero X1 AX-100 Black</a><a href="/p/boots">Boots</a>' },
        'https://www.acme.com/p/aero-x1-ax-100-black': { title: 'Aero X1', html: product('Aero X1', '/a.jpg') },
        'https://html.duckduckgo.com/html/?q=Acme%20Aero%20X1%20AX-100%20Black': { title: 'Search', html: results },
        'https://www.flipkart.com/aero-x1': { title: 'Acme Aero X1', html: product('Acme Aero X1', '/f.jpg') },
        'https://other.example/boots': { title: 'Winter boots', html: product('Winter boots', '/b.jpg') },
      },
    });
    const result = await discover({}, { webSearch: () => true });
    assert.deepEqual(result.references.map((r) => [r.sourceDomain, r.sourceType]), [['acme.com', 'official_brand'], ['flipkart.com', 'retailer']]);
    assert.equal(sourceOf(result, 'other.example').outcome, 'other_product');
    const opened = web.calls.scrape.map((c) => c.url).join(' ');
    assert.ok(!/pinterest|gettyimages/.test(opened), 'user posts and paid stock are not opened');
    assert.equal(web.calls.sessions.length, 0);
    assert.equal(result.research.scrapes, web.calls.scrape.length);
  });

  it('opens a browser session only when a site has nothing but a search box', async () => {
    web = fakeWeb({
      pages: {
        'https://www.acme.com/': { title: 'Acme', html: '<input type="search" placeholder="Search">' },
        'https://www.acme.com/p/aero-x1-ax-100': { title: 'Aero X1', html: product('Aero X1', '/a.jpg') },
      },
      session: { url: 'https://www.acme.com/results', title: 'Results', html: '<a href="/p/aero-x1-ax-100">Aero X1 AX-100</a>' },
    });
    const { references, research } = await discover({});
    assert.equal(references.length, 1);
    assert.deepEqual([research.sessions, research.sessionsReleased], [1, 1]);
    assert.equal(web.calls.released.length, 1);
  });

  it('respects closed sites, notes them, and goes on with the next source', async () => {
    const [closed, blocked, challenge, empty, good] = ['closed', 'blocked', 'challenge', 'empty', 'good'].map((n) => `https://${n}.example/aero-x1`);
    web = fakeWeb({
      robots: { 'closed.example': 'User-agent: *\nDisallow: /' },
      pages: {
        [blocked]: { status: 403, html: '<p>no</p>' },
        [challenge]: { title: 'Just a moment...', html: '<p>Checking</p>' },
        [empty]: { title: 'Aero X1', html: '<p>No pictures here</p>' },
        [good]: { title: 'Aero X1', html: product('Aero X1', '/a.jpg') },
      },
    });
    const result = await discover({ referenceUrls: [closed, blocked, challenge, empty, good], searchWeb: false });
    assert.deepEqual(result.references.map((r) => r.sourceDomain), ['good.example']);
    assert.deepEqual(['closed', 'blocked', 'challenge', 'empty', 'good'].map((n) => sourceOf(result, `${n}.example`).outcome), ['not_allowed', 'blocked', 'blocked', 'no_photos', 'found']);
    assert.ok(!web.calls.scrape.some((c) => c.url === closed), 'a page that robots.txt closes is never sent to Steel');
  });

  it('checks the rules of the site a page moved to, and refuses private addresses', async () => {
    web = fakeWeb({
      robots: { 'closed.example': 'User-agent: *\nDisallow: /' },
      pages: { 'https://a.example/x': { title: 'Aero X1', html: product('Aero X1', '/a.jpg'), movedTo: 'https://closed.example/x' } },
    });
    const result = await discover({ referenceUrls: ['https://a.example/x', 'http://169.254.169.254/latest'], searchWeb: false });
    assert.equal(result.references.length, 0);
    assert.equal(sourceOf(result, 'a.example').outcome, 'not_allowed');
    assert.equal(sourceOf(result, '169.254.169.254').outcome, 'failed');
    assert.equal(web.calls.scrape.length, 1);
  });

  it('stops at a refused key, but keeps what it already has', async () => {
    const refused = () => json({ code: 'invalid_api_key' }, 401);
    web = fakeWeb({ failWith: refused });
    await assert.rejects(discover({}, { webSearch: () => true }), { code: 'STEEL_AUTH_ERROR' });
    assert.equal(web.calls.scrape.length, 1, 'no more requests after a refused key');
    const file = { title: 'File:Acme Aero X1 AX-100.jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/a.jpg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Acme_Aero_X1_AX-100.jpg', mime: 'image/jpeg', width: 900, height: 900 }] };
    web = fakeWeb({ failWith: refused, commons: [file, { ...file, title: 'File:Sunset.jpg' }] });
    const { references, research } = await discover({});
    assert.deepEqual(references.map((r) => [r.provider, r.sourceType]), [['wikimedia_commons', 'open_licence']]);
    assert.equal(research.problem.code, 'STEEL_AUTH_ERROR');
  });

  it('reuses a result for a while without new requests, and gives it the right product', async () => {
    const url = 'https://shop.example/aero';
    web = fakeWeb({ pages: { [url]: { title: 'Aero X1', html: product('Aero X1', '/a.jpg') } } });
    let time = Date.now();
    const research = web.research({ now: () => time });
    const ask = (productId, info = INFO) => research.discover({ info, referenceUrls: [url], searchWeb: false, productId, network: web.network });
    await ask('p1');
    const second = await ask('p2');
    assert.deepEqual([second.research.cached, second.research.scrapes, second.references[0].productId], [true, 0, 'p2']);
    await ask('p3', { ...INFO, colour: 'White' });
    assert.equal(web.calls.scrape.length, 2, 'another colour is another search');
    time += 31 * 60_000;
    await ask('p1');
    assert.equal(web.calls.scrape.length, 3);
  });

  it('never opens more pages than its limit', async () => {
    const urls = Array.from({ length: 12 }, (_, i) => `https://s${i}.example/aero-x1`);
    web = fakeWeb();
    await discover({ referenceUrls: urls, searchWeb: false });
    assert.equal(web.calls.scrape.length, 8);
  });
});

describe('Checking found photos', () => {
  it('drops broken, empty, tiny, blank and repeated photos and says why', async () => {
    const at = (n) => `https://cdn.example/${n}.jpg`;
    const body = (data, type = 'image/jpeg') => async () => new Response(data, { headers: { 'Content-Type': type } });
    const web = fakeWeb({
      images: {
        [at('good')]: photo(1), [at('copy')]: photo(1, { width: 500, height: 500 }), [at('tiny')]: photo(2, { width: 90, height: 90 }),
        [at('empty')]: body(''), [at('corrupt')]: body('not an image'), [at('html')]: body('<p>x</p>', 'text/html'),
      },
    });
    const refs = ['good', 'good', 'copy', 'tiny', 'empty', 'corrupt', 'html', 'missing'].map((n) =>
      toReference({ title: 'Aero X1', sourceUrl: `https://a.example/${n}`, imageUrl: at(n), width: null, height: null }, INFO));
    refs.push(toReference({ title: 'Aero X1', sourceUrl: 'https://a.example/stock', imageUrl: 'https://image.shutterstock.com/x.jpg' }, INFO));
    const { references, duplicatesRemoved, rejected } = await rankReferences(refs, INFO, web.network);
    assert.equal(references.filter((r) => r.sourceType !== 'paid_stock').length, 1);
    assert.equal(references.find((r) => r.sourceType !== 'paid_stock').width >= 500, true, 'the size is measured');
    assert.equal(duplicatesRemoved, 2);
    const why = Object.fromEntries(rejected.map((r) => [r.imageUrl.match(/(\w+)\.jpg/)[1], r.reason]));
    assert.match(why.tiny, /90 by 90/);
    assert.match(why.empty, /empty/);
    assert.match(why.corrupt, /damaged/);
    assert.match(why.html, /usable image/);
    assert.match(why.missing, /HTTP 404/);
    assert.ok(!web.calls.images.some((u) => u.includes('shutterstock')), 'a stock library’s photo is not downloaded');
    assert.equal(references.find((r) => r.sourceType === 'paid_stock').sourceUrl, 'https://a.example/stock', 'and stays marked, whichever page shows it');
  });

  it('uses what the opened page said about its licence, without opening it again', async () => {
    const url = 'https://photos.example/aero-x1';
    const licence = '<script type="application/ld+json">{"@type":"ImageObject","contentUrl":"https://photos.example/a.jpg","license":"https://creativecommons.org/licenses/by-nc/4.0/"}</script>';
    const web = fakeWeb({ pages: { [url]: { title: 'Aero X1', html: `<meta property="og:image" content="/a.jpg">${licence}` } } });
    const { references } = await web.research().discover({ info: INFO, referenceUrls: [url], searchWeb: false, network: web.network });
    const evidence = await inspectSource(references[0], { fetchFn: () => assert.fail('the page is not opened twice') });
    assert.equal(evidence.licence.commercial, 'prohibited');
    assert.equal(evidence.evidenceUrl, url);
  });
});

it('adds Steel to a saved list of integrations without changing the others', () => {
  const state = { platform: { mcpIntegrations: [{ id: 'shopify', name: 'Mine', enabled: false, lastSyncAt: '2026-01-01' }] } };
  const { mcpIntegrations } = ensurePlatformState(state);
  assert.equal(mcpIntegrations[0].enabled, false);
  assert.equal(mcpIntegrations.filter((i) => i.id === 'steel').length, 1);
  assert.equal(ensurePlatformState(state).mcpIntegrations.length, mcpIntegrations.length);
});
