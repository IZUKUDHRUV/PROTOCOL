import { HttpError } from '../httpError.mjs';
import { readLimitedBytes } from '../urlImporter.mjs';
import { assessReference, inspectSource } from './licensing.mjs';
import { classifySource, registeredName } from './references.mjs';
import { listUsedSources } from './workflowStore.mjs';

/**
 * The rights record of every product photo, shared by both backends.
 * It says who told us what, or which licence was found. It is not legal advice and it
 * is separate from the AI disclosure. A photo without a record predates this feature:
 * it shows as "Rights not recorded" and is never blocked or confirmed automatically.
 */
export const BASIS_LABELS = {
  OWN_PHOTO: 'Own photo',
  BRAND_PERMISSION: 'Brand or supplier permission',
  LICENSED: 'Licence held',
  WEB_LICENCE: 'Licence found',
  UNCONFIRMED: 'Not confirmed',
};
/** What a person can choose. The other two are only ever set by the server. */
const SELLER_BASES = ['OWN_PHOTO', 'BRAND_PERMISSION', 'LICENSED'];
const STRICTEST_FIRST = ['UNCONFIRMED', 'WEB_LICENCE', 'LICENSED', 'BRAND_PERMISSION', 'OWN_PHOTO'];

const text = (value, max = 300) =>
  String(value ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, max) || null;

function webUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href.slice(0, 2000) : null;
  } catch {
    return null;
  }
}

const record = (fields) => ({
  basis: null,
  confirmedBy: null,
  confirmedByName: null,
  confirmedAt: null,
  sourceUrl: null,
  licenceName: null,
  licenceUrl: null,
  creditLine: null,
  note: null,
  ...fields,
});

export const unconfirmedRights = (fields = {}) => record({ basis: 'UNCONFIRMED', ...fields });
/** An AI image that used no photo has no photo rights to confirm, so it claims none. */
const aiOnlyRights = () => record({ madeWithoutPhotos: true });

/** Checks what a person stated. The user and the time come from the server, never from the request. */
export function readRightsConfirmation(input, user) {
  const basis = String(input?.basis || '');
  if (!input || input.confirmed !== true || !SELLER_BASES.includes(basis)) {
    throw new HttpError(400, 'Say where these photos are from and confirm that you have the right to use them commercially.', {
      code: 'RIGHTS_NOT_CONFIRMED',
    });
  }
  const licenceName = text(input.licenceName, 160);
  const licenceUrl = webUrl(input.licenceUrl);
  const note = text(input.note, 500);
  if (text(input.licenceUrl) && !licenceUrl) {
    throw new HttpError(400, 'The licence link must be a full web address that starts with https://.', { code: 'LICENCE_LINK_INVALID' });
  }
  if (basis === 'LICENSED' && !licenceName && !licenceUrl) {
    throw new HttpError(400, 'Add the name of the licence or a link to it.', { code: 'LICENCE_DETAILS_REQUIRED' });
  }
  if (basis === 'BRAND_PERMISSION' && !note) {
    throw new HttpError(400, 'Add a short note that says who gave permission.', { code: 'PERMISSION_NOTE_REQUIRED' });
  }
  return record({
    basis,
    confirmedBy: user.id,
    confirmedByName: text(user.displayName || user.username, 80),
    confirmedAt: new Date().toISOString(),
    sourceUrl: webUrl(input.sourceUrl),
    licenceName,
    licenceUrl,
    creditLine: text(input.creditLine, 500),
    note,
  });
}

const splitCredits = (rights) => String(rights?.creditLine || '').split('\n').filter(Boolean);
const joinCredits = (list) => [...new Set(list.flatMap(splitCredits))].join('\n') || null;

