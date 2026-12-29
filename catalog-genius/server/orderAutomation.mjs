import crypto from 'node:crypto';
import { sendOrderStatusGmail } from './emailNotifier.mjs';
import { getAuthSecret } from './runtimeEnv.mjs';

export const ORDER_STATUS_SEQUENCE = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

/** Older orders only name the method inside the address text. */
const isExpress = (shippingAddress, shippingMethod) =>
  shippingMethod ? shippingMethod === 'express' : /express/i.test(shippingAddress);

export function computeEstimatedDeliveryDate(baseIso, shippingAddress = '', shippingMethod) {
  const days = isExpress(shippingAddress, shippingMethod) ? 2 : 5;
  const dt = new Date(baseIso || Date.now());
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function buildOrderLogistics({
  orderId,
  shippingAddress = '',
  shippingMethod,
  customerEmail = '',
  autoFulfill = true,
  createdAt,
}) {
  const ts = createdAt || new Date().toISOString();
  const carrier = isExpress(shippingAddress, shippingMethod) ? 'BlueDart Priority' : 'Delhivery Express';
  const trackingSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return {
    trackingNumber: `CG-TRK-${orderId.replace(/^ORD-/, '')}-${trackingSuffix}`,
    carrier,
    estimatedDelivery: computeEstimatedDeliveryDate(ts, shippingAddress, shippingMethod),
    customerEmail: String(customerEmail || '').trim() || null,
    autoFulfill: Boolean(autoFulfill),
    timeline: [
      {
        status: 'Confirmed',
        note: 'Order verified and stock reserved automatically.',
        timestamp: ts,
        automated: true,
      },
    ],
    emailNotifications: [],
  };
}

export function ensureOrderLogistics(order) {
  if (!order || order.trackingNumber) return order;
  const defaults = buildOrderLogistics({
    orderId: order.id,
    shippingAddress: order.shippingAddress,
    shippingMethod: order.shippingMethod,
    customerEmail: order.customerEmail,
    autoFulfill: order.autoFulfill ?? true,
    createdAt: order.createdAt,
  });
  return { ...defaults, ...order };
}

export async function applyOrderStatusTransition({
  order,
  nextStatus,
  note,
  automated = false,
  autoFulfill,
  customerEmail,
  customTransport,
  notify = true,
}) {
  const target = ensureOrderLogistics(order);
  const now = new Date().toISOString();

  if (typeof autoFulfill === 'boolean') {
    target.autoFulfill = autoFulfill;
  }
  if (customerEmail !== undefined) {
    target.customerEmail = String(customerEmail || '').trim() || null;
  }

  let statusChanged = false;
  if (nextStatus && nextStatus !== target.status) {
    target.status = nextStatus;
    target.timeline = Array.isArray(target.timeline) ? target.timeline : [];
    target.timeline.push({
      status: nextStatus,
      note:
        note ||
        (nextStatus === 'Packed'
          ? 'Packed and quality-checked for dispatch.'
          : nextStatus === 'Shipped'
          ? `Dispatched via ${target.carrier} (${target.trackingNumber}).`
          : nextStatus === 'Delivered'
          ? 'Delivered to customer destination.'
          : 'Order confirmed.'),
      timestamp: now,
      automated: Boolean(automated),
    });
    statusChanged = true;
  }

  let emailResult = null;
  if (notify && (statusChanged || target.customerEmail) && nextStatus) {
    emailResult = await sendOrderStatusGmail({
      order: target,
      recipientEmail: target.customerEmail,
      customTransport,
    });
    target.emailNotifications = Array.isArray(target.emailNotifications)
      ? target.emailNotifications
      : [];
    target.emailNotifications.push(emailResult);
  }

  return { order: target, statusChanged, emailResult };
}

export async function runAutomatedFulfilmentCycle({
  orders,
  customTransport,
  forceAdvance = true,
  nowMs = Date.now(),
} = {}) {
  const progressed = [];
  const emailLogs = [];

  for (let i = 0; i < orders.length; i++) {
    const order = ensureOrderLogistics(orders[i]);
    orders[i] = order;
    if (order.autoFulfill === false) continue;

    const currentIdx = ORDER_STATUS_SEQUENCE.indexOf(order.status);
    if (currentIdx === -1 || currentIdx >= ORDER_STATUS_SEQUENCE.length - 1) continue;

    let shouldAdvance = Boolean(forceAdvance);
    if (!forceAdvance) {
      const lastEventTs =
        order.timeline?.[order.timeline.length - 1]?.timestamp || order.createdAt;
      const elapsedMin = (nowMs - Date.parse(lastEventTs || '')) / 60000;
      if (order.status === 'Confirmed' && elapsedMin >= 5) shouldAdvance = true;
      else if (order.status === 'Packed' && elapsedMin >= 30) shouldAdvance = true;
      else if (order.status === 'Shipped' && elapsedMin >= 180) shouldAdvance = true;
    }

    if (!shouldAdvance) continue;

    const nextStatus = ORDER_STATUS_SEQUENCE[currentIdx + 1];
    const { order: updated, emailResult } = await applyOrderStatusTransition({
      order,
      nextStatus,
      automated: true,
      note: `Automated fulfilment progressed order to ${nextStatus}.`,
      customTransport,
    });
    orders[i] = updated;
    progressed.push({ orderId: updated.id, status: updated.status, emailSent: Boolean(emailResult?.sent) });
    if (emailResult) emailLogs.push(emailResult);
  }

  return { progressed, emailLogs };
}

export function createExportMediaSignature(mediaPath) {
  return crypto
    .createHmac('sha256', getAuthSecret())
    .update(String(mediaPath || ''))
    .digest('base64url');
}

export function verifyExportMediaSignature(mediaPath, sig) {
  const cleanSig = String(sig || '').trim();
  if (!mediaPath || !cleanSig) return false;
  const expected = createExportMediaSignature(mediaPath);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(cleanSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
