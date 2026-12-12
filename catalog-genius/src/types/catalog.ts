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

export type DisclosureStatusCode =
  | 'AI_GENERATED'
  | 'AI_MODIFIED'
  | 'SELLER_DECLARED_ORIGINAL'
  | 'AI_SUSPECTED'
  | 'ORIGIN_UNVERIFIED';

export type SellerDeclarationOption =
  | 'ai_generated'
  | 'ai_modified'
  | 'original'
  | 'unsure';

export interface PublicImageDisclosure {
  productId?: string;
  imageId?: string;
  imageVersion?: number;
  disclosureStatus: DisclosureStatusCode;
  customerLabel: string;
  description?: string;
  determinationSummary: string;
  evidenceBasis: string;
  isSellerDeclared?: boolean;
  isIndependentlySupported?: boolean;
  hasGenerationRecord: boolean;
  provenanceVerified: boolean;
  provenanceStatus?: string;
  detectorPerformed: boolean;
  limitation: string;
  assignedAt: string;
  reviewStatus: string;
}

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
  disclosure?: PublicImageDisclosure;
}

export interface ProductVariant {
  id: string;
  option1Name?: string;
  option1Value?: string;
  option2Name?: string;
  option2Value?: string;
  option3Name?: string;
  option3Value?: string;
  sku?: string;
  barcode?: string;
  price?: string;
  compareAtPrice?: string;
  grams?: number;
  inventoryQty?: number;
}

export interface ProductTranslation {
  title: string;
  shortDescription: string;
  detailedDescription: string;
}