/** A person's statement replaces the basis. The source and any required credit stay. */
export function confirmRights(current, confirmation) {
  if (!current) return confirmation;
  const next = {
    ...confirmation,
    sourceUrl: confirmation.sourceUrl || current.sourceUrl,
    licenceName: confirmation.licenceName || current.licenceName,
    licenceUrl: confirmation.licenceUrl || current.licenceUrl,
    creditLine: joinCredits([current, confirmation]),
  };
  if (current.sources) next.sources = current.sources.map((s) => (s.basis === 'UNCONFIRMED' ? { ...confirmation, sourceUrl: s.sourceUrl, creditLine: s.creditLine } : s));
  return next;
}

/** Rights of an image made from several photos: every credit is kept and the strictest basis applies. */
export function mergeRights(list) {
  const sources = new Map();
  for (const rights of list.filter(Boolean).flatMap((r) => (r.sources?.length ? r.sources : [r]))) {
    if (rights.basis) sources.set(JSON.stringify(rights), rights);
  }
  const all = [...sources.values()];
  if (all.length === 0) return aiOnlyRights();
  if (all.length === 1) return all[0];
  const strictest = all.reduce((a, b) => (STRICTEST_FIRST.indexOf(b.basis) < STRICTEST_FIRST.indexOf(a.basis) ? b : a));
  return { ...strictest, creditLine: joinCredits(all), sources: all };
}

const LICENCE_FOUND = new Set(['PERMITTED', 'ATTRIBUTION_REQUIRED']);

function rightsFromAssessment(assessment, sourceUrl) {
  const fields = {
    sourceUrl,
    licenceName: assessment?.licence || null,
    licenceUrl: assessment?.licenceUrl || null,
    creditLine: text(assessment?.creditLine, 900),
  };
  return LICENCE_FOUND.has(assessment?.status)
    ? record({ basis: 'WEB_LICENCE', ...fields })
    : unconfirmedRights({ ...fields, checkNote: assessment?.explanation || null });
}

/** Rights of a web reference used by the AI Studio agents. `ref.rights` is a person's statement about an unclear one. */
export const rightsFromReference = (ref) =>
  (!LICENCE_FOUND.has(ref.assessment?.status) && ref.rights) || rightsFromAssessment(ref.assessment, ref.sourceUrl);

/** An uploaded photo from before rights were recorded counts as unconfirmed when it is used for something new. */
export const rightsFromUpload = (upload) => upload.rights || unconfirmedRights();

const hostOf = (value) => (webUrl(value) ? registeredName(new URL(value).hostname) : '');

/** Runs the existing licence check on the page a photo came from. */
export async function checkWebPhoto({ imageUrl, sourceUrl, title = '', brand = '' }, network = {}) {
  const page = webUrl(sourceUrl) || webUrl(imageUrl);
  const { domain, type } = classifySource(page, brand);
  const stockImage = classifySource(imageUrl).type === 'paid_stock';
  const ref = {
    id: 'photo',
    title: text(title, 160) || '',
    sourceUrl: page,
    imageUrl: webUrl(imageUrl) || '',
    sourceDomain: domain,
    sourceType: stockImage ? 'paid_stock' : type,
  };
  const evidence = await inspectSource(ref, network);
  const assessment = assessReference(ref, evidence, { brand });
  // A photo site's licence covers its own files, not a file from somewhere else.
  const elsewhere = evidence.scope === 'platform' && LICENCE_FOUND.has(assessment.status) && hostOf(imageUrl) !== hostOf(page);
  return {
    status: assessment.status,
    explanation: assessment.explanation,
    rights: elsewhere
      ? unconfirmedRights({ sourceUrl: page, checkNote: 'The photo is not stored on the site that the licence belongs to.' })
      : rightsFromAssessment(assessment, page),
  };
}

const MAX_PAGE_BYTES = 1_600_000; // Just over the limit of the page reader, which reports the error.

