import type { ProductListing } from '../src/types/catalog';
export const CATALOG_HEADERS: string[];
export function catalogRows(products: ProductListing[], linksOf: (product: ProductListing) => string[]): Array<Array<string | number | null>>;
export function catalogCsv(products: ProductListing[], linksOf: (product: ProductListing) => string[]): string;
