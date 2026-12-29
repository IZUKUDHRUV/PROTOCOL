import { z } from 'zod';
import { resolvePriceCents } from '../../shared/price.mjs';
import { imageCredits, publishingBlock } from '../services/imageRights.mjs';

/** The product as API and MCP callers see it. One mapping, used for every answer. */
const nullable = z.string().nullable();

export const imageView = z.object({
  id: z.string(),
  url: z.string().describe('Where to download the photo. Addresses on this API need your key.'),
  altText: z.string(),
  angle: nullable,
  isPrimary: z.boolean(),
  aiDisclosure: z.string().describe('What is known about AI use, such as AI_GENERATED or ORIGIN_UNVERIFIED.'),
  rights: nullable.describe('Where the right to use the photo comes from. UNCONFIRMED photos block publishing.'),
  credits: z.array(z.string()),
});

export const variantView = z.object({
  id: nullable,
  sku: nullable,
  options: z.array(z.object({ name: z.string(), value: z.string() })),
  priceCents: z.number().nullable(),
  stock: z.number().nullable(),
});

export const productView = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  description: z.string(),
  brand: nullable,
  sku: nullable,
  category: nullable,
  tags: z.array(z.string()),
  price: nullable.describe('The price as text, such as "₹1,999". Null when none was given.'),
  priceCents: z.number().nullable().describe('The price in paise: 199900 is ₹1,999. Null when none was given.'),
  compareAtPriceCents: z.number().nullable(),
  currency: z.literal('INR'),
  stock: z.number().nullable().describe('0 means out of stock. Null means no count was given.'),
  status: z.enum(['draft', 'published']),
  variants: z.array(variantView),
  images: z.array(imageView),
  seoTitle: nullable,
  seoDescription: nullable,
  publishingProblem: nullable.describe('Why the product cannot be published yet, or null.'),
  updatedAt: nullable,
});

const text = (value) => {
  const clean = String(value ?? '').trim();
  return clean || null;
};
const number = (value) => (Number.isFinite(value) ? value : null);

/** What is known about AI use in one photo. */
export const aiLabelOf = (img) =>
  String(
    img.disclosure?.status || img.disclosure?.disclosureStatus || (img.originType === 'ai-generated' && 'AI_GENERATED') || img.disclosureStatus || 'ORIGIN_UNVERIFIED'
  );

function toImage(product, img, baseUrl) {
  const url = String(img.url || '');
  return {
    id: String(img.id),
    url: /^https?:/i.test(url)
      ? url
      : `${baseUrl}/api/v1/products/${encodeURIComponent(product.id)}/images/${encodeURIComponent(img.id)}`,
    altText: String(img.altText || img.name || ''),
    angle: text(img.angleLabel),
    isPrimary: Boolean(img.isPrimary),
    aiDisclosure: aiLabelOf(img),
    rights: img.rights?.basis || null,
    credits: imageCredits(img),
  };
}

export function toProductView(product, baseUrl) {
  const priced = Boolean(text(product.askingPrice)) || product.priceCents > 0;
  const cents = resolvePriceCents(product);
  return {
    id: product.id,
    name: String(product.productNameInput || ''),
    title: String(product.generatedTitle || product.productNameInput || ''),
    description: String(product.generatedDescription || ''),
    brand: text(product.vendor),
    sku: text(product.sku),
    category: text(product.generatedCategory),
    tags: (product.generatedTags || []).map(String),
    price: priced ? text(product.askingPrice) : null,
    priceCents: priced ? cents : null,
    compareAtPriceCents: number(product.compareAtPriceCents),
    currency: 'INR',
    stock: number(product.stockQty),
    status: product.isPublished ? 'published' : 'draft',
    variants: (product.variants || []).map((v) => ({
      id: text(v.id),
      sku: text(v.sku),
      options: [1, 2, 3]
        .map((i) => ({ name: text(v[`option${i}Name`]), value: text(v[`option${i}Value`]) }))
        .filter((o) => o.name && o.value),
      priceCents: number(v.priceCents),
      stock: number(v.stockQty),
    })),
    images: (product.images || []).map((img) => toImage(product, img, baseUrl)),
    seoTitle: text(product.seoTitle),
    seoDescription: text(product.seoDescription),
    publishingProblem: publishingBlock(product) || (cents > 0 ? null : 'Set a price above ₹0 before publishing this product.'),
    updatedAt: text(product.updatedAt),
  };
}
