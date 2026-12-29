import { appendActivityHistory } from '../platformEngine.mjs';

/** Earlier versions of products, kept in the activity history so an admin can bring one back. */
const MAX_VERSIONS = 20;
const MAX_BYTES = 100_000;

const stockOnly = (variants) => (variants || []).map(({ stockQty: _stock, ...v }) => v);
/** What a person edits. Stock changes with every order, so it is not a version. */
const content = ({ updatedAt: _at, stockQty: _stock, storeLinks: _links, isEdited: _edited, variants, ...rest }) => JSON.stringify([rest, stockOnly(variants)]);

/** @param after the product now, or null when it was deleted */
export function recordVersion(platform, before, after) {
  if (after && content(before) === content(after)) return false;
  const title = before.generatedTitle || before.productNameInput || before.id;
  const fits = JSON.stringify(before).length <= MAX_BYTES;
  appendActivityHistory(platform, {
    productId: before.id,
    action: after ? 'product_updated' : 'product_deleted',
    summary: `${after ? 'Changed' : 'Deleted'} "${title}"${fits ? '' : ' (too large to keep the earlier version)'}`,
    ...(fits && { snapshot: structuredClone(before) }),
  });
  let kept = 0;
  for (const entry of platform.activityHistory) if (entry.snapshot && (kept += 1) > MAX_VERSIONS) delete entry.snapshot;
  return true;
}

/**
 * The product as it was. Stock and store links stay as they are now, because orders and exports
 * went on meanwhile. A deleted product comes back as a draft.
 */
export function restoredProduct(snapshot, current) {
  const at = new Date().toISOString();
  if (!current) return { ...snapshot, isPublished: false, draftStatus: 'draft', updatedAt: at };
  const stock = new Map((current.variants || []).map((v) => [v.id, v.stockQty]));
  return {
    ...snapshot,
    ...(snapshot.variants && { variants: snapshot.variants.map((v) => (stock.has(v.id) ? { ...v, stockQty: stock.get(v.id) } : v)) }),
    stockQty: current.stockQty,
    storeLinks: current.storeLinks,
    updatedAt: at,
  };
}
