import { describe, expect, it } from 'vitest';
import { parseCsvText, suggestColumnMapping } from '../../shared/spreadsheet.mjs';

describe('spreadsheetParser', () => {
  it('parses CSV rows and suggests flexible column mappings', () => {
    const csv = [
      'Product Title,Brand Name,Variant SKU,MRP,Colour,Photo URL',
      '"Leather Tote Bag","NOIRÉ","BAG-01","1999","Black","https://example.com/bag.jpg"',
    ].join('\n');

    const [parsed] = parseCsvText(csv, 'catalog.csv').sheets;
    expect(parsed.headers).toHaveLength(6);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0][0]).toBe('Leather Tote Bag');

    const mapping = suggestColumnMapping(parsed.headers);
    expect(mapping[0]).toBe('name');
    expect(mapping[2]).toBe('sku');
    expect(mapping[3]).toBe('price');
    expect(mapping[4]).toBe('colour');
    expect(mapping[5]).toBe('imageUrl');
  });
});
