import { parsePrice } from '../../shared/price.mjs';
import { HttpError } from '../httpError.mjs';
import { sanitizeUntrustedText } from '../studioSecurity.mjs';

/** Text from the product form that goes to the product as it is, instead of being written again. */
const LABELS = {
  name: 'name', brand: 'brand', category: 'category', description: 'description', price: 'price', model: 'SKU',
  colour: 'colours', title: 'title', sizes: 'sizes', material: 'material', dimensions: 'dimensions',
  specifications: 'specifications', tags: 'tags', seoTitle: 'search title', seoDescription: 'search description',
};
const MAX_VARIANTS = 100;

const list = (value, max, length = 40) =>
  [...new Set(sanitizeUntrustedText(value, 800).split(/[,\n]/).map((v) => v.trim().slice(0, length)).filter(Boolean))].slice(0, max);

export function readApprovedCopy(raw, productInfo) {
  if (!raw || typeof raw !== 'object') return null;
  const price = sanitizeUntrustedText(raw.price, 40);
  if (price) {
    const parsed = parsePrice(price);
    if (!parsed.ok) throw new HttpError(400, parsed.error);
  }
  const copy = {
    title: sanitizeUntrustedText(raw.title, 140),
    // Rough notes are still turned into a listing. A description that was suggested and reviewed is used as it is.
    description: raw.useDescription === true ? productInfo.description : '',
    price,
    sizes: list(raw.sizes, 30),
    colours: list(productInfo.colour, 30),
    tags: list(raw.tags, 10),
    seoTitle: sanitizeUntrustedText(raw.seoTitle, 70),
    seoDescription: sanitizeUntrustedText(raw.seoDescription, 160),
    unconfirmed: (Array.isArray(raw.unconfirmed) ? raw.unconfirmed : []).filter((f) => Object.hasOwn(LABELS, f)),
  };
  if (Math.max(copy.sizes.length, 1) * Math.max(copy.colours.length, 1) > MAX_VARIANTS) {
    throw new HttpError(400, `That makes more than ${MAX_VARIANTS} variants. Use fewer sizes or colours.`);
  }
  return copy;
}

/** One variant for each size and colour. SKU, price and stock stay unset, because nobody gave them. */
export function buildVariants({ sizes, colours }) {
  if (Math.max(sizes.length, 1) * Math.max(colours.length, 1) < 2) return [];
  const option = (number, name, value) => ({ [`option${number}Name`]: name, [`option${number}Value`]: value });
  const combinations = sizes.length
    ? sizes.flatMap((size) =>
        colours.length
          ? colours.map((colour) => ({ ...option(1, 'Size', size), ...option(2, 'Colour', colour) }))
          : [option(1, 'Size', size)]
      )
    : colours.map((colour) => option(1, 'Colour', colour));
  return combinations.map((options, i) => ({ id: `var-${i + 1}`, ...options }));
}

const attributeKey = (key) => key.trim().toLowerCase().replace(/^color$/, 'colour').replace(/^(?:sizes|size options)$/, 'size');

/** Puts the seller's own values over a drafted listing. */
export function applyApprovedCopy(listing, copy, productInfo) {
  if (!copy) return listing;
  const source = (field) => (copy.unconfirmed.includes(field) ? 'ai' : 'user');
  const stated = [
    ['Colour', copy.colours.join(', '), 'colour'],
    ['Size', copy.sizes.join(', '), 'sizes'],
    ['Material', productInfo.material, 'material'],
    ['Dimensions', productInfo.dimensions, 'dimensions'],
    ...productInfo.specifications.split('\n').map((line) => {
      const at = line.indexOf(':');
      return at > 0 ? [line.slice(0, at).trim(), line.slice(at + 1).trim(), 'specifications'] : ['Specifications', line.trim(), 'specifications'];
    }),
  ].filter(([, value]) => value);
  const keys = new Set(stated.map(([key]) => attributeKey(key)));
  const unconfirmed = copy.unconfirmed.map((field) => LABELS[field]);
  return {
    ...listing,
    ...(copy.title && { generatedTitle: copy.title }),
    ...(copy.description && { generatedDescription: copy.description }),
    ...(productInfo.category && { generatedCategory: productInfo.category }),
    ...(copy.tags.length && { generatedTags: copy.tags }),
    ...(copy.seoTitle && { seoTitle: copy.seoTitle }),
    ...(copy.seoDescription && { seoDescription: copy.seoDescription }),
    attributes: [
      ...stated.map(([key, value, field], i) => ({ id: `attr-form-${i + 1}`, key, value, source: source(field) })),
      ...(listing.attributes || []).filter((a) => !keys.has(attributeKey(a.key))),
    ],
    listingConfidenceNotes: [
      ...(unconfirmed.length ? [`Suggested by AI and not confirmed yet: ${unconfirmed.join(', ')}.`] : []),
      ...(listing.listingConfidenceNotes || []),
    ],
  };
}
