import { SAMPLE_PHOTOS } from './samplePhotos.mjs';

function svgToDataUri(svg) {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg.trim())}`;
}

const ARTWORK = {
  headphonesBox: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#faf9f6"/>
      <rect x="130" y="65" width="340" height="320" rx="12" fill="#ffffff" stroke="#d6d3cd" stroke-width="2"/>
      <rect x="160" y="95" width="280" height="175" rx="6" fill="#f5f4f0"/>
      <text x="180" y="130" fill="#1c1917" font-family="sans-serif" font-size="22" font-weight="800" letter-spacing="2">SONY</text>
      <text x="180" y="156" fill="#44403c" font-family="sans-serif" font-size="14" font-weight="600">WH-1000XM5 • Midnight Blue</text>
      <text x="180" y="182" fill="#78716c" font-family="sans-serif" font-size="12">Wireless Noise Canceling Stereo Headset</text>
      <rect x="180" y="205" width="110" height="24" rx="4" fill="#1c1917"/>
      <text x="190" y="221" fill="#ffffff" font-family="sans-serif" font-size="11" font-weight="600">30h Battery • LDAC</text>
      <rect x="160" y="290" width="280" height="68" rx="6" fill="#ffffff" stroke="#e5e2dc" stroke-width="1.5"/>
      <g fill="#1c1917">
        <rect x="180" y="305" width="3" height="32"/><rect x="186" y="305" width="1" height="32"/><rect x="190" y="305" width="4" height="32"/>
        <rect x="198" y="305" width="2" height="32"/><rect x="203" y="305" width="5" height="32"/><rect x="212" y="305" width="2" height="32"/>
        <rect x="217" y="305" width="3" height="32"/><rect x="224" y="305" width="1" height="32"/><rect x="229" y="305" width="4" height="32"/>
        <rect x="237" y="305" width="2" height="32"/><rect x="242" y="305" width="3" height="32"/><rect x="249" y="305" width="2" height="32"/>
      </g>
      <text x="275" y="320" fill="#1c1917" font-family="monospace" font-size="12" font-weight="600">S/N: S01-6049218-B</text>
      <text x="275" y="340" fill="#78716c" font-family="monospace" font-size="11">UPC 027242923232</text>
    </svg>
  `),
  scarfTag: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#f5efe6"/>
      <path d="M80 90 Q300 110 520 80 L520 390 L80 390 Z" fill="#fef3c7" stroke="#d97706" stroke-width="8"/>
      <rect x="205" y="160" width="190" height="120" rx="4" fill="#3b2f2f"/>
      <text x="300" y="205" text-anchor="middle" fill="#e7d7c1" font-family="sans-serif" font-size="14" font-weight="700" letter-spacing="1.5">MADE IN FRANCE</text>
      <text x="300" y="232" text-anchor="middle" fill="#d6d3cd" font-family="sans-serif" font-size="12">100% SOIE / SILK</text>
      <text x="300" y="256" text-anchor="middle" fill="#a8a29e" font-family="sans-serif" font-size="10">DRY CLEAN ONLY</text>
      <circle cx="300" cy="220" r="95" fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-dasharray="8 6"/>
      <rect x="195" y="310" width="210" height="32" rx="6" fill="#fef3c7" stroke="#f59e0b" stroke-width="1.5"/>
      <text x="300" y="330" text-anchor="middle" fill="#92400e" font-family="sans-serif" font-size="12" font-weight="700">Macro: Slight soft focus on weave</text>
    </svg>
  `),
  bagStamp: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#27272a"/>
      <rect x="130" y="100" width="340" height="250" rx="12" fill="#18181b" stroke="#52525b" stroke-width="2"/>
      <path d="M130 145 L470 145" stroke="#a16207" stroke-width="3" stroke-dasharray="10 8"/>
      <text x="300" y="210" text-anchor="middle" fill="#eab308" font-family="sans-serif" font-size="22" font-weight="400" letter-spacing="5">MAISON LUXE</text>
      <text x="300" y="246" text-anchor="middle" fill="#a1a1aa" font-family="monospace" font-size="15" letter-spacing="3">MADE IN ITALY</text>
      <text x="300" y="295" text-anchor="middle" fill="#71717a" font-family="monospace" font-size="14">SN: 8821-009-X</text>
      <rect x="155" y="315" width="290" height="30" rx="6" fill="#7f1d1d" opacity="0.92"/>
      <text x="300" y="334" text-anchor="middle" fill="#fecaca" font-family="sans-serif" font-size="12" font-weight="700">Irregular kerning &amp; uneven stitch spacing</text>
    </svg>
  `),
  fleeceTag: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#e7e5df"/>
      <rect x="190" y="95" width="220" height="260" rx="8" fill="#ffffff" stroke="#d6d3cd" stroke-width="2"/>
      <rect x="215" y="120" width="170" height="46" rx="4" fill="#1c1917"/>
      <text x="300" y="148" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="18" font-weight="800">patagonia</text>
      <text x="300" y="200" text-anchor="middle" fill="#1c1917" font-family="monospace" font-size="14" font-weight="700">STY25522FA23</text>
      <text x="300" y="226" text-anchor="middle" fill="#57534e" font-family="sans-serif" font-size="13">MEN'S L • STONEWASH</text>
      <text x="300" y="256" text-anchor="middle" fill="#78716c" font-family="sans-serif" font-size="12">100% RECYCLED POLYESTER</text>
      <text x="300" y="286" text-anchor="middle" fill="#78716c" font-family="monospace" font-size="11">RN#51884 • MADE IN SRI LANKA</text>
      <rect x="225" y="310" width="150" height="24" rx="6" fill="#eff6f2" stroke="#c2ddd0"/>
      <text x="300" y="326" text-anchor="middle" fill="#1b4332" font-family="sans-serif" font-size="11" font-weight="700">Crisp Woven Care Tag</text>
    </svg>
  `),
  earbudsBox: svgToDataUri(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
      <rect width="600" height="450" fill="#f5f4f0"/>
      <rect x="175" y="65" width="250" height="320" rx="14" fill="#ffffff" stroke="#d6d3cd" stroke-width="2"/>
      <circle cx="265" cy="195" r="32" fill="#faf9f6" stroke="#d6d3cd" stroke-width="2"/>
      <rect x="255" y="220" width="18" height="65" rx="9" fill="#faf9f6" stroke="#d6d3cd" stroke-width="2"/>
      <circle cx="335" cy="195" r="32" fill="#faf9f6" stroke="#d6d3cd" stroke-width="2"/>
      <rect x="327" y="220" width="18" height="65" rx="9" fill="#faf9f6" stroke="#d6d3cd" stroke-width="2"/>
      <text x="300" y="330" text-anchor="middle" fill="#1c1917" font-family="sans-serif" font-size="16" font-weight="700">AirPods Pro (2nd gen)</text>
      <line x1="175" y1="230" x2="425" y2="230" stroke="#a8a29e" stroke-width="1.5" stroke-dasharray="3 3"/>
      <rect x="170" y="346" width="260" height="28" rx="6" fill="#fef7ec" stroke="#f3d3a3"/>
      <text x="300" y="364" text-anchor="middle" fill="#92400e" font-family="sans-serif" font-size="11" font-weight="700">Shrink-wrap seam detected on pull-tab box</text>
    </svg>
  `),
};

