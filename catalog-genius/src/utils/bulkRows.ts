import { resolvePriceCents } from '../../shared/price.mjs';
import type { BulkDraftItem } from '../types/bulk';
import type { ProductListing } from '../types/catalog';
import type { CatalogColumnField, ParsedSpreadsheet } from './spreadsheetParser';

type ColumnMapping = Record<number, CatalogColumnField>;

/** Fields that hold one value. If several columns are mapped to one, the first filled cell counts. */
const SINGLE_FIELDS: Partial<Record<CatalogColumnField, string>> = {
  name: 'Product Name',
  brand: 'Brand / Vendor',
  category: 'Category',
  sku: 'SKU',
  price: 'Price',
  stock: 'Stock',
  imageUrl: 'Reference Image URL',
};

export function columnWarnings(headers: string[], mapping: ColumnMapping): string[] {
  const warnings = Object.entries(SINGLE_FIELDS).flatMap(([field, label]) => {
    const columns = headers.filter((_, i) => mapping[i] === field).map((h) => `"${h}"`);
    if (columns.length < 2) return [];
    return [`${columns.length} columns are set to ${label}: ${columns.join(', ')}. Only the first filled one in each row is used, so set the others to Ignore.`];
  });
  if (!headers.some((_, i) => mapping[i] === 'name')) {
    warnings.unshift('No column is set to Product Name. Every row will be an error until you choose one.');
  }
  return warnings;
}

/** Turns every row into a queue item. Rows without a name are kept, so the problem can be shown. */
export function rowsFromSpreadsheet(sheet: ParsedSpreadsheet, mapping: ColumnMapping): BulkDraftItem[] {
  return sheet.rows.map((cells, rowIndex) => {
    const record: Partial<Record<CatalogColumnField, string>> = {};
    cells.forEach((value, column) => {
      const field = mapping[column];
      if (!field || field === 'ignore' || !value) return;
      if (!record[field]) record[field] = value;
      else if (!SINGLE_FIELDS[field]) record[field] += ` · ${value}`;
    });
    const extra = [record.specs, record.colour, record.material, record.variants, record.instructions].filter(Boolean).join(' | ');
    return {
      name: record.name || '',
      description: [record.description, extra].filter(Boolean).join('\n'),
      category: record.category || '',
      vendor: record.brand || '',
      price: record.price || '',
      stock: record.stock || '',
      sku: record.sku || '',
      imageUrl: record.imageUrl || '',
      rowNumber: sheet.rowNumbers[rowIndex],
      duplicateAction: 'skip',
    };
  });
}

export function rowFromProduct(p: ProductListing): BulkDraftItem {
  return {
    productId: p.id,
    name: p.generatedTitle || p.productNameInput || '',
    description: p.generatedDescription || p.sellerNotes || '',
    category: p.generatedCategory || '',
    vendor: p.vendor || '',
    price: resolvePriceCents(p) > 0 ? p.askingPrice : '',
    stock: String(p.stockQty ?? ''),
    sku: p.sku || '',
    imageUrl: p.images?.[0]?.url || '',
    duplicateAction: 'skip',
  };
}
