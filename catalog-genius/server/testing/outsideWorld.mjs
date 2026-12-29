import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { mock } from 'node:test';
import sharp from 'sharp';

/**
 * Test double for the outside world: Steel, a web search page, Gemini, source websites and DNS.
 * Both backends run their real code on top of it. Nothing here is used by the app.
 */
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** A distinct picture per seed, so duplicate detection has something real to compare. */
export async function picture(seed, { width = 1024, height = 1024, format = 'jpeg' } = {}) {
  const cells = Buffer.from(Array.from({ length: 8 * 8 * 3 }, (_, i) => crypto.createHash('md5').update(`${seed}:${i}`).digest()[0]));
  return sharp(cells, { raw: { width: 8, height: 8, channels: 3 } })
    .resize(width, height, { kernel: 'nearest', fit: 'fill' })
    .toFormat(format)
    .toBuffer();
}

const SOURCES = {
  official: { page: 'https://www.acme.com/p/aero-x1', image: 'https://cdn.acme.com/aero-x1.jpg', title: 'Acme Aero X1 blue', seed: 1, html: '<p>© Acme Inc.</p>' },
  duplicate: { page: 'https://blog.example.org/aero', image: 'https://blog.example.org/copy.jpg', title: 'Aero X1', seed: 1, html: '<p>hello</p>' },
  attribution: {
    page: 'https://photos.example.net/aero-x1', image: 'https://photos.example.net/aero-x1.jpg', title: 'Acme Aero X1 blue photo', seed: 2,
    html: '<script type="application/ld+json">{"@type":"ImageObject","contentUrl":"https://photos.example.net/aero-x1.jpg","license":"https://creativecommons.org/licenses/by/4.0/","creator":{"name":"Asha Rao"}}</script>',
  },
  permitted: { page: 'https://www.pexels.com/photo/aero-123/', image: 'https://images.pexels.com/photos/123/aero.jpg', title: 'Acme Aero X1', seed: 3, html: '' },
  restricted: { page: 'https://www.shutterstock.com/image-photo/aero-9', image: 'https://image.shutterstock.com/aero-9.jpg', title: 'Acme Aero X1 blue shoe', seed: 4, html: '' },
  noncommercial: {
    page: 'https://nc.example.net/aero-x1', image: 'https://nc.example.net/aero-x1.jpg', title: 'Acme Aero X1 blue', seed: 6,
    html: '<script type="application/ld+json">{"@type":"ImageObject","contentUrl":"https://nc.example.net/aero-x1.jpg","license":"https://creativecommons.org/licenses/by-nc/4.0/"}</script>',
  },
  unknown: { page: 'https://forum.example.com/aero-x1', image: 'https://forum.example.com/aero-x1.jpg', title: 'Aero X1 blue shoe', seed: 5, html: '<p>nice shoes</p>' },
  shop: {
    page: 'https://shop.example.org/aero-x1', image: 'https://shop.example.org/aero-x1.jpg', title: 'Aero X1', seed: 8,
    html: '<script type="application/ld+json">{"@type":"Product","name":"Aero X1","image":["https://shop.example.org/aero-x1.jpg","https://image.shutterstock.com/aero-9.jpg"],"offers":{"price":"999","priceCurrency":"INR"}}</script>',
  },
};

