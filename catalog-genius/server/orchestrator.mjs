import { rankReferences } from './services/references.mjs';
import { readReferenceUrls } from './services/steelReferences.mjs';
import { scrapeProductFromUrl } from './urlImporter.mjs';

function classifyReferenceSource(urlStr = '') {
  const host = (() => {
    try {
      return new URL(urlStr).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  if (!host) return { tier: 'unknown', rank: 3, label: 'External Source' };
  if (/nike\.com|apple\.com|adidas\.com|sony\.com|samsung\.com|louisvuitton\.com/i.test(host)) {
    return { tier: 'official_brand', rank: 1, label: 'Official Brand Website' };
  }
  if (/amazon\.|flipkart\.|myntra\.|nordstrom\.|sephora\.|bestbuy\./i.test(host)) {
    return { tier: 'authorized_retailer', rank: 2, label: 'Retailer Product Feed' };
  }
  return { tier: 'permitted_search', rank: 3, label: 'Permitted Search Result' };
}

export async function discoverProductReferences({
  productName,
  brand = '',
  model = '',
  category = '',
  specs = '',
  sourceUrl = '',
  fetchFn = globalThis.fetch,
  research = null,
}) {
  const query = [brand, productName, model, category].filter(Boolean).join(' ').trim();
  const retrievedAt = new Date().toISOString();

  if (research?.isConfigured()) {
    const info = { name: productName, brand, model, category, description: specs };
    const referenceUrls = readReferenceUrls(sourceUrl);
    if (sourceUrl && !referenceUrls.length) {
      return { query, provider: 'steel', awaitingCredentials: false, error: 'Enter a full address that starts with https://.', message: 'Enter a full address that starts with https://.', references: [] };
    }
    try {
      const found = await research.discover({ info, referenceUrls, searchWeb: Boolean(productName) });
      const { references } = await rankReferences(found.references, info);
      const failed = found.research.sources.find((s) => s.stage === 'seller_link' && s.outcome !== 'found');
      return {
        query,
        provider: 'steel',
        awaitingCredentials: false,
        research: found.research,
        ...(!references.length && failed && { error: failed.detail }),
        references: references.map((ref, i) => ({
          id: ref.id,
          imageUrl: ref.imageUrl,
          sourceUrl: ref.sourceUrl,
          sourceName: ref.sourceDomain,
          sourceTier: ref.sourceType,
          rank: i + 1,
          productAssociation: ref.extractedName || ref.title,
          variantAssociation: ref.extractedColour || ref.extractedModel || 'Not stated',
          retrievedAt: ref.retrievedAt,
          licenseNote: 'Found on a public page. Its licence is checked when the product runs.',
          verified: false,
        })),
      };
    } catch (err) {
      if (!Number.isInteger(err?.statusCode)) throw err;
      return { query, provider: 'steel', awaitingCredentials: false, error: err.message, message: err.message, references: [] };
    }
  }

  // 1. If a direct public product URL is provided, extract via SSRF-safe JSON-LD/OpenGraph
  if (sourceUrl && String(sourceUrl).trim()) {
    try {
      const scraped = await scrapeProductFromUrl(String(sourceUrl).trim(), { fetchFn });
      const srcMeta = classifyReferenceSource(scraped.sourceUrl);
      const refs = (scraped.product.imageUrls || []).map((imgUrl, idx) => ({
        id: `ref-${idx + 1}`,
        imageUrl: imgUrl,
        sourceUrl: scraped.sourceUrl,
        sourceName: scraped.product.vendor || srcMeta.label,
        sourceTier: srcMeta.tier,
        rank: srcMeta.rank,
        productAssociation: scraped.product.name || query,
        variantAssociation: model || specs || 'Default',
        retrievedAt,
        licenseNote: 'Retrieved from user-supplied URL; verify usage rights before publishing.',
        verified: false,
      }));
      return {
        query,
        provider: 'direct-url-metadata',
        awaitingCredentials: false,
        extractedSpecs: scraped.product,
        references: refs,
      };
    } catch (err) {
      return {
        query,
        provider: 'direct-url-metadata',
        awaitingCredentials: false,
        error: err instanceof Error ? err.message : 'Unable to extract reference from URL.',
        references: [],
      };
    }
  }

  // 2. Google Custom Search, for a server that has it and not Steel
  const cseKey = String(process.env.GOOGLE_CSE_API_KEY || '').trim();
  const cseCx = String(process.env.GOOGLE_CSE_CX || '').trim();
  if (cseKey && cseCx && query && typeof fetchFn === 'function') {
    const endpoint = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(
      cseKey
    )}&cx=${encodeURIComponent(cseCx)}&q=${encodeURIComponent(query)}&searchType=image&num=5`;
    const res = await fetchFn(endpoint);
    if (res.ok) {
      const json = await res.json();
      const items = Array.isArray(json?.items) ? json.items : [];
      const refs = items
        .map((item, idx) => {
          const contextUrl = item?.image?.contextLink || item?.link || '';
          const srcMeta = classifyReferenceSource(contextUrl);
          return {
            id: `cse-${idx + 1}`,
            imageUrl: item?.link || '',
            sourceUrl: contextUrl,
            sourceName: item?.displayLink || srcMeta.label,
            sourceTier: srcMeta.tier,
            rank: srcMeta.rank,
            productAssociation: item?.title || query,
            variantAssociation: model || 'Unspecified',
            retrievedAt,
            licenseNote: 'Discovered via Google Custom Search API; verify commercial licensing.',
            verified: false,
          };
        })
        .filter((r) => Boolean(r.imageUrl))
        .sort((a, b) => a.rank - b.rank);

      return {
        query,
        provider: 'google-custom-search',
        awaitingCredentials: false,
        references: refs,
      };
    }
  }

  // Honest fallback: never scrape Google Images HTML or fabricate search results
  return {
    query,
    provider: 'unconfigured',
    awaitingCredentials: true,
    requiredEnvVars: ['STEEL_API_KEY'],
    message:
      'Photo search needs STEEL_API_KEY on the server. Give a direct product address, or upload reference photos.',
    references: [],
  };
}

export function planOrchestrationSteps(instruction = '') {
  const lower = String(instruction || '').toLowerCase();
  const steps = [
    { id: 'parse', toolGroup: 'Catalog Management', action: 'Parse spreadsheet rows & column mappings' },
  ];
  if (lower.includes('reference') || lower.includes('discover') || lower.includes('find')) {
    steps.push({
      id: 'discover',
      toolGroup: 'Product Research',
      action: 'Discover & rank permitted product references',
    });
  }
  if (
    lower.includes('image') ||
    lower.includes('photo') ||
    lower.includes('view') ||
    lower.includes('background')
  ) {
    steps.push({
      id: 'generate_images',
      toolGroup: 'Image Generation',
      action: 'Reference-guided studio image generation & enhancement',
    });
    steps.push({
      id: 'verify_quality',
      toolGroup: 'Image Verification',
      action: 'Run image quality, resolution & authenticity checks',
    });
  }
  steps.push({
    id: 'catalog_copy',
    toolGroup: 'Catalog Management',
    action: 'Generate grounded descriptions, SEO titles & tags',
  });
  steps.push({
    id: 'storage',
    toolGroup: 'Storage',
    action: 'Persist canonical product records & hosted image URLs',
  });
  if (lower.includes('shopify') || lower.includes('woo') || lower.includes('export')) {
    steps.push({
      id: 'ecommerce_export',
      toolGroup: 'E-commerce Integration',
      action: 'Prepare Shopify-ready CSV & integration payload',
    });
  }
  return steps;
}
