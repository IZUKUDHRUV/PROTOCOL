import type { StorefrontDesign } from '../../shared/storefrontDesign.mjs';
import type { ImageCheck } from '../../shared/storeCsv.mjs';
import type { BulkJob, BulkJobItem, BulkRowPayload } from '../types/bulk';
import type { ApiKey, ApiUsage, ApiWorkspace, DeveloperOverview, McpServerInfo, NewApiKey } from '../types/developer';
import {
  AdminImageDisclosureRecord,
  AdminUserRecord,
  AuthUser,
  CheckoutSettings,
  GmailSettingsState,
  ImageProcessingAnalysis,
  ImageRights,
  MarketplaceGuidelineResult,
  Order,
  OrderQuote,
  OrderRequestItem,
  OrderStatus,
  ProductAttribute,
  ProductListing,
  ProductReview,
  ProductTranslation,
  PublicImageDisclosure,
  ReviewSentimentSummary,
  RightsConfirmation,
  SellerDeclarationOption,
  ShippingMethod,
  StudioApprovalStatus,
  StudioConfig,
  StudioGeneratedImage,
  StudioHydratedSession,
  StudioMessage,
  StudioProductInfo,
  StudioReferenceImage,
  StudioSession,
  StudioViewType,
} from '../types/catalog';

export interface StoreExportResult {
  exported: Array<{
    productId: string;
    title: string;
    adminUrl: string;
    updated: boolean;
    images: { ready: number; processing: number; failed: number };
    /** What the store saved differently from what was sent. */
    differences: string[];
    warnings: string[];
  }>;
  errors: Array<{ productId: string; title: string; error: string }>;
}

/** Credentials saved on the server. Their values are never sent to the browser. */
export interface StoreConnections {
  shopify: { storeDomain: string; saved: boolean };
  woocommerce: { storeUrl: string; saved: boolean };
}

const TOKEN_STORAGE_KEY = 'catalog_genius_token';
let inMemoryToken: string | null = null;

export function getStoredToken(): string | null {
  try {
    const local = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (local) {
      inMemoryToken = local;
      return local;
    }
  } catch {
    // Ignore storage errors (e.g. strict mobile private browsing / WebViews)
  }
  try {
    const sess = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (sess) {
      inMemoryToken = sess;
      return sess;
    }
  } catch {
    // Ignore sessionStorage errors
  }
  return inMemoryToken;
}