/** A stock photo of a similar item, named and labelled as one so it never passes for the seller's own. */
function stockPhoto(id, key) {
  const photo = SAMPLE_PHOTOS[key];
  return {
    id,
    name: `pexels-${photo.pexelsId}.jpg`,
    url: photo.url,
    angleLabel: 'Stock photo of a similar item',
    isPrimary: true,
    dimensions: `${photo.width} × ${photo.height}`,
    fileSizeLabel: `${Math.round(photo.bytes / 1024)} KB`,
  };
}

function stockPhotoSignal(id) {
  return {
    id,
    category: 'Image Provenance',
    label: 'Main photo is a stock photo of a similar item',
    severity: 'watch',
    detail: 'It shows the type of product, not the exact item for sale.',
    recommendation: 'Replace it with your own photo of the item.',
    photoIndex: 0,
  };
}

export const INITIAL_SAMPLE_PRODUCTS = [
  {
    id: 'sample-sony-xm5',
    productNameInput: 'Sony WH-1000XM5 Wireless Headphones Midnight Blue',
    sellerNotes:
      'Open-box condition, tested once at desk. Includes original retail box, carrying case, USB-C cable, and 3.5mm audio cord. Purchased from authorized retailer; serial S01-6049218-B matches box sticker.',
    askingPrice: '₹21,999.00',
    priceCents: 2199900,
    stockQty: 4,
    marketplace: 'ebay',
    tone: 'balanced',
    images: [
      stockPhoto('img-sony-photo', 'headphones'),
      {
        id: 'img-sony-2',
        name: 'sony-xm5-retail-box-serial.jpg',
        url: ARTWORK.headphonesBox,
        angleLabel: 'Retail Box & Serial Barcode',
        isPrimary: false,
        dimensions: '1600 × 1200',
        fileSizeLabel: '1.1 MB',
      },
    ],
    generatedTitle: 'Sony WH-1000XM5 Wireless Noise Canceling Headphones Midnight Blue Open Box',
    generatedDescription: `Sony WH-1000XM5 Over-Ear Wireless Noise Canceling Headphones in Midnight Blue, offered in clean open-box condition.\n\n• Tested and verified for full Bluetooth multipoint pairing, touch controls, and Active Noise Cancellation.\n• Includes original retail packaging (serial S01-6049218-B), hard travel case, USB-C charging cable, and 3.5mm audio cable.\n• Soft-fit synthetic leather earpads show no creasing, flaking, or cosmetic wear.\n• Ships packed in an outer protective carton within 1 business day.`,
    generatedCategory: 'Consumer Electronics > Portable Audio & Headphones > Over-Ear Headphones',
    generatedTags: [
      'sony wh-1000xm5',
      'noise canceling headphones',
      'midnight blue',
      'wireless bluetooth',
      'open box',
      'ldac audio',
    ],
    attributes: [
      { id: 'attr-1', key: 'Brand', value: 'Sony', source: 'ai' },
      { id: 'attr-2', key: 'Model', value: 'WH-1000XM5 / YY2954', source: 'ai' },
      { id: 'attr-3', key: 'Colorway', value: 'Midnight Blue', source: 'ai' },
      { id: 'attr-4', key: 'Condition', value: 'Open Box (Like New)', source: 'user' },
      { id: 'attr-5', key: 'Connectivity', value: 'Bluetooth 5.2, 3.5mm Wired, USB-C', source: 'ai' },
      { id: 'attr-6', key: 'Serial / Identifier', value: 'S01-6049218-B (Box & Label)', source: 'ai' },
    ],
    suggestedPriceRange: '₹20,500 – ₹23,999',
    authenticity: {
      status: 'Needs review',
      summary:
        'The retail box typography and serial label format match typical Sony WH-1000XM5 packaging. The headphones themselves have not been photographed.',
      confidenceNote: '2 positive packaging checks • 1 watch signal',
      checkedAt: '2026-12-04 11:15',
      signals: [
        {
          id: 'sig-sony-1',
          category: 'Typography & Branding',
          label: 'Retail carton & earcup wordmark spacing consistent',
          severity: 'pass',
          detail: 'SONY letter weight, kerning, and Midnight Blue model descriptor match standard retail packaging.',
          photoIndex: 1,
        },
        {
          id: 'sig-sony-2',
          category: 'Packaging & Serial',
          label: 'Barcode UPC and S01-series serial format present',
          severity: 'pass',
          detail: 'UPC 027242923232 and S01-6049218-B sticker layout are legible with crisp thermal print edges.',
          photoIndex: 1,
        },
        stockPhotoSignal('sig-sony-photo'),
      ],
    },
    draftStatus: 'published',
    isPublished: true,
    isEdited: false,
    updatedAt: 'Today, 11:15 AM',
  },
  {
    id: 'sample-hermes-scarf',
    productNameInput: 'Vintage Silk Scarf Brides de Gala 90cm',
    sellerNotes:
      'Estate find, 100% silk twill 90cm square with hand-rolled edges. No original orange box or receipt. Care label photo is slightly dim.',
    askingPrice: '₹26,499.00',
    priceCents: 2649900,
    stockQty: 1,
    marketplace: 'etsy',
    tone: 'storytelling',
    images: [
      stockPhoto('img-scarf-photo', 'scarf'),
      {
        id: 'img-scarf-2',
        name: 'care-tag-macro.jpg',
        url: ARTWORK.scarfTag,
        angleLabel: 'Care Label Macro',
        isPrimary: false,
        dimensions: '1200 × 900',
        fileSizeLabel: '920 KB',
      },
    ],
    generatedTitle: 'Vintage Hermès "Brides de Gala" 90cm Silk Twill Carré Scarf — Cream & Gold Equestrian Motif',
    generatedDescription: `A classic collectible 90cm (35") silk twill carré in the iconic equestrian "Brides de Gala" motif by Hugo Grygkar, originally sourced from an estate collection.\n\n• Hand-rolled and hand-stitched hem (roulotté) curving toward the printed face.\n• Rich cream, amber gold, and espresso bridle border with crisp screen-printed color registration.\n• Care tag indicates 100% Soie / Silk, Made in France, Dry Clean Only.\n• Please note: Original presentation box and purchase receipt are not included.`,
    generatedCategory: 'Vintage > Accessories > Scarves & Wraps > Silk Squares',
    generatedTags: [
      'silk carre 90',
      'brides de gala',
      'vintage french silk',
      'equestrian scarf',
      'hand rolled hem',
      'estate luxury',
    ],
    attributes: [
      { id: 'attr-s1', key: 'Attributed Designer', value: 'Hermès (Unverified Estate Piece)', source: 'ai' },
      { id: 'attr-s2', key: 'Pattern Name', value: 'Brides de Gala', source: 'ai' },
      { id: 'attr-s3', key: 'Material', value: '100% Silk Twill', source: 'ai' },
      { id: 'attr-s4', key: 'Dimensions', value: '90 × 90 cm (approx. 35" × 35")', source: 'ai' },
      { id: 'attr-s5', key: 'Edge Finish', value: 'Hand-rolled hem (Roulotté)', source: 'ai' },
      { id: 'attr-s6', key: 'Included Packaging', value: 'Scarf only (no box/receipt)', source: 'user' },
    ],
    suggestedPriceRange: '₹24,000 – ₹33,500',
    authenticity: {
      status: 'Needs review',
      summary:
        'The scarf itself has not been photographed, and the soft care tag close-up and missing artist signature prevent confident verification.',
      confidenceNote: '1 positive signal • 3 items need human verification',
      checkedAt: '2026-12-04 10:42',
      signals: [
        {
          id: 'sig-sc-1',
          category: 'Label & Tag Formatting',
          label: 'Care label text appears slightly soft / under-exposed',
          severity: 'watch',
          detail: 'Stitch tacking and font kerning on "MADE IN FRANCE / 100% SOIE" cannot be cleanly resolved at current focus.',
          recommendation: 'Upload a sharp daylight macro photo of the care tag stitching and the © Hermès artist signature.',
          photoIndex: 1,
        },
        {
          id: 'sig-sc-2',
          category: 'Provenance & Documentation',
          label: 'No original box, receipt, or third-party COA noted',
          severity: 'watch',
          detail: 'High-value vintage silk scarves carry elevated marketplace dispute risk without documented provenance.',
          recommendation: 'State "estate find without box" clearly in the listing or attach a professional authentication certificate.',
        },
        stockPhotoSignal('sig-sc-photo'),
        {
          id: 'sig-sc-4',
          category: 'Seller Notes & Pricing',
          label: 'Asking price (₹26,499) aligns with unboxed vintage comps',
          severity: 'pass',
          detail: 'Price falls within typical secondary-market range for pre-owned unboxed Brides de Gala scarves.',
        },
      ],
    },
    draftStatus: 'published',
    isPublished: true,
    isEdited: false,
    updatedAt: 'Today, 10:42 AM',
  },
  {
    id: 'sample-luxury-bag',
    productNameInput: 'Maison Luxe Black Quilted Crossbody Bag Gold Clasp',
    sellerNotes:
      'Brand new gift from overseas relative, no dustbag or receipt. Selling quick for ₹13,999.',
    askingPrice: '₹13,999.00',
    priceCents: 1399900,
    stockQty: 1,
    marketplace: 'poshmark',
    tone: 'concise',
    images: [
      stockPhoto('img-bag-photo', 'bag'),
      {
        id: 'img-bag-2',
        name: 'interior-stamp-close.jpg',
        url: ARTWORK.bagStamp,
        angleLabel: 'Interior Heat Stamp',
        isPrimary: false,
        dimensions: '1200 × 900',
        fileSizeLabel: '780 KB',
      },
    ],
    generatedTitle: 'Black Leather Crossbody Bag w/ Gold Turn-Lock Clasp (Authentication Required)',
    generatedDescription: `Structured black crossbody handbag featuring gold-tone chain strap and front flap turn-lock hardware.\n\n• Note: Multiple authenticity red flags were detected during automated screening. Hold publication until physical inspection or brand verification is completed.\n• Includes interior heat-stamped pocket and gold-tone hardware accents.\n• Offered without dustbag, authenticity card, or purchase receipt.`,
    generatedCategory: 'Women > Bags > Crossbody Bags',
    generatedTags: [
      'black crossbody',
      'gold hardware',
      'flap handbag',
      'evening bag',
      'needs authentication',
    ],
    attributes: [
      { id: 'attr-b1', key: 'Style', value: 'Flap Crossbody Bag', source: 'ai' },
      { id: 'attr-b2', key: 'Exterior Color', value: 'Black / Gold-Tone Hardware', source: 'ai' },
      { id: 'attr-b3', key: 'Condition', value: 'New without tags / packaging', source: 'user' },
      { id: 'attr-b4', key: 'Serial / Stamp', value: '8821-009-X (Irregular format)', source: 'ai' },
      { id: 'attr-b5', key: 'Verification Hold', value: 'Recommended before publishing', source: 'ai' },
    ],
    suggestedPriceRange: 'Hold for verification',
    authenticity: {
      status: 'High risk',
      summary:
        'Multiple strong risk indicators detected: irregular interior heat-stamp kerning and deep discount pricing without provenance.',
      confidenceNote: '2 high-severity flags • 2 watch signals',
      checkedAt: '2026-12-04 09:50',
      signals: [
        {
          id: 'sig-bag-1',
          category: 'Typography & Logo',
          label: 'Irregular foil stamp kerning & non-standard serial format',
          severity: 'flag',
          detail: 'Interior foil stamp shows uneven letter spacing and a hyphenated alphanumeric pattern inconsistent with authentic batch codes.',
          recommendation: 'Do not list as branded luxury without verified third-party physical authentication.',
          photoIndex: 1,
        },
        stockPhotoSignal('sig-bag-photo'),
        {
          id: 'sig-bag-3',
          category: 'Seller Notes & Pricing',
          label: 'Price (₹13,999) is >80% below typical luxury resale floor',
          severity: 'flag',
          detail: '"Gift with no receipt" paired with steep under-market pricing is a common counterfeit/dispute pattern.',
        },
        {
          id: 'sig-bag-4',
          category: 'Construction & Materials',
          label: 'Uneven topstitch spacing near interior leather trim',
          severity: 'watch',
          detail: 'Thread tension and stitch length vary across the upper interior seam.',
          photoIndex: 1,
        },
      ],
    },
    draftStatus: 'draft',
    isPublished: false,
    isEdited: false,
    updatedAt: 'Today, 9:50 AM',
  },
  {
    id: 'sample-patagonia-fleece',
    productNameInput: 'Patagonia Better Sweater Quarter Zip Stonewash Men L',
    sellerNotes:
      'Gently worn twice, smoke-free home. Style tag STY25522FA23 legible inside.',
    askingPrice: '₹6,499.00',
    priceCents: 649900,
    stockQty: 3,
    marketplace: 'shopify',
    tone: 'balanced',
    images: [
      stockPhoto('img-pat-photo', 'pullover'),
      {
        id: 'img-pat-2',
        name: 'patagonia-sty25522-tag.jpg',
        url: ARTWORK.fleeceTag,
        angleLabel: 'Inner Style & Care Tag',
        isPrimary: false,
        dimensions: '1500 × 1125',
        fileSizeLabel: '1.0 MB',
      },
    ],
    generatedTitle: "Patagonia Better Sweater 1/4-Zip Fleece — Stonewash (Men's L)",
    generatedDescription: `Cozy, versatile, and built for crisp mornings — the Patagonia Better Sweater 1/4-Zip Pullover combines a classic sweater-knit exterior with a soft brushed fleece interior.\n\n• 100% recycled polyester knitted fleece in versatile Stonewash heather gray.\n• Quarter-zip stand-up collar with zippered left-chest pocket for keys or trail pass.\n• Verified Fall 2023 production tag (STY25522FA23, RN#51884) in excellent pre-owned condition with zero pilling.`,
    generatedCategory: 'Apparel & Accessories > Outerwear > Fleece Pullovers',
    generatedTags: [
      'patagonia better sweater',
      'quarter zip fleece',
      'mens large',
      'stonewash gray',
      'recycled polyester',
      'outdoor layer',
    ],
    attributes: [
      { id: 'attr-p1', key: 'Brand', value: 'Patagonia', source: 'ai' },
      { id: 'attr-p2', key: 'Style Code', value: 'STY25522FA23', source: 'ai' },
      { id: 'attr-p3', key: 'Size', value: "Men's Large", source: 'user' },
      { id: 'attr-p4', key: 'Color', value: 'Stonewash (STH)', source: 'ai' },
      { id: 'attr-p5', key: 'Material', value: '100% Recycled Polyester Fleece', source: 'ai' },
      { id: 'attr-p6', key: 'RN Number', value: 'RN#51884', source: 'ai' },
    ],
    suggestedPriceRange: '₹5,900 – ₹7,800',
    authenticity: {
      status: 'Needs review',
      summary:
        'The Patagonia Fall 2023 style tag (STY25522FA23) matches authentic garments. The garment itself has not been photographed.',
      confidenceNote: '2 positive checks • 1 watch signal',
      checkedAt: 'Yesterday, 4:20 PM',
      signals: [
        {
          id: 'sig-p-1',
          category: 'Label & Tag Formatting',
          label: 'Valid STY25522FA23 style code & RN#51884 match',
          severity: 'pass',
          detail: 'Style number 25522 correctly corresponds to Men’s Better Sweater 1/4-Zip; FA23 matches Fall 2023 season tag format.',
          photoIndex: 1,
        },
        stockPhotoSignal('sig-p-photo'),
        {
          id: 'sig-p-3',
          category: 'Seller Notes & Pricing',
          label: 'Fair resale price (₹6,499) consistent with lightly worn comps',
          severity: 'pass',
          detail: 'Pricing and condition description are internally consistent.',
        },
      ],
    },
    draftStatus: 'published',
    isPublished: true,
    isEdited: false,
    updatedAt: 'Yesterday, 4:20 PM',
  },
  {
    id: 'sample-airpods-box',
    productNameInput: 'Apple AirPods Pro 2nd Generation USB-C Sealed',
    sellerNotes: 'Factory sealed box bought second-hand locally. Shrink-wrap still intact.',
    askingPrice: '₹14,999.00',
    priceCents: 1499900,
    stockQty: 2,
    marketplace: 'amazon',
    tone: 'technical',
    images: [
      stockPhoto('img-ap-photo', 'earbuds'),
      {
        id: 'img-ap-1',
        name: 'airpods-pro-2-sealed-box.jpg',
        url: ARTWORK.earbudsBox,
        angleLabel: 'Front Box & Plastic Wrap',
        isPrimary: false,
        dimensions: '1400 × 1050',
        fileSizeLabel: '1.1 MB',
      },
    ],
    generatedTitle: 'Apple AirPods Pro (2nd Generation) with MagSafe Charging Case (USB-C) — Sealed Box',
    generatedDescription: `• Active Noise Cancellation up to 2x more effective than previous generation with Adaptive Transparency.\n• Powered by the Apple H2 headphone chip for low-distortion acoustic performance.\n• MagSafe Charging Case (USB-C) with Precision Finding, built-in speaker, and lanyard loop.\n• Condition Note: Box appears wrapped in plastic film; confirm pull-tab seal authenticity and serial label match before guaranteeing factory-sealed status.`,
    generatedCategory: 'Electronics > Headphones & Earbuds > True Wireless Earbuds',
    generatedTags: [
      'airpods pro 2',
      'usb-c magsafe',
      'anc earbuds',
      'h2 chip',
      'wireless audio',
    ],
    attributes: [
      { id: 'attr-a1', key: 'Brand', value: 'Apple', source: 'ai' },
      { id: 'attr-a2', key: 'Model', value: 'AirPods Pro (2nd Generation, USB-C)', source: 'ai' },
      { id: 'attr-a3', key: 'Connectivity', value: 'Bluetooth 5.3 / USB-C', source: 'ai' },
      { id: 'attr-a4', key: 'Condition', value: 'Sealed (Needs Serial & Seal Check)', source: 'user' },
    ],
    suggestedPriceRange: '₹14,500 – ₹16,999',
    authenticity: {
      status: 'Needs review',
      summary:
        'Recent Apple AirPods Pro 2 (USB-C) retail boxes use paper pull-tabs rather than outer shrink-wrap. A visible plastic wrap seam requires verification.',
      confidenceNote: '3 watch signals • back-of-box serial photo missing',
      checkedAt: 'Yesterday, 2:05 PM',
      signals: [
        {
          id: 'sig-ap-1',
          category: 'Packaging & Serial',
          label: 'Plastic shrink-wrap seam observed on newer USB-C box era',
          severity: 'watch',
          detail: 'Apple transitioned AirPods Pro 2 retail packaging to tear-strip paper pull-tabs; aftermarket cellophane re-wrapping is a known risk signal.',
          recommendation: 'Upload a clear photo of the rear pull-tabs and serial/IMEI label sticker.',
          photoIndex: 1,
        },
        {
          id: 'sig-ap-2',
          category: 'Provenance & Documentation',
          label: 'Back-of-box serial & regulatory text photo missing',
          severity: 'watch',
          detail: 'Second-hand sealed electronics require rear label inspection (font alignment, spacing, and serial check) prior to listing.',
          recommendation: 'Add rear box photo showing model number (A2968/A3047) and serial number.',
        },
        stockPhotoSignal('sig-ap-photo'),
      ],
    },
    draftStatus: 'published',
    isPublished: true,
    isEdited: false,
    updatedAt: 'Yesterday, 2:05 PM',
  },
];

