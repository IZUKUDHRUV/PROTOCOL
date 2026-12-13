import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Loader2,
  RefreshCw,
  Save,
  Search,
  Settings as SettingsIcon,
} from 'lucide-react';
import { api } from '../api/client';
import {
  ActivityLogRecord,
  AuthUser,
  ForensicsReport,
  MarketplaceStyleId,
  Order,
  ProductListing,
  StoreSettings,
} from '../types/catalog';

interface AnalyticsViewProps {
  products: ProductListing[];
  orders: Order[];
  forensicReports: ForensicsReport[];
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  products,
  orders,
  forensicReports,
}) => {
  const stats = useMemo(() => {
    const published = products.filter((p) => p.isPublished).length;
    const totalRevenueCents = orders.reduce((acc, o) => acc + Number(o.totalCents || 0), 0);
    const totalRevenue = totalRevenueCents / 100;
    const totalImages = products.reduce((acc, p) => acc + p.images.length, 0);
    const categoryCounts: Record<string, number> = {};
    for (const p of products) {
      const cat = p.generatedCategory || 'Uncategorized';
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    }
    const categories = Object.entries(categoryCounts).sort((a, b) => b[1] - a[1]);

    const authenticityCounts: Record<string, number> = {};
    for (const r of forensicReports) {
      const k = r.overallStatus || 'Inconclusive';
      authenticityCounts[k] = (authenticityCounts[k] || 0) + 1;
    }

    return {
      totalProducts: products.length,
      published,
      drafts: products.length - published,
      totalRevenue,
      totalImages,
      categories,
      authenticityBreakdown: Object.entries(authenticityCounts),
    };
  }, [products, orders, forensicReports]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
            Catalog Size
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#111827]">{stats.totalProducts}</p>
          <p className="mt-1 text-[11px] text-[#6B7280]">
            {stats.published} published • {stats.drafts} drafts
          </p>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
            Order Revenue
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#111827]">
            ₹{stats.totalRevenue.toLocaleString('en-IN')}
          </p>
          <p className="mt-1 text-[11px] text-[#6B7280]">{orders.length} recorded order(s)</p>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
            Catalog Media Assets
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#111827]">{stats.totalImages}</p>
          <p className="mt-1 text-[11px] text-[#6B7280]">Across active products</p>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
            Forensics Scans
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#111827]">
            {forensicReports.length}
          </p>
          <p className="mt-1 text-[11px] text-[#6B7280]">Persisted image checks</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#111827]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
              Products by Category (Live Data)
            </h3>
          </div>
          {stats.categories.length === 0 ? (
            <p className="text-xs text-[#6B7280]">No products created yet.</p>
          ) : (
            <div className="space-y-2.5">
              {stats.categories.map(([cat, count]) => {
                const pct = Math.round((count / Math.max(1, stats.totalProducts)) * 100);
                return (
                  <div key={cat} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#111827]">{cat}</span>
                      <span className="font-mono text-[#6B7280]">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#F3F4F6] overflow-hidden">
                      <div className="h-full bg-[#111827]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-4">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#DC2626]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
              Forensics Classification Breakdown
            </h3>
          </div>
          {stats.authenticityBreakdown.length === 0 ? (
            <p className="text-xs text-[#6B7280]">
              No images analysed yet. Run a scan in Authenticity &amp; Trust to populate live analytics.
            </p>
          ) : (
            <div className="space-y-2.5">
              {stats.authenticityBreakdown.map(([label, count]) => {
                const pct = Math.round((count / Math.max(1, forensicReports.length)) * 100);
                return (
                  <div key={label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[#111827]">{label}</span>
                      <span className="font-mono text-[#6B7280]">
                        {count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[#F3F4F6] overflow-hidden">
                      <div className="h-full bg-[#DC2626]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const ActivityHistoryView: React.FC = () => {
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listActivity();
      setLogs(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    if (!query.trim()) return logs;
    const q = query.toLowerCase();
    return logs.filter(
      (l) =>
        l.summary.toLowerCase().includes(q) ||
        l.actionType.toLowerCase().includes(q) ||
        l.actorUsername.toLowerCase().includes(q)
    );
  }, [logs, query]);

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F3F4F6] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <Activity className="h-4 w-4 text-[#111827]" />
          <div>
            <h2 className="text-sm font-bold text-[#111827]">Merchant Activity Audit Log</h2>
            <p className="text-xs text-[#6B7280]">
              Chronological record of products created, images analysed, batches completed, and exports synced.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter activity…"
              className="rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={load}
            className="rounded-lg border border-[#D1D5DB] p-1.5 hover:bg-[#F9FAFB]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-8 text-center text-xs text-[#6B7280]">
          {loading ? 'Loading activity logs…' : 'No activity recorded yet.'}
        </div>
      ) : (
        <ul className="divide-y divide-[#F3F4F6]">
          {filtered.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
              <div>
                <p className="font-semibold text-[#111827]">{item.summary}</p>
                <p className="font-mono text-[11px] text-[#6B7280]">
                  @{item.actorUsername} • {item.actionType}
                </p>
              </div>
              <span className="font-mono text-[11px] text-[#6B7280]">
                {new Date(item.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

interface SettingsViewProps {
  currentUser: AuthUser;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ currentUser, onToast }) => {
  const [settings, setSettings] = useState<StoreSettings>({
    merchantName: 'Catalog Genius Storefront',
    defaultCurrency: 'INR',
    defaultMarketplace: 'shopify',
    defaultImageRatio: '1:1',
    defaultExportFormat: 'shopify-csv',
    defaultLanguage: 'en',
  });
  const [credentials, setCredentials] = useState<{
    geminiConfigured: boolean;
    dashscopeConfigured: boolean;
    stockSearchConfigured: boolean;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getSettings()
      .then((res) => {
        setSettings(res.settings);
        setCredentials(res.credentials);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api.saveSettings(settings);
      setSettings(saved);
      onToast('Saved workspace & export preferences to database.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="max-w-3xl space-y-6 rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-card"
    >
      <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111827] text-white">
            <SettingsIcon className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#111827]">Workspace &amp; Export Settings</h2>
            <p className="text-xs text-[#6B7280]">
              Signed in as <strong>{currentUser.displayName}</strong> (@{currentUser.username} •{' '}
              {currentUser.role})
            </p>
          </div>
        </div>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-[#6B7280]" />}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
        <div>
          <label className="block font-semibold text-[#374151] mb-1">Merchant Display Name</label>
          <input
            type="text"
            value={settings.merchantName}
            onChange={(e) => setSettings((s) => ({ ...s, merchantName: e.target.value }))}
            className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2"
          />
        </div>

        <div>
          <label className="block font-semibold text-[#374151] mb-1">Default Marketplace Channel</label>
          <select
            value={settings.defaultMarketplace}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                defaultMarketplace: e.target.value as MarketplaceStyleId,
              }))
            }
            className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2"
          >
            <option value="shopify">Shopify</option>
            <option value="woocommerce">WooCommerce</option>
            <option value="amazon">Amazon India</option>
            <option value="flipkart">Flipkart</option>
            <option value="myntra">Myntra</option>
          </select>
        </div>

        <div>
          <label className="block font-semibold text-[#374151] mb-1">Default Studio Aspect Ratio</label>
          <select
            value={settings.defaultImageRatio}
            onChange={(e) => setSettings((s) => ({ ...s, defaultImageRatio: e.target.value }))}
            className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2"
          >
            <option value="1:1">1:1 Square Packshot</option>
            <option value="4:3">4:3 Marketplace Standard</option>
            <option value="3:4">3:4 Apparel Portrait</option>
          </select>
        </div>

        <div>
          <label className="block font-semibold text-[#374151] mb-1">Default Export Format</label>
          <select
            value={settings.defaultExportFormat}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                defaultExportFormat: e.target.value as StoreSettings['defaultExportFormat'],
              }))
            }
            className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2"
          >
            <option value="shopify-csv">Shopify Official CSV</option>
            <option value="woocommerce-csv">WooCommerce CSV</option>
            <option value="zip">Complete Catalogue ZIP</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 text-xs space-y-2">
        <p className="font-bold text-[#111827]">Server Security &amp; Key Isolation</p>
        <p className="text-[#4B5563]">
          All external API secrets (Gemini, Qwen, Shopify Admin Token, WooCommerce Keys) are configured exclusively in server environment variables or database credentials and are never bundled into frontend JavaScript.
        </p>
        {credentials && (
          <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
            <span className="rounded bg-white px-2 py-0.5 border border-[#E5E7EB]">
              GEMINI_API_KEY: {credentials.geminiConfigured ? 'Configured' : 'Not configured'}
            </span>
            <span className="rounded bg-white px-2 py-0.5 border border-[#E5E7EB]">
              DASHSCOPE_API_KEY: {credentials.dashscopeConfigured ? 'Configured' : 'Not configured'}
            </span>
            <span className="rounded bg-white px-2 py-0.5 border border-[#E5E7EB]">
              Stock Search API: {credentials.stockSearchConfigured ? 'Configured' : 'Not configured'}
            </span>
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-2 rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F2937] disabled:opacity-50"
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
        Save Preferences
      </button>
    </form>
  );
};
