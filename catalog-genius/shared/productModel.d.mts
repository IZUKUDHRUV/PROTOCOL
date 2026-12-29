import type { ProductListing, ProductVariant } from '../src/types/catalog';

type ProductLike = Partial<ProductListing> | null | undefined;
export interface OptionChoice { name: string; values: string[] }
export interface VariantRow {
  id: string | null;
  options: Array<{ name: string; value: string }>;
  priceCents: number;
  compareAtPriceCents: number | null;
  weightGrams: number | null;
  sku: string;
  barcode: string;
  stockQty: number | null;
}
export const MAX_VARIANTS: number;
export function brandOf(product: ProductLike): string;
export function skuOf(product: ProductLike): string;
export function stockOf(product: ProductLike): number | null;
export function readCount(value: unknown): number | null;
export function variantLabel(variant: Partial<ProductVariant>): string;
export function normalizeVariants(list: unknown): ProductVariant[];
export function variantProblems(variants: ProductVariant[]): string[];
export function totalStock(variants: ProductVariant[]): number | null;
export function splitValues(input: unknown): string[];
export function combineOptions(options: OptionChoice[], existing?: ProductVariant[]): ProductVariant[];
export function variantTable(product: ProductLike): {
  options: OptionChoice[];
  variants: VariantRow[];
  problems: string[];
  warnings: string[];
};
