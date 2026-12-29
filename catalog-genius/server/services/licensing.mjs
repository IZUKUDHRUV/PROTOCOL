import { decodeHtmlEntities, fetchPublicHtml, parseAttributes, readLimitedBytes } from '../urlImporter.mjs';
import { registeredName } from './references.mjs';

/**
 * Collects licence evidence for one source image and turns it into a status.
 * This is an evidence-based assessment and not legal advice: anything the page
 * does not state clearly about this image stays UNKNOWN or REVIEW_REQUIRED.
 */
export const LICENCE_STATUSES = ['PERMITTED', 'RESTRICTED', 'ATTRIBUTION_REQUIRED', 'UNKNOWN', 'REVIEW_REQUIRED'];

/** References are model input for a commercial listing, so the use is commercial and modifies the image. */
export const DEFAULT_INTENDED_USE = { commercial: true, modification: true, redistribution: true };

const PLATFORM_LICENCES = {
  unsplash: { name: 'Unsplash License', url: 'https://unsplash.com/license', path: /^\/photos\// },
  pexels: { name: 'Pexels License', url: 'https://www.pexels.com/license/', path: /^\/(?:[a-z-]+\/)?photo\// },
  pixabay: { name: 'Pixabay Content License', url: 'https://pixabay.com/service/license-summary/', path: /^\/photos\// },
};

/** Reads a Creative Commons address. Returns null for any other link. */
export function parseCreativeCommons(value) {
  const match = /creativecommons\.org\/(licenses|publicdomain)\/([a-z-]+)(?:\/([\d.]+))?/i.exec(String(value || ''));
  if (!match) return null;
  const [, kind, codeRaw, version = ''] = match;
  const code = codeRaw.toLowerCase();
  if (kind.toLowerCase() === 'publicdomain') {
    if (code !== 'zero' && code !== 'mark') return null;
    return {
      name: code === 'zero' ? `CC0 ${version || '1.0'}` : 'Public Domain Mark',
      url: `https://creativecommons.org/publicdomain/${code}/${version || '1.0'}/`,
      commercial: 'allowed', modification: 'allowed', redistribution: 'allowed', attribution: 'not_required', shareAlike: false,
    };
  }
  const parts = code.split('-');
  if (!parts.every((p) => ['by', 'nc', 'nd', 'sa'].includes(p)) || !parts.includes('by')) return null;
  return {
    name: `CC ${code.toUpperCase()}${version ? ` ${version}` : ''}`,
    url: `https://creativecommons.org/licenses/${code}/${version || '4.0'}/`,
    commercial: parts.includes('nc') ? 'prohibited' : 'allowed',
    modification: parts.includes('nd') ? 'prohibited' : 'allowed',
    redistribution: 'allowed',
    attribution: 'required',
    shareAlike: parts.includes('sa'),
  };
}

const plain = (value, max = 200) =>
  decodeHtmlEntities(String(value ?? '').replace(/<[^>]+>/g, ' ')).slice(0, max);

function sameImage(a, b) {
  const key = (value) => {
    try {
      const url = new URL(value);
      return `${url.hostname}${url.pathname}`.toLowerCase();
    } catch {
      return null;
    }
  };
  return key(a) !== null && key(a) === key(b);
}

function collectImageObjects(node, found = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8 || found.length > 50) return found;
  if (Array.isArray(node)) {
    node.forEach((item) => collectImageObjects(item, found, depth + 1));
    return found;
  }
  if ([node['@type']].flat().some((t) => String(t).toLowerCase() === 'imageobject')) found.push(node);
  Object.values(node).forEach((item) => collectImageObjects(item, found, depth + 1));
  return found;
}

/** Reads licence statements from a page. `scope` says whether they are about this image or the page. */
export function readPageLicence(html, pageUrl, imageUrl) {
  const source = String(html || '');
  const resolve = (href) => {
    try {
      return new URL(href, pageUrl).href;
    } catch {
      return '';
    }
  };

  for (const [, json] of source.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try {
      data = JSON.parse(json);
    } catch {
      continue;
    }
    for (const image of collectImageObjects(data)) {
      if (![image.contentUrl, image.url, image['@id']].some((u) => typeof u === 'string' && sameImage(resolve(u), imageUrl))) continue;
      const link = typeof image.license === 'string' ? resolve(image.license) : '';
      const notice = plain(image.copyrightNotice);
      if (!link && !notice) continue;
      const creator = [image.creator].flat()[0];
      return {
        scope: 'image',
        licence: parseCreativeCommons(link),
        licenceUrl: link || null,
        notice: notice || null,
        credit: plain(image.creditText || (typeof creator === 'string' ? creator : creator?.name)) || null,
        ambiguous: false,
      };
    }
  }

  const links = new Set();
  for (const [tag] of source.matchAll(/<(?:a|link)\b[^>]*>/gi)) {
    const attrs = parseAttributes(tag);
    const isLicence = String(attrs.rel || '').toLowerCase().split(/\s+/).includes('license');
    if (attrs.href && (isLicence || parseCreativeCommons(attrs.href))) links.add(resolve(attrs.href));
  }
  const licences = [...links].map(parseCreativeCommons).filter(Boolean);
  const names = new Set(licences.map((l) => l.name));
  const text = plain(source.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' '), Infinity);
  const notice = /(?:©|\(c\)|copyright)[^.|]{0,80}|all rights reserved/i.exec(text)?.[0].trim() || null;
  return {
    scope: 'page',
    licence: names.size === 1 ? licences[0] : null,
    licenceUrl: names.size === 1 ? licences[0].url : [...links][0] || null,
    notice: notice ? notice.slice(0, 120) : null,
    credit: null,
    ambiguous: names.size > 1,
  };
}

/** Wikimedia Commons publishes the licence of each file through its own API. */
async function readCommonsLicence(title, { fetchFn, signal }) {
  const url = `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({
    action: 'query', titles: title, prop: 'imageinfo', iiprop: 'extmetadata', format: 'json', formatversion: '2',
  })}`;
  const timeout = AbortSignal.timeout(8000);
  const res = await fetchFn(url, {
    headers: { 'User-Agent': 'ImageLicenceCheck/1.0' },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`Wikimedia Commons returned HTTP ${res.status}.`);
  }
  const data = JSON.parse((await readLimitedBytes(res, 1_000_000)).toString('utf8'));
  const meta = data?.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata;
  if (!meta) throw new Error('Wikimedia Commons has no licence record for this file.');
  const value = (key) => plain(meta[key]?.value);
  let licence = parseCreativeCommons(value('LicenseUrl'));
  if (!licence && /^public domain$/i.test(value('LicenseShortName'))) {
    licence = {
      name: 'Public domain', url: null, commercial: 'allowed', modification: 'allowed',
      redistribution: 'allowed', attribution: 'not_required', shareAlike: false,
    };
  }
  return {
    scope: 'image',
    licence,
    licenceUrl: licence?.url || value('LicenseUrl') || null,
    notice: licence ? null : value('LicenseShortName') || value('UsageTerms') || null,
    credit: value('Artist') || null,
    ambiguous: false,
    restrictions: value('Restrictions') || null,
  };
}

const NOTHING = { scope: 'none', licence: null, licenceUrl: null, notice: null, credit: null, ambiguous: false };

export async function inspectSource(ref, { fetchFn = globalThis.fetch, signal, allowLocalHttp } = {}) {
  const base = { evidenceUrl: ref.sourceUrl, inspectedAt: new Date().toISOString(), error: null, restrictions: null };
  const page = new URL(ref.sourceUrl);
  if (ref.sourceType === 'paid_stock') {
    return { ...NOTHING, ...base, scope: 'platform', notice: 'Paid stock library: a purchased licence is needed.' };
  }
  const platform = PLATFORM_LICENCES[registeredName(page.hostname)];
  if (platform && page.hostname !== 'plus.unsplash.com' && platform.path.test(page.pathname)) {
    return {
      ...NOTHING,
      ...base,
      scope: 'platform',
      evidenceUrl: platform.url,
      licenceUrl: platform.url,
      licence: {
        name: platform.name, url: platform.url, commercial: 'allowed', modification: 'allowed',
        redistribution: 'limited', attribution: 'not_required', shareAlike: false,
      },
    };
  }
  try {
    const file = page.hostname === 'commons.wikimedia.org' && /^\/wiki\/(File:.+)$/.exec(page.pathname);
    if (file) {
      return { ...base, ...(await readCommonsLicence(decodeURIComponent(file[1]).replace(/_/g, ' '), { fetchFn, signal })) };
    }
    // Steel read this page already, with its scripts run. What it says about the licence was noted then.
    if (ref.pageEvidence) return { ...base, ...ref.pageEvidence };
    const { html, url } = await fetchPublicHtml(ref.sourceUrl, { fetchFn, signal, allowLocalHttp });
    return { ...base, ...readPageLicence(html, url, ref.imageUrl) };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { ...NOTHING, ...base, error: err instanceof Error ? err.message.slice(0, 200) : 'The source page could not be read.' };
  }
}

export function evaluateCommercialUse(evidence, intendedUse = DEFAULT_INTENDED_USE) {
  const licence = evidence?.licence;
  const state = (value) => value || 'unknown';
  const result = {
    commercialUse: state(licence?.commercial),
    modification: state(licence?.modification),
    redistribution: state(licence?.redistribution),
  };
  const conflicts = [];
  if (intendedUse.commercial && result.commercialUse === 'prohibited') conflicts.push('commercial use');
  if (intendedUse.modification && result.modification === 'prohibited') conflicts.push('making modified versions');
  if (intendedUse.redistribution && result.redistribution === 'prohibited') conflicts.push('sharing copies');
  return { ...result, conflicts };
}

export function checkAttribution(evidence, ref) {
  const licence = evidence?.licence;
  const required = licence?.attribution === 'required' ? 'required' : licence ? 'not_required' : 'unknown';
  return {
    required,
    creditLine:
      required === 'required'
        ? `${ref.title ? `"${ref.title}"` : 'Image'} by ${evidence.credit || 'the author named on the source page'}, ${licence.name} (${licence.url}), via ${ref.sourceUrl}`
        : null,
    shareAlike: Boolean(licence?.shareAlike),
  };
}

function classify(ref, evidence, use, attribution) {
  const licence = evidence.licence;
  const aboutImage = evidence.scope === 'image' || evidence.scope === 'platform';
  if (ref.sourceType === 'paid_stock') {
    return ['RESTRICTED', 'This is a paid stock library. Its images need a purchased licence.', 'Buy a licence from the library, or use another photo.'];
  }
  if (licence && aboutImage) {
    if (use.conflicts.length) {
      return ['RESTRICTED', `${licence.name} does not allow ${use.conflicts.join(' or ')}.`, 'Do not use this photo for a commercial listing.'];
    }
    if (attribution.required === 'required') {
      const extra = attribution.shareAlike ? ' It also asks that adapted versions carry the same licence.' : '';
      return ['ATTRIBUTION_REQUIRED', `${licence.name} allows this use if the author is credited.${extra}`, 'Show the credit line wherever the resulting image is published.'];
    }
    return ['PERMITTED', `${licence.name} allows commercial use and changes.`, 'Keep the source link with the image.'];
  }
  if (aboutImage && /all rights reserved/i.test(evidence.notice || '')) {
    return ['RESTRICTED', `The source reserves all rights in this image: "${evidence.notice}".`, 'Ask the rights holder for permission, or use another photo.'];
  }
  if (evidence.ambiguous) {
    return ['REVIEW_REQUIRED', 'The page shows several different licences, and it is not clear which one covers this photo.', 'Open the source page and check which licence applies.'];
  }
  if (licence) {
    return ['REVIEW_REQUIRED', `The page mentions ${licence.name}, but does not say that it covers this photo.`, 'Open the source page and check that the licence covers the photo.'];
  }
  if (evidence.licenceUrl) {
    return ['REVIEW_REQUIRED', 'The source links to its own licence terms, which need to be read by a person.', 'Read the linked terms before using this photo.'];
  }
  if (ref.sourceType === 'official_brand' || ref.sourceType === 'retailer') {
    const who = ref.sourceType === 'official_brand' ? 'the brand' : 'a known retailer';
    return ['REVIEW_REQUIRED', `The site appears to belong to ${who}, but it states no permission to reuse this photo.`, 'If you are an authorised seller, check the brand’s image terms or ask them.'];
  }
  if (evidence.error) {
    return ['UNKNOWN', `The source page could not be read: ${evidence.error}`, 'Check the source page yourself, or use another photo.'];
  }
  return [
    'UNKNOWN',
    evidence.notice ? `No licence was found. The page says: "${evidence.notice}".` : 'No licence information was found on the source page.',
    'Get permission from the source, or use another photo.',
  ];
}

export function assessReference(ref, evidence, { intendedUse = DEFAULT_INTENDED_USE, brand = '' } = {}) {
  const use = evaluateCommercialUse(evidence, intendedUse);
  const attribution = checkAttribution(evidence, ref);
  const [status, explanation, nextAction] = classify(ref, evidence, use, attribution);
  const warnings = [];
  if (evidence.restrictions) warnings.push(`The source notes other restrictions: ${evidence.restrictions}.`);
  if (brand && (status === 'PERMITTED' || status === 'ATTRIBUTION_REQUIRED')) {
    warnings.push('A photo licence does not cover the brand’s trademarks or design rights.');
  }
  return {
    imageId: ref.id,
    sourceUrl: ref.sourceUrl,
    sourceDomain: ref.sourceDomain,
    sourceType: ref.sourceType,
    status,
    licence: evidence.licence?.name || null,
    licenceUrl: evidence.licenceUrl,
    evidenceUrl: evidence.evidenceUrl,
    evidenceScope: evidence.scope,
    commercialUse: use.commercialUse,
    modification: use.modification,
    redistribution: use.redistribution,
    attribution: attribution.required,
    creditLine: attribution.creditLine,
    explanation,
    nextAction,
    warnings,
    intendedUse,
    assessedAt: new Date().toISOString(),
  };
}

/** The single rule for whether a reference may reach the image model. */
export function isReferenceEligible(ref) {
  const status = ref?.assessment?.status;
  if (status === 'PERMITTED' || status === 'ATTRIBUTION_REQUIRED') return ref.decision !== 'rejected';
  if (status === 'UNKNOWN' || status === 'REVIEW_REQUIRED') return ref.decision === 'approved';
  return false;
}
