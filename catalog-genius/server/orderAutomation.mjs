import crypto from 'node:crypto';
import { sendOrderStatusGmail } from './emailNotifier.mjs';

export const ORDER_STATUS_SEQUENCE = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

export function computeEstimatedDeliveryDate(baseIso, shippingAddress = '') {
  const days = /express/i.test(shippingAddress) ? 2 : 5;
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
  customerEmail = '',
  autoFulfill = true,
  createdAt,
}) {
  const ts = createdAt || new Date().toISOString();
  const carrier = /express/i.test(shippingAddress) ? 'BlueDart Priority' : 'Delhivery Express';
  const trackingSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return {
    trackingNumber: `CG-TRK-${orderId.replace(/^ORD-/, '')}-${trackingSuffix}`,
    carrier,
    estimatedDelivery: computeEstimatedDeliveryDate(ts, shippingAddress),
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
  if ((statusChanged || target.customerEmail) && nextStatus) {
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

export function servePublishedProductImage({ res, product, imageId }) {
  if (!product || !product.isPublished) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Published product media not found.' }));
    return true;
  }

  const images = Array.isArray(product.images) ? product.images : [];
  const img = images.find((entry) => entry && entry.id === imageId);
  if (!img || !img.url) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Product image not found.' }));
    return true;
  }

  const dataMatch = /^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(img.url).trim());
  if (!dataMatch) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Image is not inline data.' }));
    return true;
  }

  const mime = dataMatch[1].toLowerCase();
  const buf = Buffer.from(dataMatch[2].replace(/\s+/g, ''), 'base64');
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': String(buf.length),
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(buf);
  return true;
}
