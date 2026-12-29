import { parsePrice } from './price.mjs';

/**
 * Variants as text for one spreadsheet cell, one variant per line:
 * "Size=M; Colour=Black; SKU=TS-M-BLK; Price=499.00; Stock=0".
 * What a variant does not have is left out, so a missing stock count is not read back as 0.
 */
const FIELDS = { sku: 'SKU', price: 'Price', compareAt: 'Compare-at Price', stock: 'Stock', barcode: 'Barcode', weight: 'Weight (g)' };
const escape = (value) => String(value).replace(/[\\;=\n]/g, (c) => (c === '\n' ? ' ' : `\\${c}`));
const given = (value) => value !== undefined && value !== null && value !== '';

const optionsOf = (v) => [1, 2, 3].flatMap((n) => (given(v[`option${n}Value`]) ? [[v[`option${n}Name`] || `Option ${n}`, v[`option${n}Value`]]] : []));

export function variantsToText(variants) {
  return (variants || [])
    .map((v) =>
      [
        ...optionsOf(v),
        given(v.sku) && [FIELDS.sku, v.sku],
        v.priceCents > 0 && [FIELDS.price, (v.priceCents / 100).toFixed(2)],
        v.compareAtPriceCents > 0 && [FIELDS.compareAt, (v.compareAtPriceCents / 100).toFixed(2)],
        given(v.stockQty) && [FIELDS.stock, v.stockQty],
        given(v.barcode) && [FIELDS.barcode, v.barcode],
        v.weightGrams > 0 && [FIELDS.weight, v.weightGrams],
      ]
        .filter(Boolean)
        .map(([key, value]) => `${escape(key)}=${escape(value)}`)
        .join('; ')
    )
    .join('\n');
}

const splitOn = (text, separator) => {
  const parts = [''];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\' && i + 1 < text.length) parts[parts.length - 1] += text.slice(i, (i += 1) + 1);
    else if (text[i] === separator) parts.push('');
    else parts[parts.length - 1] += text[i];
  }
  return parts;
};
const unescape = (text) => text.replace(/\\(.)/g, '$1').trim();

/** Free text such as "Red, Blue" is not a list of variants: `isList` is false and nothing is read from it. */
export function variantsFromText(value) {
  const lines = String(value ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length || !lines.some((l) => splitOn(l, '=').length > 1)) return { isList: false, variants: [], error: null };
  const variants = [];
  for (const [i, line] of lines.entries()) {
    const fail = (message) => ({ isList: true, variants: [], error: `Variant ${i + 1}: ${message}` });
    const variant = { id: `variant-${i + 1}` };
    let options = 0;
    for (const part of splitOn(line, ';').filter((p) => p.trim())) {
      const [rawKey, ...rest] = splitOn(part, '=');
      if (rest.length !== 1) return fail(`"${part.trim().slice(0, 40)}" is not in the form Name=Value.`);
      const key = unescape(rawKey);
      const text = unescape(rest[0]);
      const field = Object.keys(FIELDS).find((f) => FIELDS[f].toLowerCase() === key.toLowerCase());
      if (field === 'price' || field === 'compareAt') {
        const price = parsePrice(text);
        if (!price.ok) return fail(price.error);
        variant[field === 'price' ? 'priceCents' : 'compareAtPriceCents'] = price.paise;
      } else if (field === 'stock' || field === 'weight') {
        if (!/^\d+$/.test(text)) return fail(`${FIELDS[field]} "${text.slice(0, 40)}" must be a whole number, 0 or more.`);
        variant[field === 'stock' ? 'stockQty' : 'weightGrams'] = Number(text);
      } else if (field) variant[field] = text;
      else {
        options += 1;
        if (options > 3) return fail('A variant can have up to 3 options.');
        variant[`option${options}Name`] = key;
        variant[`option${options}Value`] = text;
      }
    }
    if (!options) return fail('it has no option such as Size=M.');
    variants.push(variant);
  }
  return { isList: true, variants, error: null };
}

/** The values of one option, such as every size, in their first order. */
export const optionValues = (variants, name) => [
  ...new Set((variants || []).flatMap(optionsOf).filter(([key]) => name.test(key)).map(([, value]) => String(value))),
];