export function setStoredToken(token: string | null) {
  inMemoryToken = token;
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Fallback handled below
  }
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // In-memory token remains active for current tab session
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      credentials: 'include',
      headers,
    });
  } catch (networkErr) {
    if (networkErr instanceof DOMException && networkErr.name === 'AbortError') {
      throw networkErr;
    }
    throw new Error('Network error reaching Catalog Genius. Please check your connection and retry.');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 404 && !data.error) {
      throw new Error(
        'API route not found (404). Please refresh the page and ensure the backend server is running.'
      );
    }
    throw new Error(data.error?.message || data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  async getStorefrontDesign(): Promise<StorefrontDesign> {
    return (await request<{ design: StorefrontDesign }>('/api/storefront-design')).design;
  },

  async publishStorefrontDesign(design: StorefrontDesign): Promise<StorefrontDesign> {
    const res = await request<{ design: StorefrontDesign }>('/api/storefront-design', {
      method: 'PUT',
      body: JSON.stringify({ design }),
    });
    return res.design;
  },

  async session(): Promise<{ user: AuthUser | null; storageMode?: string }> {
    return request<{ user: AuthUser | null; storageMode?: string }>('/api/auth/session');
  },

  async login(username: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const res = await request<{ user: AuthUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    setStoredToken(res.token);
    return res;
  },

  async register(
    username: string,
    password: string,
    displayName: string
  ): Promise<{ user: AuthUser; token: string }> {
    const res = await request<{ user: AuthUser; token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, displayName }),
    });
    setStoredToken(res.token);
    return res;
  },

  async logout(): Promise<void> {
    try {
      await request('/api/auth/logout', { method: 'POST' });
    } finally {
      setStoredToken(null);
    }
  },

  async listProducts(): Promise<ProductListing[]> {
    const res = await request<{ products: ProductListing[] }>('/api/products');
    return res.products;
  },

  async createProduct(product: ProductListing): Promise<ProductListing> {
    const res = await request<{ product: ProductListing }>('/api/products', {
      method: 'POST',
      body: JSON.stringify(product),
    });
    return res.product;
  },

  async updateProduct(id: string, patch: Partial<ProductListing>): Promise<ProductListing> {
    const res = await request<{ product: ProductListing }>(`/api/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    return res.product;
  },

  async deleteProduct(id: string): Promise<void> {
    await request(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async listOrders(): Promise<Order[]> {
    const res = await request<{ orders: Order[] }>('/api/orders');
    return res.orders;
  },

  async quoteOrder(payload: {
    items: OrderRequestItem[];
    shippingMethod: ShippingMethod;
    couponCode?: string;
  }): Promise<OrderQuote> {
    const res = await request<{ quote: OrderQuote }>('/api/checkout/quote', { method: 'POST', body: JSON.stringify(payload) });
    return res.quote;
  },

  async getCheckoutSettings(): Promise<{ settings: CheckoutSettings; uses: Record<string, number> }> {
    return request('/api/admin/checkout');
  },

  async saveCheckoutSettings(settings: CheckoutSettings): Promise<{ settings: CheckoutSettings }> {
    return request('/api/admin/checkout', { method: 'PUT', body: JSON.stringify({ settings }) });
  },

  async placeOrder(payload: {
    items: OrderRequestItem[];
    shippingName: string;
    shippingAddress: string;
    shippingMethod: ShippingMethod;
    paymentMethod: 'cod' | 'invoice';
    couponCode?: string;
    /** The total the shopper saw. The server refuses the order if it has changed. */
    expectedTotalCents: number;
    customerEmail?: string;
    autoFulfill?: boolean;
  }): Promise<Order> {
    const res = await request<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.order;
  },

  async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    options?: { autoFulfill?: boolean; note?: string; customerEmail?: string }
  ): Promise<{ order: Order; emailResult?: unknown }> {
    return request(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...options }),
    });
  },

  async runOrderAutomation(): Promise<{
    progressedCount: number;
    progressed: Array<{ orderId: string; status: OrderStatus; emailSent: boolean }>;
    orders: Order[];
    gmailConfigured: boolean;
  }> {
    return request('/api/orders/automate', { method: 'POST' });
  },

  async getGmailNotificationStatus(): Promise<{
    configured: boolean;
    user: string | null;
    host: string;
    port: number;
  }> {
    return request('/api/orders/gmail-status');
  },

  async listUsers(): Promise<AdminUserRecord[]> {
    const res = await request<{ users: AdminUserRecord[] }>('/api/users');
    return res.users;
  },

  async updateUserRole(userId: number, role: 'admin' | 'user'): Promise<AdminUserRecord> {
    const res = await request<{ user: AdminUserRecord }>(`/api/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    return res.user;
  },

  async deleteUser(userId: number): Promise<void> {
    await request(`/api/users/${userId}`, { method: 'DELETE' });
  },

  async generateProductImage(payload: {
    prompt: string;
    referenceImages: Array<{ name: string; dataUrl: string }>;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
  }): Promise<{
    model: string;
    replyText: string;
    images: Array<{ id: string; mediaType: string; dataUrl: string }>;
  }> {
    return request('/api/admin/image-agent', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async classifyImageOrigin(payload: {
    dataUrl: string;
    fileName?: string;
  }): Promise<{
    originType: 'original' | 'ai-generated';
    confidence: string;
    reason: string;
    method: string;
  }> {
    return request('/api/admin/classify-image', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async exportToShopify(payload: {
    storeDomain: string;
    accessToken: string;
    productIds: string[];
    publishStatus: 'active' | 'draft';
  }): Promise<StoreExportResult> {
    return request('/api/admin/export-shopify', { method: 'POST', body: JSON.stringify(payload) });
  },

  async exportToWooCommerce(payload: {
    storeUrl: string;
    consumerKey: string;
    consumerSecret: string;
    productIds: string[];
    publishStatus: 'active' | 'draft';
    origin: string;
  }): Promise<StoreExportResult> {
    return request('/api/admin/export-woocommerce', { method: 'POST', body: JSON.stringify(payload) });
  },

  async getStoreConnections(): Promise<StoreConnections> {
    return request('/api/admin/store-connections');
  },

  async prepareShopifyCsvMedia(payload: {
    productIds: string[];
    origin: string;
  }): Promise<{ imageChecks: Record<string, ImageCheck>; signedUrlMap: Record<string, string> }> {
    return request('/api/admin/shopify/prepare-csv', { method: 'POST', body: JSON.stringify(payload) });
  },

  // ---- AI PRODUCT STUDIO (Gemini API) ----
  async studioConfig(): Promise<StudioConfig> {
    return request('/api/studio/config');
  },

  async listStudioSessions(params?: {
    productId?: string;
    sessionId?: string;
  }): Promise<{ sessions: StudioSession[]; active: StudioHydratedSession | null }> {
    const query = new URLSearchParams();
    if (params?.productId) query.set('productId', params.productId);
    if (params?.sessionId) query.set('sessionId', params.sessionId);
    const qs = query.toString();
    return request(`/api/studio/sessions${qs ? `?${qs}` : ''}`);
  },

  async createStudioSession(payload: {
    productId?: string | null;
    productInfo?: Partial<StudioProductInfo>;
  }): Promise<StudioHydratedSession> {
    return request('/api/studio/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateStudioSession(
    sessionId: string,
    payload: { productId?: string | null; productInfo?: Partial<StudioProductInfo> }
  ): Promise<StudioHydratedSession> {
    return request(`/api/studio/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async uploadStudioReferences(
    sessionId: string,
    files: Array<{
      dataUrl: string;
      mimeType: string;
      fileName: string;
      isPrimary?: boolean;
      /** A saved product photo whose rights are already recorded. */
      fromProduct?: { productId: string; imageId: string };
    }>,
    rights: RightsConfirmation | null
  ): Promise<{ added: StudioReferenceImage[]; references: StudioReferenceImage[] }> {
    return request(`/api/studio/sessions/${encodeURIComponent(sessionId)}/references`, {
      method: 'POST',
      body: JSON.stringify({ files, rights }),
    });
  },

  async setStudioPrimaryReference(
    sessionId: string,
    refId: string
  ): Promise<{ references: StudioReferenceImage[] }> {
    return request(
      `/api/studio/sessions/${encodeURIComponent(sessionId)}/references/${encodeURIComponent(refId)}/primary`,
      { method: 'PATCH' }
    );
  },

  async deleteStudioReference(
    sessionId: string,
    refId: string
  ): Promise<{ references: StudioReferenceImage[] }> {
    return request(
      `/api/studio/sessions/${encodeURIComponent(sessionId)}/references/${encodeURIComponent(refId)}`,
      { method: 'DELETE' }
    );
  },

  async generateStudioImages(
    sessionId: string,
    payload: {
      prompt: string;
      viewTypes: StudioViewType[];
      outputCount: number;
      aspectRatio: string;
      productInfo?: StudioProductInfo;
      targetImageId?: string | null;
      requestId: string;
    },
    signal?: AbortSignal
  ): Promise<{
    session: StudioSession;
    generatedImages: StudioGeneratedImage[];
    userMessage: StudioMessage;
    assistantMessage: StudioMessage;
  }> {
    return request(`/api/studio/sessions/${encodeURIComponent(sessionId)}/generate`, {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    });
  },

  async cancelStudioGeneration(requestId: string): Promise<{ ok: boolean; canceled: boolean }> {
    return request('/api/studio/cancel', {
      method: 'POST',
      body: JSON.stringify({ requestId }),
    });
  },

  async updateStudioImageApproval(
    imageId: string,
    approvalStatus: StudioApprovalStatus
  ): Promise<{ image: StudioGeneratedImage }> {
    return request(`/api/studio/images/${encodeURIComponent(imageId)}/approval`, {
      method: 'PATCH',
      body: JSON.stringify({ approvalStatus }),
    });
  },

  async rerunStudioFidelityReview(imageId: string): Promise<{ image: StudioGeneratedImage }> {
    return request(`/api/studio/images/${encodeURIComponent(imageId)}/review`, {
      method: 'POST',
    });
  },

  async saveStudioImageToProduct(
    imageId: string,
    productId: string
  ): Promise<{ product: ProductListing; image: StudioGeneratedImage }> {
    return request(`/api/studio/images/${encodeURIComponent(imageId)}/save-to-product`, {
      method: 'POST',
      body: JSON.stringify({ productId }),
    });
  },

  async deleteStudioImage(imageId: string): Promise<{
    deletedImageId: string;
    images: StudioGeneratedImage[];
    updatedProducts: ProductListing[];
  }> {
    return request(`/api/studio/images/${encodeURIComponent(imageId)}`, {
      method: 'DELETE',
    });
  },

  async deleteStudioSession(sessionId: string): Promise<{
    deletedSessionId: string;
    deletedImagesCount: number;
    deletedReferencesCount: number;
    updatedProducts: ProductListing[];
  }> {
    return request(`/api/studio/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  },

  // ---- AI TRANSPARENCY & IMAGE DISCLOSURES ----
  async getPublicImageDisclosure(
    productId: string,
    imageId: string
  ): Promise<PublicImageDisclosure> {
    const res = await request<{ disclosure: PublicImageDisclosure }>(
      `/api/disclosures/public/${encodeURIComponent(productId)}/${encodeURIComponent(imageId)}`
    );
    return res.disclosure;
  },

  async declareImageOrigin(payload: {
    productId: string;
    imageId: string;
    sellerDeclaration: SellerDeclarationOption;
    dataUrl?: string;
    imageUrl?: string;
    mimeType?: string;
    fileName?: string;
    modificationOperation?: string;
    /** Needed with a new photo, unless it was edited from a saved one with recorded rights. */
    rights?: RightsConfirmation | null;
    derivedFrom?: { productId: string; imageId: string } | null;
    newImage?: {
      name: string;
      url: string;
      angleLabel: string;
      isPrimary: boolean;
      dimensions?: string;
    };
  }): Promise<{
    publicDisclosure: PublicImageDisclosure;
    product: ProductListing;
  }> {
    return request('/api/disclosures/declare', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateAdminDisclosure(
    productId: string,
    imageId: string,
    payload: {
      action:
        | 'confirm_ai_generated'
        | 'confirm_ai_modified'
        | 'mark_seller_original'
        | 'mark_origin_unverified'
        | 'request_review'
        | 'rerun_detection';
      reason?: string;
    }
  ): Promise<AdminImageDisclosureRecord> {
    const res = await request<{ disclosure: AdminImageDisclosureRecord }>(
      `/api/admin/disclosures/${encodeURIComponent(productId)}/${encodeURIComponent(imageId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    return res.disclosure;
  },

  // ---- CUSTOMER SUPPORT AI CHATBOT ----
  async customerChat(payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
    currentProductId?: string | null;
  }): Promise<{
    reply: string;
    model: string;
    suggestedActions?: Array<{
      type: 'open_product' | 'open_cart' | 'open_orders';
      label: string;
      productId?: string;
    }>;
  }> {
    return request('/api/assistant/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // ---- CUSTOMER REVIEWS ----
  async listReviews(productId?: string): Promise<ProductReview[]> {
    const query = productId ? `?productId=${encodeURIComponent(productId)}` : '';
    const res = await request<{ reviews: ProductReview[] }>(`/api/reviews${query}`);
    return res.reviews;
  },

  async createReview(
    productId: string,
    payload: { rating: number; comment: string }
  ): Promise<ProductReview> {
    const res = await request<{ review: ProductReview }>(
      `/api/products/${encodeURIComponent(productId)}/reviews`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.review;
  },

  // ---- GEMINI IMAGE PROCESSING ----
  async processImageWithGemini(payload: {
    dataUrl?: string;
    imageUrl?: string;
    fileName?: string;
    goal?: string;
    productContext?: string;
  }): Promise<{ analysis: ImageProcessingAnalysis }> {
    return request('/api/admin/image-process', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // ---- UNIFIED AI LISTING & MULTILINGUAL GENERATOR ----
  async generateGroundedListing(payload: {
    productNameInput: string;
    sellerNotes?: string;
    category?: string;
    vendor?: string;
    askingPrice?: string;
    sku?: string;
    attributes?: ProductAttribute[];
    images?: ProductListing['images'];
    targetLanguage?: 'en' | 'hi' | 'kn';
    sections?: string[] | null;
  }): Promise<{
    listing: {
      generatedTitle: string;
      shortDescription: string;
      generatedDescription: string;
      highlights: string[];
      generatedCategory: string;
      productType: string;
      vendor: string;
      generatedTags: string[];
      seoTitle: string;
      seoDescription: string;
      attributes: ProductAttribute[];
      listingConfidenceNotes: string[];
      translations: Partial<Record<'hi' | 'kn', ProductTranslation>>;
      model: string;
    };
  }> {
    return request('/api/admin/listing-generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async batchGenerateListings(payload: {
    items: Array<{
      name: string;
      description?: string;
      category?: string;
      vendor?: string;
      price?: string;
      sku?: string;
      stock?: string | number;
      imageUrl?: string;
    }>;
    targetLanguage?: 'en' | 'hi' | 'kn';
  }): Promise<{
    processedCount: number;
    failedCount: number;
    products: ProductListing[];
    failedRows: Array<{ index: number; name: string; error: string }>;
    photosLeftOut: Array<{ name: string; reason: string }>;
  }> {
    return request('/api/admin/batch-listings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async checkMarketplaceGuidelines(
    product: Partial<ProductListing>
  ): Promise<{ guidelines: MarketplaceGuidelineResult }> {
    return request('/api/admin/guidelines-check', {
      method: 'POST',
      body: JSON.stringify({ product }),
    });
  },

  // ---- PRODUCT REVIEW SENTIMENT SUMMARY ----
  async getReviewSummary(productId: string): Promise<{ summary: ReviewSentimentSummary }> {
    return request(`/api/products/${encodeURIComponent(productId)}/review-summary`);
  },

  // ---- GMAIL OAUTH & SHOPIFY WEBHOOK NOTIFICATIONS ----
  async getGmailSettings(): Promise<GmailSettingsState> {
    return request('/api/admin/gmail/settings');
  },

  async updateGmailPreferences(
    payload: Partial<GmailSettingsState['preferences']>
  ): Promise<GmailSettingsState> {
    return request('/api/admin/gmail/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async startGmailOAuth(): Promise<{ authUrl: string }> {
    return request('/api/admin/gmail/oauth/start', { method: 'POST' });
  },

  async disconnectGmail(): Promise<GmailSettingsState> {
    return request('/api/admin/gmail/disconnect', { method: 'POST' });
  },

  async sendTestGmailEvent(eventType: string): Promise<{
    result: { deduplicated: boolean; log: GmailSettingsState['deliveryLogs'][number] };
    settings: GmailSettingsState;
  }> {
    return request('/api/admin/gmail/test-event', {
      method: 'POST',
      body: JSON.stringify({ eventType }),
    });
  },

  async retryGmailLog(logId: string): Promise<{ settings: GmailSettingsState }> {
    return request(`/api/admin/gmail/retry/${encodeURIComponent(logId)}`, {
      method: 'POST',
    });
  },

  async importProductFromUrl(url: string): Promise<{
    sourceUrl: string;
    extractionMethod: string;
    product: {
      name: string;
      vendor: string;
      sku: string;
      category: string;
      askingPrice: string;
      description: string;
      imageUrls: string[];
      images: Array<{ url: string; sourceUrl: string; rights: ImageRights }>;
    };
    photosLeftOut: Array<{ imageUrl: string; reason: string }>;
  }> {
    return request('/api/admin/import-url', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  async getMcpServerInfo(): Promise<McpServerInfo> {
    return request('/api/mcp/info');
  },

  async getOpenApi(): Promise<{ paths: Record<string, Record<string, { summary: string; description: string }>> }> {
    return request('/api/v1/openapi.json');
  },

  async getDeveloperOverview(): Promise<DeveloperOverview> {
    return request('/api/developer/overview');
  },

  async createApiWorkspace(name: string): Promise<{ workspace: ApiWorkspace }> {
    return request('/api/developer/workspaces', { method: 'POST', body: JSON.stringify({ name }) });
  },

  async updateApiWorkspace(id: string, patch: { name?: string; dailyCredits?: number }): Promise<{ workspace: ApiWorkspace }> {
    return request(`/api/developer/workspaces/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  },

  async resetApiWorkspace(id: string): Promise<{ ok: true }> {
    return request(`/api/developer/workspaces/${id}/reset`, { method: 'POST', body: '{}' });
  },

  async getApiUsage(id: string): Promise<ApiUsage> {
    return request(`/api/developer/workspaces/${id}/usage`);
  },

  async createApiKey(workspaceId: string, input: NewApiKey): Promise<{ key: ApiKey; secret: string }> {
    return request(`/api/developer/workspaces/${workspaceId}/keys`, { method: 'POST', body: JSON.stringify(input) });
  },

  async rotateApiKey(id: string): Promise<{ key: ApiKey; secret: string }> {
    return request(`/api/developer/keys/${id}/rotate`, { method: 'POST', body: '{}' });
  },

  async revokeApiKey(id: string): Promise<{ key: ApiKey }> {
    return request(`/api/developer/keys/${id}/revoke`, { method: 'POST', body: '{}' });
  },

  /** Uses the pasted key instead of the login, exactly as an outside program would. */
  async testApiKey(key: string): Promise<{ ok: boolean; text: string }> {
    try {
      const res = await fetch('/api/v1/products?limit=1', { credentials: 'omit', headers: { Authorization: `Bearer ${key}` } });
      const data = await res.json();
      return res.ok
        ? { ok: true, text: `Connected. This workspace has ${data.total} products.` }
        : { ok: false, text: `${data.error.message} (${data.error.code})` };
    } catch {
      return { ok: false, text: 'The API could not be reached. Check your connection and the key.' };
    }
  },

  async smartMatchProducts(query: {
    sku?: string;
    productId?: string;
    barcode?: string;
    name?: string;
    imageDataUrl?: string;
    imageUrl?: string;
  }): Promise<{
    matches: Array<{
      productId: string;
      title: string;
      sku: string;
      vendor: string;
      askingPrice: string;
      thumbnail: string;
      confidence: number;
      matchReason: string;
    }>;
    requiresManualSelection: boolean;
    message: string;
  }> {
    return request('/api/admin/products/smart-match', {
      method: 'POST',
      body: JSON.stringify(query),
    });
  },

  async getMcpIntegrations(): Promise<{
    integrations: Array<{
      id: string;
      name: string;
      category: string;
      enabled: boolean;
      status: string;
      description: string;
      tools: string[];
      lastSyncAt: string | null;
    }>;
    logs: Array<{
      id: string;
      timestamp: string;
      integrationId: string;
      action: string;
      status: string;
      detail: string;
    }>;
  }> {
    return request('/api/admin/mcp/integrations');
  },

  async toggleMcpIntegration(id: string, enabled: boolean): Promise<{
    integration: { id: string; enabled: boolean; status: string };
    logs: Array<{
      id: string;
      timestamp: string;
      integrationId: string;
      action: string;
      status: string;
      detail: string;
    }>;
  }> {
    return request(`/api/admin/mcp/integrations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  async getBulkJobs(): Promise<{ jobs: BulkJob[]; remainingCredits: number }> {
    return request('/api/admin/bulk-jobs');
  },

  async retryBulkRow(
    jobId: string,
    index: number,
    row: BulkRowPayload
  ): Promise<{ job: BulkJob; item: BulkJobItem; remainingCredits: number }> {
    return request(`/api/admin/bulk-jobs/${encodeURIComponent(jobId)}/rows/${index}/retry`, {
      method: 'POST',
      body: JSON.stringify({ row }),
    });
  },

  async getBillingState(): Promise<{
    plans: Array<{
      id: string;
      name: string;
      monthlyPriceInr: number;
      yearlyPriceInr: number;
      monthlyCredits: number;
      features: string[];
      bulkCreateEnabled: boolean;
      mcpEnabled: boolean;
      brandAssetsEnabled: boolean;
      priorityProcessing: boolean;
    }>;
    billing: {
      activePlanId: string;
      billingCycle: 'monthly' | 'yearly';
      remainingCredits: number;
      usedCredits: number;
      creditHistory: Array<{
        id: string;
        timestamp: string;
        delta: number;
        reason: string;
      }>;
    };
  }> {
    return request('/api/admin/billing');
  },

  async updatePlansConfig(payload: {
    plans: Array<{
      id: string;
      name: string;
      monthlyPriceInr: number;
      yearlyPriceInr: number;
      monthlyCredits: number;
      features: string[];
      bulkCreateEnabled: boolean;
      mcpEnabled: boolean;
      brandAssetsEnabled: boolean;
      priorityProcessing: boolean;
    }>;
    activePlanId?: string;
    billingCycle?: 'monthly' | 'yearly';
  }): Promise<{
    plans: Array<{
      id: string;
      name: string;
      monthlyPriceInr: number;
      yearlyPriceInr: number;
      monthlyCredits: number;
      features: string[];
      bulkCreateEnabled: boolean;
      mcpEnabled: boolean;
      brandAssetsEnabled: boolean;
      priorityProcessing: boolean;
    }>;
    billing: {
      activePlanId: string;
      billingCycle: 'monthly' | 'yearly';
      remainingCredits: number;
      usedCredits: number;
      creditHistory: Array<{
        id: string;
        timestamp: string;
        delta: number;
        reason: string;
      }>;
    };
  }> {
    return request('/api/admin/plans', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  async allocateCredits(
    credits: number,
    reason?: string
  ): Promise<{
    billing: {
      activePlanId: string;
      billingCycle: 'monthly' | 'yearly';
      remainingCredits: number;
      usedCredits: number;
      creditHistory: Array<{
        id: string;
        timestamp: string;
        delta: number;
        reason: string;
      }>;
    };
  }> {
    return request('/api/admin/credits/allocate', {
      method: 'POST',
      body: JSON.stringify({ credits, reason }),
    });
  },

  async getActivityHistory(): Promise<{
    activity: Array<{
      id: string;
      timestamp: string;
      productId?: string;
      action: string;
      summary: string;
      snapshot?: unknown;
    }>;
  }> {
    return request('/api/admin/activity');
  },

  async restoreActivitySnapshot(id: string) {
    return request(`/api/admin/activity/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
    });
  },

  async discoverReferences(payload: {
    productName: string;
    brand?: string;
    model?: string;
    category?: string;
    specs?: string;
    sourceUrl?: string;
  }): Promise<{
    query: string;
    provider: string;
    awaitingCredentials: boolean;
    message?: string;
    requiredEnvVars?: string[];
    references: Array<{
      id: string;
      imageUrl: string;
      sourceUrl: string;
      sourceName: string;
      sourceTier: string;
      productAssociation: string;
      variantAssociation: string;
      retrievedAt: string;
      licenseNote: string;
      verified: boolean;
    }>;
  }> {
    return request('/api/admin/references/discover', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async orchestrateBulkCatalog(payload: {
    instruction: string;
    styleTemplate: string;
    items: BulkRowPayload[];
  }): Promise<{
    instruction: string;
    steps: Array<{ id: string; toolGroup: string; action: string }>;
    executed: boolean;
    job?: BulkJob;
    remainingCredits?: number;
  }> {
    return request('/api/admin/orchestrate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export function formatCents(cents: number): string {
  return `₹${(cents / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
