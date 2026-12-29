import { describe, expect, it } from 'vitest';
import { checkBulkRow, findRepeats, parseStock } from '../../shared/bulkRows.mjs';
import type { ProductListing } from '../types/catalog';
import { columnWarnings, matchPhoto, parseCsvText, rowFromProduct, rowsFromSheet, suggestColumnMapping } from '../../shared/spreadsheet.mjs';
import { catalogCsv } from '../../shared/catalogTable.mjs';
import { variantsFromText, variantsToText } from '../../shared/variantText.mjs';
import { splitImageLinks } from '../../shared/bulkRows.mjs';

const fields = (headers: string[]) => Object.values(suggestColumnMapping(headers));

it('tells image prompts, product links and photo links apart', () => {
  expect(fields(['Image Prompt', 'Generation Instructions', 'Reference URLs', 'Product URL', 'Reference Image URL', 'Image URL', 'Model', 'Model Name', 'Care Instructions'])).toEqual([
    'instructions', 'instructions', 'referenceUrls', 'referenceUrls', 'imageUrl', 'imageUrl', 'model', 'model', 'ignore',
  ]);
});

describe('column matching', () => {
  it('checks brand, SKU, category and image headers before the general name rule', () => {
    expect(fields(['Brand Name', 'SKU Name', 'Category Name', 'Image Title', 'Item Name', 'Product Title', 'product_name'])).toEqual([
      'brand', 'sku', 'category', 'imageUrl', 'name', 'name', 'name',
    ]);
  });

  it('finds stock columns and ignores columns that only look like a known one', () => {
    expect(fields(['Stock', 'Qty', 'Variant Inventory Qty', 'Stock Keeping Unit', 'Stock Status', 'SEO Title', 'Variant Compare At Price'])).toEqual([
      'stock', 'stock', 'stock', 'sku', 'ignore', 'seoTitle', 'compareAtPrice',
    ]);
  });

  it('warns when two columns are set to Product Name, or none is', () => {
    const headers = ['Item Name', 'Title', 'Price'];
    expect(columnWarnings(headers, suggestColumnMapping(headers))[0]).toContain('2 columns are set to Product Name: "Item Name", "Title"');
    expect(columnWarnings(['Price'], { 0: 'price' })[0]).toContain('No column is set to Product Name');
    expect(columnWarnings(['Name', 'Price'], { 0: 'name', 1: 'price' })).toEqual([]);
  });
});

describe('rows from a spreadsheet', () => {
  it('keeps rows without a name with their line number and makes nothing up', () => {
    const [sheet] = parseCsvText('Name,Brand Name,Price,Stock,SKU\nMug,Acme,₹20,0,M-1\n\n,Acme,₹30,4,M-2\nVase,,,,').sheets;
    const rows = rowsFromSheet(sheet);
    expect(rows.map((r) => r.rowNumber)).toEqual([2, 4, 5]);
    expect(rows[0]).toMatchObject({ name: 'Mug', vendor: 'Acme', price: '₹20', stock: '0', sku: 'M-1' });
    expect(checkBulkRow(rows[1]).problems[0].message).toBe('Product name is missing.');
    expect(rows[2]).toMatchObject({ vendor: '', price: '', stock: '', sku: '', category: '' });
  });

  it('uses the first filled cell when two columns hold the same single value', () => {
    const [sheet] = parseCsvText('Name,Title\nMug,Big mug\n,Vase').sheets;
    expect(rowsFromSheet(sheet).map((r) => r.name)).toEqual(['Mug', 'Vase']);
  });

  it('loads a catalog product without a made-up price or brand', () => {
    const row = rowFromProduct({ id: 'p1', generatedTitle: 'Mug', askingPrice: '₹0.00', priceCents: 0, stockQty: 0, images: [] } as unknown as ProductListing);
    expect(row).toMatchObject({ productId: 'p1', price: '', vendor: '', stock: '0', sku: '' });
  });
});

describe('row rules', () => {
  it('keeps a stock of 0, treats blank as 0 and says so, and refuses the rest', () => {
    expect(parseStock('0')).toMatchObject({ ok: true, qty: 0, blank: false });
    expect(parseStock(0)).toMatchObject({ ok: true, qty: 0, blank: false });
    expect(parseStock('')).toMatchObject({ ok: true, qty: 0, blank: true });
    expect(parseStock('1,200')).toMatchObject({ ok: true, qty: 1200 });
    for (const bad of ['-1', 'ten', '2.5', '5 pcs', '1e3']) expect(parseStock(bad).ok).toBe(false);
  });

  it('marks a missing price as needed, not as an error', () => {
    expect(checkBulkRow({ name: 'Mug' })).toMatchObject({ problems: [], priceNeeded: true, pricePaise: 0 });
    expect(checkBulkRow({ name: 'Mug', price: '$20' }).problems[0].field).toBe('price');
  });

  it('finds SKUs that are in the catalog or repeat in the file, whatever their case', () => {
    const rows = [{ sku: 'a-1' }, { sku: 'B-2' }, { sku: ' b-2 ' }, { sku: '' }, { sku: '' }];
    const repeats = findRepeats(rows, [{ id: 'p1', sku: 'A-1' }, { id: 'p2', sku: '' }]);
    expect(repeats[0]).toMatchObject({ productIds: ['p1'], earlierRow: null });
    expect(repeats[1]).toBeNull();
    expect(repeats[2]).toMatchObject({ productIds: [], earlierRow: 1 });
    expect(repeats.slice(3)).toEqual([null, null]);
  });
});

