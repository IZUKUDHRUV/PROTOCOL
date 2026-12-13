import { GoogleGenAI } from '@google/genai';
import { getGeminiTextModel, normalizeGeminiError } from './studioGemini.mjs';
import { sanitizeUntrustedText } from './studioSecurity.mjs';

export const SUPPORTED_LANGUAGES = {
  en: 'English',
  hi: 'Hindi (हिन्दी)',
  ta: 'Tamil (தமிழ்)',
  bn: 'Bengali (বাংলা)',
  mr: 'Marathi (मराठी)',
};

const SYSTEM_INSTRUCTION = `You are Catalog Genius's Enterprise E-Commerce Merchandising & SEO Copywriter.
Generate accurate, marketplace-ready listings for Shopify or WooCommerce.

CRITICAL GROUNDING RULES:
1. NEVER invent physical specifications (material, fabric, brand, dimensions, weight, SKU, warranty) that the seller did NOT provide.
2. If you infer a probable attribute or category from the product name, explicitly list that field name inside "inferredFields" so the admin confirms it before publishing.
3. Respect platform rules:
   - Shopify: concise scannable title (<= 80 chars), SEO title (<= 70 chars), SEO meta description (<= 160 chars), structured selling points.
   - WooCommerce: rich catalog title, crisp short description excerpt, detailed formatted body, comma-friendly search keywords.
4. For non-English translations, keep brand names, SKUs, model codes, and measurements untranslated and accurate.`;

function buildRuleBasedListing({
  productName,
  sellerNotes,
  brand,
  category,
  material,
  color,
  size,
  dimensions,
  marketplace = 'shopify',
  language = 'en',
}) {
  const title = sanitizeUntrustedText(productName, 80) || 'Curated Merchandise Listing';
  const notes = sanitizeUntrustedText(sellerNotes, 800);
  const inferredFields = [];
  if (!category) inferredFields.push('category');
  if (!material) inferredFields.push('material');

  const points = [
    notes ? notes.split(/[.!?\n]/)[0].trim() : `${title} prepared for direct catalog dispatch.`,
    brand ? `Brand: ${brand}` : null,
    color ? `Colorway: ${color}` : null,
    material ? `Material: ${material}` : 'Material: Confirm from physical label/item',
    size || dimensions ? `Sizing: ${[size, dimensions].filter(Boolean).join(' • ')}` : null,
  ].filter(Boolean);

  return {
    provider: 'rule-based-fallback',
    language,
    marketplace,
    seoTitle: title.slice(0, 70),
    shortDescription: `${title}${brand ? ` by ${brand}` : ''}. ${points[0]}`.slice(0, 200),
    detailedDescription: [
      notes || `${title} offered in curated catalog condition.`,
      '',
      ...points.map((p) => `• ${p}`),
      '',
      'Please inspect all uploaded photographs and individual image origin disclosures prior to purchase.',
    ].join('\n'),
    keySellingPoints: points.slice(0, 5),
    highlights: points.slice(0, 4),
    category: category || 'Featured Catalog > General Merchandise',
    tags: [title.toLowerCase().split(/\s+/).slice(0, 2).join(' '), brand, color, marketplace]
      .filter(Boolean)
      .slice(0, 6),
    searchKeywords: [title, brand, category, color, material].filter(Boolean).slice(0, 8),
    seoDescription: `${title} available on Catalog Genius. ${points[0]}`.slice(0, 160),
    imageAltText: `${title}${color ? ` in ${color}` : ''} product photograph`,
    inferredFields,
  };
}

