export type StorefrontPalette = 'warm-editorial' | 'warm-evening';
export type PedestalElevation = 'flat' | 'raised' | 'floating';
export type DisclosureBadgeStyle = 'gold-outline' | 'gold-tint' | 'espresso';

export interface StorefrontBadgeSettings {
  sellerDeclared: boolean;
  aiVerification: boolean;
  contentVerified: boolean;
  ledgerSeal: boolean;
}

export interface StorefrontDesign {
  wordmark: string;
  palette: StorefrontPalette;
  serif: string;
  sans: string;
  badges: StorefrontBadgeSettings;
  pedestal: PedestalElevation;
  shadowSoftness: number;
  badgeStyle: DisclosureBadgeStyle;
  publishedAt: string | null;
}

export const SERIF_FONTS: string[];
export const SANS_FONTS: string[];
export const PALETTES: StorefrontPalette[];
export const PEDESTALS: PedestalElevation[];
export const BADGE_STYLES: DisclosureBadgeStyle[];
export const DEFAULT_STOREFRONT_DESIGN: StorefrontDesign;
export function normalizeStorefrontDesign(input: unknown): StorefrontDesign;
