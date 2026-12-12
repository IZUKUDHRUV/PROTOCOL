import { ProductListing } from '../types/catalog';

export interface ComplianceRuleResult {
  id: string;
  rule: string;
  level: 'enforced' | 'warning';
  passed: boolean;
  detail: string;
}

export function evaluateMarketplaceCompliance(product: ProductListing): {
  score: number;
  enforcedErrors: number;
  warningsCount: number;
  rules: ComplianceRuleResult[];
} {
  const rules: ComplianceRuleResult[] = [];
  const title = String(product.generatedTitle || product.productNameInput || '').trim();
  const desc = String(product.generatedDescription || '').trim();
  const images = product.images || [];
  const priceNum = Number(String(product.askingPrice || '').replace(/[^0-9.]/g, ''));

  rules.push({
    id: 'title-present',
    rule: 'Non-empty title within marketplace character budget',
    level: 'enforced',
    passed: title.length >= 4 && title.length <= 150,
    detail:
      title.length === 0
        ? 'Missing title.'
        : `Title length is ${title.length} characters (recommended <= 80).`,
  });

  rules.push({
    id: 'price-valid',
    rule: 'Positive INR/numeric selling price',
    level: 'enforced',
    passed: Number.isFinite(priceNum) && priceNum > 0,
    detail:
      Number.isFinite(priceNum) && priceNum > 0
        ? `Asking price configured (${product.askingPrice}).`
        : 'Valid positive price is required before checkout or export.',
  });

  rules.push({
    id: 'images-minimum',
    rule: 'At least 1 product image attached',
    level: 'enforced',
    passed: images.length > 0,
    detail:
      images.length > 0
        ? `${images.length} product image(s) attached.`
        : 'No product photos attached.',
  });

  // Check dimensions if present
  const parsedDims = images
    .map((img) => {
      const m = /(\d+)\s*[×x]\s*(\d+)/i.exec(String(img.dimensions || ''));
      return m ? { w: Number(m[1]), h: Number(m[2]), name: img.name } : null;
    })
    .filter(Boolean) as Array<{ w: number; h: number; name: string }>;

  const hasLowRes = parsedDims.some((d) => d.w < 500 || d.h < 500);
  rules.push({
    id: 'image-dimensions',
    rule: 'Minimum 500×500px image resolution',
    level: 'warning',
    passed: !hasLowRes,
    detail: hasLowRes
      ? 'One or more photos are below 500px; upscale or replace in Image Processing.'
      : parsedDims.length > 0
      ? 'Supplied image dimensions meet marketplace zoom minimums.'
      : 'Dimensions not reported on external images; inspect visually.',
  });

  const hasDescription = desc.length >= 25;
  rules.push({
    id: 'description-detail',
    rule: 'Informative product description (>= 25 chars)',
    level: 'warning',
    passed: hasDescription,
    detail: hasDescription
      ? `Description length: ${desc.length} chars.`
      : 'Short descriptions reduce conversion and marketplace search visibility.',
  });

  const hasPromotionalTitleText = /(free shipping|best price|100% authentic|limited offer|guaranteed)/i.test(
    title
  );
  rules.push({
    id: 'content-restrictions',
    rule: 'No banned promotional claims in product title',
    level: 'warning',
    passed: !hasPromotionalTitleText,
    detail: hasPromotionalTitleText
      ? 'Title contains promotional phrases ("free shipping" / "guaranteed") disallowed by major marketplaces.'
      : 'Title complies with neutral marketplace naming rules.',
  });

  const hasNonPublicUrl = images.some((i) => !/^https?:\/\//i.test(i.url));
  rules.push({
    id: 'export-url-readiness',
    rule: 'Public HTTPS image URLs for CSV export',
    level: 'warning',
    passed: !hasNonPublicUrl,
    detail: hasNonPublicUrl
      ? 'Contains inline data URIs; Shopify API uploads binary attachments directly while Shopify CSV requires public HTTPS URLs.'
      : 'All images use public HTTP(S) URLs.',
  });

  const enforcedErrors = rules.filter((r) => r.level === 'enforced' && !r.passed).length;
  const warningsCount = rules.filter((r) => r.level === 'warning' && !r.passed).length;
  const passedCount = rules.filter((r) => r.passed).length;
  const score = Math.round((passedCount / rules.length) * 100);

  return { score, enforcedErrors, warningsCount, rules };
}
