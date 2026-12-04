export type UserRole = 'admin' | 'user';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface AdminUserRecord extends AuthUser {
  createdAt: string;
}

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

export type ImageOriginType = 'original' | 'ai-generated';

export interface ProductImage {
  id: string;
  name: string;
  url: string;
  angleLabel: string;
  isPrimary: boolean;
  dimensions?: string;
  fileSizeLabel?: string;
  originType?: ImageOriginType;
  originConfidence?: string;
  originReason?: string;
  isWatermarked?: boolean;
}

export interface ProductListing {
  id: string;
  productNameInput: string;
  sellerNotes: string;
  askingPrice: string;
  priceCents?: number;
  stockQty?: number;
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
  draftStatus: 'sample' | 'draft' | 'published' | 'ready';
  isPublished?: boolean;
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

export interface OrderItem {
  productId: string;
  title: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  imageUrl?: string;
}

export type OrderStatus = 'Confirmed' | 'Packed' | 'Shipped' | 'Delivered';

export interface Order {
  id: string;
  userId: number;
  username: string;
  items: OrderItem[];
  totalCents: number;
  shippingName: string;
  shippingAddress: string;
  status: OrderStatus;
  createdAt: string;
}

export type StudioViewType =
  | 'white-background'
  | 'lifestyle'
  | 'front'
  | 'side'
  | 'rear'
  | 'three-quarter'
  | 'custom';

export type StudioApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface StudioProductInfo {
  name: string;
  category: string;
  brand: string;
  description: string;
  colour: string;
  material: string;
  dimensions: string;
  specifications: string;
}

export interface StudioReferenceImage {
  id: string;
  sessionId: string;
  productId: string | null;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  storagePath: string;
  publicUrl: string;
  isPrimary: boolean;
  createdAt: string;
}

export interface StudioFidelityReview {
  shapeConsistency: number;
  colorConsistency: number;
  brandingConsistency: number;
  textConsistency: number;
  materialConsistency: number;
  detectedDifferences: string[];
  requiresManualReview: boolean;
  explanation: string;
  reviewModel?: string;
  reviewedAt?: string;
}

export interface StudioGeneratedImage {
  id: string;
  sessionId: string;
  productId: string | null;
  referencePaths: string[];
  generatedPath: string;
  publicUrl: string;
  mimeType: string;
  byteSize: number;
  prompt: string;
  modelUsed: string;
  viewType: StudioViewType | string;
  fidelityReview: StudioFidelityReview | null;
  approvalStatus: StudioApprovalStatus;
  generationStatus: string;
  parentImageId: string | null;
  savedToProduct: boolean;
  createdAt: string;
}

export interface StudioMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  text: string;
  viewType: string | null;
  targetImageId: string | null;
  generatedImageIds: string[];
  createdAt: string;
}

export interface StudioSession {
  id: string;
  productId: string | null;
  adminUserId: number;
  productInfo: StudioProductInfo;
  modelUsed: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudioHydratedSession {
  session: StudioSession;
  references: StudioReferenceImage[];
  images: StudioGeneratedImage[];
  messages: StudioMessage[];
}

export interface StudioConfig {
  configured: boolean;
  imageModel: string;
  reviewModel: string;
  capabilities: {
    id: string;
    label: string;
    maxReferenceImages: number;
    supportsImageSize: boolean;
    supportedAspectRatios: string[];
  };
  storage: {
    mode: string;
    persistent: boolean;
    label: string;
  };
  viewTypes: Record<string, string>;
  limits: {
    maxReferenceBytes: number;
    maxOutputsPerRequest: number;
    allowedMimeTypes: string[];
  };
}
