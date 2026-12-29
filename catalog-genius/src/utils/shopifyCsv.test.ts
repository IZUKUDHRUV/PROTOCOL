import { describe, expect, it } from 'vitest';
import { ProductListing } from '../types/catalog';
import { heuristicClassifyImageOrigin } from './imageWatermark';
import { buildShopifyCsv } from './shopifyCsv';
import { buildWooCommerceCsv } from './woocommerceCsv';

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
    expect(lines[0]).toContain('Image Src,Image Position,Image Alt Text,Status');
    // 1 header + 2 rows for activeProduct (2 public images) + 1 row for draftProduct
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('"Brass ""Architect"" Desk Lamp, Matte Finish"');
    expect(lines[1]).toContain('LAMP-01');
    expect(lines[1]).toContain('89.00');
    expect(lines[1]).toContain(',active');
    expect(lines[2]).toContain('https://cdn.example.com/lamp-detail.jpg,2,');
    expect(lines[3]).toContain(',false,');
    expect(lines[3]).toContain(',draft');
  });

  it('resolves studio relative URLs and published inline images when origin is provided', () => {
    const studioProduct = makeProduct({
      id: 'prod-studio',
      isPublished: true,
      images: [
        {
          id: 'studio-gallery-gen-1',
          name: 'studio.png',
          url: '/api/studio/media/gen-1',
          angleLabel: 'White BG',
          isPrimary: true,
          originType: 'ai-generated',
        },
        {
          id: 'inline-1',
          name: 'inline.png',
          url: 'data:image/png;base64,AAA',
          angleLabel: 'Processed',
          isPrimary: false,
          originType: 'ai-generated',
        },
      ],
    });

    const { csv, skippedInlineImageCount, exportedImageCount } = buildShopifyCsv(
      [studioProduct],
      { origin: 'https://catalog-genius.vercel.app' }
    );
    expect(skippedInlineImageCount).toBe(0);
    expect(exportedImageCount).toBe(2);
    expect(csv).toContain('https://catalog-genius.vercel.app/api/studio/media/gen-1');
    expect(csv).toContain('https://catalog-genius.vercel.app/api/media/product/prod-studio/inline-1');
  });

  it('expands multi-variant products with SEO fields and builds WooCommerce CSV consistently', () => {
    const multiVariantProduct = makeProduct({
      id: 'prod-mv',
      vendor: 'NOIRÉ Atelier',
      seoTitle: 'Brass Architect Lamp | NOIRÉ',
      seoDescription: 'Minimalist solid brass desk lamp with matte finish.',
      variants: [
        {
          id: 'v1',
          option1Name: 'Finish',
          option1Value: 'Matte Brass',
          sku: 'LAMP-BRASS',
          priceCents: 8900,
          stockQty: 4,
          weightGrams: 1200,
        },
        {
          id: 'v2',
          option1Name: 'Finish',
          option1Value: 'Obsidian Black',
          sku: 'LAMP-BLK',
          priceCents: 9500,
          stockQty: 2,
          weightGrams: 1200,
        },
      ],
    });

    const shopifyOut = buildShopifyCsv([multiVariantProduct]);
    expect(shopifyOut.validation.valid).toBe(true);
    expect(shopifyOut.validation.variantsIncluded).toBe(2);
    expect(shopifyOut.csv).toContain('LAMP-BRASS');
    expect(shopifyOut.csv).toContain('LAMP-BLK');
    expect(shopifyOut.csv).toContain('Brass Architect Lamp | NOIRÉ');

    const wooOut = buildWooCommerceCsv([multiVariantProduct]);
    expect(wooOut.productCount).toBe(1);
    expect(wooOut.csv).toContain(',variable,');
    expect(wooOut.csv).toContain(',variation,');
    expect(wooOut.csv).toContain('LAMP-BRASS');
    expect(wooOut.csv).toContain('LAMP-BLK');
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

describe('image rights in the CSV files', () => {
  const base = { confirmedBy: 7, confirmedByName: 'Dev', confirmedAt: null, sourceUrl: null, licenceName: null, licenceUrl: null, note: 'private note' };
  const withRights = (basis: 'WEB_LICENCE' | 'UNCONFIRMED', creditLine: string | null) =>
    makeProduct({ images: [{ ...makeProduct().images[0], rights: { ...base, basis, creditLine } }] });

  it.each([
    ['Shopify', buildShopifyCsv],
    ['WooCommerce', buildWooCommerceCsv],
  ])('puts escaped credits at the end of the %s description and nothing private', (_name, build) => {
    const { csv } = build([withRights('WEB_LICENCE', '"Lamp" by <b>Asha Rao</b>, CC BY 4.0')]);
    expect(csv).toContain('by &lt;b&gt;Asha Rao&lt;/b&gt;, CC BY 4.0');
    expect(csv.indexOf('Asha Rao')).toBeGreaterThan(csv.indexOf('Great for desks'));
    expect(csv).not.toContain('private note');
    expect(csv).not.toContain('WEB_LICENCE');
  });

  it.each([
    ['Shopify', buildShopifyCsv],
    ['WooCommerce', buildWooCommerceCsv],
  ])('leaves a product with an unconfirmed photo out of the %s file and keeps older products', (_name, build) => {
    const { csv } = build([withRights('UNCONFIRMED', null)]);
    expect(csv).not.toContain('Architect');
    expect(build([makeProduct()]).csv).toContain('Architect');
  });
});
