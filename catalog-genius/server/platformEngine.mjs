import crypto from 'node:crypto';

export const DEFAULT_PLANS = [
  {
    id: 'free',
    name: 'Free Plan',
    monthlyPriceInr: 0,
    yearlyPriceInr: 0,
    monthlyCredits: 25,
    features: [
      '25 AI credits / month',
      'Basic product descriptions',
      'Standard image generation',
      'Up to 10 product uploads',
    ],
    bulkCreateEnabled: false,
    mcpEnabled: false,
    brandAssetsEnabled: false,
    priorityProcessing: false,
  },
  {
    id: 'starter',
    name: 'Starter Plan',
    monthlyPriceInr: 999,
    yearlyPriceInr: 9590,
    monthlyCredits: 250,
    features: [
      '250 AI credits / month',
      'Bulk product uploads',
      'SEO titles & descriptions',
      'Multiple image variations',
    ],
    bulkCreateEnabled: true,
    mcpEnabled: false,
    brandAssetsEnabled: false,
    priorityProcessing: false,
  },
  {
    id: 'professional',
    name: 'Professional Plan',
    monthlyPriceInr: 2499,
    yearlyPriceInr: 23990,
    monthlyCredits: 1000,
    features: [
      '1,000 AI credits / month',
      'Advanced AI image generation',
      'Bulk Create Studio',
      'MCP integrations',
      'Priority processing',
    ],
    bulkCreateEnabled: true,
    mcpEnabled: true,
    brandAssetsEnabled: true,
    priorityProcessing: true,
  },
  {
    id: 'enterprise',
    name: 'Enterprise Plan',
    monthlyPriceInr: 7999,
    yearlyPriceInr: 76790,
    monthlyCredits: 5000,
    features: [
      'Custom generation limits (5,000+ credits)',
      'Advanced MCP & store integrations',
      'Team collaboration & RBAC',
      'API access & custom workflows',
      'Dedicated support',
    ],
    bulkCreateEnabled: true,
    mcpEnabled: true,
    brandAssetsEnabled: true,
    priorityProcessing: true,
  },
];

export const DEFAULT_MCP_INTEGRATIONS = [
  {
    id: 'shopify',
    name: 'Shopify Storefront & Admin',
    category: 'E-Commerce Platform',
    enabled: true,
    description: 'Sync products, variants, Shopify CSVs, and webhook order events.',
    tools: ['list_catalog_products', 'export_shopify_csv'],
    lastSyncAt: null,
  },
  {
    id: 'woocommerce',
    name: 'WooCommerce REST Bridge',
    category: 'E-Commerce Platform',
    enabled: true,
    description: 'Send products with sizes and colours to WooCommerce, or download an import file.',
    tools: ['list_catalog_products', 'import_product_from_url'],
    lastSyncAt: null,
  },
  {
    id: 'gemini_studio',
    name: 'Gemini AI Product Studio',
    category: 'AI Generation',
    enabled: true,
    description: 'Reference-conditioned product photography and grounded SEO descriptions.',
    tools: ['check_image_authenticity'],
    lastSyncAt: null,
  },
  {
    id: 'steel',
    name: 'Steel.dev Product Research',
    category: 'AI Generation',
    enabled: true,
    description: 'Opens brand and shop pages in a cloud browser to find reference photos and product facts.',
    tools: ['search_product_references', 'scrape_product_page'],
    lastSyncAt: null,
  },
  {
    id: 'web_importer',
    name: 'URL Product Scraper',
    category: 'Catalog Ingestion',
    enabled: true,
    description: 'SSRF-safe JSON-LD & OpenGraph product extraction from public URLs.',
    tools: ['import_product_from_url'],
    lastSyncAt: null,
  },
];

