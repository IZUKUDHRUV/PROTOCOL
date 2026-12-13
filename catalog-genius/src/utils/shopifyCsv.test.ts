import { describe, expect, it } from 'vitest';
import { ProductListing } from '../types/catalog';
import { heuristicClassifyImageOrigin } from './imageWatermark';
import { buildShopifyCsv, buildWooCommerceCsv, validateShopifyCsv } from './shopifyCsv';
import { buildZipArchive } from './zipBuilder';
import { evaluateMarketplaceCompliance } from './complianceChecker';

function makeProduct(overrides: Partial<ProductListing> = {}): ProductListing {
  return {
    id: 'prod-1',
    productNameInput: 'Desk Lamp',
    sellerNotes: 'Warm brass finish',
    askingPrice: '$89.00',
    priceCents: 8900,
    stockQty: 4,
    marketplace: 'shopify',
    tone: 'balanced',
    images: [
      {
        id: 'img-1',
        name: 'lamp-front.jpg',
        url: 'https://cdn.example.com/lamp-front.jpg',
        angleLabel: 'Front',
        isPrimary: true,
        originType: 'original',
      },
      {
        id: 'img-2',
        name: 'ai-render.png',
        url: 'data:image/png;base64,AAA',
        angleLabel: 'AI Studio',
        isPrimary: false,
        originType: 'ai-generated',
        isWatermarked: true,
      },
      {
        id: 'img-3',
        name: 'lamp-detail.jpg',
        url: 'https://cdn.example.com/lamp-detail.jpg',
        angleLabel: 'Detail',
        isPrimary: false,
        originType: 'original',
      },
    ],
    generatedTitle: 'Brass "Architect" Desk Lamp, Matte Finish',
    generatedDescription: 'Compact brass lamp.\n\nGreat for desks.',
    generatedCategory: 'Home & Garden > Lighting',
    generatedTags: ['lamp', 'brass', 'desk'],
    attributes: [
      { id: 'a1', key: 'Brand', value: 'Studio Brass', source: 'ai' },
      { id: 'a2', key: 'SKU', value: 'LAMP-01', source: 'user' },
    ],
    suggestedPriceRange: '$80 - $95',
    authenticity: {
      status: 'No obvious concerns',
      summary: 'Clean',
      confidenceNote: 'OK',
      signals: [],
      checkedAt: '2026-12-04T00:00:00Z',
    },
    draftStatus: 'published',
    isPublished: true,
    isEdited: false,
    updatedAt: '2026-12-04T00:00:00Z',
    ...overrides,
  };
}

describe('buildShopifyCsv', () => {
  it('builds Shopify CSV headers, escapes quotes/commas, expands multi-image rows, and skips inline data URIs', () => {
    const activeProduct = makeProduct();
    const draftProduct = makeProduct({
      id: 'prod-2',
      generatedTitle: 'Minimalist Ceramic Tray',
      isPublished: false,
      draftStatus: 'draft',
      images: [],
    });

    const { csv, skippedInlineImageCount } = buildShopifyCsv([activeProduct, draftProduct]);
    const lines = csv.split('\n');

    expect(skippedInlineImageCount).toBe(1);
    expect(lines[0]).toContain('Handle,Title,Body (HTML),Vendor');
    expect(lines[0]).toContain('Image Src,Image Position,Image Alt Text,Gift Card,SEO Title,SEO Description,Status');
    // 1 header + 2 rows for activeProduct (2 public images) + 1 row for draftProduct
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('"Brass ""Architect"" Desk Lamp, Matte Finish"');
    expect(lines[1]).toContain('LAMP-01');
    expect(lines[1]).toContain('89.00');
    expect(lines[1]).toContain(',active');
    expect(lines[2]).toContain('https://cdn.example.com/lamp-detail.jpg,2,');
    expect(lines[3]).toContain(',FALSE,');
    expect(lines[3]).toContain(',draft');
  });
});

describe('heuristicClassifyImageOrigin', () => {
  it('classifies AI generator filenames and 1024x1024 dimensions as ai-generated and camera filenames as original', () => {
    const byName = heuristicClassifyImageOrigin('midjourney-lamp.png', 800, 600);
    expect(byName.originType).toBe('ai-generated');

    const byDimensions = heuristicClassifyImageOrigin('IMG_4021.png', 1024, 1024);
    expect(byDimensions.originType).toBe('ai-generated');

    const original = heuristicClassifyImageOrigin('desk-photo.jpg', 1600, 1200);
    expect(original.originType).toBe('original');
  });
});

describe('Shopify CSV multi-variant, validation, WooCommerce & ZIP utilities', () => {
  it('supports multi-variant + multi-image rows, validates CSV schema, and exports WooCommerce CSV + PKZIP', async () => {
    const multiVariantProduct = makeProduct({
      id: 'prod-mv',
      generatedTitle: 'Handwoven Cotton Kurta — Festive Line',
      sku: 'KURTA-BASE',
      variants: [
        {
          id: 'v1',
          option1Name: 'Size',
          option1Value: 'M',
          option2Name: 'Color',
          option2Value: 'Indigo',
          sku: 'KURTA-M-IND',
          price: '1499.00',
          inventoryQty: 8,
        },
        {
          id: 'v2',
          option1Name: 'Size',
          option1Value: 'L',
          option2Name: 'Color',
          option2Value: 'Indigo',
          sku: 'KURTA-L-IND',
          price: '1599.00',
          inventoryQty: 5,
        },
      ],
    });

    const summary = validateShopifyCsv([multiVariantProduct]);
    expect(summary.valid).toBe(true);
    expect(summary.productsCount).toBe(1);
    expect(summary.variantsCount).toBe(2);
    expect(summary.imagesCount).toBe(2);
    expect(summary.warnings.some((w) => w.includes('private/inline'))).toBe(true);

    const { csv } = buildShopifyCsv([multiVariantProduct]);
    const rows = csv.split(/\r?\n/);
    // Header + 2 variants (each also maps 1st/2nd public image cleanly)
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows[1]).toContain('KURTA-M-IND');
    expect(rows[1]).toContain('1499.00');
    expect(rows[2]).toContain('KURTA-L-IND');
    expect(rows[2]).toContain('1599.00');

    const missingTitleValidation = validateShopifyCsv([
      makeProduct({ id: 'bad-1', generatedTitle: '', productNameInput: '' }),
    ]);
    expect(missingTitleValidation.valid).toBe(false);
    expect(missingTitleValidation.errors.length).toBeGreaterThan(0);

    const woo = buildWooCommerceCsv([multiVariantProduct]);
    expect(woo.csv).toContain('ID,Type,SKU,Name,Published');
    expect(woo.csv).toContain('Handwoven Cotton Kurta');

    const zipBlob = buildZipArchive([
      { name: 'shopify.csv', content: csv },
      { name: 'woocommerce.csv', content: woo.csv },
    ]);
    const bytes = new Uint8Array(await zipBlob.arrayBuffer());
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'

    const compliance = evaluateMarketplaceCompliance(multiVariantProduct);
    expect(compliance.score).toBeGreaterThanOrEqual(70);
    expect(compliance.rules.some((c) => c.id === 'images-minimum')).toBe(true);
  });
});
