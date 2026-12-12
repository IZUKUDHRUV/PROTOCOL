import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  ShoppingBag,
  Store,
  Unlink,
  UploadCloud,
} from 'lucide-react';
import { api } from '../api/client';
import { ProductListing, StoreIntegrationSummary } from '../types/catalog';

interface SalesChannelsViewProps {
  channel: 'shopify' | 'woocommerce';
  products: ProductListing[];
  onProductsChanged: () => void;
  onGoToExportCentre: () => void;
  onToast: (msg: string) => void;
}

export const SalesChannelsView: React.FC<SalesChannelsViewProps> = ({
  channel,
  products,
  onProductsChanged,
  onGoToExportCentre,
  onToast,
}) => {
  const [integration, setIntegration] = useState<StoreIntegrationSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Shopify credentials form (stored server-side only)
  const [storeDomain, setStoreDomain] = useState('');
  const [accessToken, setAccessToken] = useState('');

  // WooCommerce credentials form (stored server-side only)
  const [wooUrl, setWooUrl] = useState('');
  const [consumerKey, setConsumerKey] = useState('');
  const [consumerSecret, setConsumerSecret] = useState('');

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [publishStatus, setPublishStatus] = useState<'draft' | 'active'>('draft');

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listIntegrations();
      setIntegration(channel === 'shopify' ? res.shopify : res.woocommerce);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load channel connection status.');
    } finally {
      setLoading(false);
    }
  }, [channel]);

  useEffect(() => {
    loadState();
    setSelectedIds(products.slice(0, 10).map((p) => p.id));
  }, [loadState, products]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (channel === 'shopify') {
        const res = await api.connectShopify({ storeDomain, accessToken });
        setIntegration(res);
        setAccessToken('');
        onToast(`Verified & connected to Shopify store "${res.storeName || res.storeUrl}".`);
      } else {
        const res = await api.connectWooCommerce({
          storeUrl: wooUrl,
          consumerKey,
          consumerSecret,
        });
        setIntegration(res);
        setConsumerKey('');
        setConsumerSecret('');
        onToast(`Verified & connected to WooCommerce store "${res.storeUrl}".`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Store connection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      if (channel === 'shopify') {
        await api.disconnectShopify();
      } else {
        await api.disconnectWooCommerce();
      }
      setIntegration(null);
      onToast(`Disconnected ${channel === 'shopify' ? 'Shopify' : 'WooCommerce'} store.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportShopify = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.importShopifyProducts();
      onProductsChanged();
      onToast(`Imported ${res.importedCount} product(s) from Shopify into Catalog Genius.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Shopify import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (selectedIds.length === 0) {
      setError('Select at least one product to publish/export.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (channel === 'shopify') {
        const res = await api.exportShopifyConnected({
          productIds: selectedIds,
          publishStatus,
        });
        onToast(
          `Shopify sync: ${res.exported.length} exported, ${res.errors.length} failed.`
        );
      } else {
        const res = await api.exportWooCommerceConnected({
          productIds: selectedIds,
          publishStatus: publishStatus === 'active' ? 'publish' : 'draft',
        });
        onToast(
          `WooCommerce sync: ${res.exported.length} exported, ${res.errors.length} failed.`
        );
      }
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Channel export failed.');
    } finally {
      setBusy(false);
    }
  };

  const title = channel === 'shopify' ? 'Shopify Sales Channel' : 'WooCommerce Sales Channel';

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111827] text-white">
            {channel === 'shopify' ? (
              <ShoppingBag className="h-5 w-5" />
            ) : (
              <Store className="h-5 w-5" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-[#111827]">{title}</h2>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  integration?.connected
                    ? 'bg-[#ECFDF5] text-[#065F46]'
                    : 'bg-[#F3F4F6] text-[#4B5563]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    integration?.connected ? 'bg-[#10B981]' : 'bg-[#9CA3AF]'
                  }`}
                />
                {integration?.connected ? 'Connected' : 'Not Connected'}
              </span>
            </div>
            <p className="text-xs text-[#6B7280]">
              {channel === 'shopify'
                ? 'Authenticate against Shopify Admin API (2024-10) using server-side tokens to import & publish products.'
                : 'Authenticate against WooCommerce REST API v3 using Consumer Key/Secret stored securely on the backend.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onGoToExportCentre}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
        >
          <Download className="h-3.5 w-3.5" />
          Offline CSV Export Centre
        </button>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">{error}</p>
            <p className="mt-0.5 text-[11px]">
              Don&apos;t have live store API credentials right now? Use the validated CSV Export Centre instead — never simulated.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Connection Card */}
        <div className="lg:col-span-5 rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
              Store Credentials &amp; Health
            </h3>
            <button
              type="button"
              onClick={loadState}
              className="text-xs text-[#6B7280] hover:text-[#111827]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {integration?.connected ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[#065F46]">
                  <CheckCircle2 className="h-4 w-4" />
                  Live Store Verified
                </div>
                <p className="text-[#047857]">
                  Store: <strong>{integration.storeName || integration.storeUrl}</strong>
                </p>
                <p className="font-mono text-[11px] text-[#047857]">
                  URL: {integration.storeUrl}
                </p>
                <p className="font-mono text-[11px] text-[#047857]">
                  Server Credential: {integration.maskedCredential}
                </p>
                {integration.lastTestedAt && (
                  <p className="text-[10px] text-[#059669]">
                    Last verified: {new Date(integration.lastTestedAt).toLocaleString()}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {channel === 'shopify' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleImportShopify}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Import Products
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDisconnect}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2] disabled:opacity-50"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleConnect} className="space-y-3">
              {channel === 'shopify' ? (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                      Shopify Store Domain
                    </label>
                    <input
                      type="text"
                      required
                      value={storeDomain}
                      onChange={(e) => setStoreDomain(e.target.value)}
                      placeholder="your-store.myshopify.com"
                      className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-xs focus:border-[#111827] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                      Admin API Access Token
                    </label>
                    <input
                      type="password"
                      required
                      value={accessToken}
                      onChange={(e) => setAccessToken(e.target.value)}
                      placeholder="shpat_..."
                      className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 font-mono text-xs focus:border-[#111827] focus:outline-none"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                      WooCommerce Store URL
                    </label>
                    <input
                      type="url"
                      required
                      value={wooUrl}
                      onChange={(e) => setWooUrl(e.target.value)}
                      placeholder="https://yourstore.example.com"
                      className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 text-xs focus:border-[#111827] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                      REST API Consumer Key
                    </label>
                    <input
                      type="text"
                      required
                      value={consumerKey}
                      onChange={(e) => setConsumerKey(e.target.value)}
                      placeholder="ck_..."
                      className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 font-mono text-xs focus:border-[#111827] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                      REST API Consumer Secret
                    </label>
                    <input
                      type="password"
                      required
                      value={consumerSecret}
                      onChange={(e) => setConsumerSecret(e.target.value)}
                      placeholder="cs_..."
                      className="w-full rounded-lg border border-[#D1D5DB] px-3 py-2 font-mono text-xs focus:border-[#111827] focus:outline-none"
                    />
                  </div>
                </>
              )}

              <p className="flex items-center gap-1.5 text-[11px] text-[#6B7280]">
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                Credentials are validated live via backend API and never returned to browser JS.
              </p>

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1F2937] disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                Validate &amp; Connect Store
              </button>
            </form>
          )}
        </div>

        {/* Product Selection & Push */}
        <div className="lg:col-span-7 rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
                Select Products to Publish / Sync
              </h3>
              <p className="text-[11px] text-[#6B7280]">
                {selectedIds.length} of {products.length} catalog product(s) selected
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={publishStatus}
                onChange={(e) => setPublishStatus(e.target.value as 'draft' | 'active')}
                className="rounded-lg border border-[#D1D5DB] px-2.5 py-1.5 text-xs"
              >
                <option value="draft">Push as Draft</option>
                <option value="active">Push as Active / Published</option>
              </select>

              <button
                type="button"
                disabled={busy || !integration?.connected || selectedIds.length === 0}
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-40"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                Push Selected ({selectedIds.length})
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-[#F3F4F6] border rounded-lg border-[#F3F4F6]">
            {products.map((p) => {
              const checked = selectedIds.includes(p.id);
              return (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-[#F9FAFB]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        )
                      }
                    />
                    <span className="truncate text-xs font-medium text-[#111827]">
                      {p.generatedTitle || p.productNameInput}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#6B7280] shrink-0">
                    {p.sku || p.id.slice(0, 8)} • {p.askingPrice}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
