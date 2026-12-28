/** The storefront look an admin publishes. Used by both servers and the web app. */
export const SERIF_FONTS = ['Playfair Display', 'Cormorant Garamond', 'Libre Caslon Text'];
export const SANS_FONTS = ['Inter', 'DM Sans'];
export const PALETTES = ['warm-editorial', 'warm-evening'];
export const PEDESTALS = ['flat', 'raised', 'floating'];
export const BADGE_STYLES = ['gold-outline', 'gold-tint', 'espresso'];

export const DEFAULT_STOREFRONT_DESIGN = Object.freeze({
  wordmark: 'AURA • VERIFIED GOODS',
  palette: 'warm-editorial',
  serif: 'Playfair Display',
  sans: 'Inter',
  badges: Object.freeze({
    sellerDeclared: true,
    aiVerification: true,
    contentVerified: true,
    ledgerSeal: true,
  }),
  pedestal: 'raised',
  shadowSoftness: 60,
  badgeStyle: 'gold-outline',
  publishedAt: null,
});

const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

/** Keeps known fields with valid values and fills the rest from the defaults. */
export function normalizeStorefrontDesign(input) {
  const src = input && typeof input === 'object' ? input : {};
  const d = DEFAULT_STOREFRONT_DESIGN;
  const badges = src.badges && typeof src.badges === 'object' ? src.badges : {};
  const softness = Number(src.shadowSoftness ?? d.shadowSoftness);
  return {
    wordmark: String(src.wordmark ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || d.wordmark,
    palette: oneOf(src.palette, PALETTES, d.palette),
    serif: oneOf(src.serif, SERIF_FONTS, d.serif),
    sans: oneOf(src.sans, SANS_FONTS, d.sans),
    badges: Object.fromEntries(
      Object.entries(d.badges).map(([key, fallback]) => [
        key,
        typeof badges[key] === 'boolean' ? badges[key] : fallback,
      ])
    ),
    pedestal: oneOf(src.pedestal, PEDESTALS, d.pedestal),
    shadowSoftness: Number.isFinite(softness)
      ? Math.round(Math.min(100, Math.max(0, softness)))
      : d.shadowSoftness,
    badgeStyle: oneOf(src.badgeStyle, BADGE_STYLES, d.badgeStyle),
    publishedAt: typeof src.publishedAt === 'string' ? src.publishedAt : null,
  };
}
