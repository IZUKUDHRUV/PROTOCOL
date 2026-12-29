import { decodeHtmlEntities, parseAttributes } from '../urlImporter.mjs';

/** Reads product facts, pictures and links out of a page. What a page does not state stays null. */
const MAX_IMAGES = 4;
const MIN_SIDE = 200;
const NOT_A_PRODUCT = /favicon|sprite|spacer|pixel\.|1x1|logo|icon|placeholder|avatar|badge|payment/i;
const REFUSED_STATUS = new Set([401, 403, 407, 429, 451, 503]);
const CHALLENGE_TITLE = /just a moment|attention required|access (?:to this page has been )?denied|robot or human|are you (?:a )?human|verify you are|security check|captcha|pardon our interruption|request blocked/i;
const CHALLENGE_BODY = /cf-challenge|challenge-platform\/h\/|g-recaptcha-response|px-captcha|anomaly-modal|id="captcha/i;

export const words = (value) => String(value || '').toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu) || [];

/** How many of the wanted words are present, from 0 to 1. Null when nothing is wanted. */
export function wordShare(wanted, found) {
  const list = words(wanted);
  if (!list.length) return null;
  const present = found instanceof Set ? found : new Set(words(found));
  return list.filter((w) => present.has(w)).length / list.length;
}

