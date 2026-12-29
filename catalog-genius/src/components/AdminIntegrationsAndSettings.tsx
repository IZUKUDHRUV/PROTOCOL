import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Globe,
  Loader2,
  Mail,
  Monitor,
  Moon,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  Unlink,
} from 'lucide-react';
import { api } from '../api/client';
import { AdminUserRecord, AuthUser, GmailSettingsState, StudioConfig } from '../types/catalog';
import type { Integration } from '../types/integration';
import type { McpServerInfo } from '../types/developer';
import { CheckoutSettingsPanel } from './CheckoutSettingsPanel';
import { ThemePreference, useThemeMode } from './ThemeToggle';

interface IntegrationsProps {
  onOpenShopifyExport: () => void;
  onSelectProduct?: (id: string) => void;
  onToast: (msg: string) => void;
}

const EVENT_LABELS: Array<{
  key: keyof GmailSettingsState['preferences']['events'];
  label: string;
}> = [
  { key: 'new_order', label: 'New order received' },
  { key: 'order_paid', label: 'Order paid' },
  { key: 'order_fulfilled', label: 'Order fulfilled' },
  { key: 'order_cancelled', label: 'Order cancelled' },
  { key: 'refund_issued', label: 'Refund initiated / completed' },
];

const CONNECTOR_STATUS: Record<Integration['status'], { label: string; className: string }> = {
  off: { label: 'Switched off', className: 'text-muted' },
  not_configured: { label: 'Not configured', className: 'text-muted' },
  built_in: { label: 'Built in', className: 'text-espresso' },
  configured: { label: 'Configured, not tested', className: 'text-warning' },
  connected: { label: 'Connected', className: 'text-success' },
  error: { label: 'Error', className: 'text-danger' },
};

