import dns from 'node:dns/promises';
import net from 'node:net';
import { parsePrice } from '../shared/price.mjs';

const MAX_HTML_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;

function isPrivateIpAddress(ip) {
  const normalized = String(ip || '').trim().toLowerCase();
  if (!normalized) return true;

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      return isPrivateIpAddress(normalized.slice(7));
    }
    return false;
  }

  return true;
}

export async function validatePublicHttpUrl(rawUrl, options = {}) {
  const allowLocalHttp = Boolean(options.allowLocalHttp);
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Please enter a valid http(s) product URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new Error('URL hostname is missing.');
  }

  if (!allowLocalHttp) {
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.localhost')
    ) {
      throw new Error('Local and internal network URLs are blocked for security.');
    }

    if (net.isIP(hostname) && isPrivateIpAddress(hostname)) {
      throw new Error('Private IP addresses are blocked for security.');
    }

    if (!net.isIP(hostname)) {
      try {
        const records = await dns.lookup(hostname, { all: true });
        if (!records.length || records.some((r) => isPrivateIpAddress(r.address))) {
          throw new Error('Target domain resolves to a restricted private IP address.');
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('restricted private IP')) {
          throw err;
        }
        throw new Error(`Could not resolve hostname "${hostname}".`);
      }
    }
  }

  return parsed;
}

export function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '));
}

