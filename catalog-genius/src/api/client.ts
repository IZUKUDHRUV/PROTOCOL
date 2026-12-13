import {
  ActivityLogRecord,
  AdminImageDisclosureRecord,
  AdminUserRecord,
  AuthUser,
  BatchJobRecord,
  DisclosureHistoryEntry,
  ForensicsReport,
  GeneratedAiListingResult,
  ImageProcessingAnalysis,
  Order,
  OrderStatus,
  ProductListing,
  ProductReview,
  PublicImageDisclosure,
  SellerDeclarationOption,
  StoreIntegrationSummary,
  StoreSettings,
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

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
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
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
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

  async placeOrder(payload: {
    items: Array<{ productId: string; quantity: number }>;
    shippingName: string;
    shippingAddress: string;
  }): Promise<Order> {
    const res = await request<{ order: Order }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.order;
  },

  async updateOrderStatus(orderId: string, status: OrderStatus): Promise<Order> {
    const res = await request<{ order: Order }>(`/api/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    return res.order;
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
  }): Promise<{
    exported: Array<{
      productId: string;
      shopifyProductId: number | string;
      title: string;
      adminUrl: string;
    }>;
    errors: Array<{ productId: string; title: string; error: string }>;
  }> {
    return request('/api/admin/export-shopify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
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
    files: Array<{ dataUrl: string; mimeType: string; fileName: string; isPrimary?: boolean }>
  ): Promise<{ added: StudioReferenceImage[]; references: StudioReferenceImage[] }> {
    return request(`/api/studio/sessions/${encodeURIComponent(sessionId)}/references`, {
      method: 'POST',
      body: JSON.stringify({ files }),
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

  async listAdminDisclosures(): Promise<AdminImageDisclosureRecord[]> {
    const res = await request<{ disclosures: AdminImageDisclosureRecord[] }>(
      '/api/admin/disclosures'
    );
    return res.disclosures;
  },

  async getAdminDisclosureHistory(
    productId: string,
    imageId: string
  ): Promise<{
    disclosure: AdminImageDisclosureRecord;
    history: DisclosureHistoryEntry[];
  }> {
    return request(
      `/api/admin/disclosures/${encodeURIComponent(productId)}/${encodeURIComponent(imageId)}/history`
    );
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

  // ---- CUSTOMER SUPPORT & MERCHANT ASSISTANT CHATBOT ----
  async customerChat(payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
    pageContext?: { area?: string; productTitle?: string; role?: string };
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

  // ---- CUSTOMER REVIEWS & ADMIN REVIEW AI COPILOT ----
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

  async updateAdminReview(
    reviewId: string,
    payload: { adminReply?: string | null; status?: 'published' | 'hidden' }
  ): Promise<ProductReview> {
    const res = await request<{ review: ProductReview }>(
      `/api/admin/reviews/${encodeURIComponent(reviewId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
    return res.review;
  },

  async deleteAdminReview(reviewId: string): Promise<void> {
    await request(`/api/admin/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'DELETE',
    });
  },

  async adminReviewChat(payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; text: string }>;
  }): Promise<{ reply: string; model: string }> {
    return request('/api/admin/review-chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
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

  // ---- CATALOG GENIUS 2.0 SAAS WORKFLOWS ----
  async bulkDeleteProducts(ids: string[]): Promise<{ deletedCount: number }> {
    return request('/api/admin/products/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  },

  async duplicateProduct(id: string): Promise<ProductListing> {
    const res = await request<{ product: ProductListing }>(
      `/api/admin/products/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST' }
    );
    return res.product;
  },

  async generateAiListing(payload: {
    productName: string;
    sellerNotes?: string;
    brand?: string;
    category?: string;
    material?: string;
    color?: string;
    size?: string;
    dimensions?: string;
    weightGrams?: string;
    price?: string;
    marketplace?: string;
    tone?: string;
    language?: string;
    section?: string;
  }): Promise<GeneratedAiListingResult> {
    const res = await request<{ listing: GeneratedAiListingResult }>(
      '/api/admin/generate-listing',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.listing;
  },

  async listForensicsReports(): Promise<ForensicsReport[]> {
    const res = await request<{ reports: ForensicsReport[] }>('/api/admin/forensics/reports');
    return res.reports;
  },

  async analyzeForensics(payload: {
    dataUrl?: string;
    imageUrl?: string;
    mimeType?: string;
    fileName?: string;
    productId?: string;
    imageId?: string;
  }): Promise<ForensicsReport> {
    const res = await request<{ report: ForensicsReport }>('/api/admin/forensics/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.report;
  },

  async listIntegrations(): Promise<{
    shopify: StoreIntegrationSummary | null;
    woocommerce: StoreIntegrationSummary | null;
  }> {
    return request('/api/admin/integrations');
  },

  async connectShopify(payload: {
    storeDomain: string;
    accessToken: string;
  }): Promise<StoreIntegrationSummary> {
    const res = await request<{ integration: StoreIntegrationSummary }>(
      '/api/admin/integrations/shopify/connect',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.integration;
  },

  async importShopifyProducts(): Promise<{ importedCount: number; products: ProductListing[] }> {
    return request('/api/admin/integrations/shopify/import', { method: 'POST' });
  },

  async exportShopifyConnected(payload: {
    productIds?: string[];
    publishStatus?: 'active' | 'draft';
    storeDomain?: string;
    accessToken?: string;
  }): Promise<{
    exported: Array<{ productId: string; shopifyProductId: number; title: string; adminUrl: string }>;
    errors: Array<{ productId: string; title: string; error: string }>;
  }> {
    return request('/api/admin/integrations/shopify/export', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async disconnectShopify(): Promise<void> {
    await request('/api/admin/integrations/shopify', { method: 'DELETE' });
  },

  async connectWooCommerce(payload: {
    storeUrl: string;
    consumerKey: string;
    consumerSecret: string;
  }): Promise<StoreIntegrationSummary> {
    const res = await request<{ integration: StoreIntegrationSummary }>(
      '/api/admin/integrations/woocommerce/connect',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    return res.integration;
  },

  async exportWooCommerceConnected(payload: {
    productIds?: string[];
    publishStatus?: 'publish' | 'draft';
  }): Promise<{
    exported: Array<{ productId: string; wooProductId: number; title: string; permalink: string }>;
    errors: Array<{ productId: string; title: string; error: string }>;
  }> {
    return request('/api/admin/integrations/woocommerce/export', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async disconnectWooCommerce(): Promise<void> {
    await request('/api/admin/integrations/woocommerce', { method: 'DELETE' });
  },

  async listBatches(): Promise<BatchJobRecord[]> {
    const res = await request<{ batches: BatchJobRecord[] }>('/api/admin/batches');
    return res.batches;
  },

  async createBatchJob(payload: {
    csvText: string;
    fileName?: string;
    marketplace?: string;
    language?: string;
  }): Promise<{ batch: BatchJobRecord; products: ProductListing[] }> {
    return request('/api/admin/batches', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async listActivity(): Promise<ActivityLogRecord[]> {
    const res = await request<{ activities: ActivityLogRecord[] }>('/api/admin/activity');
    return res.activities;
  },

  async getSettings(): Promise<{
    settings: StoreSettings;
    credentials: {
      geminiConfigured: boolean;
      dashscopeConfigured: boolean;
      stockSearchConfigured: boolean;
    };
  }> {
    return request('/api/admin/settings');
  },

  async saveSettings(settings: Partial<StoreSettings>): Promise<StoreSettings> {
    const res = await request<{ settings: StoreSettings }>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    return res.settings;
  },
};

export function formatCents(cents: number): string {
  return `₹${(cents / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
