import crypto from 'node:crypto';
import { fetchPublicPage, readLimitedBytes, validatePublicHttpUrl } from '../urlImporter.mjs';
import { differenceHash, hashDistance, inspectImage, toModelInput } from './imageProcessing.mjs';

/** Finds, compares and ranks reference photos. Whether one may be used is licensing.mjs's decision. */
export const MAX_REFERENCES = 6;
const PARALLEL_CHECKS = 4;
const MAX_IMAGE_BYTES = 7 * 1024 * 1024;
const MIN_REFERENCE_SIDE = 200;
const SAME_PICTURE_DISTANCE = 5;

const RETAILERS = new Set([
  'amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'tatacliq', 'croma', 'reliancedigital', 'meesho',
  'bestbuy', 'walmart', 'target', 'nordstrom', 'sephora', 'zappos', 'johnlewis', 'argos', 'ikea', 'costco',
]);
const OPEN_LICENCE = new Set(['wikimedia', 'wikipedia', 'unsplash', 'pexels', 'pixabay', 'openverse']);
const PAID_STOCK = new Set([
  'gettyimages', 'istockphoto', 'shutterstock', 'alamy', 'dreamstime', 'depositphotos', '123rf', 'bigstockphoto',
]);
const USER_CONTENT = new Set([
  'pinterest', 'ebay', 'facebook', 'instagram', 'reddit', 'tumblr', 'aliexpress', 'etsy', 'twitter', 'x', 'youtube', 'tiktok',
]);
const RELIABILITY = {
  official_brand: 1, open_licence: 0.85, retailer: 0.75, other: 0.4, user_content: 0.15, paid_stock: 0.1,
};

/** "www.sony.co.in" -> "sony": the name someone registered, without the public suffix. */
export function registeredName(hostname) {
  const labels = String(hostname || '').toLowerCase().split('.').filter(Boolean);
  const secondLevel = new Set(['co', 'com', 'net', 'org', 'gov', 'ac', 'edu']);
  const suffix = labels.length > 2 && secondLevel.has(labels.at(-2)) && labels.at(-1).length === 2 ? 2 : 1;
  return labels.at(-1 - suffix) || labels[0] || '';
}

const slug = (value) => String(value || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');

/** An inference from the domain name only. It is not proof that the site is official or authorised. */
export function classifySource(sourceUrl, brand = '') {
  let hostname = '';
  try {
    hostname = new URL(sourceUrl).hostname.toLowerCase();
  } catch {
    return { domain: '', type: 'other' };
  }
  const domain = hostname.replace(/^www\./, '');
  const name = registeredName(hostname);
  const brandSlug = slug(brand);
  let type = 'other';
  if (OPEN_LICENCE.has(name)) type = 'open_licence';
  else if (PAID_STOCK.has(name) || domain === 'stock.adobe.com') type = 'paid_stock';
  else if (USER_CONTENT.has(name)) type = 'user_content';
  else if (brandSlug.length > 1 && slug(name) === brandSlug) type = 'official_brand';
  else if (RETAILERS.has(name)) type = 'retailer';
  return { domain, type };
}

/** Uses only what the seller typed, most specific first. */
export function buildReferenceQueries(info = {}) {
  const join = (...parts) => {
    const seen = new Set();
    return parts
      .join(' ')
      .split(/\s+/)
      .filter((word) => word && !seen.has(word.toLowerCase()) && seen.add(word.toLowerCase()))
      .join(' ');
  };
  const { name = '', brand = '', model = '', colour = '', variant = '' } = info;
  if (!name) return [];
  return [
    { purpose: 'web', query: join(brand, name, model, colour, variant) },
    { purpose: 'open_licence', query: join(brand, name, model) },
  ];
}

function canonicalImageUrl(value) {
  const url = new URL(value);
  return `${url.hostname.replace(/^www\./, '')}${url.pathname}`.toLowerCase();
}

export function toReference(result, info) {
  const { domain, type } = classifySource(result.sourceUrl, info.brand);
  return {
    id: `ref_${crypto.createHash('sha256').update(result.imageUrl).digest('hex').slice(0, 12)}`,
    ...result,
    sourceDomain: domain,
    // A stock library's picture stays one, whichever page shows it.
    sourceType: classifySource(result.imageUrl).type === 'paid_stock' ? 'paid_stock' : type,
    retrievedAt: new Date().toISOString(),
    score: 0,
    scoreReasons: [],
    selected: false,
    decision: null,
    usedInGeneration: false,
    evidence: null,
    assessment: null,
  };
}

const tokens = (value) => String(value || '').toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];

function share(wanted, haystack) {
  const list = tokens(wanted);
  return list.length ? list.filter((t) => haystack.has(t)).length / list.length : null;
}

