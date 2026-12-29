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

export type SellerRightsBasis = 'OWN_PHOTO' | 'BRAND_PERMISSION' | 'LICENSED';

/** What a person states about a photo. The server adds who and when. */
export interface RightsConfirmation {
  basis: SellerRightsBasis;
  confirmed: true;
  licenceName?: string;
  licenceUrl?: string;
  creditLine?: string;
  note?: string;
}

export interface ImageRights {
  /** Null for an AI image that was made without any photo. */
  basis: SellerRightsBasis | 'WEB_LICENCE' | 'UNCONFIRMED' | null;
  confirmedBy: number | string | null;
  confirmedByName: string | null;
  confirmedAt: string | null;
  sourceUrl: string | null;
  licenceName: string | null;
  licenceUrl: string | null;
  creditLine: string | null;
  note: string | null;
  checkNote?: string | null;
  sources?: ImageRights[];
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
  /** Set by the server for admins only. Missing on photos from before rights were recorded. */
  rights?: ImageRights;
  /** The only rights detail a shopper receives. */
  credit?: string;
  provenance?: { sources?: Array<{ creditLine?: string | null }> };
  /** Sent with a save; never returned by the server. */
  rightsConfirmation?: RightsConfirmation;
  sourceUrl?: string;
}

export interface ProductVariant {
  id: string;
  option1Name: string;
  option1Value: string;
  option2Name?: string;
  option2Value?: string;
  option3Name?: string;
  option3Value?: string;
  sku?: string;
  priceCents?: number;
  compareAtPriceCents?: number;
  stockQty?: number;
  weightGrams?: number;
  barcode?: string;
}

export interface ProductTranslation {
  title: string;
  shortDescription: string;
  description: string;
  highlights: string[];
  seoTitle?: string;
  seoDescription?: string;
}

export type CanonicalApprovalStatus = 'generated' | 'edited' | 'approved' | 'needs_review';

export interface ProductListing {
  id: string;
  productNameInput: string;
  sellerNotes: string;
  askingPrice: string;
  priceCents?: number;
  compareAtPriceCents?: number;
  /** Null when nobody has given a count. With variants, the server keeps it equal to their total. */
  stockQty?: number | null;
  marketplace: MarketplaceStyleId;
  tone: ListingTone;
  images: ProductImage[];
  generatedTitle: string;
  shortDescription?: string;
  generatedDescription: string;
  highlights?: string[];
  generatedCategory: string;
  productType?: string;
  vendor?: string;
  sku?: string;
  barcode?: string;
  weightGrams?: number;
  generatedTags: string[];
  seoTitle?: string;
  seoDescription?: string;
  attributes: ProductAttribute[];
  variants?: ProductVariant[];
  translations?: Partial<Record<'hi' | 'kn', ProductTranslation>>;
  listingConfidenceNotes?: string[];
  approvalStatus?: CanonicalApprovalStatus;
  suggestedPriceRange: string;
  authenticity: AuthenticityAssessment;
  draftStatus: 'sample' | 'draft' | 'published' | 'ready';
  isPublished?: boolean;
  isEdited: boolean;
  updatedAt: string;
  /** Written by the server after a store export. */
  storeLinks?: Partial<Record<'shopify' | 'woocommerce', StoreLink>>;
}

/** Where a product lives in an outside store, so the next export updates it. */
export interface StoreLink {
  store: string;
  productId: string;
  adminUrl?: string;
  variants: Array<{ variantId: string | null; storeVariantId: string; sku: string }>;
  syncedAt: string;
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

export interface Coupon {
  code: string;
  type: 'percent' | 'fixed';
  percent: number | null;
  amountCents: number | null;
  enabled: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  minSubtotalCents: number | null;
  maxUses: number | null;
  maxUsesPerCustomer: number | null;
  /** Both empty: the coupon applies to everything. */
  productIds: string[];
  categories: string[];
}

export interface CheckoutSettings {
  shipping: { standardCents: number; expressCents: number; freeStandardOverCents: number | null };
  taxPercent: number;
  coupons: Coupon[];
}

export type ShippingMethod = 'standard' | 'express';

/** What the server charges for a bag. */
export interface OrderQuote {
  items: OrderItem[];
  subtotalCents: number;
  discountCents: number;
  couponCode: string | null;
  couponError: string | null;
  shippingMethod: ShippingMethod;
  shippingCents: number;
  shippingOptions: Record<ShippingMethod, number>;
  freeStandardOverCents: number | null;
  taxPercent: number;
  taxCents: number;
  totalCents: number;
}

export interface OrderRequestItem {
  productId: string;
  variantId?: string;
  option?: string;
  quantity: number;
}

export interface OrderItem {
  productId: string;
  variantId?: string;
  option?: string;
  sku?: string;
  title: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  imageUrl?: string;
}

export type OrderStatus = 'Confirmed' | 'Packed' | 'Shipped' | 'Delivered';

export interface OrderTimelineEvent {
  status: OrderStatus;
  note: string;
  timestamp: string;
  automated?: boolean;
}

export interface OrderEmailNotification {
  sent: boolean;
  configured: boolean;
  recipient: string | null;
  status?: OrderStatus;
  subject?: string;
  provider?: string;
  reason?: string;
  timestamp: string;
}

export interface Order {
  id: string;
  userId: number;
  username: string;
  items: OrderItem[];
  totalCents: number;
  /** The parts of the total. Orders from before 2026-12-29 do not have them. */
  subtotalCents?: number;
  discountCents?: number;
  couponCode?: string | null;
  shippingMethod?: ShippingMethod;
  shippingCents?: number;
  taxPercent?: number;
  taxCents?: number;
  paymentMethod?: 'cod' | 'invoice';
  shippingName: string;
  shippingAddress: string;
  status: OrderStatus;
  createdAt: string;
  customerEmail?: string | null;
  trackingNumber?: string;
  carrier?: string;
  estimatedDelivery?: string;
  autoFulfill?: boolean;
  timeline?: OrderTimelineEvent[];
  emailNotifications?: OrderEmailNotification[];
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
  model?: string;
  description: string;
  colour: string;
  variant?: string;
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
  rights?: ImageRights | null;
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
  anomalies?: string[];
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

export interface MarketplaceGuidelineResult {
  enforcedPassed: boolean;
  score: number;
  rules: Array<{
    id: string;
    level: 'enforced' | 'warning';
    passed: boolean;
    label: string;
    detail: string;
  }>;
}

export interface ReviewSentimentSummary {
  reviewsAnalyzed: number;
  averageRating: number | null;
  overallSentiment: 'Positive' | 'Mixed' | 'Negative' | 'Insufficient reviews';
  summary: string;
  positiveThemes: string[];
  concernThemes: string[];
  mentionedAttributes: string[];
  recurringIssues: string[];
}

export interface GmailSettingsState {
  oauthConfigured: boolean;
  oauthConnected: boolean;
  oauthEmail: string | null;
  smtpConfigured: boolean;
  smtpUser: string | null;
  preferences: {
    enabled: boolean;
    recipientEmail: string;
    events: {
      new_order: boolean;
      order_paid: boolean;
      order_fulfilled: boolean;
      order_cancelled: boolean;
      refund_issued: boolean;
    };
  };
  deliveryLogs: Array<{
    id: string;
    eventKey: string;
    eventType: string;
    recipient: string;
    subject: string;
    sent: boolean;
    provider: string;
    error?: string | null;
    attempts: number;
    timestamp: string;
  }>;
}

