/** Credits that must travel with a photo, for the screens, both backends and the store exports. */
const lines = (value) => String(value || '').split('\n').map((l) => l.trim()).filter(Boolean);

/** Shoppers receive `credit`. Admins have the whole record; older AI images keep credits with their sources. */
export function imageCredits(img) {
  if (img?.credit) return lines(img.credit);
  if (img?.rights) return lines(img.rights.creditLine);
  return [...new Set((img?.provenance?.sources || []).flatMap((s) => lines(s?.creditLine)))];
}

export const productCredits = (product) => [...new Set((product?.images || []).flatMap(imageCredits))];

/** A product must not leave the app while a new photo has no confirmed rights. */
export const isExportable = (product) => !(product?.images || []).some((img) => img?.rights?.basis === 'UNCONFIRMED');

const escapeHtml = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The credits as an HTML paragraph for the end of an exported description, or an empty string. */
export function creditsHtml(product) {
  const credits = productCredits(product);
  return credits.length ? `<p>Image credits:<br/>${credits.map(escapeHtml).join('<br/>')}</p>` : '';
}

/** The description as a store shows it, with any required credits at the end. */
export function descriptionHtml(product) {
  const text = String(product?.generatedDescription || product?.sellerNotes || '').trim();
  const body = text ? escapeHtml(text).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`).join('') : '';
  return body + creditsHtml(product);
}
