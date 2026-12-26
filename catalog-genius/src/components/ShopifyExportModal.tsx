import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Loader2,
  Send,
  ShoppingBag,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { ProductListing } from '../types/catalog';
import {
  buildShopifyCsv,
  downloadShopifyCsv,
  formatShopifyPrice,
} from '../utils/shopifyCsv';

interface ShopifyExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: ProductListing[];
  onToast: (message: string) => void;
}

type ExportMode = 'csv' | 'api';

export const ShopifyExportModal: React.FC<ShopifyExportModalProps> = ({
  isOpen,
  onClose,
  products,
  onToast,
}) => {
  const [mode, setMode] = useState<ExportMode>('csv');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [storeDomain, setStoreDomain] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [publishStatus, setPublishStatus] = useState<'active' | 'draft'>('draft');
  const [isExporting, setIsExporting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiResult, setApiResult] = useState<{
    exported: Array<{
      productId: string;
      shopifyProductId: number | string;
      title: string;
      adminUrl: string;
    }>;
    errors: Array<{ productId: string; title: string; error: string }>;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedIds(products.map((product) => product.id));
      setApiError(null);
      setApiResult(null);
    }
  }, [isOpen, products]);

  const selectedProducts = useMemo(
    () => products.filter((product) => selectedIds.includes(product.id)),
    [products, selectedIds]
  );

  const origin =
    typeof window !== 'undefined' && /^https?:/i.test(window.location.origin)
      ? window.location.origin
      : 'https://catalog-genius.vercel.app';

  const csvPreview = useMemo(
    () => buildShopifyCsv(selectedProducts, { origin }),
    [selectedProducts, origin]
  );

  if (!isOpen) return null;

  const allSelected = products.length > 0 && selectedIds.length === products.length;

  const toggleProduct = (productId: string) => {
    setSelectedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId]
    );
  };

  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : products.map((product) => product.id));
  };

  const handleDownloadCsv = () => {
    if (selectedProducts.length === 0) {
      onToast('Select at least one product to export.');
      return;
    }
    const { skippedInlineImageCount, exportedImageCount } = downloadShopifyCsv(
      selectedProducts,
      'shopify-products.csv',
      { origin }
    );
    if (skippedInlineImageCount > 0) {
      onToast(
        `Downloaded Shopify CSV (${selectedProducts.length} products, ${exportedImageCount} image URLs included, ${skippedInlineImageCount} draft inline image(s) skipped).`
      );
    } else {
      onToast(`Downloaded Shopify CSV (${selectedProducts.length} product(s), ${exportedImageCount} image URLs).`);
    }
  };

  const handleApiExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedProducts.length === 0) {
      setApiError('Select at least one product to push to Shopify.');
      return;
    }
    setIsExporting(true);
    setApiError(null);
    setApiResult(null);
    try {
      const result = await api.exportToShopify({
        storeDomain: storeDomain.trim(),
        accessToken: accessToken.trim(),
        productIds: selectedProducts.map((product) => product.id),
        publishStatus,
      });
      setApiResult(result);
      if (result.exported.length > 0) {
        onToast(
          `Exported ${result.exported.length} product(s) to Shopify${
            result.errors.length > 0 ? ` (${result.errors.length} failed)` : ''
          }.`
        );
      } else if (result.errors.length > 0) {
        setApiError(result.errors[0].error);
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Shopify export failed');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shopify-export-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E5E2DC] bg-[#F7F6F2] shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E2DC] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1B4332] text-white">
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="shopify-export-title"
                className="text-sm font-bold text-[#1C1917]"
              >
                Export Catalog to Shopify
              </h2>
              <p className="text-xs text-[#78716C]">
                Download a Shopify-ready CSV file or push listings directly via Shopify Admin API
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="rounded-lg p-1.5 text-[#78716C] hover:bg-[#F7F6F2] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode switcher */}
        <div className="flex items-center gap-2 border-b border-[#E5E2DC] bg-white px-5 py-2.5">
          <button
            type="button"
            onClick={() => setMode('csv')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'csv'
                ? 'bg-[#1C1917] text-white'
                : 'text-[#57534E] hover:bg-[#F7F6F2]'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Shopify CSV File
          </button>
          <button
            type="button"
            onClick={() => setMode('api')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'api'
                ? 'bg-[#1C1917] text-white'
                : 'text-[#57534E] hover:bg-[#F7F6F2]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Shopify Admin API
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Product Selection */}
          <div className="rounded-xl border border-[#E5E2DC] bg-white p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-[#57534E]">
                Products to Export ({selectedProducts.length}/{products.length})
              </span>
              <button
                type="button"
                onClick={toggleAll}
                className="text-xs font-semibold text-[#1B4332] hover:underline"
              >
                {allSelected ? 'Deselect All' : 'Select All'}
              </button>
            </div>
            {products.length === 0 ? (
              <p className="text-xs text-[#78716C]">No products available in catalog.</p>
            ) : (
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {products.map((product) => {
                  const checked = selectedIds.includes(product.id);
                  const aiCount = product.images.filter(
                    (img) => img.originType === 'ai-generated'
                  ).length;
                  return (
                    <label
                      key={product.id}
                      className="flex cursor-pointer items-center justify-between rounded-lg border border-[#E5E2DC] px-3 py-2 text-xs hover:bg-[#F7F6F2]"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleProduct(product.id)}
                          className="h-3.5 w-3.5 accent-[#1B4332]"
                        />
                        <div>
                          <div className="font-semibold text-[#1C1917]">
                            {product.generatedTitle || product.productNameInput}
                          </div>
                          <div className="text-[11px] text-[#78716C]">
                            ₹{formatShopifyPrice(product.askingPrice, product.priceCents)} •{' '}
                            {product.images.length} photo(s)
                            {aiCount > 0 ? ` (${aiCount} AI-watermarked)` : ''}
                          </div>
                        </div>
                      </div>
                      <span className="rounded-full bg-[#F7F6F2] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#57534E]">
                        {product.isPublished ? 'active' : 'draft'}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {mode === 'csv' ? (
            <div className="space-y-3 rounded-xl border border-[#E5E2DC] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#57534E]">
                    Shopify Product Import CSV Preview
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#78716C]">
                    Follows Shopify&apos;s standard product CSV schema (Handle, Title, Body HTML, Variant Price, Image Src, Status).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  disabled={selectedProducts.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143628] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download Shopify CSV
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] p-2.5 text-center text-[11px]">
                <div>
                  <span className="block text-[#78716C]">Products</span>
                  <span className="font-mono font-bold text-[#1C1917]">{selectedProducts.length}</span>
                </div>
                <div>
                  <span className="block text-[#78716C]">Exported Image URLs</span>
                  <span className="font-mono font-bold text-[#1B4332]">{csvPreview.exportedImageCount}</span>
                </div>
                <div>
                  <span className="block text-[#78716C]">Draft Images Skipped</span>
                  <span className="font-mono font-bold text-[#57534E]">{csvPreview.skippedInlineImageCount}</span>
                </div>
              </div>

              {csvPreview.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 space-y-1">
                  {csvPreview.warnings.map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              )}

              <pre className="max-h-48 overflow-auto rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] p-3 font-mono text-[11px] text-[#1C1917]">
                {csvPreview.csv}
              </pre>
            </div>
          ) : (
            <form
              onSubmit={handleApiExport}
              className="space-y-3.5 rounded-xl border border-[#E5E2DC] bg-white p-4"
            >
              <div className="rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] px-3 py-2 text-[11px] text-[#57534E]">
                Pushes selected products via <code>POST /admin/api/2024-10/products.json</code>. Both public HTTPS images and local/AI-watermarked PNGs are uploaded cleanly (base64 attachment upload). Credentials are used only for this request and never stored.
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="mb-1 block font-semibold text-[#1C1917]">
                    Shopify Store Domain
                  </span>
                  <input
                    type="text"
                    required
                    value={storeDomain}
                    onChange={(e) => setStoreDomain(e.target.value)}
                    placeholder="your-store.myshopify.com"
                    className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-xs text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                  />
                </label>

                <label className="block text-xs">
                  <span className="mb-1 block font-semibold text-[#1C1917]">
                    Admin API Access Token
                  </span>
                  <input
                    type="password"
                    required
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder="shpat_..."
                    className="w-full rounded-lg border border-[#E5E2DC] bg-white px-3 py-2 text-xs text-[#1C1917] focus:border-[#1B4332] focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-[#1C1917]">Shopify Status:</span>
                  <button
                    type="button"
                    onClick={() => setPublishStatus('draft')}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      publishStatus === 'draft'
                        ? 'border-[#1B4332] bg-[#1B4332] text-white'
                        : 'border-[#E5E2DC] text-[#57534E]'
                    }`}
                  >
                    Draft (Recommended)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPublishStatus('active')}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                      publishStatus === 'active'
                        ? 'border-[#1B4332] bg-[#1B4332] text-white'
                        : 'border-[#E5E2DC] text-[#57534E]'
                    }`}
                  >
                    Active
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isExporting || selectedProducts.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143628] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isExporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {isExporting
                    ? 'Uploading to Shopify...'
                    : `Push ${selectedProducts.length} Product(s) to Shopify`}
                </button>
              </div>

              {apiError && (
                <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {apiError}
                </div>
              )}

              {apiResult && (
                <div className="space-y-2 rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] p-3 text-xs">
                  {apiResult.exported.map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center justify-between gap-2 text-[#1B4332]"
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {item.title} (#{item.shopifyProductId})
                      </span>
                      <a
                        href={item.adminUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold underline"
                      >
                        Open in Shopify
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  ))}
                  {apiResult.errors.map((err) => (
                    <div key={err.productId} className="text-red-700">
                      Failed: {err.title} — {err.error}
                    </div>
                  ))}
                </div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
