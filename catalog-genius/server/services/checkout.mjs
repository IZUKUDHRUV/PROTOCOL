import { normalizeVariants, variantLabel, variantTable } from '../../shared/productModel.mjs';
import { HttpError } from '../httpError.mjs';

/**
 * Prices of an order. The screens only show what this returns: nothing the browser
 * calculates is ever used for an order.
 */
export const DEFAULT_CHECKOUT_SETTINGS = {
  shipping: { standardCents: 14900, expressCents: 29900, freeStandardOverCents: 299900 },
  taxPercent: 0,
  coupons: [
    {
      code: 'WELCOME10', type: 'percent', percent: 10, amountCents: null, enabled: true, startsAt: null, expiresAt: null,
      minSubtotalCents: null, maxUses: null, maxUsesPerCustomer: null, productIds: [], categories: [],
    },
  ],
};

const isBlank = (v) => v === undefined || v === null || v === '';
const cleanCode = (v) => String(v ?? '').trim().toUpperCase();
const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function amount(value, name, { required = false, min = 0 } = {}) {
  if (isBlank(value) && !required) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) {
    throw new HttpError(400, `${name} must be a whole number, ${min} or more.`);
  }
  return value;
}

function percent(value, name, min = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > 100) {
    throw new HttpError(400, `${name} must be between ${min || 0} and 100.`);
  }
  return value;
}

function date(value, name) {
  if (isBlank(value)) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new HttpError(400, `${name} is not a valid date.`);
  return new Date(time).toISOString();
}

const texts = (list) => [...new Set((Array.isArray(list) ? list : []).map((v) => String(v).trim()).filter(Boolean))].slice(0, 200);

function readCoupon(input = {}) {
  const code = cleanCode(input.code);
  if (!/^[A-Z0-9][A-Z0-9_-]{2,29}$/.test(code)) {
    throw new HttpError(400, 'A coupon code needs 3 to 30 letters or numbers.');
  }
  if (!['percent', 'fixed'].includes(input.type)) throw new HttpError(400, `Choose a percentage or a fixed amount for ${code}.`);
  const coupon = {
    code,
    type: input.type,
    percent: input.type === 'percent' ? percent(input.percent, `The discount of ${code}`, 0.01) : null,
    amountCents: input.type === 'fixed' ? amount(input.amountCents, `The discount of ${code}`, { required: true, min: 1 }) : null,
    enabled: input.enabled !== false,
    startsAt: date(input.startsAt, `The start of ${code}`),
    expiresAt: date(input.expiresAt, `The expiry of ${code}`),
    minSubtotalCents: amount(input.minSubtotalCents, `The minimum order of ${code}`),
    maxUses: amount(input.maxUses, `The usage limit of ${code}`, { min: 1 }),
    maxUsesPerCustomer: amount(input.maxUsesPerCustomer, `The limit per customer of ${code}`, { min: 1 }),
    productIds: texts(input.productIds),
    categories: texts(input.categories),
  };
  if (coupon.startsAt && coupon.expiresAt && coupon.startsAt >= coupon.expiresAt) {
    throw new HttpError(400, `${code} expires before it starts.`);
  }
  return coupon;
}

/** Validates settings from the admin screen. */
export function readCheckoutSettings(input = {}) {
  const coupons = (Array.isArray(input.coupons) ? input.coupons : []).map(readCoupon);
  const repeated = coupons.find((c, i) => coupons.findIndex((o) => o.code === c.code) !== i);
  if (repeated) throw new HttpError(400, `The code ${repeated.code} is there twice.`);
  if (coupons.length > 200) throw new HttpError(400, 'You can have up to 200 coupons.');
  return {
    shipping: {
      standardCents: amount(input.shipping?.standardCents, 'Standard shipping', { required: true }),
      expressCents: amount(input.shipping?.expressCents, 'Express shipping', { required: true }),
      freeStandardOverCents: amount(input.shipping?.freeStandardOverCents, 'The free shipping limit'),
    },
    taxPercent: percent(input.taxPercent ?? 0, 'Tax'),
    coupons,
  };
}