const text = (value, max = 200) => {
  const plain = decodeHtmlEntities(String(value ?? '').replace(/<[^>]+>/g, ' ')).slice(0, max).trim();
  return plain || null;
};
const nameOf = (value) => text(typeof value === 'object' && value ? (Array.isArray(value) ? nameOf(value[0]) : value.name) : value, 120);
const side = (value) => {
  const n = Number.parseInt(typeof value === 'object' && value ? value.value : value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function webAddress(value, base) {
  const address = decodeHtmlEntities(String(value || '').trim());
  if (!address) return null; // An empty address would resolve to the page itself.
  try {
    const url = new URL(address, base);
    return /^https?:$/.test(url.protocol) && !url.username ? url.href : null;
  } catch {
    return null;
  }
}

/** Why a page counts as closed to automated visits, or null. Nothing here tries to get past it. */
export function refusalOf({ status, title, html }) {
  if (REFUSED_STATUS.has(status)) return `The site refused the automated visit (HTTP ${status}).`;
  const isShort = String(html || '').length < 60_000;
  if (CHALLENGE_TITLE.test(title || '') || (isShort && CHALLENGE_BODY.test(html || ''))) {
    return 'The site asked for a check that only a person may pass.';
  }
  return null;
}

function* jsonLd(html) {
  for (const [, json] of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      yield JSON.parse(json);
    } catch {
      // A broken block says nothing.
    }
  }
}

function findNode(node, types, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findNode(item, types, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if ([node['@type']].flat().some((t) => types.includes(String(t).toLowerCase()))) return node;
  return findNode(node['@graph'] || node.mainEntity || null, types, depth + 1);
}

function largestInSrcset(value) {
  const entries = String(value || '').split(/,\s+/).map((part) => part.trim().split(/\s+/));
  return entries.sort((a, b) => (parseFloat(b[1]) || 0) - (parseFloat(a[1]) || 0))[0]?.[0] || '';
}

/** @returns page facts: title, product, images, links and how the site can be searched. */
export function readPage({ url, html, title }, wantedName = '') {
  const source = String(html || '');
  const meta = {};
  for (const [tag] of source.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(tag);
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content) meta[key] ||= attrs.content;
  }
  const blocks = [...jsonLd(source)];
  const node = blocks.map((b) => findNode(b, ['product', 'productgroup'])).find(Boolean) || null;
  const variant = node && [node.hasVariant].flat().find((v) => v && typeof v === 'object');
  const pageTitle = text(title) || text(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1]) || text(meta['og:title']);
  const product = {
    name: text(node?.name) || (meta['og:type'] === 'product' ? text(meta['og:title']) : null),
    brand: nameOf(node?.brand) || text(meta['product:brand'], 120),
    model: nameOf(node?.model) || nameOf(node?.mpn) || nameOf(node?.sku) || nameOf(node?.productGroupID),
    colour: nameOf(node?.color) || nameOf(variant?.color) || text(meta['product:color'], 120),
    description: text(node?.description, 600) || text(meta['og:description'] || meta.description, 600),
  };

  const images = new Map();
  const add = (address, { width, height, alt } = {}) => {
    const href = webAddress(address, url);
    if (!href || images.size >= MAX_IMAGES || images.has(href) || /\.svg(?:$|\?)/i.test(href)) return;
    if (NOT_A_PRODUCT.test(new URL(href).pathname) || (side(width) && side(width) < MIN_SIDE) || (side(height) && side(height) < MIN_SIDE)) return;
    images.set(href, { imageUrl: href, width: side(width), height: side(height), alt: text(alt) });
  };
  for (const image of [node?.image, variant?.image].flat(2)) {
    if (typeof image === 'string') add(image);
    else if (image) add(image.contentUrl || image.url, { width: image.width, height: image.height, alt: image.caption || image.name });
  }
  if (images.size < MAX_IMAGES) {
    add(meta['og:image:secure_url'] || meta['og:image'], { width: meta['og:image:width'], height: meta['og:image:height'], alt: meta['og:image:alt'] });
  }
  if (images.size === 0) {
    // Without structured data, only pictures that name the product count.
    for (const [tag] of source.matchAll(/<img\b[^>]*>/gi)) {
      const attrs = parseAttributes(tag);
      const address = largestInSrcset(attrs.srcset || attrs['data-srcset']) || attrs.src || attrs['data-src'] || '';
      if (!wantedName || wordShare(wantedName, `${attrs.alt || ''} ${address}`) >= 0.5) add(address, attrs);
    }
  }

  const links = [];
  for (const [, tag, inner] of source.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (links.length >= 1500) break;
    const attrs = parseAttributes(tag);
    const href = attrs.href && !attrs.href.startsWith('#') && webAddress(attrs.href, url);
    if (href) links.push({ url: href.replace(/#.*$/, ''), text: text(`${inner.replace(/<img\b[^>]*alt=["']([^"']*)["'][^>]*>/gi, ' $1 ')} ${attrs['aria-label'] || attrs.title || ''}`) || '' });
  }

  return { url, title: pageTitle, siteName: text(meta['og:site_name'], 100), isProduct: Boolean(node) || meta['og:type'] === 'product', product, images: [...images.values()], links, search: readSearch(source, blocks, url) };
}

/** The site's own search, as it describes it: a SearchAction, a plain form, or only a box that needs typing. */
function readSearch(html, blocks, base) {
  const site = blocks.map((b) => findNode(b, ['website'])).find(Boolean);
  for (const action of [site?.potentialAction].flat()) {
    const template = typeof action?.target === 'string' ? action.target : action?.target?.urlTemplate;
    if (/\{[^}]+\}/.test(String(template || ''))) return { template: String(template), hasBox: true };
  }
  for (const [, tag, inner] of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const form = parseAttributes(tag);
    const box = [...inner.matchAll(/<input\b[^>]*>/gi)]
      .map(([input]) => parseAttributes(input))
      .find((i) => i.name && (i.type === 'search' || (/^(?:text)?$/.test(i.type || '') && /^(?:q|s|query|search|keyword|text|term)/i.test(i.name))));
    if (!box || String(form.method || 'get').toLowerCase() !== 'get') continue;
    const action = webAddress(form.action || base, base);
    if (!action) continue;
    const target = new URL(action);
    target.searchParams.delete(box.name);
    return { template: `${target.href}${target.search ? '&' : '?'}${encodeURIComponent(box.name)}={q}`, hasBox: true };
  }
  return { template: null, hasBox: /<input\b[^>]*(?:type=["']search["']|placeholder=["'][^"']*search)/i.test(html) };
}

export function searchAddress(search, query, base) {
  if (!search?.template) return null;
  const href = webAddress(search.template.replace(/\{[^}]+\}/, encodeURIComponent(query)), base);
  return href && new URL(href).hostname.split('.').slice(-2).join('.') === new URL(base).hostname.split('.').slice(-2).join('.') ? href : null;
}
