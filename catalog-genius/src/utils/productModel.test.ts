import { describe, expect, it } from 'vitest';
import { brandOf, combineOptions, normalizeVariants, skuOf, stockOf, variantProblems, variantTable } from '../../shared/productModel.mjs';
import { buildShopifyCsv, buildWooCommerceCsv } from '../../shared/storeCsv.mjs';
import type { ProductListing, ProductVariant } from '../types/catalog';

const SIZES = ['S', 'M', 'L'];
const COLOURS = ['Black', 'White'];

/** Every variant has its own SKU, price and stock, so any mix-up shows. */
const shirt = (overrides: Partial<ProductListing> = {}) => {
  const variants = combineOptions([{ name: 'Size', values: SIZES }, { name: 'Colour', values: COLOURS }]).map((v, i) => ({
    ...v,
    sku: `LOOM-${v.option1Value}-${v.option2Value?.slice(0, 3).toUpperCase()}`,
    priceCents: 49900 + i * 1000,
    stockQty: i,
  }));
  return {
    id: 'shirt-1', productNameInput: 'T-shirt', sellerNotes: '', askingPrice: '₹499', priceCents: 49900, stockQty: 15, vendor: 'Loom', sku: 'LOOM',
    images: [], generatedTitle: 'Cotton T-shirt', generatedDescription: 'Soft cotton.', generatedCategory: 'Clothing, Shoes > T-shirts',
    generatedTags: ['cotton'], attributes: [], isPublished: true, variants, ...overrides,
  } as unknown as ProductListing;
};

/** A small CSV reader, so the tests look at cells and not at text. */
function read(csv: string): Array<Record<string, string>> {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      rows[rows.length - 1].push(cell);
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell);
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

describe('the product model', () => {
  it('reads the brand from the field, then from an attribute', () => {
    expect(brandOf(shirt())).toBe('Loom');
    expect(brandOf(shirt({ vendor: '', attributes: [{ id: '1', key: 'Brand', value: 'Loom', source: 'ai' }] }))).toBe('Loom');
    expect(brandOf(shirt({ vendor: '', attributes: [{ id: '1', key: 'Brand colour', value: 'Red', source: 'ai' }] }))).toBe('');
  });

  it('never takes a serial number or an ID for a SKU', () => {
    expect(skuOf(shirt({ sku: '', attributes: [{ id: '1', key: 'Serial / Identifier', value: 'S01-6049218-B', source: 'ai' }] }))).toBe('');
    expect(skuOf(shirt({ sku: '', attributes: [{ id: '1', key: 'SKU', value: 'A-1', source: 'user' }] }))).toBe('A-1');
  });

  it('keeps missing stock, zero and positive stock apart', () => {
    expect([undefined, null, 0, 7].map((stockQty) => stockOf({ stockQty }))).toEqual([null, null, 0, 7]);
    expect(normalizeVariants([{ option1Name: 'Size', option1Value: 'S', stockQty: 0 }, { option1Name: 'Size', option1Value: 'M' }])
      .map((v) => v.stockQty)).toEqual([0, undefined]);
  });

  it('builds every combination and keeps what existing ones have', () => {
    const existing = [{ id: 'mine', option1Name: 'Size', option1Value: 'M', option2Name: 'Colour', option2Value: 'black', sku: 'X', stockQty: 0 }] as ProductVariant[];
    const all = combineOptions([{ name: 'Size', values: [...SIZES, 's'] }, { name: 'Colour', values: COLOURS }], existing);
    expect(all).toHaveLength(6);
    expect(new Set(all.map((v) => v.id)).size).toBe(6);
    expect(all.find((v) => v.option1Value === 'M' && v.option2Value === 'Black')).toMatchObject({ id: 'mine', sku: 'X', stockQty: 0 });
    expect(all.filter((v) => v.sku)).toHaveLength(1);
  });

  it('reports repeats, and variants that miss an option', () => {
    const [a, b] = shirt().variants!;
    expect(variantProblems([a, { ...a, id: 'z', sku: 'other' }])[0]).toMatch(/both "S \/ Black"/);
    expect(variantProblems([a, { ...b, sku: a.sku }])[0]).toMatch(/more than one variant/);
    const { problems } = variantTable(shirt({ variants: [a, { id: 'q', option1Name: 'Size', option1Value: 'XL' }] }));
    expect(problems[0]).toMatch(/has no Colour/);
  });

  it('does not repeat the product stock for each variant', () => {
    const { variants, warnings } = variantTable(shirt({ variants: shirt().variants!.map(({ stockQty: _s, ...v }) => v) }));
    expect(variants.every((v) => v.stockQty === null)).toBe(true);
    expect(warnings[0]).toMatch(/no stock count/);
  });
});