/** The same settings on both backends. `write` is given a complete, validated value. */
export function createSqliteCheckoutStore(db) {
  return {
    read() {
      const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'checkout'").get();
      return row ? JSON.parse(row.value_json) : DEFAULT_CHECKOUT_SETTINGS;
    },
    write(settings) {
      db.prepare(
        `INSERT INTO app_settings (key, value_json, updated_at) VALUES ('checkout', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      ).run(JSON.stringify(settings), new Date().toISOString());
    },
  };
}
export const stateCheckoutSettings = (state) => state.checkout || DEFAULT_CHECKOUT_SETTINGS;

const inCategory = (product, categories) => {
  const parts = String(product.generatedCategory || '').toLowerCase().split('>').map((p) => p.trim());
  const path = parts.join(' > ');
  return categories.some((c) => {
    const wanted = c.toLowerCase().split('>').map((p) => p.trim()).join(' > ');
    return parts.includes(wanted) || path === wanted || path.startsWith(`${wanted} > `);
  });
};

/** @returns {{ discountCents: number } | { error: string }} */
function applyCoupon({ code, settings, items, subtotalCents, orders, userId, now }) {
  const coupon = settings.coupons.find((c) => c.code === code);
  if (!coupon) return { error: `The code ${code.slice(0, 30)} does not exist.` };
  if (!coupon.enabled) return { error: `The code ${code} is not active.` };
  if (coupon.startsAt && now < Date.parse(coupon.startsAt)) return { error: `The code ${code} is not active yet.` };
  if (coupon.expiresAt && now >= Date.parse(coupon.expiresAt)) return { error: `The code ${code} has expired.` };
  const uses = orders.filter((o) => o.couponCode === code);
  if (coupon.maxUses !== null && uses.length >= coupon.maxUses) return { error: `The code ${code} has reached its usage limit.` };
  if (coupon.maxUsesPerCustomer !== null && uses.filter((o) => o.userId === userId).length >= coupon.maxUsesPerCustomer) {
    return { error: `You have already used the code ${code}.` };
  }
  if (coupon.minSubtotalCents !== null && subtotalCents < coupon.minSubtotalCents) {
    return { error: `The code ${code} needs an order of at least ${rupees(coupon.minSubtotalCents)}.` };
  }
  const limited = coupon.productIds.length > 0 || coupon.categories.length > 0;
  const eligibleCents = items
    .filter(({ product }) => !limited || coupon.productIds.includes(product.id) || inCategory(product, coupon.categories))
    .reduce((sum, { item }) => sum + item.lineTotalCents, 0);
  if (eligibleCents === 0) return { error: `The code ${code} does not apply to the items in your bag.` };
  const discount = coupon.type === 'percent' ? Math.round((eligibleCents * coupon.percent) / 100) : coupon.amountCents;
  return { discountCents: Math.min(eligibleCents, discount) };
}

/** Adds up repeated items, so stock is checked against the whole order. */
export function mergeOrderLines(entries) {
  const lines = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const productId = String(entry?.productId || '');
    const variantId = isBlank(entry?.variantId) ? null : String(entry.variantId);
    const option = String(entry?.option || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const key = JSON.stringify([productId, variantId, variantId ? '' : option]);
    const quantity = Math.floor(Number(entry?.quantity || 0));
    const total = (lines.get(key)?.quantity || 0) + quantity;
    if (!productId || !(quantity >= 1) || !Number.isSafeInteger(total)) throw new HttpError(400, 'Invalid order items.');
    lines.set(key, { productId, variantId, option, quantity: total });
  }
  return [...lines.values()];
}

function priceLines(entries, findProduct) {
  const lines = mergeOrderLines(entries);
  if (!lines.length) throw new HttpError(400, 'Cart is empty.');
  const wanted = new Map();
  return lines.map((line) => {
    const product = findProduct(line.productId);
    if (!product || !product.isPublished) throw new HttpError(400, 'One or more items are no longer available for purchase.');
    const rows = variantTable(product).variants;
    const hasVariants = normalizeVariants(product.variants).length > 0;
    const row = hasVariants ? rows.find((v) => v.id === line.variantId) : rows[0];
    if (hasVariants && !line.variantId) throw new HttpError(400, `Choose an option for ${product.generatedTitle}.`, { code: 'VARIANT_REQUIRED' });
    if (!row || (!hasVariants && line.variantId)) throw new HttpError(400, `The chosen option of ${product.generatedTitle} is no longer available.`);
    const option = hasVariants ? variantLabel(product.variants.find((v) => v.id === row.id)) : line.option;
    const name = [product.generatedTitle, hasVariants && option].filter(Boolean).join(', ');

    // A variant without its own count is sold from the product's count, as before variants had one.
    const ownStock = row.stockQty !== null;
    const stock = (ownStock ? row.stockQty : product.stockQty) ?? 0;
    const stockKey = JSON.stringify([line.productId, ownStock && row.id]);
    wanted.set(stockKey, (wanted.get(stockKey) || 0) + line.quantity);
    if (stock < wanted.get(stockKey)) throw new HttpError(409, `Insufficient stock for ${name}.`);
    if (row.priceCents <= 0) throw new HttpError(400, `${name} has no price and cannot be sold.`);
    const cover = product.images?.find((i) => i.isPrimary) || product.images?.[0];
    return {
      product,
      line: { productId: line.productId, variantId: row.id, quantity: line.quantity },
      item: {
        productId: line.productId,
        ...(row.id && { variantId: row.id }),
        ...(option && { option }),
        ...(row.sku && { sku: row.sku }),
        title: product.generatedTitle,
        quantity: line.quantity,
        unitPriceCents: row.priceCents,
        lineTotalCents: row.priceCents * line.quantity,
        imageUrl: cover?.url || '',
      },
    };
  });
}

/**
 * Prices a bag. A coupon that does not work comes back as `couponError` and gives no discount.
 * @param orders earlier orders, to count how often a coupon was used
 */
export function quoteOrder({ body = {}, user, findProduct, settings, orders, now = Date.now() }) {
  const priced = priceLines(body.items, findProduct);
  const shippingMethod = isBlank(body.shippingMethod) ? 'standard' : String(body.shippingMethod);
  if (!['standard', 'express'].includes(shippingMethod)) throw new HttpError(400, 'Choose standard or express shipping.');
  const subtotalCents = priced.reduce((sum, { item }) => sum + item.lineTotalCents, 0);

  const { standardCents, expressCents, freeStandardOverCents } = settings.shipping;
  const free = freeStandardOverCents !== null && subtotalCents >= freeStandardOverCents;
  const shippingOptions = { standard: free ? 0 : standardCents, express: expressCents };
  const shippingCents = shippingOptions[shippingMethod];

  const code = cleanCode(body.couponCode);
  const coupon = code ? applyCoupon({ code, settings, items: priced, subtotalCents, orders, userId: user.id, now }) : {};
  const discountCents = coupon.discountCents || 0;
  const taxCents = Math.round(((subtotalCents - discountCents + shippingCents) * settings.taxPercent) / 100);
  return {
    lines: priced.map((p) => p.line),
    items: priced.map((p) => p.item),
    subtotalCents,
    discountCents,
    couponCode: code && !coupon.error ? code : null,
    couponError: coupon.error || null,
    shippingMethod,
    shippingCents,
    shippingOptions,
    freeStandardOverCents,
    taxPercent: settings.taxPercent,
    taxCents,
    totalCents: subtotalCents - discountCents + shippingCents + taxCents,
  };
}