export function parseAttributes(tagStr) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let m;
  while ((m = re.exec(tagStr)) !== null) {
    attrs[m[1].toLowerCase()] = decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function resolveImageUrl(candidate, baseUrl) {
  const raw = String(candidate || '').trim();
  if (!raw || raw.startsWith('data:') || raw.startsWith('javascript:')) return null;
  try {
    const resolved = new URL(raw, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    if (/\.svg(\?|$)/i.test(resolved.pathname)) return null;
    if (/favicon|sprite|pixel|spacer|1x1/i.test(resolved.href)) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

function findJsonLdProduct(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findJsonLdProduct(item);
      if (found) return found;
    }
    return null;
  }

  const rawType = node['@type'];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  if (types.some((t) => String(t || '').toLowerCase() === 'product')) {
    return node;
  }

  if (node['@graph']) {
    const found = findJsonLdProduct(node['@graph']);
    if (found) return found;
  }

  return null;
}

function formatImportedPrice(amount, currency) {
  // Ranges and other text are left blank for the seller to fill in, not guessed.
  const text = String(amount ?? '').trim();
  if (!parsePrice(text).ok) return '';
  const numStr = text.replace(/[^\d.]/g, '');
  const cur = String(currency || '').toUpperCase();
  if (cur === 'INR' || cur === '₹') return `₹${numStr}`;
  if (cur === 'USD' || cur === '$') return `$${numStr}`;
  if (cur === 'EUR' || cur === '€') return `€${numStr}`;
  return cur ? `${cur} ${numStr}` : `₹${numStr}`;
}

export function extractProductFromHtml(html, pageUrl) {
  const source = String(html || '');
  const baseUrl = String(pageUrl || '');

  let name = '';
  let description = '';
  let vendor = '';
  let sku = '';
  let category = '';
  let askingPrice = '';
  let extractionMethod = 'html-fallback';
  const imageSet = new Set();

  const addImage = (cand) => {
    const resolved = resolveImageUrl(cand, baseUrl);
    if (resolved && imageSet.size < 6) {
      imageSet.add(resolved);
    }
  };

  // 1. JSON-LD (schema.org/Product)
  const jsonLdRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let scriptMatch;
  while ((scriptMatch = jsonLdRe.exec(source)) !== null) {
    const rawJson = String(scriptMatch[1] || '').trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      const prod = findJsonLdProduct(parsed);
      if (prod) {
        extractionMethod = 'json-ld';
        if (!name && prod.name) name = decodeHtmlEntities(prod.name);
        if (!description && prod.description) description = stripTags(prod.description);
        if (!sku && prod.sku) sku = decodeHtmlEntities(prod.sku);
        if (!category && prod.category) category = decodeHtmlEntities(prod.category);
        if (!vendor && prod.brand) {
          vendor = decodeHtmlEntities(
            typeof prod.brand === 'string' ? prod.brand : prod.brand?.name || ''
          );
        }
        const offers = Array.isArray(prod.offers) ? prod.offers[0] : prod.offers;
        if (offers && !askingPrice) {
          const rawAmount = offers.price ?? offers.lowPrice ?? '';
          askingPrice = formatImportedPrice(rawAmount, offers.priceCurrency);
        }
        const imgs = Array.isArray(prod.image) ? prod.image : prod.image ? [prod.image] : [];
        for (const img of imgs) {
          addImage(typeof img === 'string' ? img : img?.url || img?.contentUrl);
        }
        break;
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  // 2. OpenGraph / Meta tags
  const metaMap = {};
  const metaRe = /<meta\b[^>]*>/gi;
  let metaMatch;
  while ((metaMatch = metaRe.exec(source)) !== null) {
    const attrs = parseAttributes(metaMatch[0]);
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content && !metaMap[key]) {
      metaMap[key] = attrs.content;
    }
  }

  if (!name && (metaMap['og:title'] || metaMap['twitter:title'])) {
    name = metaMap['og:title'] || metaMap['twitter:title'];
    if (extractionMethod === 'html-fallback') extractionMethod = 'opengraph';
  }
  if (
    !description &&
    (metaMap['og:description'] || metaMap['twitter:description'] || metaMap['description'])
  ) {
    description =
      metaMap['og:description'] || metaMap['twitter:description'] || metaMap['description'];
    if (extractionMethod === 'html-fallback') extractionMethod = 'opengraph';
  }
  if (!vendor && (metaMap['product:brand'] || metaMap['og:site_name'])) {
    vendor = metaMap['product:brand'] || metaMap['og:site_name'];
  }
  if (!askingPrice && metaMap['product:price:amount']) {
    askingPrice = formatImportedPrice(
      metaMap['product:price:amount'],
      metaMap['product:price:currency']
    );
  }
  if (metaMap['og:image']) addImage(metaMap['og:image']);
  if (metaMap['twitter:image']) addImage(metaMap['twitter:image']);

  // 3. HTML fallbacks
  if (!name) {
    const h1 = source.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const title = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    name = stripTags(h1?.[1] || title?.[1] || '');
  }

  if (imageSet.size === 0) {
    const imgRe = /<img\b[^>]*>/gi;
    let imgMatch;
    while ((imgMatch = imgRe.exec(source)) !== null && imageSet.size < 6) {
      const attrs = parseAttributes(imgMatch[0]);
      const src = attrs.src || attrs['data-src'] || '';
      if (src) addImage(src);
    }
  }

  return {
    sourceUrl: baseUrl,
    extractionMethod,
    product: {
      name: name.slice(0, 160),
      vendor: vendor.slice(0, 100),
      sku: sku.slice(0, 80),
      category: category.slice(0, 80),
      askingPrice: askingPrice.slice(0, 40),
      description: description.slice(0, 1200),
      imageUrls: Array.from(imageSet),
    },
  };
}

/** Fetches one public HTML page with the SSRF, size, type and time limits applied. */
export async function fetchPublicHtml(rawUrl, options = {}) {
  const parsed = await validatePublicHttpUrl(rawUrl, options);
  const fetchFn = options.fetchFn || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API is unavailable in this runtime.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([controller.signal, options.signal])
    : controller.signal;

  try {
    const { response, url } = await fetchPublicPage(parsed, { ...options, fetchFn }, signal);
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Target page returned HTTP ${response.status}.`);
    }

    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      await response.body?.cancel();
      throw new Error(`Unsupported content type (${contentType}). Expected an HTML product page.`);
    }

    return { html: await readLimitedText(response), url: url.href };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Timed out while fetching the product URL.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function scrapeProductFromUrl(rawUrl, options = {}) {
  const { html, url } = await fetchPublicHtml(rawUrl, options);
  return extractProductFromHtml(html, url);
}

/** Follows redirects one at a time, validating each target before contacting it. */
export async function fetchPublicPage(startUrl, options, signal) {
  let url = startUrl;
  for (let redirects = 0; ; redirects++) {
    const response = await (options.fetchFn || globalThis.fetch)(url.href, {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent': 'CatalogGeniusBot/1.0 (+https://catalog-genius.vercel.app)',
        Accept: options.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) return { response, url };

    await response.body?.cancel();
    const location = response.headers.get('location');
    if (!location) throw new Error('Target page sent a redirect without an address.');
    if (redirects >= MAX_REDIRECTS) throw new Error('Target page redirected too many times.');
    let next;
    try {
      next = new URL(location, url);
    } catch {
      throw new Error('Target page redirected to an invalid address.');
    }
    url = await validatePublicHttpUrl(next.href, options);
  }
}

async function readLimitedText(response) {
  const bytes = await readLimitedBytes(
    response,
    MAX_HTML_BYTES,
    'Target page exceeded the 1.5 MB size limit.'
  );
  return bytes.toString('utf8');
}

/** Reads a body and stops as soon as it passes maxBytes. */
export async function readLimitedBytes(response, maxBytes, message = 'Response is too large.') {
  if (Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw new Error(message);
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error(message);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
