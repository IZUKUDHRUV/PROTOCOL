import crypto from 'node:crypto';
import { checkEmail } from '../../shared/email.mjs';
import { HttpError } from '../httpError.mjs';
import { buildOrderLogistics } from '../orderAutomation.mjs';
import { quoteOrder } from './checkout.mjs';

/** An optional email address, or a clear refusal. */
export function readOrderEmail(value) {
  if (value === undefined || value === null || String(value).trim() === '') return '';
  const checked = checkEmail(value);
  if (!checked.ok) throw new HttpError(400, checked.error, { code: 'EMAIL_INVALID' });
  return checked.email;
}

/** The ordered lines of each product: [[productId, lines]]. */
export const linesByProduct = (lines) =>
  [...new Set(lines.map((l) => l.productId))].map((id) => [id, lines.filter((l) => l.productId === id)]);

/**
 * Validates an order and builds its record. Performs no writes: the caller must
 * take the stock in the same transaction (SQLite) or lock (Vercel) as this call.
 */
export function prepareOrder({ body = {}, user, findProduct, settings, orders }) {
  const shippingName = String(body.shippingName || user.displayName || '').trim();
  const shippingAddress = String(body.shippingAddress || '').trim();
  if (!Array.isArray(body.items) || body.items.length === 0) {
    throw new HttpError(400, 'Cart is empty.');
  }
  if (!shippingName || !shippingAddress) {
    throw new HttpError(400, 'Shipping name and address are required.');
  }

  if (shippingName.length > 120 || shippingAddress.length > 500) {
    throw new HttpError(400, 'The shipping name or address is too long.');
  }
  const customerEmail = readOrderEmail(body.customerEmail);
  const paymentMethod = body.paymentMethod === undefined ? 'cod' : body.paymentMethod;
  if (!['cod', 'invoice'].includes(paymentMethod)) throw new HttpError(400, 'Choose pay on delivery or an invoice.');

  const quote = quoteOrder({ body, user, findProduct, settings, orders });
  if (quote.couponError) throw new HttpError(400, quote.couponError, { code: 'COUPON_INVALID' });
  if (body.expectedTotalCents !== undefined && body.expectedTotalCents !== quote.totalCents) {
    throw new HttpError(409, 'The total of your order has changed. Check the new total and confirm again.', { code: 'TOTAL_CHANGED' });
  }

  const id = `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const createdAt = new Date().toISOString();
  // Everything here is stored next to the order's main columns.
  const logistics = {
    subtotalCents: quote.subtotalCents,
    discountCents: quote.discountCents,
    couponCode: quote.couponCode,
    shippingMethod: quote.shippingMethod,
    shippingCents: quote.shippingCents,
    taxPercent: quote.taxPercent,
    taxCents: quote.taxCents,
    paymentMethod,
    ...buildOrderLogistics({
      orderId: id,
      shippingAddress,
      shippingMethod: quote.shippingMethod,
      customerEmail,
      autoFulfill: body.autoFulfill !== false,
      createdAt,
    }),
  };
  return {
    lines: quote.lines,
    logistics,
    order: {
      id,
      userId: user.id,
      username: user.username,
      items: quote.items,
      totalCents: quote.totalCents,
      shippingName,
      shippingAddress,
      status: 'Confirmed',
      createdAt,
      ...logistics,
    },
  };
}