export const AdminIntegrationsPanel: React.FC<IntegrationsProps> = ({
  onOpenShopifyExport,
  onSelectProduct,
  onToast,
}) => {
  const [gmail, setGmail] = useState<GmailSettingsState | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [testingEvt, setTestingEvt] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [recipientDraft, setRecipientDraft] = useState('');
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [mcpInfo, setMcpInfo] = useState<McpServerInfo | null>(null);
  const [connectors, setConnectors] = useState<Integration[]>([]);
  const [testingConnector, setTestingConnector] = useState<string | null>(null);
  const [integrationLogs, setIntegrationLogs] = useState<
    Array<{ id: string; timestamp: string; integrationId: string; action: string; status: string; detail: string }>
  >([]);
  const [matchSku, setMatchSku] = useState('');
  const [matchName, setMatchName] = useState('');
  const [matchImage, setMatchImage] = useState('');
  const [matching, setMatching] = useState(false);
  const [matchResult, setMatchResult] = useState<{
    matches: Array<{
      productId: string;
      title: string;
      sku: string;
      thumbnail: string;
      confidence: number;
      matchReason: string;
    }>;
    requiresManualSelection: boolean;
    message: string;
  } | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const s = await api.getGmailSettings();
      setGmail(s);
      setRecipientDraft(s.preferences.recipientEmail || s.oauthEmail || s.smtpUser || '');
      api.getMcpServerInfo().then(setMcpInfo).catch(() => null);
      api
        .getMcpIntegrations()
        .then((m) => {
          setConnectors(m.integrations || []);
          setIntegrationLogs(m.logs || []);
        })
        .catch(() => null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load Gmail settings.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/webhooks/shopify/orders`
      : 'https://catalog-genius.vercel.app/api/webhooks/shopify/orders';

  const handleSavePrefs = async (nextPrefs?: Partial<GmailSettingsState['preferences']>) => {
    if (!gmail || savingPrefs) return;
    setSavingPrefs(true);
    try {
      const updated = await api.updateGmailPreferences({
        enabled: gmail.preferences.enabled,
        recipientEmail: recipientDraft.trim(),
        events: gmail.preferences.events,
        ...(nextPrefs || {}),
      });
      setGmail(updated);
      onToast('Saved Gmail notification preferences.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleConnectOAuth = async () => {
    try {
      const res = await api.startGmailOAuth();
      window.location.href = res.authUrl;
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gmail OAuth requires server configuration.');
    }
  };

  const handleDisconnectOAuth = async () => {
    try {
      const updated = await api.disconnectGmail();
      setGmail(updated);
      onToast('Disconnected Gmail OAuth account.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to disconnect Gmail.');
    }
  };

  const handleTestEvent = async (eventType: string) => {
    setTestingEvt(eventType);
    try {
      const res = await api.sendTestGmailEvent(eventType);
      setGmail(res.settings);
      onToast(
        res.result.log.sent
          ? `Delivered test "${eventType}" Gmail alert to ${res.result.log.recipient}.`
          : `Logged "${eventType}" notification (${res.result.log.error || 'configure Gmail credentials for live send'}).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Test event failed.');
    } finally {
      setTestingEvt(null);
    }
  };

  const handleTestConnector = async (connector: Integration) => {
    setTestingConnector(connector.id);
    try {
      const res = await api.testMcpIntegration(connector.id);
      setConnectors((prev) => prev.map((x) => (x.id === connector.id ? res.integration : x)));
      setIntegrationLogs(res.logs || []);
      onToast(`${connector.name}: ${res.integration.message}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'The connection could not be tested.');
    } finally {
      setTestingConnector(null);
    }
  };

  const handleRetry = async (logId: string) => {
    setRetryingId(logId);
    try {
      const res = await api.retryGmailLog(logId);
      setGmail(res.settings);
      onToast('Retried Gmail notification delivery.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Shopify Webhook + Channels Summary */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-5 shadow-soft space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-lg text-espresso inline-flex items-center gap-2 font-medium tracking-tight">
              <Globe className="h-4 w-4" /> Shopify Store &amp; Webhooks
            </h3>
            <button
              type="button"
              onClick={onOpenShopifyExport}
              className="rounded-full border border-terracotta bg-terracotta px-3 py-1 text-xs font-medium text-white"
            >
              Open Exporter
            </button>
          </div>
          <p className="text-xs text-muted">
            Shopify remains the single source of truth for checkout, order tracking, payments, and inventory fulfilment. Register this HMAC-verified webhook URL in Shopify Admin → Settings → Notifications → Webhooks:
          </p>
          <div className="rounded-xl flex items-center gap-2 border border-line bg-canvas px-3 py-2 text-[11px] font-mono text-espresso">
            <span className="truncate flex-1">{webhookUrl}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(webhookUrl);
                setCopiedWebhook(true);
                window.setTimeout(() => setCopiedWebhook(false), 1800);
              }}
              className="shrink-0 text-espresso hover:underline inline-flex items-center gap-1"
            >
              <Copy className="h-3 w-3" />
              {copiedWebhook ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5 shadow-soft space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-lg text-espresso inline-flex items-center gap-2 font-medium tracking-tight">
              <FileSpreadsheet className="h-4 w-4" /> WooCommerce Export Integration
            </h3>
            <button
              type="button"
              onClick={onOpenShopifyExport}
              className="rounded-full border border-line px-3 py-1 text-xs font-medium"
            >
              Open Exporter
            </button>
          </div>
          <p className="text-xs text-muted">
            Send products with their sizes, colours, SKUs and stock straight to your store with a WooCommerce API key, or download an import file.
          </p>
        </div>
      </div>

      {/* Gmail OAuth + Notification Preferences + Delivery Log */}
      <div className="rounded-xl border border-line bg-surface p-5 shadow-soft space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sandstone text-espresso shrink-0">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                Seller Gmail Notifications (Shopify Order Events)
              </h2>
              <p className="text-xs text-muted">
                Receive deduplicated seller email alerts when Shopify webhooks report order creation, payment, fulfilment, cancellation, or refunds.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {gmail?.oauthConnected ? (
              <button
                type="button"
                onClick={handleDisconnectOAuth}
                className="rounded-full inline-flex items-center gap-1.5 border border-danger-line bg-danger-tint px-3 py-1.5 text-[11px] font-medium text-danger"
              >
                <Unlink className="h-3.5 w-3.5" />
                Disconnect {gmail.oauthEmail || 'Gmail'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConnectOAuth}
                className="rounded-full inline-flex items-center gap-1.5 border border-terracotta bg-terracotta px-3.5 py-1.5 text-xs font-medium text-white"
              >
                <Mail className="h-3.5 w-3.5" />
                Connect Gmail OAuth
              </button>
            )}
            <button
              type="button"
              onClick={loadSettings}
              disabled={loading}
              className="rounded-full border border-line px-2.5 py-1.5 text-xs"
              aria-label="Refresh Gmail settings"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Status Bar */}
        {gmail && (
          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-xl border border-line bg-canvas p-3">
              <span className="text-[11px] uppercase text-muted">Gmail OAuth 2.0</span>
              <p className="mt-1 font-medium text-espresso">
                {gmail.oauthConnected
                  ? `Connected (${gmail.oauthEmail || 'OAuth Active'})`
                  : gmail.oauthConfigured
                  ? 'Ready — click Connect Gmail OAuth'
                  : 'Set GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET'}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-canvas p-3">
              <span className="text-[11px] uppercase text-muted">SMTP App Password Fallback</span>
              <p className="mt-1 font-medium text-espresso">
                {gmail.smtpConfigured ? `Active (${gmail.smtpUser})` : 'Not set (optional)'}
              </p>
            </div>
            <div className="rounded-xl border border-line bg-canvas p-3">
              <span className="text-[11px] uppercase text-muted">Deduplication</span>
              <p className="mt-1 font-medium text-success">
                Enforced via unique Shopify event key
              </p>
            </div>
          </div>
        )}

        {/* Preferences Form */}
        {gmail && (
          <div className="grid gap-4 lg:grid-cols-12 text-xs">
            <div className="rounded-xl lg:col-span-6 space-y-3 border border-line bg-canvas p-4">
              <label className="flex items-center justify-between gap-2 font-medium text-espresso cursor-pointer">
                <span>Enable Automated Seller Email Alerts</span>
                <input
                  type="checkbox"
                  checked={gmail.preferences.enabled}
                  onChange={(e) =>
                    setGmail({
                      ...gmail,
                      preferences: { ...gmail.preferences, enabled: e.target.checked },
                    })
                  }
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-[11px] uppercase tracking-widest text-muted">
                  Seller Notification Recipient Email
                </span>
                <input
                  type="email"
                  value={recipientDraft}
                  onChange={(e) => setRecipientDraft(e.target.value)}
                  placeholder="seller@yourbrand.com"
                  className="rounded-lg w-full border border-line bg-paper px-3 py-2 text-xs text-espresso"
                />
              </label>

              <div className="space-y-1.5 pt-1">
                <span className="block text-[11px] uppercase tracking-widest text-muted">
                  Subscribed Shopify Events
                </span>
                {EVENT_LABELS.map(({ key, label }) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-2 py-1 border-b border-line cursor-pointer text-espresso"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(gmail.preferences.events[key])}
                      onChange={(e) =>
                        setGmail({
                          ...gmail,
                          preferences: {
                            ...gmail.preferences,
                            events: { ...gmail.preferences.events, [key]: e.target.checked },
                          },
                        })
                      }
                    />
                  </label>
                ))}
              </div>

              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingPrefs}
                  onClick={() => void handleSavePrefs()}
                  className="rounded-full border border-terracotta bg-terracotta px-3.5 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {savingPrefs ? 'Saving…' : 'Save Notification Settings'}
                </button>
                <button
                  type="button"
                  disabled={testingEvt !== null}
                  onClick={() => void handleTestEvent('new_order')}
                  className="rounded-full inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs font-medium text-espresso hover:border-line-strong"
                >
                  {testingEvt ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Send Test Shopify Alert
                </button>
              </div>
            </div>

            {/* Delivery Log & Failed Retry */}
            <div className="rounded-xl lg:col-span-6 space-y-2.5 border border-line bg-canvas p-4">
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-medium uppercase tracking-widest text-espresso">
                  Notification Delivery History ({gmail.deliveryLogs.length})
                </h4>
              </div>
              {gmail.deliveryLogs.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">
                  No Shopify webhook or test email notifications dispatched yet.
                </p>
              ) : (
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {gmail.deliveryLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-line bg-surface p-2.5 space-y-1 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-espresso truncate">{log.subject}</span>
                        <span
                          className={`shrink-0 font-mono text-[11px] uppercase font-medium ${
                            log.sent ? 'text-success' : 'text-warning'
                          }`}
                        >
                          {log.sent ? 'Delivered' : 'Failed / Pending'}
                        </span>
                      </div>
                      <p className="text-muted">
                        To: {log.recipient} • Event: {log.eventType} • Attempts: {log.attempts} •{' '}
                        {log.provider}
                      </p>
                      {log.error && <p className="text-danger">{log.error}</p>}
                      {!log.sent && (
                        <button
                          type="button"
                          disabled={retryingId === log.id}
                          onClick={() => void handleRetry(log.id)}
                          className="rounded-full mt-1 inline-flex items-center gap-1 border border-line px-2 py-0.5 text-xs font-medium text-espresso hover:border-line-strong"
                        >
                          <RefreshCw className="h-3 w-3" />
                          {retryingId === log.id ? 'Retrying…' : 'Retry Delivery'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Catalog Genius MCP Server */}
      <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg text-espresso flex items-center gap-2 font-medium tracking-tight">
              <Globe className="h-4 w-4 text-terracotta-deep" /> Catalog Genius MCP Server (Streamable HTTP)
            </h3>
            <p className="text-xs text-muted mt-0.5">
              Connect AI assistants such as Claude or Cursor with an API key. Create keys for yourself and your clients under{' '}
              <a href="/developers" className="text-terracotta-deep underline">API Access</a>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const endpoint =
                mcpInfo?.endpoint ||
                `${typeof window !== 'undefined' ? window.location.origin : ''}/api/mcp`;
              const snippet = JSON.stringify(
                {
                  mcpServers: {
                    'catalog-genius': {
                      type: 'http',
                      url: endpoint,
                      headers: { Authorization: 'Bearer <YOUR_API_KEY>' },
                    },
                  },
                },
                null,
                2
              );
              navigator.clipboard?.writeText(snippet);
              setCopiedMcp(true);
              setTimeout(() => setCopiedMcp(false), 2000);
              onToast('MCP client config copied to clipboard.');
            }}
            className="rounded-xl inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-1.5 text-[11px] font-medium text-espresso hover:border-line-strong"
          >
            <Copy className="h-3.5 w-3.5" /> {copiedMcp ? 'Copied!' : 'Copy MCP Config'}
          </button>
        </div>

        <div className="rounded-xl border border-line bg-canvas px-3 py-2 text-[11px] font-mono text-muted">
          Endpoint: {mcpInfo?.endpoint || '/api/mcp'} • Protocol: {mcpInfo?.protocolVersions.join(', ') || 'not loaded'}
        </div>

        <div className="grid gap-2 sm:grid-cols-2 text-xs">
          {(mcpInfo?.tools || []).map((t) => (
            <div key={t.name} className="rounded-xl border border-line bg-canvas p-2.5">
              <p className="font-mono text-[11px] font-medium text-espresso">{t.name}</p>
              <p className="text-[11px] text-muted mt-0.5">{t.description}</p>
            </div>
          ))}
        </div>

        {/* Enable / Disable External Connectors */}
        {connectors.length > 0 && (
          <div className="pt-2 space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
              External Platform Connectors
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {connectors.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl flex items-center justify-between gap-3 border border-line bg-canvas p-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-espresso">{c.name}</p>
                    <p className="text-[11px] text-muted truncate">{c.description}</p>
                    <p className="text-[10px] text-muted mt-0.5">
                      Status: <span className={CONNECTOR_STATUS[c.status].className}>{CONNECTOR_STATUS[c.status].label}</span>
                      {c.lastTestedAt && ` • Last checked ${new Date(c.lastTestedAt).toLocaleString()}`}
                    </p>
                    {c.message && <p className="text-[11px] text-muted mt-0.5 break-words">{c.message}</p>}
                    {c.canTest && c.enabled && (
                      <button
                        type="button"
                        disabled={testingConnector !== null}
                        onClick={() => void handleTestConnector(c)}
                        className="rounded-full mt-1.5 inline-flex items-center gap-1 border border-line px-2.5 py-1 text-[11px] font-medium text-espresso hover:border-line-strong disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${testingConnector === c.id ? 'animate-spin' : ''}`} />
                        {testingConnector === c.id ? 'Testing…' : 'Test connection'}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.toggleMcpIntegration(c.id, !c.enabled);
                        setConnectors((prev) => prev.map((x) => (x.id === c.id ? res.integration : x)));
                        setIntegrationLogs(res.logs || []);
                        onToast(`${c.name} ${res.integration.enabled ? 'enabled' : 'disabled. Its tools are refused now'}.`);
                      } catch (err) {
                        onToast(err instanceof Error ? err.message : 'Unable to toggle connector.');
                      }
                    }}
                    className={`rounded-full shrink-0 border px-3 py-1.5 text-xs font-medium ${
                      c.enabled
                        ? 'border-success-line text-success'
                        : 'border-line text-muted hover:text-espresso'
                    }`}
                  >
                    {c.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Smart Product Identification */}
        <div className="rounded-xl border border-line bg-canvas p-4 space-y-3">
          <div>
            <h4 className="text-xs font-medium uppercase tracking-widest text-espresso">
              Smart Product Identification
            </h4>
            <p className="text-[11px] text-muted">
              Match by SKU, product name, or uploaded image before modifying catalog items. Uncertain matches require manual confirmation.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-3 text-xs">
            <input
              type="text"
              value={matchSku}
              onChange={(e) => setMatchSku(e.target.value)}
              placeholder="SKU / Product ID / Barcode"
              className="rounded-lg border border-line bg-paper px-3 py-2 text-espresso"
            />
            <input
              type="text"
              value={matchName}
              onChange={(e) => setMatchName(e.target.value)}
              placeholder="Product name keywords"
              className="rounded-lg border border-line bg-paper px-3 py-2 text-espresso"
            />
            <div className="flex gap-2">
              <label className="rounded-full inline-flex cursor-pointer items-center border border-line bg-surface px-3 py-2 text-[11px] text-espresso">
                {matchImage ? 'Image Set' : 'Match Image'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      if (typeof reader.result === 'string') setMatchImage(reader.result);
                    };
                    reader.readAsDataURL(f);
                  }}
                />
              </label>
              <button
                type="button"
                disabled={matching || (!matchSku.trim() && !matchName.trim() && !matchImage)}
                onClick={async () => {
                  setMatching(true);
                  try {
                    const res = await api.smartMatchProducts({
                      sku: matchSku,
                      productId: matchSku,
                      barcode: matchSku,
                      name: matchName,
                      imageDataUrl: matchImage || undefined,
                    });
                    setMatchResult(res);
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Smart match failed.');
                  } finally {
                    setMatching(false);
                  }
                }}
                className="rounded-full flex-1 border border-terracotta bg-terracotta px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
              >
                {matching ? 'Matching...' : 'Identify'}
              </button>
            </div>
          </div>

          {matchResult && (
            <div className="space-y-2 pt-1 text-xs">
              <p className="text-[11px] text-muted">{matchResult.message}</p>
              {matchResult.matches.map((m) => (
                <div
                  key={m.productId}
                  className="rounded-xl flex items-center justify-between gap-3 border border-line bg-surface p-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {m.thumbnail ? (
                      <img src={m.thumbnail} alt={m.title} className="h-10 w-10 object-cover border border-line" />
                    ) : (
                      <div className="rounded-xl h-10 w-10 border border-line bg-canvas" />
                    )}
                    <div className="min-w-0">
                      <p className="font-medium text-espresso truncate">{m.title}</p>
                      <p className="text-[10px] text-muted">
                        {m.confidence}% confidence • {m.matchReason}
                      </p>
                    </div>
                  </div>
                  {onSelectProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProduct(m.productId);
                        onToast(`Confirmed match: ${m.title}`);
                      }}
                      className="rounded-full shrink-0 border border-espresso px-3 py-1.5 text-xs font-medium text-espresso hover:bg-terracotta hover:text-white"
                    >
                      Confirm &amp; Open
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Integration Logs */}
        {integrationLogs.length > 0 && (
          <div className="rounded-xl border border-line bg-canvas p-3 space-y-1.5">
            <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
              Recent MCP &amp; Integration Logs
            </p>
            <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] font-mono text-muted">
              {integrationLogs.slice(0, 8).map((l) => (
                <div key={l.id}>
                  [{new Date(l.timestamp).toLocaleTimeString()}] {l.integrationId} • {l.action} — {l.detail}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface SettingsPanelProps {
  currentUser: AuthUser;
  users: AdminUserRecord[];
  onUpdateUserRole: (userId: number, role: 'admin' | 'user') => void;
  onDeleteUser: (userId: number) => void;
  onRequestDeleteUserConfirm: (u: AdminUserRecord) => void;
}

export const AdminSettingsPanel: React.FC<SettingsPanelProps> = ({
  currentUser,
  users,
  onUpdateUserRole,
  onRequestDeleteUserConfirm,
}) => {
  const { preference, setTheme } = useThemeMode();
  const [studioCfg, setStudioCfg] = useState<StudioConfig | null>(null);
  const [healthInfo, setHealthInfo] = useState<{
    storageMode?: string;
    kvWarning?: string | null;
  } | null>(null);
  const [userQuery, setUserQuery] = useState('');

  useEffect(() => {
    api
      .studioConfig()
      .then((c) => setStudioCfg(c))
      .catch(() => setStudioCfg(null));
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setHealthInfo(h))
      .catch(() => {});
  }, []);

  const filteredUsers = users.filter((u) => {
    if (!userQuery.trim()) return true;
    const q = userQuery.toLowerCase();
    return u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-line bg-surface p-5 shadow-soft space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sandstone text-espresso shrink-0">
            <Settings className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">Application Settings &amp; Theme</h2>
            <p className="text-xs text-muted">
              Configure Light / Dark / System theme, server AI readiness, and user role access.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2 text-xs">
          <div className="rounded-xl border border-line bg-canvas p-4 space-y-3">
            <span className="text-[11px] font-medium uppercase tracking-widest text-espresso">
              Appearance Theme Mode
            </span>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'dark' as ThemePreference, label: 'Dark Mode', Icon: Moon },
                { id: 'light' as ThemePreference, label: 'Light Mode', Icon: Sun },
                { id: 'system' as ThemePreference, label: 'System Auto', Icon: Monitor },
              ].map(({ id, label, Icon }) => {
                const active = preference === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTheme(id)}
                    className={`rounded-xl flex flex-col items-center gap-1.5 border py-3 px-2 text-xs font-medium transition ${
                      active
                        ? 'border-line-strong bg-sandstone text-espresso'
                        : 'border-line bg-surface text-muted hover:text-espresso'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-canvas p-4 space-y-2">
            <span className="text-[11px] font-medium uppercase tracking-widest text-espresso">
              Backend AI &amp; Storage Status
            </span>
            {studioCfg ? (
              <div className="space-y-1 text-[11px] text-muted">
                <p className="inline-flex items-center gap-1.5 text-espresso">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  AI Image Engine: {studioCfg.imageModel} ({studioCfg.configured ? 'Configured' : 'API Key Needed'})
                </p>
                <p>Multimodal Fidelity / Screening: {studioCfg.reviewModel}</p>
                <p>
                  Storage Mode: {healthInfo?.storageMode || studioCfg.storage.label}
                </p>
                {healthInfo?.kvWarning && (
                  <p className="rounded-xl mt-1.5 border border-gold bg-gold-tint p-2 text-[10px] text-warning">
                    KV Fallback Active: {healthInfo.kvWarning}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-muted">Checking backend configuration…</p>
            )}
          </div>
        </div>
      </div>

      <CheckoutSettingsPanel />

      {/* User Accounts Table */}
      <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="font-serif text-2xl text-espresso inline-flex items-center gap-2 font-medium tracking-tight">
              <ShieldCheck className="h-4 w-4" /> Workspace Accounts &amp; Roles
            </h2>
            <p className="text-xs text-muted">Manage shopper and admin roles.</p>
          </div>
          <input
            type="search"
            value={userQuery}
            onChange={(e) => setUserQuery(e.target.value)}
            placeholder="Search users…"
            className="w-full sm:w-52 rounded-lg border border-line bg-paper px-3 py-1.5 text-xs focus:border-terracotta focus:outline-none"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-canvas text-[11px] font-medium uppercase tracking-widest text-muted">
              <tr>
                <th className="px-4 py-2.5">User</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Created</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredUsers.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-espresso">{u.displayName}</span>{' '}
                      <span className="font-mono text-[11px] text-muted">@{u.username}</span>
                      {isSelf && (
                        <span className="ml-1.5 rounded-full bg-success-tint px-1.5 py-0.5 text-[10px] font-medium text-success">
                          You
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        disabled={isSelf}
                        value={u.role}
                        onChange={(e) =>
                          onUpdateUserRole(u.id, e.target.value as 'admin' | 'user')
                        }
                        className="rounded-lg border border-line bg-paper px-2 py-1 text-[11px] font-medium disabled:opacity-60"
                      >
                        <option value="user">user</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5 text-[11px] text-muted">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() => onRequestDeleteUserConfirm(u)}
                        aria-label={`Delete ${u.username}`}
                        className="rounded-full border border-line p-1 text-muted hover:text-danger disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