export function ensurePlatformState(state) {
  if (!state.platform || typeof state.platform !== 'object') {
    state.platform = {};
  }
  if (!Array.isArray(state.platform.plans) || state.platform.plans.length === 0) {
    state.platform.plans = structuredClone(DEFAULT_PLANS);
  }
  // Plans saved before the Brand Assets page was removed still advertise it.
  for (const plan of state.platform.plans) {
    if (Array.isArray(plan.features)) {
      plan.features = plan.features.map((f) => (f === 'MCP integrations & Brand Asset Library' ? 'MCP integrations' : f));
    }
  }
  if (!state.platform.billing || typeof state.platform.billing !== 'object') {
    state.platform.billing = {
      activePlanId: 'professional',
      billingCycle: 'monthly',
      remainingCredits: 1000,
      usedCredits: 0,
      creditHistory: [],
    };
  }
  if (!Array.isArray(state.platform.mcpIntegrations) || state.platform.mcpIntegrations.length === 0) {
    state.platform.mcpIntegrations = structuredClone(DEFAULT_MCP_INTEGRATIONS);
  }
  // A list saved by an earlier version does not know newer integrations.
  for (const item of DEFAULT_MCP_INTEGRATIONS) {
    if (!state.platform.mcpIntegrations.some((x) => x.id === item.id)) state.platform.mcpIntegrations.push(structuredClone(item));
  }
  // WooCommerce was saved as "off" by default when the switch did nothing. Only an admin's own choice counts.
  for (const item of state.platform.mcpIntegrations) if (!item.enabled && !item.lastSyncAt) item.enabled = true;
  if (!Array.isArray(state.platform.integrationLogs)) {
    state.platform.integrationLogs = [];
  }
  if (!Array.isArray(state.platform.brandAssets)) {
    state.platform.brandAssets = [];
  }
  if (!Array.isArray(state.platform.bulkJobs)) {
    state.platform.bulkJobs = [];
  }
  if (!Array.isArray(state.platform.activityHistory)) {
    state.platform.activityHistory = [];
  }
  return state.platform;
}

