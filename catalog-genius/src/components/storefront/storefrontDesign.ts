import React, { createContext, useContext } from 'react';
import {
  DEFAULT_STOREFRONT_DESIGN,
  type PedestalElevation,
  type StorefrontDesign,
} from '../../../shared/storefrontDesign.mjs';

export * from '../../../shared/storefrontDesign.mjs';

const StorefrontDesignContext = createContext<StorefrontDesign>(DEFAULT_STOREFRONT_DESIGN);
export const StorefrontDesignProvider = StorefrontDesignContext.Provider;
export const useStorefrontDesign = () => useContext(StorefrontDesignContext);

const ELEVATION: Record<PedestalElevation, { y: number; alpha: number }> = {
  flat: { y: 0, alpha: 0 },
  raised: { y: 12, alpha: 0.1 },
  floating: { y: 24, alpha: 0.18 },
};

/** Softer shadows spread wider and get lighter. */
export function pedestalShadow(design: Pick<StorefrontDesign, 'pedestal' | 'shadowSoftness'>): string {
  const { y, alpha } = ELEVATION[design.pedestal];
  if (alpha === 0) return 'none';
  const blur = Math.round(8 + design.shadowSoftness * 0.4);
  const strength = (alpha * (1.4 - design.shadowSoftness / 125)).toFixed(3);
  return `0 ${y}px ${blur}px rgba(42, 33, 27, ${strength})`;
}

/** CSS variables that apply a design to everything below the element. */
export function storefrontStyle(design: StorefrontDesign): React.CSSProperties {
  return {
    '--font-serif': `'${design.serif}'`,
    '--font-sans': `'${design.sans}'`,
    '--pedestal-shadow': pedestalShadow(design),
  } as React.CSSProperties;
}

/** Sections the builder can open in the preview. */
export type StorefrontSection = 'header' | 'hero' | 'product' | 'ledger' | 'footer';

/** What the preview frame reports back to the builder. */
export interface StorefrontPreviewState {
  page: string;
  productId: string | null;
}

export type BuilderToPreview =
  | { type: 'cg-storefront-design'; design: StorefrontDesign }
  | { type: 'cg-storefront-focus'; section: StorefrontSection };

export type PreviewToBuilder =
  | { type: 'cg-preview-ready' }
  | { type: 'cg-preview-state'; state: StorefrontPreviewState }
  | { type: 'cg-preview-order'; order: import('../../types/catalog').Order };

export const STOREFRONT_PREVIEW_PATH = '/?preview=storefront';
