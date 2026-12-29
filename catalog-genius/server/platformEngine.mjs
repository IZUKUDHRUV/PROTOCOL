import crypto from 'node:crypto';
import { formatPaise, parsePrice } from '../shared/price.mjs';
import { generateGroundedProductListing } from './listingGenerator.mjs';
import { readRightsConfirmation } from './services/imageRights.mjs';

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
    status: 'connected',
    description: 'Sync products, variants, Shopify CSVs, and webhook order events.',
    tools: ['list_catalog_products', 'export_shopify_csv'],
    lastSyncAt: null,
  },
  {
    id: 'woocommerce',
    name: 'WooCommerce REST Bridge',
    category: 'E-Commerce Platform',
    enabled: false,
    status: 'configured',
    description: 'Map Catalog Genius listings and disclosure tags to WooCommerce CSV/REST.',
    tools: ['list_catalog_products', 'import_product_from_url'],
    lastSyncAt: null,
  },
  {
    id: 'gemini_studio',
    name: 'Gemini AI Product Studio',
    category: 'AI Generation',
    enabled: true,
    status: 'connected',
    description: 'Reference-conditioned product photography and grounded SEO descriptions.',
    tools: ['check_image_authenticity'],
    lastSyncAt: null,
  },
  {
    id: 'web_importer',
    name: 'URL Product Scraper',
    category: 'Catalog Ingestion',
    enabled: true,
    status: 'connected',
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

export async function runBulkCreateJob({
  items = [],
  styleTemplate = 'white-background',
  platform,
  existingProducts = [],
  createProductFn,
  user,
}) {
  const normalizedItems = (Array.isArray(items) ? items : []).slice(0, 100);
  const estimatedCredits = normalizedItems.length * 2;
  if (platform.billing.remainingCredits < estimatedCredits) {
    const err = new Error(
      `Insufficient credits: requires ${estimatedCredits} credits, but only ${platform.billing.remainingCredits} remaining.`
    );
    err.statusCode = 402;
    throw err;
  }

  // Uploaded photos need a confirmation, unless they are saved catalog photos that already have one.
  const known = new Set(
    existingProducts.flatMap((p) => p.images || []).filter((img) => img.rights && img.rights.basis !== 'UNCONFIRMED').map((img) => img.url)
  );
  for (const item of normalizedItems) {
    if (/^data:/i.test(String(item?.imageUrl || '').trim()) && !known.has(String(item.imageUrl).trim())) {
      readRightsConfirmation(item.rightsConfirmation, user);
    }
  }

  const jobItems = [];
  let succeededCount = 0;
  let failedCount = 0;
  let creditsConsumed = 0;

  for (let i = 0; i < normalizedItems.length; i++) {
    const raw = normalizedItems[i] || {};
    const name = String(raw.name || raw.productNameInput || '').trim();
    if (!name) {
      failedCount++;
      jobItems.push({
        index: i,
        name: `Row ${i + 1}`,
        status: 'failed',
        error: 'Product name is required.',
      });
      continue;
    }

    const rawPrice = String(raw.price ?? raw.askingPrice ?? '').trim();
    const parsedPrice = rawPrice ? parsePrice(rawPrice) : { ok: true, paise: 0 };
    if (!parsedPrice.ok) {
      failedCount++;
      jobItems.push({ index: i, name, status: 'failed', error: parsedPrice.error });
      continue;
    }

    try {
      const gen = await generateGroundedProductListing({
        productNameInput: name,
        sellerNotes: String(raw.description || raw.sellerNotes || ''),
        category: String(raw.category || 'General'),
        vendor: String(raw.vendor || 'Catalog Genius'),
        askingPrice: rawPrice,
        sku: String(raw.sku || `BULK-${Date.now()}-${i + 1}`),
        targetLanguage: 'en',
      });

      const imageUrl = String(raw.imageUrl || '').trim();
      const prodPayload = {
        id: `bulk-${Date.now()}-${i + 1}`,
        productNameInput: name,
        sellerNotes: String(raw.description || ''),
        askingPrice: formatPaise(parsedPrice.paise),
        priceCents: parsedPrice.paise,
        vendor: String(raw.vendor || 'Catalog Genius'),
        sku: String(raw.sku || `BULK-${Date.now()}-${i + 1}`),
        marketplace: 'shopify',
        tone: 'luxury',
        styleTemplate,
        isPublished: false,
        draftStatus: 'draft',
        approvalStatus: 'generated',
        images: imageUrl
          ? [
              {
                id: `bulk-img-${Date.now()}-${i}`,
                name: `${name} Image`,
                url: imageUrl,
                angleLabel: styleTemplate,
                isPrimary: true,
                source: 'upload',
                disclosureStatus: 'ORIGIN_UNVERIFIED',
                sellerDeclaration: 'unsure',
                sourceUrl: raw.sourceUrl,
                rightsConfirmation: raw.rightsConfirmation,
              },
            ]
          : [],
        ...gen,
      };

      const saved = await createProductFn(prodPayload);
      succeededCount++;
      creditsConsumed += 2;
      jobItems.push({
        index: i,
        productId: saved?.id || prodPayload.id,
        name: gen.generatedTitle || name,
        status: 'completed',
        styleTemplate,
        seoTitle: gen.seoTitle,
        tags: gen.generatedTags,
        photoNote: saved?.photosLeftOut?.[0]?.reason,
      });
    } catch (err) {
      failedCount++;
      jobItems.push({
        index: i,
        name,
        status: 'failed',
        error: err instanceof Error ? err.message : 'Bulk generation failed.',
      });
    }
  }

  platform.billing.remainingCredits = Math.max(0, platform.billing.remainingCredits - creditsConsumed);
  platform.billing.usedCredits += creditsConsumed;
  platform.billing.creditHistory.unshift({
    id: `cred-${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    delta: -creditsConsumed,
    reason: `Bulk Create Studio (${succeededCount} succeeded, template: ${styleTemplate})`,
  });

  const job = {
    id: `job-${crypto.randomBytes(4).toString('hex')}`,
    createdAt: new Date().toISOString(),
    styleTemplate,
    totalCount: normalizedItems.length,
    succeededCount,
    failedCount,
    creditsConsumed,
    items: jobItems,
  };
  platform.bulkJobs.unshift(job);
  if (platform.bulkJobs.length > 30) platform.bulkJobs.length = 30;

  return job;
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

