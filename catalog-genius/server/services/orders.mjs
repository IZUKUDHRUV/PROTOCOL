import crypto from 'node:crypto';
import { resolvePriceCents } from '../../shared/price.mjs';
import { HttpError } from '../httpError.mjs';
import { buildOrderLogistics } from '../orderAutomation.mjs';

/** Adds up repeated products so stock is checked against the whole order. */
export function mergeOrderLines(items) {
  const quantities = new Map();
  for (const entry of Array.isArray(items) ? items : []) {
    const productId = String(entry?.productId || '');
    const quantity = Math.floor(Number(entry?.quantity || 0));
    const total = (quantities.get(productId) || 0) + quantity;
    if (!productId || !(quantity >= 1) || !Number.isSafeInteger(total)) {
      throw new HttpError(400, 'Invalid order items.');
    }
    quantities.set(productId, total);
  }
  return [...quantities].map(([productId, quantity]) => ({ productId, quantity }));
}

/**
 * Validates an order and builds its record. Performs no writes: the caller must
 * take the stock in the same transaction (SQLite) or lock (Vercel) as this call.
 */
export function prepareOrder({ body = {}, user, findProduct }) {
  const shippingName = String(body.shippingName || user.displayName || '').trim();
  const shippingAddress = String(body.shippingAddress || '').trim();
  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new HttpError(400, 'Cart is empty.');
  }
  if (!shippingName || !shippingAddress) {
    throw new HttpError(400, 'Shipping name and address are required.');
  }

  const lines = mergeOrderLines(body.items);
  const items = lines.map(({ productId, quantity }) => {
    const product = findProduct(productId);
    if (!product || !product.isPublished) {
      throw new HttpError(400, 'One or more items are no longer available for purchase.');
    }
    if ((product.stockQty ?? 0) < quantity) {
      throw new HttpError(409, `Insufficient stock for ${product.generatedTitle}.`);
    }
    const unitPriceCents = resolvePriceCents(product);
    if (unitPriceCents <= 0) {
      throw new HttpError(400, `${product.generatedTitle} has no price and cannot be sold.`);
    }
    const cover = product.images?.find((i) => i.isPrimary) || product.images?.[0];
    return {
      productId,
      title: product.generatedTitle,
      quantity,
      unitPriceCents,
      lineTotalCents: unitPriceCents * quantity,
      imageUrl: cover?.url || '',
    };
  });

  const id = `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const createdAt = new Date().toISOString();
  const logistics = buildOrderLogistics({
    orderId: id,
    shippingAddress,
    customerEmail: String(body.customerEmail || '').trim(),
    autoFulfill: body.autoFulfill !== false,
    createdAt,
  });
  return {
    lines,
    logistics,
    order: {
      id,
      userId: user.id,
      username: user.username,
      items,
      totalCents: items.reduce((sum, item) => sum + item.lineTotalCents, 0),
      shippingName,
      shippingAddress,
      status: 'Confirmed',
      createdAt,
      ...logistics,
    },
  };
}