/** Several photos often come from one page, so each address is fetched once per request. */
function fetchOnce(network) {
  const fetchFn = network.fetchFn || globalThis.fetch;
  const seen = new Map();
  // Each reader gets its own copy: cancelling one half of a cloned body waits for the other half.
  const load = async (input, init) => {
    const res = await fetchFn(input, init);
    const { status, headers } = res;
    if (res.ok && /html|json|^$/i.test(headers.get('content-type') || '')) {
      const bytes = await readLimitedBytes(res, MAX_PAGE_BYTES, 'The source page is too large to check.');
      return () => new Response(bytes.length ? bytes : null, { status, headers });
    }
    await res.body?.cancel();
    return () => new Response(null, { status, headers });
  };
  return {
    ...network,
    fetchFn: async (input, init) => {
      const key = String(input);
      if (!seen.has(key)) seen.set(key, load(input, init));
      return (await seen.get(key))();
    },
  };
}

export async function assertSourceAllowed(photo, network) {
  if (!webUrl(photo.sourceUrl) && !webUrl(photo.imageUrl)) return null;
  const check = await checkWebPhoto(photo, network);
  if (check.status === 'RESTRICTED') throw restrictedError(photo.title, check);
  return check;
}

const restrictedError = (name, check) =>
  new HttpError(400, `The photo "${text(name, 80) || 'from the web'}" cannot be used. ${check.explanation}`, { code: 'RIGHTS_RESTRICTED' });

/** Checks the photos found by a product link import. Restricted ones are left out, with the reason. */
export async function checkImportedPhotos(imported, options = {}) {
  const network = fetchOnce(options);
  const { product, sourceUrl } = imported;
  const checks = await Promise.all(
    product.imageUrls.map(async (imageUrl) => ({
      imageUrl,
      ...(await checkWebPhoto({ imageUrl, sourceUrl, title: product.name, brand: product.vendor }, network)),
    }))
  );
  const usable = checks.filter((c) => c.status !== 'RESTRICTED');
  return {
    ...imported,
    product: {
      ...product,
      imageUrls: usable.map((c) => c.imageUrl),
      images: usable.map(({ imageUrl, rights }) => ({ url: imageUrl, sourceUrl, rights })),
    },
    photosLeftOut: checks
      .filter((c) => c.status === 'RESTRICTED')
      .map(({ imageUrl, explanation }) => ({ imageUrl, reason: explanation })),
  };
}

