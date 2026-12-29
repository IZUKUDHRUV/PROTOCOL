import type { ProductListing } from '../src/types/catalog';

export interface ImageCheck {
  imageId: string;
  status: 'ready' | 'failed';
  url: string | null;
  reason?: string;
  mimeType?: string;
  bytes?: number;
  width?: number;
  height?: number;
}
export interface StoreCsvOptions {
  origin?: string;
  signedUrlMap?: Record<string, string>;
  /** Results of the server's photo check, by `${productId}::${imageId}`. They win over everything else. */
  imageChecks?: Record<string, ImageCheck>;
}
export interface StoreCsvResult {
  csv: string;
  productCount: number;
  exportedImageCount: number;
  skippedInlineImageCount: number;
  warnings: string[];
  validation: {
    valid: boolean;
    productsIncluded: number;
    variantsIncluded: number;
    imagesIncluded: number;
    imagesLeftOut: number;
    errors: string[];
    warnings: string[];
  };
}
export function buildShopifyCsv(products: ProductListing[], options?: StoreCsvOptions): StoreCsvResult;
export function buildWooCommerceCsv(products: ProductListing[], options?: StoreCsvOptions): StoreCsvResult;