export interface ProductListing {
  id: string;
  productNameInput: string;
  sellerNotes: string;
  askingPrice: string;
  priceCents?: number;
  stockQty?: number;
  sku?: string;
  brand?: string;
  productType?: string;
  color?: string;
  material?: string;
  size?: string;
  dimensions?: string;
  weightGrams?: number;
  variants?: ProductVariant[];
  shortDescription?: string;
  keySellingPoints?: string[];
  highlights?: string[];
  searchKeywords?: string[];
  seoTitle?: string;
  seoDescription?: string;
  inferredFields?: string[];
  translations?: Record<string, ProductTranslation>;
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

export interface ProductReview {
  id: string;
  productId: string;
  productTitle?: string;
  userId: number;
  username: string;
  displayName: string;
  rating: number;
  comment: string;
  verifiedPurchase: boolean;
  adminReply: string | null;
  adminRepliedAt: string | null;
  status: 'published' | 'hidden';
  createdAt: string;
  updatedAt: string;
}

export interface ImageProcessingAnalysis {
  model: string;
  analyzedAt: string;
  qualityScore: number;
  readinessStatus: 'ready' | 'needs_cleanup' | 'needs_reshoot';
  lightingAssessment: string;
  backgroundAssessment: string;
  detectedAttributes: {
    category: string;
    primaryColor: string;
    material: string;
    conditionNote: string;
  };
  recommendedAdjustments: {
    brightness: number;
    contrast: number;
    saturation: number;
    padToSquareWhite: boolean;
    targetWidth: number;
  };
  suggestedAltText: string;
  processingSteps: string[];
  warnings: string[];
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

export interface AdminImageDisclosureRecord {
  id: string;
  productId: string;
  productTitle: string;
  imageId: string;
  imageName: string;
  imageUrl: string;
  angleLabel: string;
  imageVersion: number;
  imageHash: string;
  disclosureStatus: DisclosureStatusCode;
  customerLabel: string;
  description: string;
  evidenceSource: string;
  reviewStatus: string;
  sellerDeclaration: SellerDeclarationOption | null;
  sellerId: number | null;
  sellerDeclaredAt: string | null;
  generationRecordId: string | null;
  generationModel: string | null;
  generationTimestamp: string | null;
  detectorResult: string;
  detectorModel: string | null;
  detectorScore: number | null;
  calibrationStatus: string;
  detectorExplanation: string | null;
  provenanceStatus: string;
  provenance: {
    status: string;
    c2paPresent: boolean;
    signatureStatus: string;
    claimGenerator: string | null;
    digitalSourceType: string | null;
    editActions: string[];
    hasExif: boolean;
    notes: string;
  };
  automatedDecision: {
    disclosureStatus: DisclosureStatusCode;
    evidenceSource: string;
    detectorResult: string;
    provenanceStatus: string;
    explanationDetail: string;
    assignedAt: string;
  };
  adminDecision: {
    disclosureStatus: DisclosureStatusCode;
    action: string;
    reason: string;
    adminUserId: number;
    adminUsername: string;
    decidedAt: string;
  } | null;
  adminReviewReason: string | null;
  assignedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface DisclosureHistoryEntry {
  id: string;
  disclosureId: string;
  productId: string;
  imageId: string;
  imageVersion: number;
  imageHash: string;
  eventType: string;
  previousStatus: DisclosureStatusCode | null;
  newStatus: DisclosureStatusCode;
  actorUserId: number | null;
  actorRole: string | null;
  reason: string | null;
  createdAt: string;
}

export interface ForensicsReport {
  id: string;
  productId: string | null;
  imageId: string | null;
  imageName: string;
  imageUrl: string;
  perceptualHash: string;
  sha256?: string;
  overallStatus: string;
  confidenceScore: number | null;
  modelUsed: string | null;
  originAssessment: {
    classification: string;
    confidenceScore: number | null;
    manipulationRisk: string;
    visualEvidence: string[];
    suspiciousRegions: string[];
    explanation: string;
    limitations: string;
  };
  stockAssessment: {
    status: string;
    matchedProviders: string[];
    externalLookupConfigured: boolean;
    detail: string;
  };
  provenance: {
    status: string;
    c2paPresent: boolean;
    signatureStatus: string;
    claimGenerator: string | null;
    digitalSourceType: string | null;
    editActions: string[];
    hasExif: boolean;
    notes: string;
  };
  exif: {
    structure?: { format?: string; width?: number | null; height?: number | null };
    hasExif: boolean;
    cameraMake: string | null;
    software: string | null;
    captureTimestamp: string | null;
    copyrightNotice: string | null;
    hasEditingSoftwareMarker: boolean;
    hasAiGeneratorChunk: boolean;
    embeddedStockCredits: string[];
    byteSize?: number;
    shannonEntropy?: number;
    structuralHash?: string;
  };
  disclaimer?: string;
  createdAt: string;
}

export interface StoreIntegrationSummary {
  provider: 'shopify' | 'woocommerce';
  storeUrl: string;
  connected: boolean;
  storeName: string | null;
  lastTestedAt: string | null;
  lastExportAt: string | null;
  lastError: string | null;
  maskedCredential: string;
  updatedAt: string;
}

export interface BatchJobRecord {
  id: string;
  adminUserId: number;
  fileName: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  totalCount: number;
  processedCount: number;
  successCount: number;
  failedCount: number;
  results: Array<{ id: string; title: string; sku: string }>;
  errors: Array<{ rowIndex: number; sku: string; error: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLogRecord {
  id: string;
  actorUserId: number | null;
  actorUsername: string;
  actionType: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface StoreSettings {
  merchantName: string;
  defaultCurrency: 'INR';
  defaultMarketplace: MarketplaceStyleId;
  defaultImageRatio: string;
  defaultExportFormat: 'shopify-csv' | 'woocommerce-csv' | 'zip';
  defaultLanguage: string;
}

export interface GeneratedAiListingResult {
  provider: string;
  language: string;
  marketplace: string;
  seoTitle: string;
  shortDescription: string;
  detailedDescription: string;
  keySellingPoints: string[];
  highlights: string[];
  category: string;
  tags: string[];
  searchKeywords: string[];
  seoDescription: string;
  imageAltText: string;
  inferredFields: string[];
}
