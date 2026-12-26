import crypto from 'node:crypto';
import {
  buildGmailOAuthUrl,
  buildShopifyEventEmail,
  DEFAULT_GMAIL_PREFERENCES,
  exchangeGmailOAuthCode,
  getGmailConfigStatus,
  getGmailOAuthEnvConfig,
  mapShopifyWebhookTopic,
  sendRawGmailNotification,
  verifyShopifyWebhookHmac,
} from './emailNotifier.mjs';

export function createSqliteGmailStore(db) {
  const getSetting = (key, fallback) => {
    const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return fallback;
    }
  };
  const setSetting = (key, value) => {
    db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    ).run(key, JSON.stringify(value), new Date().toISOString());
  };

  return {
    getOAuth: () => getSetting('gmail_oauth', null),
    setOAuth: (oauth) => setSetting('gmail_oauth', oauth),
    getPreferences: () => {
      const saved = getSetting('gmail_preferences', DEFAULT_GMAIL_PREFERENCES);
      return {
        ...DEFAULT_GMAIL_PREFERENCES,
        ...saved,
        events: { ...DEFAULT_GMAIL_PREFERENCES.events, ...(saved?.events || {}) },
      };
    },
    setPreferences: (prefs) => setSetting('gmail_preferences', prefs),
    findLogByEventKey: (eventKey) => {
      const row = db
        .prepare('SELECT * FROM gmail_delivery_logs WHERE event_key = ?')
        .get(eventKey);
      if (!row) return null;
      return {
        id: row.id,
        eventKey: row.event_key,
        eventType: row.event_type,
        recipient: row.recipient,
        subject: row.subject,
        payload: JSON.parse(row.payload_json || '{}'),
        sent: Boolean(row.sent),
        provider: row.provider,
        error: row.error_text || null,
        attempts: row.attempts,
        timestamp: row.updated_at,
      };
    },
    findLogById: (id) => {
      const row = db.prepare('SELECT * FROM gmail_delivery_logs WHERE id = ?').get(id);
      if (!row) return null;
      return {
        id: row.id,
        eventKey: row.event_key,
        eventType: row.event_type,
        recipient: row.recipient,
        subject: row.subject,
        payload: JSON.parse(row.payload_json || '{}'),
        sent: Boolean(row.sent),
        provider: row.provider,
        error: row.error_text || null,
        attempts: row.attempts,
        timestamp: row.updated_at,
      };
    },
    listLogs: () =>
      db
        .prepare('SELECT * FROM gmail_delivery_logs ORDER BY created_at DESC LIMIT 30')
        .all()
        .map((row) => ({
          id: row.id,
          eventKey: row.event_key,
          eventType: row.event_type,
          recipient: row.recipient,
          subject: row.subject,
          sent: Boolean(row.sent),
          provider: row.provider,
          error: row.error_text || null,
          attempts: row.attempts,
          timestamp: row.updated_at,
        })),
    upsertLog: (entry) => {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO gmail_delivery_logs (
          id, event_key, event_type, recipient, subject, payload_json, sent, provider, error_text, attempts, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          sent = excluded.sent,
          provider = excluded.provider,
          error_text = excluded.error_text,
          attempts = excluded.attempts,
          updated_at = excluded.updated_at`
      ).run(
        entry.id,
        entry.eventKey,
        entry.eventType,
        entry.recipient,
        entry.subject,
        JSON.stringify(entry.payload || {}),
        entry.sent ? 1 : 0,
        entry.provider,
        entry.error || null,
        entry.attempts || 1,
        entry.createdAt || now,
        now
      );
    },
  };
}

export function createStateGmailStore(state, persistFn) {
  if (!state.gmail) {
    state.gmail = {
      oauth: null,
      preferences: DEFAULT_GMAIL_PREFERENCES,
      logs: [],
    };
  }
  return {
    getOAuth: () => state.gmail?.oauth || null,
    setOAuth: async (oauth) => {
      state.gmail.oauth = oauth;
      await persistFn();
    },
    getPreferences: () => ({
      ...DEFAULT_GMAIL_PREFERENCES,
      ...(state.gmail?.preferences || {}),
      events: {
        ...DEFAULT_GMAIL_PREFERENCES.events,
        ...(state.gmail?.preferences?.events || {}),
      },
    }),
    setPreferences: async (prefs) => {
      state.gmail.preferences = prefs;
      await persistFn();
    },
    findLogByEventKey: (eventKey) =>
      (state.gmail.logs || []).find((l) => l.eventKey === eventKey) || null,
    findLogById: (id) => (state.gmail.logs || []).find((l) => l.id === id) || null,
    listLogs: () => (state.gmail.logs || []).slice(0, 30),
    upsertLog: async (entry) => {
      const idx = (state.gmail.logs || []).findIndex((l) => l.id === entry.id);
      if (idx >= 0) {
        state.gmail.logs[idx] = { ...entry, timestamp: new Date().toISOString() };
      } else {
        state.gmail.logs.unshift({ ...entry, timestamp: new Date().toISOString() });
        state.gmail.logs = state.gmail.logs.slice(0, 50);
      }
      await persistFn();
    },
  };
}

export async function dispatchShopifyGmailEvent({
  gmailStore,
  eventType,
  eventKey,
  payload = {},
  customTransport = null,
}) {
  const prefs = gmailStore.getPreferences();
  const oauthState = gmailStore.getOAuth();

  if (eventKey) {
    const existing = gmailStore.findLogByEventKey(eventKey);
    if (existing) {
      return { deduplicated: true, log: existing };
    }
  }

  const recipient = String(
    prefs.recipientEmail || oauthState?.email || getGmailConfigStatus().user || ''
  ).trim();
  const { subject, text, html } = buildShopifyEventEmail({ eventType, payload });
  const id = `gm-${crypto.randomBytes(5).toString('hex')}`;
  const uniqueKey =
    eventKey ||
    `${eventType}:${payload?.id || payload?.order_number || crypto.randomBytes(4).toString('hex')}`;

  if (!prefs.enabled || prefs.events?.[eventType] === false) {
    const skipped = {
      id,
      eventKey: uniqueKey,
      eventType,
      recipient: recipient || 'disabled',
      subject,
      payload,
      sent: false,
      provider: 'skipped-by-preference',
      error: `Notifications for "${eventType}" are disabled in merchant preferences.`,
      attempts: 1,
      createdAt: new Date().toISOString(),
    };
    await gmailStore.upsertLog(skipped);
    return { deduplicated: false, log: skipped };
  }

  const res = await sendRawGmailNotification({
    recipient,
    subject,
    text,
    html,
    oauthState,
    customTransport,
  });

  const entry = {
    id,
    eventKey: uniqueKey,
    eventType,
    recipient: recipient || 'unconfigured',
    subject,
    payload,
    sent: Boolean(res.sent),
    provider: res.provider,
    error: res.sent ? null : res.reason || 'Delivery failed',
    attempts: 1,
    createdAt: new Date().toISOString(),
  };
  await gmailStore.upsertLog(entry);
  return { deduplicated: false, log: entry };
}

export async function buildGmailSettingsSnapshot(gmailStore, origin = '') {
  const oauthEnv = getGmailOAuthEnvConfig(origin);
  const smtp = getGmailConfigStatus();
  const oauth = gmailStore.getOAuth();
  return {
    oauthConfigured: oauthEnv.oauthConfigured,
    oauthConnected: Boolean(oauth?.accessToken),
    oauthEmail: oauth?.email || null,
    smtpConfigured: smtp.configured,
    smtpUser: smtp.user,
    preferences: gmailStore.getPreferences(),
    deliveryLogs: gmailStore.listLogs(),
  };
}

export {
  buildGmailOAuthUrl,
  exchangeGmailOAuthCode,
  mapShopifyWebhookTopic,
  sendRawGmailNotification,
  verifyShopifyWebhookHmac,
  buildShopifyEventEmail,
};
