import crypto from 'node:crypto';
import tls from 'node:tls';

export const DEFAULT_GMAIL_PREFERENCES = {
  enabled: true,
  recipientEmail: '',
  events: {
    new_order: true,
    order_paid: true,
    order_fulfilled: true,
    order_cancelled: true,
    refund_issued: true,
  },
};

export function getGmailOAuthEnvConfig(origin = '') {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || process.env.GMAIL_CLIENT_ID || '').trim();
  const clientSecret = String(
    process.env.GOOGLE_CLIENT_SECRET || process.env.GMAIL_CLIENT_SECRET || ''
  ).trim();
  const redirectUri = String(
    process.env.GMAIL_REDIRECT_URI ||
      (origin ? `${origin.replace(/\/$/, '')}/api/admin/gmail/oauth/callback` : '')
  ).trim();
  return {
    oauthConfigured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

export function buildGmailOAuthUrl({ origin = '', stateToken = '' } = {}) {
  const cfg = getGmailOAuthEnvConfig(origin);
  if (!cfg.oauthConfigured) {
    throw Object.assign(
      new Error('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server environment to connect Gmail via OAuth.'),
      { statusCode: 400 }
    );
  }
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: 'https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email',
    state: stateToken || 'catalog-genius',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGmailOAuthCode({ code, origin = '' }) {
  const cfg = getGmailOAuthEnvConfig(origin);
  if (!cfg.oauthConfigured) {
    throw Object.assign(new Error('Google OAuth client credentials missing.'), { statusCode: 400 });
  }
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      redirect_uri: cfg.redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const tokens = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokens.access_token) {
    throw Object.assign(
      new Error(tokens.error_description || tokens.error || 'Failed to exchange Gmail OAuth code.'),
      { statusCode: 502 }
    );
  }

  let email = null;
  try {
    const profileRes = await fetch('https://oauth2.googleapis.com/userinfo/v2/me', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const profile = await profileRes.json();
    email = profile?.email || null;
  } catch {
    // Optional profile lookup
  }

  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || null,
    expiresAt: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    email,
  };
}

export function verifyShopifyWebhookHmac(rawBody, hmacHeader, secret = process.env.SHOPIFY_WEBHOOK_SECRET) {
  const cleanSecret = String(secret || '').trim();
  if (!cleanSecret) return { verified: false, skipped: true };
  if (!hmacHeader) return { verified: false, skipped: false };
  const digest = crypto
    .createHmac('sha256', cleanSecret)
    .update(rawBody || '', 'utf8')
    .digest('base64');
  try {
    const valid = crypto.timingSafeEqual(Buffer.from(digest), Buffer.from(String(hmacHeader)));
    return { verified: valid, skipped: false };
  } catch {
    return { verified: false, skipped: false };
  }
}

export function mapShopifyWebhookTopic(topic = '') {
  const t = String(topic || '').toLowerCase();
  if (t.includes('refund')) return 'refund_issued';
  if (t.includes('cancel')) return 'order_cancelled';
  if (t.includes('fulfill')) return 'order_fulfilled';
  if (t.includes('paid')) return 'order_paid';
  return 'new_order';
}

export function buildShopifyEventEmail({ eventType, payload = {} }) {
  const orderName = payload.name || `#${payload.order_number || payload.id || 'SHOPIFY'}`;
  const total = payload.total_price ? `${payload.total_price} ${payload.currency || 'INR'}` : '';
  const customer =
    payload.customer?.first_name || payload.email || payload.contact_email || 'Customer';

  const titles = {
    new_order: `New Shopify Order ${orderName}`,
    order_paid: `Payment Confirmed for ${orderName}`,
    order_fulfilled: `Order ${orderName} Fulfilled`,
    order_cancelled: `Order ${orderName} Cancelled`,
    refund_issued: `Refund Processed for ${orderName}`,
  };

  const subject = `[Catalog Genius × Shopify] ${titles[eventType] || `Order Update ${orderName}`}`;
  const text = [
    `Shopify Store Event: ${titles[eventType] || eventType}`,
    `Order: ${orderName}`,
    total ? `Total: ${total}` : '',
    `Customer: ${customer}`,
    payload.financial_status ? `Financial Status: ${payload.financial_status}` : '',
    payload.fulfillment_status ? `Fulfillment Status: ${payload.fulfillment_status}` : '',
    '',
    'Shopify remains the source of truth for order state and fulfilment.',
  ]
    .filter(Boolean)
    .join('\n');

  const html = `
  <div style="font-family:Inter,Arial,sans-serif;max-width:540px;margin:0 auto;border:1px solid #262626;background:#ffffff;color:#111111;">
    <div style="background:#0a0a0a;color:#ffffff;padding:18px 22px;">
      <p style="margin:0;font-size:10px;letter-spacing:0.16em;text-transform:uppercase;color:#a1a1aa;">SHOPIFY STORE NOTIFICATION</p>
      <h2 style="margin:6px 0 0;font-size:18px;">${titles[eventType] || 'Shopify Order Update'}</h2>
    </div>
    <div style="padding:20px 22px;font-size:13px;line-height:1.6;">
      <p><strong>Order:</strong> ${orderName}</p>
      ${total ? `<p><strong>Amount:</strong> ${total}</p>` : ''}
      <p><strong>Customer:</strong> ${customer}</p>
      <p style="font-size:12px;color:#57534e;margin-top:14px;">Triggered automatically from your connected Shopify store events.</p>
    </div>
  </div>`;

  return { subject, text, html };
}

function encodeBase64(str) {
  return Buffer.from(String(str || ''), 'utf8').toString('base64');
}

function readSmtpResponse(socket, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('SMTP connection timed out.'));
    }, timeoutMs);

    function onData(chunk) {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      // Last line is complete if it ends with \r\n and has "NNN " (space after code, not dash)
      if (buffer.endsWith('\n')) {
        const nonEmpty = lines.filter(Boolean);
        const last = nonEmpty[nonEmpty.length - 1] || '';
        if (/^\d{3}\s/.test(last)) {
          cleanup();
          resolve({ code: Number(last.slice(0, 3)), raw: buffer.trim() });
        }
      }
    }

    function onError(err) {
      cleanup();
      reject(err);
    }

    function cleanup() {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
    }

    socket.on('data', onData);
    socket.on('error', onError);
  });
}