export function installWorld() {
  const realFetch = globalThis.fetch;
  const world = {
    results: ['official', 'duplicate', 'attribution', 'permitted', 'restricted', 'unknown'],
    search: 'ok', // or 'empty', 'quota', 'auth', 'limited', 'down'
    images: 'ok',
    listing: 'ok',
    copy: {}, // The Copywriting Agent's next answer, or { status } for a refusal.
    enhance: 'ok',
    failViews: 0,
    pages: [], // More source pages, shaped like SOURCES.
    robots: {}, // robots.txt by host name. Other hosts have none.
    refuse: null, // The image model refuses every request that mentions this text.
    reviews: [], // Answers for the next image checks, merged over a perfect one.
    imageSize: { width: 1024, height: 1024 },
    imageDelayMs: 0,
    calls: { steel: [], search: [], image: [], listing: [], review: [], copy: [], fetched: [] },
    reset() {
      Object.assign(world, {
        results: ['official', 'duplicate', 'attribution', 'permitted', 'restricted', 'unknown'],
        search: 'ok', images: 'ok', listing: 'ok', copy: {}, enhance: 'ok', failViews: 0, refuse: null, reviews: [], imageDelayMs: 0,
        imageSize: { width: 1024, height: 1024 }, pages: [], robots: {}, calls: { steel: [], search: [], image: [], listing: [], review: [], copy: [], fetched: [] },
      });
    },
    restore() {
      globalThis.fetch = realFetch;
      mock.restoreAll();
    },
  };
  mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);

  async function gemini(init) {
    const body = JSON.parse(init.body);
    const schema = body.generationConfig?.responseSchema?.properties || {};
    const answer = (data) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }] });
    if (JSON.stringify(body.contents).includes('<SELLER_DESCRIPTION>')) {
      world.calls.copy.push(body);
      return world.copy.status ? json({ error: { code: world.copy.status, message: 'provider detail' } }, world.copy.status) : answer(world.copy);
    }
    if (schema.mismatches) {
      return answer({
        product: { shape: 'low-top shoe', colours: ['blue'], materials: ['mesh'], branding: 'Acme wordmark on the heel', distinctiveFeatures: ['white sole'] },
        presentation: { cameraAngle: 'side', lighting: 'soft', background: 'white' },
        mismatches: [],
      });
    }
    if (schema.shapeConsistency) {
      world.calls.review.push(body);
      return answer({
        shapeConsistency: 96, colorConsistency: 95, brandingConsistency: 94, textConsistency: 93, materialConsistency: 95,
        detectedDifferences: [], requiresManualReview: false, explanation: 'The product matches the reference photos.',
        sameProduct: true, anomalies: [], visualQuality: 92, corrections: [],
        ...world.reviews.shift(),
      });
    }
    if (schema.qualityScore) {
      if (world.enhance === 'fail') return json({ error: { code: 400, message: 'bad image' } }, 400);
      return answer({
        qualityScore: 88, readinessStatus: 'ready', lightingAssessment: 'Even', backgroundAssessment: 'Clean', sharpnessAssessment: 'Sharp', framingAssessment: 'Centred',
        recommendedAdjustments: { brightness: 106, contrast: 104, saturation: 100, padToSquareWhite: false, targetWidth: 1200 },
        suggestedAltText: 'Blue Acme Aero X1 running shoe, side view', warnings: [], marketplaceTips: [],
      });
    }
    if (!(body.generationConfig?.responseModalities || []).includes('IMAGE')) {
      world.calls.listing.push(body);
      if (world.listing === 'quota') return json({ error: { code: 429, message: 'You exceeded your current quota.', status: 'RESOURCE_EXHAUSTED' } }, 429);
      return world.listing === 'fail' ? json({ error: { code: 400, message: 'no' } }, 400) : answer({ generatedTitle: 'Acme Aero X1 Running Shoe', generatedDescription: 'A running shoe.', generatedTags: ['shoe'] });
    }
    world.calls.image.push(body);
    if (world.imageDelayMs) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, world.imageDelayMs);
        init.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
        });
      });
    }
    if (world.images === 'quota') return json({ error: { code: 429, message: 'You exceeded your current quota.', status: 'RESOURCE_EXHAUSTED' } }, 429);
    if (world.refuse && init.body.includes(world.refuse)) {
      return json({ error: { code: 400, message: 'The image was refused.', status: 'INVALID_ARGUMENT' } }, 400);
    }
    if (world.failViews > 0 || world.images === 'fail') {
      world.failViews -= 1;
      return json({ error: { code: 400, message: 'The image was refused.', status: 'INVALID_ARGUMENT' } }, 400);
    }
    const data = (await picture(20 + world.calls.image.length, { ...world.imageSize, format: 'png' })).toString('base64');
    return json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data } }] } }] });
  }

  const allSources = () => [...Object.values(SOURCES), ...world.pages];

  /** Steel's scrape answer for a page of this small web. */
  function steel(url, init) {
    const { url: address } = JSON.parse(init.body || '{}');
    const page = new URL(address);
    world.calls.steel.push({ path: url.pathname, address, key: new Headers(init.headers).get('steel-api-key') });
    const refusal = { quota: [402, 'insufficient_funds'], auth: [401, 'invalid_api_key'], limited: [429, 'rate_limited'], down: [503, 'internal_error'] }[world.search];
    if (refusal) return json({ error: 'provider detail', code: refusal[1], message: 'provider detail' }, refusal[0]);
    const answer = (title, html, statusCode = 200) =>
      json({ content: { html: `<html><head><title>${title}</title></head><body>${html}</body></html>` }, metadata: { statusCode, title, urlSource: address }, links: [] });
    if (page.hostname === 'html.duckduckgo.com') {
      world.calls.search.push({ query: page.searchParams.get('q') });
      const names = world.search === 'empty' ? [] : world.results;
      return answer('Results', names.map((n) => `<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent(SOURCES[n].page)}&amp;rut=1">${SOURCES[n].title}</a>`).join(''));
    }
    if (address === 'https://www.acme.com/' && world.search !== 'empty' && world.results.includes('official')) {
      return answer('Acme | Home', `<a href="/p/aero-x1">Aero X1 blue</a><a href="/p/other">Other shoe</a>`);
    }
    const source = allSources().find((s) => s.page === address);
    if (!source) return answer('Not found', '', 404);
    return answer(source.title, `<meta property="og:image" content="${source.image}">${source.html}`);
  }

  globalThis.fetch = async (input, init = {}) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input));
    if (url.hostname === '127.0.0.1') return realFetch(input, init);
    if (url.hostname === 'api.steel.dev') return steel(url, init);
    if (url.pathname === '/robots.txt') {
      const rules = world.robots[url.hostname];
      return rules ? new Response(rules, { headers: { 'Content-Type': 'text/plain' } }) : new Response('', { status: 404 });
    }
    if (url.hostname === 'commons.wikimedia.org' && url.searchParams.get('generator') === 'search') return json({ query: { pages: [] } });
    if (url.hostname === 'generativelanguage.googleapis.com') return gemini(init);
    world.calls.fetched.push(url.href);
    for (const s of allSources()) {
      if (s.image === url.href) return new Response(await picture(s.seed), { headers: { 'Content-Type': 'image/jpeg' } });
      if (s.page === url.href) return new Response(`<html><body>${s.html}</body></html>`, { headers: { 'Content-Type': 'text/html' } });
    }
    return new Response('not found', { status: 404 });
  };
  return world;
}
