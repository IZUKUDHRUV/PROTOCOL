import { resolvePriceCents } from '../../../shared/price.mjs';
import { variantTable } from '../../../shared/productModel.mjs';
import { ProductListing, ProductReview } from '../../types/catalog';

export interface SavedAddress {
  id: string;
  label: string;
  recipientName: string;
  line1: string;
  city: string;
  postalCode: string;
  isDefault?: boolean;
}

/** A product, or one of its variants, as a line in the bag. */
export interface CartChoice {
  variantId?: string;
  /** What the shopper picked, such as "M / Black". */
  option?: string;
}

/** The price and stock of a product or of the chosen variant. */
export function getSellable(p: ProductListing, variantId?: string): { priceCents: number; stock: number } {
  const row = variantId ? variantTable(p).variants.find((v) => v.id === variantId) : null;
  if (variantId && !row) return { priceCents: 0, stock: 0 };
  return { priceCents: row?.priceCents ?? getPriceCents(p), stock: row?.stockQty ?? p.stockQty ?? 0 };
}

export function getPriceCents(p: ProductListing): number {
  return resolvePriceCents(p);
}

/**
 * Derive an optional compare-at MSRP in cents only when the product's stored
 * suggestedPriceRange exceeds the askingPrice meaningfully (> 5%).
 */
export function getCompareAtCents(p: ProductListing): number | null {
  const actual = getPriceCents(p);
  if (actual <= 0 || !p.suggestedPriceRange) return null;
  const nums = Array.from(String(p.suggestedPriceRange).matchAll(/[0-9][0-9,.]*/g))
    .map((m) => Number(m[0].replace(/,/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (nums.length === 0) return null;
  const upperCents = Math.round(Math.max(...nums) * 100);
  if (upperCents > Math.round(actual * 1.05)) {
    return upperCents;
  }
  return null;
}

export function getDiscountPercent(p: ProductListing): number | null {
  const actual = getPriceCents(p);
  const compare = getCompareAtCents(p);
  if (!compare || compare <= actual || actual <= 0) return null;
  const pct = Math.round(((compare - actual) / compare) * 100);
  return pct >= 5 && pct <= 75 ? pct : null;
}

export function extractAttributeValue(p: ProductListing, keyRegex: RegExp): string | null {
  const found = (p.attributes || []).find((a) => keyRegex.test(a.key) && a.value.trim().length > 0);
  return found ? found.value.trim() : null;
}

export function extractAttributeList(p: ProductListing, keyRegex: RegExp): string[] {
  const raw = extractAttributeValue(p, keyRegex);
  if (!raw) return [];
  const parts = raw
    .split(/[,/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [];
}

export function getReviewStats(reviews: ProductReview[] | undefined): {
  count: number;
  average: number | null;
} {
  if (!reviews || reviews.length === 0) {
    return { count: 0, average: null };
  }
  const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
  return {
    count: reviews.length,
    average: Number((sum / reviews.length).toFixed(1)),
  };
}
