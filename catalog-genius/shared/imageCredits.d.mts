import type { ProductImage, ProductListing } from '../src/types/catalog';
export function imageCredits(img: ProductImage): string[];
export function productCredits(product: ProductListing): string[];
export function isExportable(product: ProductListing): boolean;
export function creditsHtml(product: ProductListing): string;
export function descriptionHtml(product: ProductListing): string;
