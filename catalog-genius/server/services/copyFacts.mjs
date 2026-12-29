import { parsePrice } from '../../shared/price.mjs';

/** Compares AI text with what the seller really said. No AI is involved in these checks. */
const SIZE_ORDER = ['xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl'];
const SIZE_NAMES = { small: 's', medium: 'm', large: 'l', '2xl': 'xxl', '3xl': 'xxxl' };
const toSize = (word) => SIZE_NAMES[word] || word;

// Words that state a checkable fact. They may only appear when the seller used them.
const FACT_WORDS = new Set(
  `cotton polyester nylon spandex elastane lycra wool silk linen denim leather suede fleece velvet satin rayon viscose modal
  acrylic cashmere jute hemp bamboo canvas mesh rubber latex silicone plastic metal steel aluminium aluminum brass copper iron titanium
  gold silver platinum wood wooden oak teak walnut marble ceramic porcelain glass
  waterproof watertight breathable windproof fireproof shockproof scratchproof antibacterial antimicrobial hypoallergenic organic
  sustainable recycled recyclable biodegradable vegan handmade handcrafted handwoven washable wireless bluetooth rechargeable
  certified certification warranty guarantee guaranteed genuine authentic patented imported medical clinically
  black white blue red green yellow orange purple pink brown grey gray beige navy maroon olive cream charcoal teal turquoise khaki ivory`
    .split(/\s+/)
);
// "water-resistant" is two words, and "made in India" is a claim about a place.
const FACT_PHRASES = [/\b[\p{L}]+[- ](?:resistant|repellent|proof)\b/giu, /\b(?:made|manufactured|crafted|designed) in \p{L}+/giu];

const words = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/(?<=\d),(?=\d)/g, '')
    .match(/[\p{L}\p{M}\p{N}]+(?:\.\d+)?/gu) || [];
const singular = (word) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);

export function readFacts(sellerText) {
  const said = words(sellerText);
  const known = new Set(said.map(singular));
  const has = (word) => known.has(singular(word));

  const sizes = new Set(said.map(toSize));
  // "S to XL" and "S-XL" name every size between them.
  const range = /\b([a-z0-9]+)\s*(?:to|through|[-–—])\s*([a-z0-9]+)\b/gi;
  for (const [, from, to] of String(sellerText).matchAll(range)) {
    const [start, end] = [from, to].map((s) => SIZE_ORDER.indexOf(toSize(s.toLowerCase())));
    if (start >= 0 && end > start) SIZE_ORDER.slice(start, end + 1).forEach((size) => sizes.add(size));
  }

  return {
    includes: (text) => words(text).length > 0 && words(text).every(has),
    hasSize: (text) => words(text).length > 0 && words(text).every((w) => sizes.has(toSize(w))),
    /** The facts in this text that the seller never gave. */
    unsupported(text, { numbers = true } = {}) {
      const found = words(text).filter((w) => {
        if (has(w) || sizes.has(toSize(w))) return false;
        return FACT_WORDS.has(w) || FACT_WORDS.has(singular(w)) || (numbers && /\p{N}/u.test(w));
      });
      for (const pattern of FACT_PHRASES) {
        for (const [phrase] of String(text).matchAll(pattern)) {
          if (!words(phrase).every(has)) found.push(phrase.toLowerCase());
        }
      }
      return [...new Set(found)];
    },
  };
}

/** Drops each sentence that states something the seller did not say. The other sentences stay as written. */
export function withoutUnsupportedFacts(text, facts, options) {
  const removed = new Set();
  const kept = String(text)
    .split(/\n+/)
    .map((paragraph) =>
      paragraph
        .split(/(?<=[.!?।])\s+/u)
        .filter((sentence) => {
          const invented = facts.unsupported(sentence, options);
          invented.forEach((word) => removed.add(word));
          return invented.length === 0;
        })
        .join(' ')
        .trim()
    )
    .filter(Boolean)
    .join('\n\n');
  return { text: kept, removed: [...removed] };
}

/** Amounts that the seller wrote as a price, in paise. A bare number such as "240 GSM" is not one. */
export function readPrices(sellerText) {
  const amount = String.raw`(\d[\d,]*(?:\.\d{1,2})?)`;
  const patterns = [
    new RegExp(String.raw`(?:₹|\brs\.?|\binr)\s*${amount}`, 'gi'),
    new RegExp(String.raw`${amount}\s*(?:/-|rupees?\b|inr\b|rs\b)`, 'gi'),
    new RegExp(String.raw`\b(?:prices?|priced|costs?|mrp|sells?|selling)\b[^\d\n]{0,15}${amount}`, 'gi'),
  ];
  const prices = new Set();
  for (const pattern of patterns) {
    for (const [, value] of String(sellerText).matchAll(pattern)) {
      const parsed = parsePrice(value.replace(/,+$/, ''));
      if (parsed.ok) prices.add(parsed.paise);
    }
  }
  return prices;
}