describe('store files with size and colour', () => {
  const expected = shirt().variants!.map((v) => [v.option1Value, v.option2Value, v.sku, (v.priceCents! / 100).toFixed(2), String(v.stockQty)]);

  it('writes every Shopify variant with its own values', () => {
    const rows = read(buildShopifyCsv([shirt()]).csv);
    expect(rows[0]).toMatchObject({ Vendor: 'Loom', 'Option1 Name': 'Size', 'Option2 Name': 'Colour', Type: 'T-shirts' });
    expect(rows.map((r) => [r['Option1 Value'], r['Option2 Value'], r['Variant SKU'], r['Variant Price'], r['Variant Inventory Qty']])).toEqual(expected);
  });

  it('writes both WooCommerce attributes and all six variations', () => {
    const [parent, ...rows] = read(buildWooCommerceCsv([shirt()]).csv);
    expect(parent).toMatchObject({
      Type: 'variable', SKU: 'LOOM', Stock: '', Brands: 'Loom', Categories: 'Clothing\\, Shoes > T-shirts',
      'Attribute 1 name': 'Size', 'Attribute 1 value(s)': 'S, M, L', 'Attribute 2 name': 'Colour', 'Attribute 2 value(s)': 'Black, White',
    });
    expect(rows.map((r) => [r['Attribute 1 value(s)'], r['Attribute 2 value(s)'], r.SKU, r['Regular price'], r.Stock])).toEqual(expected);
    expect(rows.every((r) => r.Type === 'variation' && r.Parent === 'LOOM' && r['Attribute 2 name'] === 'Colour')).toBe(true);
  });

  it('leaves unknown stock and SKU empty and says so', () => {
    const out = buildShopifyCsv([shirt({ variants: [], sku: '', stockQty: null })]);
    expect(read(out.csv)[0]).toMatchObject({ 'Variant SKU': '', 'Variant Inventory Qty': '' });
    expect(out.warnings.join(' ')).toMatch(/no SKU.*no stock count/);
    expect(read(buildShopifyCsv([shirt({ variants: [], stockQty: 0 })]).csv)[0]['Variant Inventory Qty']).toBe('0');
  });

  it('leaves out a photo that failed its check, with the reason', () => {
    const product = shirt({ images: [
      { id: 'ok', name: 'a.jpg', url: 'https://x.example/a.jpg', angleLabel: 'Front', isPrimary: true },
      { id: 'gone', name: 'b.jpg', url: 'https://x.example/b.jpg', angleLabel: 'Back', isPrimary: false },
    ] });
    const imageChecks = {
      'shirt-1::ok': { imageId: 'ok', status: 'ready' as const, url: 'https://x.example/a.jpg' },
      'shirt-1::gone': { imageId: 'gone', status: 'failed' as const, url: null, reason: 'The photo is no longer at this address (error 404).' },
    };
    for (const build of [buildShopifyCsv, buildWooCommerceCsv]) {
      const out = build([product], { imageChecks });
      expect(out.csv).toContain('a.jpg');
      expect(out.csv).not.toContain('b.jpg');
      expect(out.validation.imagesLeftOut).toBe(1);
      expect(out.warnings.join(' ')).toMatch(/"Back" is left out.*404/);
    }
  });
});