export async function generateStructuredListingWithAI({
  productName,
  sellerNotes = '',
  brand = '',
  category = '',
  material = '',
  color = '',
  size = '',
  dimensions = '',
  weightGrams = '',
  price = '',
  marketplace = 'shopify',
  tone = 'balanced',
  language = 'en',
  section = 'all',
  clientFactory = null,
} = {}) {
  const cleanName = sanitizeUntrustedText(productName, 160);
  if (!cleanName) {
    throw Object.assign(new Error('Product name is required for AI listing generation.'), {
      statusCode: 400,
    });
  }

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey && typeof clientFactory !== 'function') {
    return buildRuleBasedListing({
      productName: cleanName,
      sellerNotes,
      brand,
      category,
      material,
      color,
      size,
      dimensions,
      marketplace,
      language,
    });
  }

  const targetLang = SUPPORTED_LANGUAGES[language] || 'English';
  const model = getGeminiTextModel();

  const promptPayload = `Generate an e-commerce product listing in ${targetLang} optimized for ${marketplace}.
Focus section: ${sanitizeUntrustedText(section, 40) || 'all'}
Desired tone: ${sanitizeUntrustedText(tone, 40) || 'balanced'}

SUPPLIED SELLER DATA (never invent missing specs):
- Product Name: ${cleanName}
- Seller Notes: ${sanitizeUntrustedText(sellerNotes, 1000) || 'Not supplied'}
- Brand: ${sanitizeUntrustedText(brand, 100) || 'Not supplied'}
- Category: ${sanitizeUntrustedText(category, 120) || 'Not supplied'}
- Material: ${sanitizeUntrustedText(material, 120) || 'Not supplied (do NOT assert fabric/material unless clear, mark inferred)'}
- Colour: ${sanitizeUntrustedText(color, 80) || 'Not supplied'}
- Size: ${sanitizeUntrustedText(size, 60) || 'Not supplied'}
- Dimensions: ${sanitizeUntrustedText(dimensions, 100) || 'Not supplied'}
- Weight (g): ${sanitizeUntrustedText(weightGrams, 40) || 'Not supplied'}
- Price: ${sanitizeUntrustedText(price, 40) || 'Not supplied'}`;

  try {
    const ai = typeof clientFactory === 'function' ? clientFactory() : new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts: [{ text: promptPayload }] }],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'object',
          properties: {
            seoTitle: { type: 'string' },
            shortDescription: { type: 'string' },
            detailedDescription: { type: 'string' },
            keySellingPoints: { type: 'array', items: { type: 'string' } },
            highlights: { type: 'array', items: { type: 'string' } },
            category: { type: 'string' },
            tags: { type: 'array', items: { type: 'string' } },
            searchKeywords: { type: 'array', items: { type: 'string' } },
            seoDescription: { type: 'string' },
            imageAltText: { type: 'string' },
            inferredFields: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'seoTitle',
            'shortDescription',
            'detailedDescription',
            'keySellingPoints',
            'highlights',
            'category',
            'tags',
            'searchKeywords',
            'seoDescription',
            'imageAltText',
            'inferredFields',
          ],
        },
      },
    });

    const parsed = JSON.parse(String(response?.text || '{}').trim());
    return {
      provider: model,
      language,
      marketplace,
      seoTitle: sanitizeUntrustedText(parsed.seoTitle, 100) || cleanName,
      shortDescription: sanitizeUntrustedText(parsed.shortDescription, 280),
      detailedDescription: sanitizeUntrustedText(parsed.detailedDescription, 3000),
      keySellingPoints: (Array.isArray(parsed.keySellingPoints) ? parsed.keySellingPoints : [])
        .map((s) => sanitizeUntrustedText(s, 180))
        .filter(Boolean)
        .slice(0, 6),
      highlights: (Array.isArray(parsed.highlights) ? parsed.highlights : [])
        .map((s) => sanitizeUntrustedText(s, 160))
        .filter(Boolean)
        .slice(0, 6),
      category: sanitizeUntrustedText(parsed.category, 140) || category || 'Featured Catalog',
      tags: (Array.isArray(parsed.tags) ? parsed.tags : [])
        .map((s) => sanitizeUntrustedText(s, 50))
        .filter(Boolean)
        .slice(0, 10),
      searchKeywords: (Array.isArray(parsed.searchKeywords) ? parsed.searchKeywords : [])
        .map((s) => sanitizeUntrustedText(s, 60))
        .filter(Boolean)
        .slice(0, 12),
      seoDescription: sanitizeUntrustedText(parsed.seoDescription, 200),
      imageAltText: sanitizeUntrustedText(parsed.imageAltText, 200),
      inferredFields: (Array.isArray(parsed.inferredFields) ? parsed.inferredFields : [])
        .map((s) => sanitizeUntrustedText(s, 60))
        .filter(Boolean),
    };
  } catch (err) {
    const norm = normalizeGeminiError(err, 'AI listing generation failed');
    console.warn('[ai-listing] Gemini failed, using structured rule fallback:', norm.message);
    return buildRuleBasedListing({
      productName: cleanName,
      sellerNotes,
      brand,
      category,
      material,
      color,
      size,
      dimensions,
      marketplace,
      language,
    });
  }
}
