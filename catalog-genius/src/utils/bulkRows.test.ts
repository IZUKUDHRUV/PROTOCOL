import { describe, expect, it } from 'vitest';
import { checkBulkRow, findRepeats, parseStock } from '../../shared/bulkRows.mjs';
import type { ProductListing } from '../types/catalog';
import { columnWarnings, rowFromProduct, rowsFromSpreadsheet } from './bulkRows';
import { parseCsvText, suggestColumnMapping } from './spreadsheetParser';

const fields = (headers: string[]) => Object.values(suggestColumnMapping(headers));

describe('column matching', () => {
  it('checks brand, SKU, category and image headers before the general name rule', () => {
    expect(fields(['Brand Name', 'SKU Name', 'Category Name', 'Image Title', 'Item Name', 'Product Title', 'product_name'])).toEqual([
      'brand', 'sku', 'category', 'imageUrl', 'name', 'name', 'name',
    ]);
  });

  it('finds stock columns and ignores columns that only look like a known one', () => {
    expect(fields(['Stock', 'Qty', 'Variant Inventory Qty', 'Stock Keeping Unit', 'Stock Status', 'SEO Title', 'Variant Compare At Price'])).toEqual([
      'stock', 'stock', 'stock', 'sku', 'ignore', 'ignore', 'ignore',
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
    const sheet = parseCsvText('Name,Brand Name,Price,Stock,SKU\nMug,Acme,₹20,0,M-1\n\n,Acme,₹30,4,M-2\nVase,,,,');
    const rows = rowsFromSpreadsheet(sheet, sheet.suggestedMapping);
    expect(rows.map((r) => r.rowNumber)).toEqual([2, 4, 5]);
    expect(rows[0]).toMatchObject({ name: 'Mug', vendor: 'Acme', price: '₹20', stock: '0', sku: 'M-1' });
    expect(checkBulkRow(rows[1]).problems[0].message).toBe('Product name is missing.');
    expect(rows[2]).toMatchObject({ vendor: '', price: '', stock: '', sku: '', category: '' });
  });

  it('uses the first filled cell when two columns hold the same single value', () => {
    const sheet = parseCsvText('Name,Title\nMug,Big mug\n,Vase');
    expect(rowsFromSpreadsheet(sheet, sheet.suggestedMapping).map((r) => r.name)).toEqual(['Mug', 'Vase']);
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
