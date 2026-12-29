import { resolvePriceCents } from './price.mjs';

/**
 * How every part of Catalog Genius reads a product: the screens, both backends, the store
 * exports and the bulk tools. The stored record is `ProductListing` in src/types/catalog.ts.
 * A missing value stays missing (null or ''), and 0 always means 0.
 */
export const MAX_VARIANTS = 100;
const OPTION_SLOTS = [1, 2, 3];

const text = (value, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const key = (value) => text(value).toLowerCase();

const attribute = (product, pattern) =>
  text((product?.attributes || []).find((a) => pattern.test(String(a?.key || '')) && text(a?.value))?.value);

/** The brand field, or a "Brand" attribute on older products. */
export const brandOf = (product) =>
  text(product?.vendor) || attribute(product, /^(?:brand|vendor|maker|manufacturer)\b(?!\s*(?:colou?r|story))/i);

/** The SKU field, or a "SKU" attribute. A serial number or our own ID is not a SKU. */
export const skuOf = (product) => text(product?.sku, 100) || attribute(product, /\bsku\b/i);

/** A whole number of 0 or more, or null when none was given. */
export function readCount(value) {
  if (value === null || value === undefined || value === '') return null;
  const count = Number(value);
  return Number.isFinite(count) && count >= 0 ? Math.floor(count) : null;
}

/** The stock count, or null when nobody has given one. */
export const stockOf = (product) => readCount(product?.stockQty);

const optionPairs = (variant) =>
  OPTION_SLOTS.map((n) => ({ name: text(variant?.[`option${n}Name`], 80), value: text(variant?.[`option${n}Value`], 120) }));

const pairKey = (pairs) => pairs.filter((p) => p.value).map((p) => `${key(p.name)}=${key(p.value)}`).sort().join('|');

/** "M / Black" */
export const variantLabel = (variant) => optionPairs(variant).map((p) => p.value).filter(Boolean).join(' / ');

/** Cleans a variant list for saving. Fields without a value are left out, never filled in. */
export function normalizeVariants(list) {
  const ids = new Set();
  return (Array.isArray(list) ? list : [])
    .filter((v) => v && typeof v === 'object')
    .map((v, index) => {
      const out = { id: text(v.id) || `variant-${index + 1}` };
      while (ids.has(out.id)) out.id = `${out.id}-${index + 1}`;
      ids.add(out.id);
      let slot = 0;
      for (const { name, value } of optionPairs(v)) {
        if (!value) continue;
        slot += 1;
        out[`option${slot}Name`] = name || 'Option';
        out[`option${slot}Value`] = value;
      }
      for (const field of ['sku', 'barcode']) {
        if (text(v[field], 100)) out[field] = text(v[field], 100);
      }
      for (const field of ['priceCents', 'compareAtPriceCents', 'stockQty', 'weightGrams']) {
        const count = readCount(v[field]);
        if (count !== null) out[field] = count;
      }
      return out;
    })
    .filter((v) => v.option1Value);
}

/** Problems that would lose or mix up data in a store. */
export function variantProblems(variants) {
  const problems = [];
  if (variants.length > MAX_VARIANTS) problems.push(`A product can have up to ${MAX_VARIANTS} variants. This one has ${variants.length}.`);
  const combinations = new Set();
  const skus = new Set();
  for (const v of variants) {
    const combination = pairKey(optionPairs(v));
    if (combinations.has(combination)) problems.push(`Two variants are both "${variantLabel(v)}". Remove one of them.`);
    combinations.add(combination);
    const sku = key(v.sku);
    if (sku && skus.has(sku)) problems.push(`SKU ${v.sku} is used by more than one variant. Give each variant its own SKU.`);
    if (sku) skus.add(sku);
  }
  return [...new Set(problems)];
}

/** The total of the variants, or null when at least one has no stock count. */
export function totalStock(variants) {
  const counts = variants.map((v) => readCount(v.stockQty));
  return counts.length && counts.every((c) => c !== null) ? counts.reduce((a, b) => a + b, 0) : null;
}

function withoutRepeats(values) {
  const seen = new Set();
  return values.map((v) => text(v, 120)).filter((v) => v && !seen.has(key(v)) && seen.add(key(v)));
}

/** "S, M | L" as a list without repeats. */
export const splitValues = (input) => withoutRepeats(String(input ?? '').split(/[,|;\n]+/));

/**
 * Every combination of the given options. A combination that already exists keeps its ID,
 * SKU, price and stock; a new one has none of them yet.
 * @param options [{ name: 'Size', values: ['S', 'M'] }, { name: 'Colour', values: ['Black'] }]
 */
export function combineOptions(options, existing = []) {
  const used = (options || [])
    .map((o) => ({ name: text(o?.name, 80) || 'Option', values: withoutRepeats(o?.values || []) }))
    .filter((o) => o.values.length)
    .slice(0, OPTION_SLOTS.length);
  if (!used.length) return [];
  const current = normalizeVariants(existing);
  const known = new Map(current.map((v) => [pairKey(optionPairs(v)), v]));
  const taken = new Set(current.map((v) => v.id));
  const combinations = used.reduce((rows, o) => rows.flatMap((row) => o.values.map((value) => [...row, { name: o.name, value }])), [[]]);
  return combinations.map((pairs) => {
    const saved = known.get(pairKey(pairs));
    let id = saved?.id || `variant-${pairs.map((p) => key(p.value).replace(/[^\p{L}\p{N}]+/gu, '-')).join('-')}`.slice(0, 120);
    while (!saved && taken.has(id)) id = `${id}-2`;
    taken.add(id);
    const fields = Object.fromEntries(pairs.flatMap((p, i) => [[`option${i + 1}Name`, p.name], [`option${i + 1}Value`, p.value]]));
    const kept = Object.fromEntries(Object.entries(saved || {}).filter(([field]) => !/^option\d/.test(field)));
    return { ...kept, id, ...fields };
  });
}

/**
 * The variants of a product as a store needs them: named options, and one row per variant.
 * Price and compare-at price fall back to the product's own. Stock and SKU never do,
 * because the product's stock count would then be sold once per variant.
 * A product without variants gives one row without options.
 */
export function variantTable(product) {
  const base = {
    priceCents: resolvePriceCents(product),
    compareAtPriceCents: readCount(product?.compareAtPriceCents),
    weightGrams: readCount(product?.weightGrams),
  };
  const variants = normalizeVariants(product?.variants);
  if (!variants.length) {
    const row = { id: null, options: [], ...base, sku: skuOf(product), barcode: text(product?.barcode, 100), stockQty: stockOf(product) };
    return { options: [], variants: [row], problems: [], warnings: rowWarnings([row], false) };
  }

  const options = [];
  for (const { name, value } of variants.flatMap(optionPairs)) {
    if (!value) continue;
    let option = options.find((o) => key(o.name) === key(name));
    if (!option) options.push((option = { name, values: [] }));
    if (!option.values.some((v) => key(v) === key(value))) option.values.push(value);
  }
  const problems = variantProblems(variants);
  if (options.length > OPTION_SLOTS.length) {
    problems.push(`The variants use ${options.length} different options (${options.map((o) => o.name).join(', ')}). Stores accept up to 3.`);
  }
  const rows = variants.map((v) => {
    const pairs = optionPairs(v);
    const values = options.map((o) => {
      const found = pairs.find((p) => p.value && key(p.name) === key(o.name));
      if (!found) problems.push(`Variant "${variantLabel(v)}" has no ${o.name}. Every variant needs a value for ${options.map((x) => x.name).join(' and ')}.`);
      // One spelling per value: a store would treat "black" and "Black" as two.
      return { name: o.name, value: found ? o.values.find((x) => key(x) === key(found.value)) : '' };
    });
    return {
      id: v.id,
      options: values,
      priceCents: v.priceCents || base.priceCents,
      // A variant with its own price does not take the product's compare-at price with it.
      compareAtPriceCents: v.compareAtPriceCents ?? (v.priceCents && v.priceCents !== base.priceCents ? null : base.compareAtPriceCents),
      weightGrams: v.weightGrams ?? base.weightGrams,
      sku: v.sku || '',
      barcode: v.barcode || '',
      stockQty: v.stockQty ?? null,
    };
  });
  return { options, variants: rows, problems: [...new Set(problems)], warnings: rowWarnings(rows, true) };
}

function rowWarnings(rows, hasVariants) {
  const count = (test) => rows.filter(test).length;
  const of = (n) => (hasVariants ? `${n} of ${rows.length} variants ${n === 1 ? 'has' : 'have'}` : 'It has');
  const noSku = count((r) => !r.sku);
  const noStock = count((r) => r.stockQty === null);
  return [noSku && `${of(noSku)} no SKU.`, noStock && `${of(noStock)} no stock count.`].filter(Boolean);
}
