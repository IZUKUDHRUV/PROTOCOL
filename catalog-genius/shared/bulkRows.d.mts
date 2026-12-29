export type DuplicateAction = 'skip' | 'update' | 'create';
export type BulkRowField = 'name' | 'price' | 'stock' | 'compareAtPrice' | 'variants';
export type BulkMode = 'images' | 'photos' | 'listings' | 'import';
export interface BulkRowInput {
  name?: string;
  description?: string;
  category?: string;
  vendor?: string;
  price?: string;
  compareAtPrice?: string;
  variants?: string;
  stock?: string;
  sku?: string;
  rowNumber?: number;
  productId?: string;
  duplicateAction?: DuplicateAction;
}
export interface BulkRowCheck {
  problems: Array<{ field: BulkRowField; message: string }>;
  pricePaise: number;
  priceNeeded: boolean;
  compareAtPaise: number;
  stockQty: number;
  stockBlank: boolean;
}
export interface BulkRowRepeat {
  sku: string;
  productIds: string[];
  earlierRow: number | null;
}
export const MAX_BULK_ROWS: number;
export const CREDITS_PER_LISTING: number;
export const CREDITS_PER_IMAGE: number;
export const BULK_MODES: BulkMode[];
export function makesImages(mode: BulkMode): boolean;
export function writesText(mode: BulkMode): boolean;
export const MAX_IMAGE_PRODUCTS: number;
export const MAX_IMAGES_PER_PRODUCT: number;
export const MAX_PHOTOS_PER_ROW: number;
export const MAX_RUNNING: number;
export const STYLE_TEMPLATES: Array<{ id: string; label: string; view: string; scene?: string }>;
export function splitImageLinks(value: unknown): string[];
export function splitList(value: unknown, kind?: 'tags' | 'size'): string[];
export const DUPLICATE_ACTIONS: DuplicateAction[];
export type ParsedStock =
  | { ok: true; qty: number; blank: boolean; error: null }
  | { ok: false; qty: null; blank: false; error: string };
export function parseStock(input: unknown): ParsedStock;
export function checkBulkRow(row?: BulkRowInput): BulkRowCheck;
export function skuKey(sku: unknown): string;
export function rowLabel(row: BulkRowInput, index: number): string;
export function findRepeats(
  rows: BulkRowInput[],
  products: Array<{ id: string; sku?: string }>
): Array<BulkRowRepeat | null>;
export function readDuplicateAction(value: unknown): DuplicateAction;