export function appendIntegrationLog(platform, entry) {
  platform.integrationLogs.unshift({
    id: `log-${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (platform.integrationLogs.length > 100) {
    platform.integrationLogs.length = 100;
  }
}

export function appendActivityHistory(platform, entry) {
  platform.activityHistory.unshift({
    id: `act-${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (platform.activityHistory.length > 100) {
    platform.activityHistory.length = 100;
  }
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function computeTokenSimilarity(a, b) {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let hits = 0;
  for (const t of ta) {
    if (tb.has(t)) hits++;
  }
  return hits / Math.max(ta.size, tb.size);
}

function computeDataUrlFingerprint(dataUrl) {
  const raw = String(dataUrl || '').trim();
  if (!raw) return null;
  return crypto.createHash('sha256').update(raw.slice(0, 8192)).digest('hex').slice(0, 16);
}

export function matchCatalogProducts(products = [], query = {}) {
  const qSku = String(query.sku || '').trim().toLowerCase();
  const qId = String(query.productId || '').trim().toLowerCase();
  const qBarcode = String(query.barcode || '').trim().toLowerCase();
  const qName = String(query.name || '').trim();
  const qImageFp = computeDataUrlFingerprint(query.imageDataUrl);
  const qImageUrl = String(query.imageUrl || '').trim();

  const matches = [];

  for (const p of Array.isArray(products) ? products : []) {
    const pId = String(p.id || '').toLowerCase();
    const pSku = String(p.sku || '').trim().toLowerCase();
    const pBarcode = String(p.barcode || '').trim().toLowerCase();
    const pTitle = String(p.generatedTitle || p.productNameInput || '').trim();

    let confidence = 0;
    const reasons = [];

    if (qId && pId === qId) {
      confidence = Math.max(confidence, 0.99);
      reasons.push('Exact Product ID match');
    }
    if (qSku && pSku && pSku === qSku) {
      confidence = Math.max(confidence, 0.98);
      reasons.push('Exact SKU match');
    } else if (qSku && pSku && (pSku.includes(qSku) || qSku.includes(pSku))) {
      confidence = Math.max(confidence, 0.78);
      reasons.push('Partial SKU match');
    }
    if (qBarcode && pBarcode && pBarcode === qBarcode) {
      confidence = Math.max(confidence, 0.98);
      reasons.push('Exact Barcode match');
    }
    if (qName && pTitle) {
      const lowerName = qName.toLowerCase();
      const lowerTitle = pTitle.toLowerCase();
      if (lowerTitle === lowerName) {
        confidence = Math.max(confidence, 0.95);
        reasons.push('Exact product name match');
      } else {
        const sim = computeTokenSimilarity(qName, `${pTitle} ${p.vendor || ''} ${p.generatedCategory || ''}`);
        if (sim >= 0.2) {
          confidence = Math.max(confidence, Math.min(0.92, Number((0.4 + sim * 0.52).toFixed(2))));
          reasons.push(`Name & catalog similarity (${Math.round(sim * 100)}%)`);
        }
      }
    }

    if ((qImageFp || qImageUrl) && Array.isArray(p.images)) {
      for (const img of p.images) {
        const imgUrl = String(img?.url || '').trim();
        if (qImageUrl && imgUrl === qImageUrl) {
          confidence = Math.max(confidence, 0.96);
          reasons.push('Exact image URL match');
        } else if (qImageFp && imgUrl.startsWith('data:')) {
          const fp = computeDataUrlFingerprint(imgUrl);
          if (fp && fp === qImageFp) {
            confidence = Math.max(confidence, 0.97);
            reasons.push('Exact uploaded image fingerprint match');
          }
        }
      }
    }

    if (confidence >= 0.35) {
      const primaryImg = Array.isArray(p.images)
        ? p.images.find((i) => i.isPrimary) || p.images[0]
        : null;
      matches.push({
        productId: p.id,
        title: pTitle || 'Untitled Product',
        sku: p.sku || '',
        vendor: p.vendor || '',
        askingPrice: p.askingPrice || '',
        thumbnail: primaryImg?.url || '',
        confidence: Math.round(confidence * 100),
        matchReason: reasons.join(' + '),
      });
    }
  }

  matches.sort((a, b) => b.confidence - a.confidence);
  const top = matches[0];
  const requiresManualSelection =
    matches.length > 1 || (matches.length === 1 && top.confidence < 95);

  return {
    matches: matches.slice(0, 8),
    requiresManualSelection,
    message:
      matches.length === 0
        ? 'No matching catalog product found. Create a new product or refine SKU/name.'
        : requiresManualSelection
        ? 'Multiple or partial matches found. Confirm the exact product before modifying.'
        : 'High-confidence product match found. Confirm to proceed.',
  };
}

export function evaluateImageQuality({ dataUrl = '', width = 0, height = 0, hasReference = false }) {
  const issues = [];
  const raw = String(dataUrl || '');
  const isValidHeader =
    raw.startsWith('data:image/png;base64,') ||
    raw.startsWith('data:image/jpeg;base64,') ||
    raw.startsWith('data:image/webp;base64,') ||
    /^https?:\/\//i.test(raw);

  if (!isValidHeader) {
    issues.push('Unsupported or missing image format.');
  }
  if (width > 0 && height > 0 && (width < 500 || height < 500)) {
    issues.push(`Low resolution (${width}x${height}px); recommend at least 800x800px for marketplace zoom.`);
  }
  if (width > 0 && height > 0) {
    const ratio = width / height;
    if (ratio < 0.5 || ratio > 2.0) {
      issues.push(`Extreme aspect ratio (${ratio.toFixed(2)}); may crop awkwardly on storefront cards.`);
    }
  }

  return {
    passed: issues.length === 0,
    issues,
    referenceGuided: Boolean(hasReference),
    note: 'Image quality checks validate technical readiness only; they do not verify image origin or physical product authenticity.',
  };
}

export function assessPhysicalProductAuthenticity({
  serialNumber = '',
  barcode = '',
  hasInvoice = false,
  hasBrandRegistry = false,
}) {
  const evidence = [];
  if (serialNumber) evidence.push('Serial number recorded');
  if (barcode) evidence.push('Barcode/GTIN recorded (note: identifiers alone can be copied)');
  if (hasInvoice) evidence.push('Seller invoice attached');

  if (!hasBrandRegistry) {
    return {
      status: 'UNVERIFIED_NO_BRAND_REGISTRY',
      independentlyVerified: false,
      evidence,
      explanation:
        'Physical product authenticity cannot be independently verified because no authorized brand or manufacturer database is connected. Barcode/QR/serial data alone is not proof of authenticity.',
    };
  }

  return {
    status: 'PENDING_BRAND_CHECK',
    independentlyVerified: false,
    evidence,
    explanation: 'Evidence collected and queued for authorized brand registry verification.',
  };
}