describe('CSV files', () => {
  const read = (text: string) => parseCsvText(text).sheets[0];

  it('reads empty quoted cells, escaped quotes and line breaks inside quotes', () => {
    const sheet = read('\uFEFFName,Description,Price\r\n"Mug, big","","20"\r\n"The ""Blue"" one","Line 1\nLine 2",30\r\nVase,x,40');
    expect(sheet.rows).toEqual([['Mug, big', '', '20'], ['The "Blue" one', 'Line 1\nLine 2', '30'], ['Vase', 'x', '40']]);
    expect(sheet.rowNumbers).toEqual([2, 3, 5]);
  });

  it('reads semicolon files and says when a quote is never closed', () => {
    expect(read('Name;Price\nMug;1,999').rows).toEqual([['Mug', '1,999']]);
    expect(() => read('Name,Price\n"Mug,20\nVase,30')).toThrow(/line 2 is never closed/);
  });
});

describe('matching photos to rows', () => {
  const rows = [{ sku: 'MUG-1', name: 'Blue Ceramic Mug' }, { sku: 'V-7', name: 'Vase' }, { sku: '', name: 'Vase' }, { sku: 'MUG-1-2', name: 'Plate' }];
  it.each([
    ['blue-ceramic-mug.jpg', 0], ['Blue Ceramic Mug (2).png', 0], ['blue_ceramic_mug-front.webp', 0], ['mug-1.jpg', 0], ['MUG-1-2.jpg', 3], ['v-7.jpg', 1],
  ])('%s belongs to row %i', (file, row) => expect(matchPhoto(file, rows).row).toBe(row));

  it('never guesses', () => {
    expect(matchPhoto('vase.jpg', rows)).toEqual({ row: null, candidates: [1, 2] });
    for (const file of ['ceramic-mug.jpg', 'IMG_2041.jpg', 'blue.jpg', '.jpg']) expect(matchPhoto(file, rows).row).toBeNull();
  });
});

describe('the catalog file', () => {
  const product = {
    id: 'p-1', productNameInput: 'Tee', generatedTitle: '=Tee, "best"', generatedDescription: 'A\n\nB', vendor: 'Loom', sku: '007', askingPrice: '₹499', priceCents: 49900,
    stockQty: 0, generatedCategory: 'Apparel', generatedTags: ['a', 'b'], images: [], attributes: [{ id: '1', key: 'Material', value: 'Cotton', source: 'user' }],
    variants: [
      { id: 'x', option1Name: 'Size', option1Value: 'S', option2Name: 'Colour', option2Value: 'Black; matt', sku: 'T=1', priceCents: 49900, stockQty: 0 },
      { id: 'y', option1Name: 'Size', option1Value: 'M', option2Name: 'Colour', option2Value: 'White' },
    ],
  } as unknown as ProductListing;

  it('comes back unchanged, with a stock of 0 kept apart from no stock count', () => {
    const [sheet] = parseCsvText(catalogCsv([product, { ...product, id: 'p-2', stockQty: undefined } as unknown as ProductListing], () => ['https://x.test/a.jpg?a=1,2', 'https://x.test/b.jpg'])).sheets;
    const [row, second] = rowsFromSheet(sheet);
    expect(columnWarnings(sheet.headers, sheet.suggestedMapping)).toEqual([]);
    expect(row).toMatchObject({
      productId: 'p-1', name: 'Tee', title: '=Tee, "best"', description: 'A\n\nB', vendor: 'Loom', sku: '007', price: '499', stock: '0', tags: 'a, b', size: 'S, M', options: 'Material: Cotton',
    });
    expect(second.stock).toBe('');
    expect(splitImageLinks(row.imageUrl)).toEqual(['https://x.test/a.jpg?a=1,2', 'https://x.test/b.jpg']);
    const { variants } = variantsFromText(row.variants);
    expect(variants[0]).toMatchObject({ option1Value: 'S', option2Value: 'Black; matt', sku: 'T=1', priceCents: 49900, stockQty: 0 });
    expect(variants[1].stockQty).toBeUndefined();
    expect(variantsToText(variants)).toBe(variantsToText(product.variants));
  });

  it('leaves free text in a variants column alone and explains a bad line', () => {
    expect(variantsFromText('Red, Blue').isList).toBe(false);
    expect(variantsFromText('Size=M; Stock=-2').error).toMatch(/Variant 1: Stock/);
  });
});
