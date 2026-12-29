import type { BulkDraftItem } from '../src/types/bulk';
import type { ProductListing } from '../src/types/catalog';

export type CatalogColumnField =
  | 'ignore' | 'productId' | 'name' | 'title' | 'brand' | 'category' | 'description' | 'specs' | 'colour' | 'size' | 'material'
  | 'sku' | 'price' | 'compareAtPrice' | 'stock' | 'options' | 'variants' | 'tags' | 'seoTitle' | 'seoDescription' | 'imageUrl' | 'instructions'
  | 'model' | 'referenceUrls';
export type ColumnMapping = Record<number, CatalogColumnField>;

export interface SheetPicture {
  name: string;
  /** The name the picture has inside Excel. */
  label: string;
  mimeType: string | null;
  data: Uint8Array | null;
  problem: string | null;
  row: number | null;
  anchorRow: number | null;
  cell: string | null;
  candidates: number[];
  reason: string | null;
}
export interface ParsedSheet {
  name: string;
  headers: string[];
  rows: string[][];
  /** Line of each row in the file, counting the header as line 1. */
  rowNumbers: number[];
  pictures: SheetPicture[];
  warnings: string[];
  suggestedMapping: ColumnMapping;
}
export interface ParsedSpreadsheet {
  fileName: string;
  format: 'csv' | 'xlsx';
  sheets: ParsedSheet[];
  hiddenSheets: string[];
  warnings: string[];
}
export function suggestColumnMapping(headers: string[]): ColumnMapping;
export function parseCsvText(csvText: string, fileName?: string): ParsedSpreadsheet;
export function parseXlsxBytes(bytes: Uint8Array, fileName?: string): Promise<ParsedSpreadsheet>;
export function parseSpreadsheet(bytes: Uint8Array, fileName: string): Promise<ParsedSpreadsheet>;
export function columnWarnings(headers: string[], mapping: ColumnMapping): string[];
export function newRow(values?: Partial<BulkDraftItem>): BulkDraftItem;
export function rowsFromSheet(sheet: ParsedSheet, mapping?: ColumnMapping): BulkDraftItem[];
export function rowFromProduct(product: ProductListing): BulkDraftItem;
export function pictureLabel(picture: SheetPicture, sheetName: string): string;
export function sortPictures(sheet: ParsedSheet): { matched: SheetPicture[]; undecided: SheetPicture[]; unreadable: string[] };
export function matchPhoto(fileName: string, rows: Array<{ sku?: string; name?: string }>): { row: number | null; candidates: number[] };
export function nameFromFile(fileName: string): string;
