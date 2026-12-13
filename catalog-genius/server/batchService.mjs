import crypto from 'node:crypto';
import { generateStructuredListingWithAI } from './aiListingService.mjs';
import { sanitizeUntrustedText } from './studioSecurity.mjs';

export function parseCsvRows(csvText) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const text = String(csvText || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.toLowerCase());
  const pick = (obj, keys) => {
    for (const k of keys) {
      if (obj[k]) return obj[k];
    }
    return '';
  };

  return rows.slice(1, 201).map((cols, idx) => {
    const map = {};
    headers.forEach((h, i) => {
      map[h] = cols[i] ?? '';
    });
    return {
      rowIndex: idx + 1,
      productName: pick(map, ['name', 'product_name', 'title', 'product name']),
      sellerNotes: pick(map, ['description', 'notes', 'seller_notes', 'details']),
      brand: pick(map, ['brand', 'vendor', 'maker']),
      category: pick(map, ['category', 'product_category', 'type']),
      price: pick(map, ['price', 'asking_price', 'variant price']) || '₹999.00',
      sku: pick(map, ['sku', 'variant sku']) || `BATCH-${idx + 1}`,
      color: pick(map, ['color', 'colour']),
      material: pick(map, ['material']),
      stockQty: Math.max(0, Number(pick(map, ['stock', 'qty', 'inventory']) || 5) || 5),
      imageUrl: pick(map, ['image', 'image_url', 'image src']),
    };
  });
}

export async function runBatchCatalogJob({
  rows,
  marketplace = 'shopify',
  language = 'en',
  onProgress,
}) {
  const results = [];
  const errors = [];

  for (let i = 0; i < rows.length; i += 1) {
    const item = rows[i];
    if (!item.productName) {
      errors.push({
        rowIndex: item.rowIndex,
        sku: item.sku,
        error: 'Missing product name in CSV row.',
      });
    } else {
      try {
        const useFastRuleMode = rows.length > 15;
        const generated = await generateStructuredListingWithAI({
          productName: item.productName,
          sellerNotes: item.sellerNotes,
          brand: item.brand,
          category: item.category,
          material: item.material,
          color: item.color,
          price: item.price,
          marketplace,
          language,
          clientFactory: useFastRuleMode ? null : undefined,
        });
        const priceNum = Number(String(item.price || '').replace(/[^0-9.]/g, '')) || 999;
        const formattedPrice = `₹${Math.round(priceNum).toLocaleString('en-IN')}.00`;
        results.push({
          id: `prod-batch-${crypto.randomBytes(4).toString('hex')}`,
          productNameInput: sanitizeUntrustedText(item.productName, 140),
          sellerNotes: sanitizeUntrustedText(item.sellerNotes, 800),
          askingPrice: formattedPrice,
          priceCents: Math.round(priceNum * 100),
          stockQty: item.stockQty,
          sku: item.sku,
          brand: item.brand,
          color: item.color,
          material: item.material,
          marketplace,
          tone: 'balanced',
          images: item.imageUrl && /^https?:\/\//i.test(item.imageUrl)
            ? [
                {
                  id: `img-batch-${i}`,
                  name: `batch-${item.sku}.jpg`,
                  url: item.imageUrl,
                  angleLabel: 'Primary Product Photo',
                  isPrimary: true,
                },
              ]
            : [],
          generatedTitle: generated.seoTitle,
          shortDescription: generated.shortDescription,
          generatedDescription: generated.detailedDescription,
          generatedCategory: generated.category,
          generatedTags: generated.tags,
          searchKeywords: generated.searchKeywords,
          keySellingPoints: generated.keySellingPoints,
          highlights: generated.highlights,
          seoTitle: generated.seoTitle,
          seoDescription: generated.seoDescription,
          inferredFields: generated.inferredFields,
          attributes: [
            ...(item.brand ? [{ id: 'b-brand', key: 'Brand', value: item.brand, source: 'user' }] : []),
            ...(item.material ? [{ id: 'b-mat', key: 'Material', value: item.material, source: 'user' }] : []),
            { id: 'b-sku', key: 'SKU', value: item.sku, source: 'user' },
          ],
          suggestedPriceRange: formattedPrice,
          authenticity: {
            status: item.imageUrl ? 'Needs review' : 'Needs review',
            summary: 'Batch-created listing queued for photo/authenticity confirmation.',
            confidenceNote: 'Batch import baseline check',
            signals: [],
            checkedAt: new Date().toISOString(),
          },
          draftStatus: 'draft',
          isPublished: false,
          isEdited: false,
          updatedAt: 'Just now',
        });
      } catch (err) {
        errors.push({
          rowIndex: item.rowIndex,
          sku: item.sku,
          error: err instanceof Error ? err.message : 'Row generation error',
        });
      }
    }

    if (typeof onProgress === 'function' && (i % 5 === 0 || i === rows.length - 1)) {
      await onProgress({
        processedCount: i + 1,
        successCount: results.length,
        failedCount: errors.length,
        results,
        errors,
      });
    }
  }

  return { results, errors };
}