/** Scores one candidate from 0 to 1. Details the seller left blank are not counted. */
export function scoreReference(ref, info, similarity = null) {
  const words = new Set(tokens(`${[ref.title, ref.pageTitle, ref.imageAlt, ref.extractedName, ref.extractedBrand, ref.extractedModel, ref.extractedColour].filter(Boolean).join(' ')} ${decodeURIComponentSafe(ref.sourceUrl)} ${decodeURIComponentSafe(ref.imageUrl)}`));
  const short = Math.min(ref.width || 0, ref.height || 0);
  const factors = [
    ['Product name', 0.3, share(info.name, words)],
    ['Brand', 0.15, share(info.brand, words)],
    ['Model or SKU', 0.15, share(info.model, words)],
    ['Colour or variant', 0.1, share(`${info.colour || ''} ${info.variant || ''}`, words)],
    ['Source', 0.15, RELIABILITY[ref.sourceType]],
    ['Image size', 0.1, short ? Math.min(1, short / 1000) : 0.3],
    ['Link from you', 0.3, ref.origin === 'seller_link' ? 1 : null],
    ['Looks like your photo', 0.15, similarity],
  ].filter(([, , value]) => value !== null && value !== undefined);
  const total = factors.reduce((sum, [, weight]) => sum + weight, 0);
  const score = factors.reduce((sum, [, weight, value]) => sum + weight * value, 0) / total;
  return {
    score: Number(score.toFixed(3)),
    scoreReasons: factors.map(([label, , value]) => `${label}: ${Math.round(value * 100)}%`),
  };
}

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export async function fetchImage(url, { fetchFn, signal, maxBytes, timeoutMs, allowLocalHttp }) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const { response } = await fetchPublicPage(
    await validatePublicHttpUrl(url, { allowLocalHttp }),
    { fetchFn, allowLocalHttp, accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8' },
    signal ? AbortSignal.any([signal, timeout]) : timeout
  );
  const type = String(response.headers.get('content-type') || '');
  if (!response.ok || !type.startsWith('image/') || type.includes('svg')) {
    await response.body?.cancel();
    throw new Error(`The source did not return a usable image (HTTP ${response.status}).`);
  }
  return readLimitedBytes(response, maxBytes, 'The source image is larger than 7 MB.');
}

/** Full-size download, for references that passed the licence check only. */
export async function downloadReference(ref, options) {
  return toModelInput(await fetchImage(ref.imageUrl, { ...options, maxBytes: MAX_IMAGE_BYTES, timeoutMs: 15_000 }));
}

/** Downloads a candidate once to see that it is a real, usable photo. The bytes are not kept. */
async function checkCandidate(ref, options) {
  if (ref.sourceType === 'paid_stock') return { ref }; // Never usable, so it is not downloaded.
  try {
    const buffer = await fetchImage(ref.imageUrl, { ...options, maxBytes: MAX_IMAGE_BYTES, timeoutMs: 8000 });
    if (!buffer.length) return { ref, problem: 'The image is empty.' };
    const { width, height, blank } = await inspectImage(buffer);
    if (blank) return { ref, problem: 'The image is blank.' };
    if (Math.min(width, height) < MIN_REFERENCE_SIDE) return { ref, problem: `The image is only ${width} by ${height} pixels.` };
    return { ref: { ...ref, width, height }, hash: await differenceHash(buffer) };
  } catch (err) {
    const known = /^The source|^Private|^Target|^Could not resolve/.test(err?.message || '');
    return { ref, problem: known ? err.message : 'The image could not be downloaded or is damaged.' };
  }
}

/**
 * Removes repeats by address and by look, and photos that cannot be opened, then returns the best few.
 * `rejected` says which photos were unusable and why.
 */
export async function rankReferences(references, info, { fetchFn, signal, uploadedHashes = [], allowLocalHttp } = {}) {
  const byUrl = new Map();
  for (const ref of references) {
    const key = canonicalImageUrl(ref.imageUrl);
    if (!byUrl.has(key)) byUrl.set(key, ref);
  }
  const ranked = [...byUrl.values()]
    .map((ref) => ({ ...ref, ...scoreReference(ref, info) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_REFERENCES * 2);

  const checked = [];
  for (let i = 0; i < ranked.length; i += PARALLEL_CHECKS) {
    checked.push(...(await Promise.all(ranked.slice(i, i + PARALLEL_CHECKS).map((ref) => checkCandidate(ref, { fetchFn, signal, allowLocalHttp })))));
    signal?.throwIfAborted();
  }

  const kept = [];
  const keptHashes = [];
  const rejected = [];
  let repeats = 0;
  for (const { ref, hash, problem } of checked) {
    if (problem) {
      rejected.push({ domain: ref.sourceDomain, imageUrl: ref.imageUrl, reason: problem });
      continue;
    }
    if (hash && keptHashes.some((other) => hashDistance(hash, other) <= SAME_PICTURE_DISTANCE)) {
      repeats += 1;
      continue;
    }
    if (hash) keptHashes.push(hash);
    const similarity =
      hash && uploadedHashes.length
        ? 1 - Math.min(...uploadedHashes.map((other) => hashDistance(hash, other))) / 64
        : null;
    kept.push({ ...ref, ...scoreReference(ref, info, similarity) });
  }
  return {
    references: kept.sort((a, b) => b.score - a.score).slice(0, MAX_REFERENCES),
    duplicatesRemoved: references.length - byUrl.size + repeats,
    rejected,
  };
}