async function sendSmtpCommand(socket, command, expectedCodes) {
  if (command !== null) {
    socket.write(`${command}\r\n`);
  }
  const resp = await readSmtpResponse(socket);
  if (!expectedCodes.includes(resp.code)) {
    throw new Error(`SMTP ${resp.code}: ${resp.raw}`);
  }
  return resp;
}

export function getGmailConfigStatus() {
  const user = String(process.env.GMAIL_USER || '').trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  return {
    configured: Boolean(user && pass),
    user: user || null,
    host: String(process.env.SMTP_HOST || 'smtp.gmail.com').trim(),
    port: Number(process.env.SMTP_PORT || 465),
  };
}

export function buildOrderEmailContent({ order }) {
  const status = order.status || 'Confirmed';
  const tracking = order.trackingNumber || 'Pending assignment';
  const carrier = order.carrier || 'Catalog Genius Express';
  const totalInr = (Number(order.totalCents || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const subject = `[Catalog Genius] Order ${order.id} Update: ${status}`;

  const itemLines = (order.items || [])
    .map(
      (i) =>
        `• ${i.title}${i.option ? ` (${i.option})` : ''} × ${i.quantity} — ₹${(Number(i.lineTotalCents || 0) / 100).toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
    )
    .join('\n');

  const inr = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // Orders from before these were stored have only a total.
  const extras = [
    order.discountCents > 0 && [`Discount (${order.couponCode})`, `-${inr(order.discountCents)}`],
    Number.isInteger(order.shippingCents) && ['Shipping', order.shippingCents ? inr(order.shippingCents) : 'Free'],
    order.taxCents > 0 && [`Tax (${order.taxPercent}%)`, inr(order.taxCents)],
  ].filter(Boolean);

  const text = [
    `Hello ${order.shippingName || order.username || 'Customer'},`,
    '',
    `Your Catalog Genius order ${order.id} is now: ${status}.`,
    `Tracking Number: ${tracking} (${carrier})`,
    order.estimatedDelivery ? `Estimated Delivery: ${order.estimatedDelivery}` : '',
    '',
    'Items:',
    itemLines,
    '',
    ...extras.map(([label, amount]) => `${label}: ${amount}`),
    `Total: ₹${totalInr}`,
    `Shipping To: ${order.shippingAddress}`,
    '',
    'Thank you for shopping with Catalog Genius.',
  ]
    .filter(Boolean)
    .join('\n');

  const itemsHtml = (order.items || [])
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e5e5e5;">${escapeHtml(`${i.title || ''}${i.option ? ` (${i.option})` : ''}`)} × ${
          i.quantity
        }</td><td style="padding:8px 0;border-bottom:1px solid #e5e5e5;text-align:right;font-family:monospace;">₹${(
          Number(i.lineTotalCents || 0) / 100
        ).toFixed(2)}</td></tr>`
    )
    .join('');

  const html = `
  <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e5e5e5;background:#ffffff;color:#111111;">
    <div style="background:#0a0a0a;color:#ffffff;padding:20px 24px;">
      <p style="margin:0;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#a1a1aa;">CATALOG GENIUS DISPATCH</p>
      <h2 style="margin:6px 0 0;font-size:20px;">Order ${order.id} — ${status}</h2>
    </div>
    <div style="padding:24px;">
      <p style="margin-top:0;">Hi ${escapeHtml(order.shippingName || order.username || 'Customer')},</p>
      <p style="line-height:1.6;">Your order status has been updated to <strong>${status}</strong>.</p>
      <div style="background:#f8f7f3;border:1px solid #e4e0d8;padding:12px 16px;margin:16px 0;font-size:13px;">
        <div><strong>Tracking ID:</strong> <span style="font-family:monospace;">${tracking}</span></div>
        <div><strong>Carrier:</strong> ${carrier}</div>
        ${
          order.estimatedDelivery
            ? `<div><strong>Est. Delivery:</strong> ${order.estimatedDelivery}</div>`
            : ''
        }
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:16px 0;">
        ${itemsHtml}
        ${extras.map(([label, amount]) => `<tr><td style="padding:6px 0;">${label}</td><td style="padding:6px 0;text-align:right;font-family:monospace;">${amount}</td></tr>`).join('')}
        <tr>
          <td style="padding:12px 0;font-weight:bold;">Total</td>
          <td style="padding:12px 0;font-weight:bold;text-align:right;font-family:monospace;">₹${totalInr}</td>
        </tr>
      </table>
      <p style="font-size:12px;color:#57534e;">Shipping address: ${escapeHtml(order.shippingAddress)}</p>
    </div>
  </div>`;

  return { subject, text, html };
}

const escapeHtml = (value) =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function sendOrderStatusGmail({ order, recipientEmail, customTransport } = {}) {
  const recipient = String(recipientEmail || order?.customerEmail || '').trim();
  const timestamp = new Date().toISOString();
  const { subject, text, html } = buildOrderEmailContent({ order });

  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return {
      sent: false,
      configured: getGmailConfigStatus().configured,
      recipient: recipient || null,
      status: order?.status,
      subject,
      reason: 'No valid customer Gmail/email address supplied on order.',
      timestamp,
    };
  }

  if (typeof customTransport === 'function') {
    await customTransport({ to: recipient, subject, text, html, order });
    return {
      sent: true,
      configured: true,
      recipient,
      status: order?.status,
      subject,
      provider: 'custom-transport',
      timestamp,
    };
  }

  const cfg = getGmailConfigStatus();
  if (!cfg.configured) {
    return {
      sent: false,
      configured: false,
      recipient,
      status: order?.status,
      subject,
      provider: 'gmail-smtp',
      reason: 'Set GMAIL_USER and GMAIL_APP_PASSWORD in server env to deliver live Gmail updates.',
      timestamp,
    };
  }

  const fromHeader = String(process.env.EMAIL_FROM || `Catalog Genius <${cfg.user}>`).trim();
  const boundary = `cg-part-${Date.now().toString(36)}`;
  const mimeBody = [
    `From: ${fromHeader}`,
    `To: ${recipient}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    '',
    html,
    '',
    `--${boundary}--`,
    '.',
  ].join('\r\n');

  let socket;
  try {
    socket = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host });
    await new Promise((resolve, reject) => {
      socket.once('secureConnect', resolve);
      socket.once('error', reject);
    });

    await sendSmtpCommand(socket, null, [220]);
    await sendSmtpCommand(socket, 'EHLO catalog-genius.local', [250]);
    await sendSmtpCommand(socket, 'AUTH LOGIN', [334]);
    await sendSmtpCommand(socket, encodeBase64(cfg.user), [334]);
    await sendSmtpCommand(
      socket,
      encodeBase64(String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '')),
      [235]
    );
    await sendSmtpCommand(socket, `MAIL FROM:<${cfg.user}>`, [250]);
    await sendSmtpCommand(socket, `RCPT TO:<${recipient}>`, [250, 251]);
    await sendSmtpCommand(socket, 'DATA', [354]);
    await sendSmtpCommand(socket, mimeBody, [250]);
    await sendSmtpCommand(socket, 'QUIT', [221, 250]).catch(() => {});

    return {
      sent: true,
      configured: true,
      recipient,
      status: order?.status,
      subject,
      provider: 'gmail-smtp',
      timestamp,
    };
  } catch (err) {
    return {
      sent: false,
      configured: true,
      recipient,
      status: order?.status,
      subject,
      provider: 'gmail-smtp',
      reason: err instanceof Error ? err.message.slice(0, 180) : 'Gmail SMTP delivery failed.',
      timestamp,
    };
  } finally {
    if (socket && !socket.destroyed) {
      socket.end();
    }
  }
}

export async function sendRawGmailNotification({
  recipient,
  subject,
  text,
  html,
  oauthState = null,
  customTransport = null,
}) {
  const timestamp = new Date().toISOString();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return {
      sent: false,
      provider: 'none',
      reason: 'Missing valid recipient email address.',
      timestamp,
    };
  }

  if (typeof customTransport === 'function') {
    await customTransport({ to: recipient, subject, text, html });
    return { sent: true, provider: 'custom-transport', timestamp };
  }

  if (oauthState?.accessToken) {
    try {
      const boundary = `cg-oauth-${Date.now().toString(36)}`;
      const mime = [
        `From: ${oauthState.email || 'me'}`,
        `To: ${recipient}`,
        `Subject: ${subject}`,
        'MIME-Version: 1.0',
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        '',
        `--${boundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        '',
        text,
        '',
        `--${boundary}`,
        'Content-Type: text/html; charset="UTF-8"',
        '',
        html,
        '',
        `--${boundary}--`,
      ].join('\r\n');

      const rawEncoded = Buffer.from(mime, 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

      const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${oauthState.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw: rawEncoded }),
      });
      if (res.ok) {
        return { sent: true, provider: 'gmail-oauth', timestamp };
      }
      const errData = await res.json().catch(() => ({}));
      return {
        sent: false,
        provider: 'gmail-oauth',
        reason: errData?.error?.message || `Gmail API error (${res.status})`,
        timestamp,
      };
    } catch (err) {
      return {
        sent: false,
        provider: 'gmail-oauth',
        reason: err instanceof Error ? err.message : 'Gmail OAuth send error',
        timestamp,
      };
    }
  }

  const cfg = getGmailConfigStatus();
  if (!cfg.configured) {
    return {
      sent: false,
      provider: 'gmail-oauth',
      reason: 'Connect Gmail OAuth or configure GMAIL_USER & GMAIL_APP_PASSWORD in server environment.',
      timestamp,
    };
  }

  const res = await sendOrderStatusGmail({
    order: { id: 'SHOPIFY-EVT', status: 'Confirmed', items: [], shippingAddress: '', totalCents: 0 },
    recipientEmail: recipient,
  });
  return {
    sent: Boolean(res.sent),
    provider: res.provider || 'gmail-smtp',
    reason: res.reason || null,
    timestamp,
  };
}
