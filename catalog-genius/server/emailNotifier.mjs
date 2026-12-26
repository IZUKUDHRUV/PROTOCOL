import tls from 'node:tls';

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
        `• ${i.title} × ${i.quantity} — ₹${(Number(i.lineTotalCents || 0) / 100).toLocaleString('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
    )
    .join('\n');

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
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e5e5e5;">${String(i.title || '')} × ${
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
      <p style="margin-top:0;">Hi ${order.shippingName || order.username || 'Customer'},</p>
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
        <tr>
          <td style="padding:12px 0;font-weight:bold;">Total</td>
          <td style="padding:12px 0;font-weight:bold;text-align:right;font-family:monospace;">₹${totalInr}</td>
        </tr>
      </table>
      <p style="font-size:12px;color:#57534e;">Shipping address: ${order.shippingAddress}</p>
    </div>
  </div>`;

  return { subject, text, html };
}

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
