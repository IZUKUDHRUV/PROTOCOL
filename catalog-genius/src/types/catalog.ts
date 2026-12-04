export type MarketplaceStyleId = 'shopify' | 'ebay' | 'amazon' | 'etsy' | 'poshmark';

export type ListingTone = 'balanced' | 'storytelling' | 'concise' | 'technical';

export type AuthenticityStatus = 'No obvious concerns' | 'Needs review' | 'High risk';

export type SignalSeverity = 'pass' | 'watch' | 'flag';

export interface AuthenticitySignal {
  id: string;
  category: string;
  label: string;
  severity: SignalSeverity;
  detail: string;
  recommendation?: string;
  photoIndex?: number;
}

export interface AuthenticityAssessment {
  status: AuthenticityStatus;
  summary: string;
  confidenceNote: string;
  signals: AuthenticitySignal[];
  checkedAt: string;
}

export interface ProductAttribute {
  id: string;
  key: string;
  value: string;
  source: 'ai' | 'user';
}

export interface ProductImage {
  id: string;
  name: string;
  url: string;
  angleLabel: string;
  isPrimary: boolean;
  dimensions?: string;
  fileSizeLabel?: string;
}

export interface ProductListing {
  id: string;
  productNameInput: string;
  sellerNotes: string;
  askingPrice: string;
  marketplace: MarketplaceStyleId;
  tone: ListingTone;
  images: ProductImage[];
  generatedTitle: string;
  generatedDescription: string;
  generatedCategory: string;
  generatedTags: string[];
  attributes: ProductAttribute[];
  suggestedPriceRange: string;
  authenticity: AuthenticityAssessment;
  draftStatus: 'sample' | 'draft' | 'ready';
  isEdited: boolean;
  updatedAt: string;
}

export interface MarketplacePreset {
  id: MarketplaceStyleId;
  name: string;
  shortName: string;
  tagline: string;
  titleMaxLength: number;
  maxTags: number;
  styleBadge: string;
  accentClass: string;
}