const studioMediaId = (url) => {
  const match = /^\/api\/studio\/media\/([^/?#]+)/.exec(String(url || ''));
  return match ? decodeURIComponent(match[1]) : null;
};

/** Rights of a generated image. Images from before rights were recorded claim nothing they cannot show. */
export function rightsFromStudioImage(image) {
  if (image.rights) return image.rights;
  return image.referencePaths?.length || image.parentImageId ? unconfirmedRights() : aiOnlyRights();
}

/** Rights of one Automatic mode image. Runs from before rights were recorded are worked out from their sources. */
export const rightsOfOutput = (workflow, output) =>
  output.rights ||
  mergeRights([
    ...output.uploadedReferenceIds.map(() => unconfirmedRights()),
    ...listUsedSources(workflow).filter((r) => output.externalReferenceIds.includes(r.id)).map(rightsFromReference),
  ]);

/** Rights the server already holds for this exact photo, or for the photo it was edited from. */
async function knownRights(img, { studioStore, products }) {
  const mediaId = studioMediaId(img.url);
  if (mediaId && studioStore) {
    const image = await studioStore.getImage(mediaId);
    if (image) return rightsFromStudioImage(image);
    const upload = await studioStore.getReference(mediaId);
    if (upload) return rightsFromUpload(upload);
  }
  // Only pixels edited in this app can be a new version of a saved photo; a link is always a photo of its own.
  const from = String(img.url || '').startsWith('data:') ? img.derivedFrom : null;
  for (const product of products) {
    for (const other of product.images || []) {
      const same = other.url && other.url === img.url;
      const edited = from && String(from.productId) === product.id && String(from.imageId) === other.id;
      if ((same || edited) && other.rights) return other.rights;
    }
  }
  return null;
}

/**
 * Settles the rights of every photo in a product save. Photos already on the product keep
 * their record whatever the browser sends; new ones start unconfirmed unless the server
 * knows better or a person confirms them. Restricted photos are refused or left out.
 */
export async function prepareProductImages({
  existing = [],
  incoming = [],
  user,
  studioStore = null,
  products = [],
  network = {},
  leaveOutRestricted = false,
}) {
  const shared = fetchOnce(network);
  const settled = await Promise.all(
    incoming.filter((img) => img && typeof img === 'object').map(async (img) => {
      const { rights: _claimed, rightsConfirmation, derivedFrom: _from, sourceUrl, credit: _credit, ...photo } = img;
      const saved = existing.find((e) => e.id === photo.id && e.url === photo.url);
      if (saved && !rightsConfirmation) {
        return { photo: { ...photo, ...(saved.provenance && { provenance: saved.provenance }), ...(saved.rights && { rights: saved.rights }) } };
      }
      const confirmation = rightsConfirmation ? readRightsConfirmation(rightsConfirmation, user) : null;
      const page = saved?.rights?.sourceUrl || sourceUrl || _claimed?.sourceUrl || confirmation?.sourceUrl;
      const check =
        webUrl(photo.url) || webUrl(page)
          ? await checkWebPhoto({ imageUrl: photo.url, sourceUrl: page, title: photo.name }, shared)
          : null;
      if (check?.status === 'RESTRICTED') {
        if (!leaveOutRestricted) throw restrictedError(photo.name, check);
        return { leftOut: { name: text(photo.name, 120), reason: check.explanation } };
      }
      const current = saved
        ? saved.rights || check?.rights
        : (await knownRights(img, { studioStore, products })) || check?.rights || unconfirmedRights();
      const rights = confirmation ? confirmRights(current, confirmation) : current;
      return { photo: { ...photo, ...(saved?.provenance && { provenance: saved.provenance }), rights } };
    })
  );
  return {
    images: settled.map((s) => s.photo).filter(Boolean),
    leftOut: settled.map((s) => s.leftOut).filter(Boolean),
  };
}

const isUnconfirmed = (img) => img?.rights?.basis === 'UNCONFIRMED';

/** Why this product may not be published, or null. Photos without a record are existing ones and never block. */
export function publishingBlock(product) {
  const photos = (product.images || []).filter(isUnconfirmed);
  if (photos.length === 0) return null;
  const names = photos.map((img) => `"${text(img.angleLabel && img.name ? `${img.angleLabel}: ${img.name}` : img.name || img.angleLabel, 100) || img.id}"`);
  const title = text(product.generatedTitle || product.productNameInput, 100) || 'this product';
  return `${title} cannot be published yet. No one has confirmed the rights for ${names.length > 1 ? 'these photos' : 'this photo'}: ${names.join(', ')}. Open the product, go to Image rights and say where ${names.length > 1 ? 'they are' : 'it is'} from, or remove ${names.length > 1 ? 'them' : 'it'}.`;
}

export function assertRightsForPublishing(product) {
  const problem = product.isPublished ? publishingBlock(product) : null;
  if (problem) throw new HttpError(400, problem, { code: 'RIGHTS_UNCONFIRMED' });
}

/** Credits of one photo. AI images saved before rights were recorded keep them with their sources. */
export function imageCredits(img) {
  if (img?.rights) return splitCredits(img.rights);
  return [...new Set((img?.provenance?.sources || []).map((s) => text(s.creditLine, 900)).filter(Boolean))];
}

export const productCredits = (product) => [...new Set((product?.images || []).flatMap(imageCredits))];

/** What a shopper may see of a product: the credit, and nothing else about rights. */
export function toShopperProduct(product) {
  return {
    ...product,
    images: (product.images || []).map((img) => {
      const { rights: _rights, provenance: _provenance, ...photo } = img;
      const credit = imageCredits(img).join('\n');
      return credit ? { ...photo, credit } : photo;
    }),
  };
}