const USD_TO_INR_RATE = 85;
const SAMPLE_BY_ID = new Map(INITIAL_SAMPLE_PRODUCTS.map((p) => [p.id, p]));

export function migrateProductToInr(product) {
  if (!product || typeof product !== 'object') {
    return { changed: false, product };
  }
  const priceStr = String(product.askingPrice || '').trim();
  if (!priceStr.startsWith('$')) {
    return { changed: false, product };
  }

  const sampleMatch = SAMPLE_BY_ID.get(product.id);
  if (sampleMatch) {
    return {
      changed: true,
      product: {
        ...product,
        askingPrice: sampleMatch.askingPrice,
        priceCents: sampleMatch.priceCents,
        suggestedPriceRange: sampleMatch.suggestedPriceRange,
        sellerNotes: String(product.sellerNotes || '').includes('$')
          ? sampleMatch.sellerNotes
          : product.sellerNotes,
        authenticity:
          product.authenticity && Array.isArray(product.authenticity.signals)
            ? {
                ...product.authenticity,
                signals: product.authenticity.signals.map((sig, i) =>
                  sampleMatch.authenticity?.signals?.[i]?.label?.includes('₹') &&
                  String(sig.label || '').includes('$')
                    ? { ...sig, label: sampleMatch.authenticity.signals[i].label }
                    : sig
                ),
              }
            : product.authenticity,
      },
    };
  }

  const numericUsd = Number(priceStr.replace(/[^0-9.]/g, ''));
  const inrWhole = Number.isFinite(numericUsd) && numericUsd > 0 ? Math.round(numericUsd * USD_TO_INR_RATE) : 0;
  const formattedInr = `₹${inrWhole.toLocaleString('en-IN')}.00`;
  const rangeStr = String(product.suggestedPriceRange || '');
  const nextRange = rangeStr.includes('$')
    ? rangeStr.replace(/\$([0-9,.]+)/g, (_, n) => {
        const val = Math.round(Number(String(n).replace(/,/g, '')) * USD_TO_INR_RATE);
        return Number.isFinite(val) ? `₹${val.toLocaleString('en-IN')}` : `₹0`;
      })
    : rangeStr;

  return {
    changed: true,
    product: {
      ...product,
      askingPrice: formattedInr,
      priceCents: inrWhole * 100,
      suggestedPriceRange: nextRange,
    },
  };
}

/** Gives a stored sample product the stock photo and matching checks, unless the seller changed its main image. */
export function migrateSampleImages(product) {
  const sample = SAMPLE_BY_ID.get(product?.id);
  const [main, ...rest] = product?.images || [];
  if (!sample || !main?.url?.startsWith('data:image/svg+xml')) return { changed: false, product };

  const [photo, ...details] = sample.images;
  const keepsMain = details.some((img) => img.id === main.id);
  const images = [photo, ...(keepsMain ? [main] : []), ...rest].map((img) => ({
    ...img,
    isPrimary: img === photo,
  }));
  const checksUntouched = product.authenticity?.checkedAt === sample.authenticity.checkedAt;
  return {
    changed: true,
    product: { ...product, images, authenticity: checksUntouched ? sample.authenticity : product.authenticity },
  };
}
