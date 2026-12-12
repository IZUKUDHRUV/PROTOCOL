import { MARKETPLACE_PRESETS } from '../data/sampleProducts';
import {
  AuthenticityAssessment,
  AuthenticitySignal,
  AuthenticityStatus,
  ListingTone,
  MarketplaceStyleId,
  ProductAttribute,
  ProductImage,
  ProductListing,
} from '../types/catalog';

interface GenerateInput {
  productNameInput: string;
  sellerNotes: string;
  askingPrice: string;
  marketplace: MarketplaceStyleId;
  tone: ListingTone;
  images: ProductImage[];
  variationSeed?: number;
}

interface DomainProfile {
  categoryMap: Record<MarketplaceStyleId, string>;
  brand: string;
  baseTags: string[];
  defaultPriceRange: string;
  suggestedAttributes: Array<{ key: string; value: string }>;
  isHighRiskCategory: boolean;
}

const LUXURY_KEYWORDS = [
  'hermes',
  'hermès',
  'louis vuitton',
  'gucci',
  'chanel',
  'rolex',
  'prada',
  'dior',
  'balenciaga',
  'maison luxe',
  'cartier',
  'omega',
  'airpods',
  'jordan',
  'yeezy',
  'supreme',
  'dyson',
];

function inferDomainProfile(name: string, notes: string): DomainProfile {
  const text = `${name} ${notes}`.toLowerCase();

  const knownBrands = [
    'Sony',
    'Apple',
    'Patagonia',
    'Hermès',
    'Nike',
    'Adidas',
    'Canon',
    'Nintendo',
    'Dyson',
    'Le Creuset',
    'Seiko',
    'Coach',
    'Fjällräven',
    'Bose',
    'Samsung',
  ];
  const detectedBrand =
    knownBrands.find((b) => text.includes(b.toLowerCase())) ||
    (name.trim().split(/\s+/)[0]?.replace(/[^a-zA-Z0-9'-]/g, '') || 'Unbranded');

  const isLuxuryOrHighTarget = LUXURY_KEYWORDS.some((kw) => text.includes(kw));

  if (/(headphone|earbud|airpod|speaker|camera|lens|console|watch|electronics|sony|apple|bose)/.test(text)) {
    return {
      brand: detectedBrand,
      isHighRiskCategory: isLuxuryOrHighTarget,
      defaultPriceRange: '₹12,500 – ₹22,500',
      baseTags: ['tested electronics', 'wireless audio', 'original accessories', 'fast dispatch'],
      categoryMap: {
        shopify: 'Audio & Tech > Wireless Headphones & Personal Audio',
        ebay: 'Consumer Electronics > Portable Audio & Headphones > Headphones',
        amazon: 'Electronics > Headphones & Earbuds > Wireless Audio',
        etsy: 'Electronics & Accessories > Audio Gear',
        poshmark: 'Electronics > Audio & Tech Accessories',
      },
      suggestedAttributes: [
        { key: 'Brand', value: detectedBrand },
        { key: 'Connectivity', value: /usb-c|bluetooth|wireless/i.test(text) ? 'Wireless Bluetooth / USB-C' : 'Wired / Standard' },
        { key: 'Condition', value: /new|sealed/i.test(text) ? 'New / Sealed' : /open/i.test(text) ? 'Open Box' : 'Pre-Owned Tested' },
        { key: 'Included Items', value: /box|case|cable/i.test(text) ? 'Unit, Case & Cables' : 'Main Unit Only' },
      ],
    };
  }

  if (/(bag|handbag|crossbody|tote|purse|wallet|scarf|silk|leather|coach|herm)/.test(text)) {
    return {
      brand: detectedBrand,
      isHighRiskCategory: isLuxuryOrHighTarget,
      defaultPriceRange: '₹15,500 – ₹30,500',
      baseTags: ['structured bag', 'statement accessory', 'everyday carry', 'curated wardrobe'],
      categoryMap: {
        shopify: 'Accessories > Bags & Silk Goods',
        ebay: 'Clothing, Shoes & Accessories > Women > Women’s Bags & Handbags',
        amazon: 'Fashion > Women > Handbags & Accessories',
        etsy: 'Vintage > Accessories > Bags & Scarves',
        poshmark: 'Women > Bags > Crossbody & Shoulder Bags',
      },
      suggestedAttributes: [
        { key: 'Brand / Maker', value: detectedBrand },
        { key: 'Material', value: /silk/i.test(text) ? '100% Silk Twill' : /leather/i.test(text) ? 'Full-Grain Leather' : 'Structured Textile / Leather Trim' },
        { key: 'Hardware', value: /gold/i.test(text) ? 'Gold-Tone Metal' : 'Brushed Metal' },
        { key: 'Provenance', value: /receipt|box|dustbag/i.test(text) ? 'Original packaging noted' : 'No receipt / dustbag noted' },
      ],
    };
  }

  if (/(fleece|jacket|sweater|hoodie|coat|shirt|jeans|sneaker|shoe|jordan|nike|patagonia)/.test(text)) {
    return {
      brand: detectedBrand,
      isHighRiskCategory: isLuxuryOrHighTarget,
      defaultPriceRange: '₹5,500 – ₹11,500',
      baseTags: ['menswear', 'outdoor layer', 'clean pre-owned', 'everyday staple'],
      categoryMap: {
        shopify: 'Apparel > Outerwear & Knitwear',
        ebay: 'Clothing, Shoes & Accessories > Men > Coats, Jackets & Vests',
        amazon: 'Clothing, Shoes & Jewelry > Outerwear',
        etsy: 'Clothing > Unisex Outerwear & Vintage Layers',
        poshmark: 'Men > Jackets & Coats > Fleece & Pullovers',
      },
      suggestedAttributes: [
        { key: 'Brand', value: detectedBrand },
        { key: 'Material', value: /fleece|poly/i.test(text) ? '100% Recycled Polyester Fleece' : /cotton/i.test(text) ? '100% Combed Cotton' : 'Performance Blend' },
        { key: 'Size', value: /\b(xl|xxl|xs|s|m|l|large|medium|small)\b/i.exec(text)?.[0]?.toUpperCase() || 'See Tag / Measurements' },
        { key: 'Condition', value: /new|nwt/i.test(text) ? 'New With Tags' : 'Gently Pre-Owned' },
      ],
    };
  }

  return {
    brand: detectedBrand,
    isHighRiskCategory: isLuxuryOrHighTarget,
    defaultPriceRange: '₹3,800 – ₹7,999',
    baseTags: ['curated find', 'ready to ship', 'verified photos', 'small batch'],
    categoryMap: {
      shopify: 'Featured Catalog > Curated Everyday Goods',
      ebay: 'Everything Else > Curated Collectibles & Goods',
      amazon: 'Home & Lifestyle > Featured Products',
      etsy: 'Home & Living > Handpicked Vintage & Craft',
      poshmark: 'Home > Curated Lifestyle Goods',
    },
    suggestedAttributes: [
      { key: 'Brand / Maker', value: detectedBrand },
      { key: 'Condition', value: /new/i.test(text) ? 'New' : 'Pre-Owned (Clean)' },
      { key: 'Origin', value: 'Seller-supplied photographs' },
      { key: 'Fulfillment', value: 'Ships within 1–2 business days' },
    ],
  };
}

function buildTitle(
  name: string,
  marketplace: MarketplaceStyleId,
  tone: ListingTone,
  variationSeed: number
): string {
  const cleanName = name.trim() || 'Untitled Product';
  const preset = MARKETPLACE_PRESETS.find((m) => m.id === marketplace) ?? MARKETPLACE_PRESETS[0];

  const suffixesByStyle: Record<MarketplaceStyleId, string[]> = {
    shopify: ['— Curated Studio Edition', '• Ready to Ship', '— Limited Stock'],
    ebay: ['Tested & Ready Fast Ship', 'Clean Condition w/ Details', 'Authentic Listing'],
    amazon: ['with Complete Seller Specs & Protective Packaging', 'Verified Condition Edition'],
    etsy: ['— Handpicked Estate & Collector Piece', '— Artisanal & Collectible Find'],
    poshmark: ['• Clean Wardrobe Staple', '• Ships Same/Next Day'],
  };

  const variants = suffixesByStyle[marketplace];
  const suffix = variants[variationSeed % variants.length];

  let raw = cleanName;
  if (tone === 'concise') {
    raw = cleanName;
  } else if (tone === 'storytelling') {
    raw = `${cleanName} ${suffix}`;
  } else if (tone === 'technical') {
    raw = `${cleanName} | Inspected Spec Listing`;
  } else {
    raw = `${cleanName} ${suffix}`;
  }

  if (raw.length > preset.titleMaxLength) {
    return `${raw.slice(0, preset.titleMaxLength - 1).trim()}…`;
  }
  return raw;
}

function buildDescription(
  name: string,
  notes: string,
  marketplace: MarketplaceStyleId,
  tone: ListingTone,
  profile: DomainProfile,
  variationSeed: number
): string {
  const cleanName = name.trim() || 'this item';
  const cleanNotes =
    notes.trim() ||
    'Photographed in natural lighting directly from seller inventory. Inspect all angles for exact surface finish and included items.';

  const intros: Record<ListingTone, string[]> = {
    balanced: [
      `Introducing the ${cleanName}, prepared for clear, transparent online resale.`,
      `Offered here is the ${cleanName}, photographed directly from current inventory.`,
    ],
    storytelling: [
      `Crafted to stand out in daily use, this ${cleanName} brings together dependable build quality and timeless character.`,
      `A thoughtful find for collectors and everyday buyers alike — this ${cleanName} has been carefully documented for peace of mind.`,
    ],
    concise: [
      `${cleanName} — clean, accurately described, and ready for immediate dispatch.`,
      `${cleanName} offered as pictured with transparent condition notes below.`,
    ],
    technical: [
      `Specification & Condition Brief — ${cleanName} (${profile.brand}).`,
      `Technical Inspection Summary for ${cleanName}.`,
    ],
  };

  const intro = intros[tone][variationSeed % intros[tone].length];

  if (marketplace === 'amazon') {
    return [
      `• PRODUCT OVERVIEW: ${intro}`,
      `• SELLER & CONDITION NOTES: ${cleanNotes}`,
      `• ATTRIBUTES: Brand ${profile.brand} • Category ${profile.categoryMap.amazon.split('>').pop()?.trim() || 'General'}.`,
      `• SHIPPING & HANDLING: Carefully cushioned and dispatched in protective packaging.`,
    ].join('\n');
  }

  if (marketplace === 'etsy') {
    return `${intro}\n\nCondition & Provenance Notes:\n${cleanNotes}\n\nEach piece is photographed closely so you can review texture, markings, and finish before checkout. Packed carefully in recyclable protective wrap.`;
  }

  if (marketplace === 'poshmark') {
    return `${intro}\n\n• Condition & Details: ${cleanNotes}\n• Brand / Label: ${profile.brand}\n• Smoke-free storage • Quick next-business-day shipping! Open to reasonable offers.`;
  }

  return `${intro}\n\n• Condition & Details: ${cleanNotes}\n• Brand / Maker: ${profile.brand}\n• Photos show the exact item you will receive — please review every angle prior to purchase.\n• Ships securely within 1 business day with tracking.`;
}

function runAuthenticityScreening(
  name: string,
  notes: string,
  askingPrice: string,
  images: ProductImage[],
  profile: DomainProfile
): AuthenticityAssessment {
  const combined = `${name} ${notes}`.toLowerCase();
  const signals: AuthenticitySignal[] = [];

  // 1. Explicit suspicious / replica keywords or stock filenames
  const hasHighRiskWords = /(replica|fake|dupe|1:1|aaa|ua batch|counterfeit|inspired|mirror quality)/.test(combined);
  const hasStockFilename = images.some((img) => /(stock|cutout|catalog|web|download|render)/.test(img.name.toLowerCase()));
  const hasSoftOrBlurryMention = /(blurry|soft focus|dim|unclear|cropped|unreadable)/.test(combined);
  const hasNoProvenance = /(no receipt|no box|no dustbag|gift from|without box|unverified)/.test(combined);
  const hasPositiveProvenance = /(serial|sty\d+|rn#?\d+|receipt|authorized|invoice|barcode|upc|warranty)/.test(combined);

  const numericPrice = Number(askingPrice.replace(/[^0-9.]/g, ''));
  const luxuryFloor = askingPrice.includes('$') ? 190 : 16000;
  const suspiciouslyLowLuxuryPrice =
    profile.isHighRiskCategory && Number.isFinite(numericPrice) && numericPrice > 0 && numericPrice < luxuryFloor;

  if (hasHighRiskWords) {
    signals.push({
      id: `sig-${Date.now()}-1`,
      category: 'Seller Notes & Terminology',
      label: 'Listing notes contain replica / non-authentic terminology',
      severity: 'flag',
      detail: 'Terms such as "replica", "dupe", "1:1", or "mirror quality" violate marketplace authenticity policies.',
      recommendation: 'Remove from branded catalog or verify genuine origin before listing.',
    });
  }

  const hasAiGeneratedImage = images.some((img) => img.originType === 'ai-generated');
  const hasOriginalImage = images.some((img) => img.originType !== 'ai-generated');

  if (hasAiGeneratedImage) {
    signals.push({
      id: `sig-${Date.now()}-ai`,
      category: 'Image Authenticity & Disclosure',
      label: hasOriginalImage
        ? 'Listing includes AI-generated visual(s) alongside original photo(s)'
        : 'All product photos are classified as AI-generated',
      severity: 'watch',
      detail:
        'AI-generated product images are watermarked to warn buyers. Include unedited in-hand photos of tags, serial numbers, and condition before publishing.',
      recommendation: hasOriginalImage
        ? 'Ensure the primary storefront photo clearly reflects actual item condition.'
        : 'Upload at least one real camera photo of the physical item in hand.',
      photoIndex: images.findIndex((img) => img.originType === 'ai-generated'),
    });
  }

  if (hasStockFilename) {
    signals.push({
      id: `sig-${Date.now()}-2`,
      category: 'Image Provenance',
      label: 'Image filename suggests stock or catalog cutout',
      severity: 'flag',
      detail: 'Stock cutouts do not prove physical possession or allow inspection of serial stamps and wear.',
      recommendation: 'Upload original smartphone photos in natural light showing tags and hardware.',
      photoIndex: 0,
    });
  } else if (images.length >= 2) {
    signals.push({
      id: `sig-${Date.now()}-3`,
      category: 'Image Coverage',
      label: `${images.length} multi-angle photos supplied for visual review`,
      severity: 'pass',
      detail: 'Multiple angles improve buyer trust and allow cross-checking overall form with detail shots.',
      photoIndex: 0,
    });
  } else {
    signals.push({
      id: `sig-${Date.now()}-4`,
      category: 'Image Coverage',
      label: 'Only 1 photo available — close-up tag/serial view missing',
      severity: 'watch',
      detail: 'Single-angle listings lack macro visibility into care labels, stitching, barcodes, or serial engravings.',
      recommendation: 'Add at least 1–2 macro photos of labels, serial numbers, or hardware clasps.',
      photoIndex: 0,
    });
  }

  if (suspiciouslyLowLuxuryPrice) {
    signals.push({
      id: `sig-${Date.now()}-5`,
      category: 'Price-to-Market Anomaly',
      label: `Asking price (${askingPrice}) sits well below typical ${profile.brand} resale floor`,
      severity: 'flag',
      detail: 'Steeply discounted pricing on high-target brands triggers elevated counterfeit risk alerts on major marketplaces.',
      recommendation: 'Double-check comps and attach proof of purchase before publishing.',
    });
  }

  if (hasNoProvenance) {
    signals.push({
      id: `sig-${Date.now()}-6`,
      category: 'Provenance & Documentation',
      label: 'Missing box, receipt, or documented purchase history',
      severity: 'watch',
      detail: 'Notes indicate no receipt or original packaging. While common on vintage/estate items, buyers scrutinize high-value unboxed goods.',
      recommendation: 'Disclose missing packaging transparently and include clear macro tag photos.',
    });
  }

  if (hasSoftOrBlurryMention) {
    signals.push({
      id: `sig-${Date.now()}-7`,
      category: 'Label & Tag Clarity',
      label: 'Soft focus or dim lighting noted on label/detail shot',
      severity: 'watch',
      detail: 'Typography kerning and stitch density cannot be reliably inspected from soft-focus photos.',
      recommendation: 'Retake the label close-up in bright indirect daylight.',
      photoIndex: Math.max(0, images.length - 1),
    });
  }

  if (hasPositiveProvenance && !hasHighRiskWords) {
    signals.push({
      id: `sig-${Date.now()}-8`,
      category: 'Metadata & Identifiers',
      label: 'Verifiable serial, style code, or retailer provenance noted',
      severity: 'pass',
      detail: 'Seller notes reference concrete identifiers (serial, style code, UPC, or authorized retailer documentation).',
      photoIndex: images.length > 1 ? 1 : 0,
    });
  }

  if (profile.isHighRiskCategory && !hasPositiveProvenance && !hasHighRiskWords) {
    signals.push({
      id: `sig-${Date.now()}-9`,
      category: 'Category Sensitivity',
      label: `${profile.brand} is in a frequently counterfeited category`,
      severity: 'watch',
      detail: 'High-demand designer, sneaker, and flagship audio items receive stricter buyer and platform screening.',
      recommendation: 'Include clear serial/tag close-ups and confirm authentic provenance.',
    });
  }

  const flagCount = signals.filter((s) => s.severity === 'flag').length;
  const watchCount = signals.filter((s) => s.severity === 'watch').length;
  const passCount = signals.filter((s) => s.severity === 'pass').length;

  let status: AuthenticityStatus = 'No obvious concerns';
  let summary =
    'Provided photos, identifiers, and seller notes are consistent with an authentic item. Continue standard seller due diligence before publishing.';

  if (flagCount >= 2 || hasHighRiskWords) {
    status = 'High risk';
    summary =
      'Multiple elevated risk signals were found (such as stock cutouts, risky terminology, or extreme price anomalies). Hold listing until physical verification is complete.';
  } else if (flagCount === 1 || watchCount >= 1) {
    status = 'Needs review';
    summary =
      'Some details require closer inspection (such as missing macro tag photos, unverified packaging, or high-scrutiny category). Review the flagged signals below.';
  }

  return {
    status,
    summary,
    confidenceNote: `${passCount} positive • ${watchCount} watch • ${flagCount} high-risk signals`,
    signals,
    checkedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

export function generateListingFromInput(input: GenerateInput): Omit<ProductListing, 'id' | 'draftStatus' | 'isEdited' | 'updatedAt'> {
  const seed = input.variationSeed ?? 0;
  const profile = inferDomainProfile(input.productNameInput, input.sellerNotes);
  const preset = MARKETPLACE_PRESETS.find((m) => m.id === input.marketplace) ?? MARKETPLACE_PRESETS[0];

  const generatedTitle = buildTitle(input.productNameInput, input.marketplace, input.tone, seed);
  const generatedDescription = buildDescription(
    input.productNameInput,
    input.sellerNotes,
    input.marketplace,
    input.tone,
    profile,
    seed
  );
  const generatedCategory = profile.categoryMap[input.marketplace];

  const nameWords = input.productNameInput
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((w) => w.length > 2)
    .slice(0, 4);

  const generatedTags = Array.from(new Set([...nameWords, ...profile.baseTags])).slice(0, preset.maxTags);

  const attributes: ProductAttribute[] = profile.suggestedAttributes.map((attr, idx) => ({
    id: `gen-attr-${Date.now()}-${idx}`,
    key: attr.key,
    value: attr.value,
    source: 'ai',
  }));

  const authenticity = runAuthenticityScreening(
    input.productNameInput,
    input.sellerNotes,
    input.askingPrice,
    input.images,
    profile
  );

  return {
    productNameInput: input.productNameInput,
    sellerNotes: input.sellerNotes,
    askingPrice: input.askingPrice,
    marketplace: input.marketplace,
    tone: input.tone,
    images: input.images,
    generatedTitle,
    generatedDescription,
    generatedCategory,
    generatedTags,
    attributes,
    suggestedPriceRange: profile.defaultPriceRange,
    authenticity,
  };
}
