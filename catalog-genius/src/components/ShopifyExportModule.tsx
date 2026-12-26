import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Link2,
  Loader2,
  Send,
  ShoppingBag,
} from 'lucide-react';
import { api } from '../api/client';
import { ProductListing } from '../types/catalog';
import {
  buildShopifyCsv,
  downloadShopifyCsv,
  formatShopifyPrice,
} from '../utils/shopifyCsv';
import { downloadCatalogZip } from '../utils/simpleZip';
import { buildWooCommerceCsv, downloadWooCommerceCsv } from '../utils/woocommerceCsv';

interface ShopifyExportModuleProps {
  products: ProductListing[];
  initialSelectedIds?: string[];
  onToast: (message: string) => void;
}

type ExportMode = 'csv' | 'api';

export const ShopifyExportModule: React.FC<ShopifyExportModuleProps> = ({
  products,
  initialSelectedIds,
  onToast,
}) => {
  const [mode, setMode] = useState<ExportMode>('csv');
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialSelectedIds && initialSelectedIds.length > 0
      ? initialSelectedIds
      : products.map((p) => p.id)
  );
  const [signedUrlMap, setSignedUrlMap] = useState<Record<string, string>>({});
  const [isPreparingUrls, setIsPreparingUrls] = useState(false);
  const [copiedCsv, setCopiedCsv] = useState(false);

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
    setSelectedIds((prev) => {
      if (initialSelectedIds && initialSelectedIds.length > 0) return initialSelectedIds;
      const validIds = new Set(products.map((p) => p.id));
      const kept = prev.filter((id) => validIds.has(id));
      return kept.length > 0 ? kept : products.map((p) => p.id);
    });
  }, [products, initialSelectedIds]);

  const origin =
    typeof window !== 'undefined' && /^https?:/i.test(window.location.origin)
      ? window.location.origin
      : 'https://catalog-genius.vercel.app';

  const selectedProducts = useMemo(
    () => products.filter((product) => selectedIds.includes(product.id)),
    [products, selectedIds]
  );

  // Sign all product image URLs (both Active and Draft, Studio and uploaded inline)
  // so Shopify CSV Image Src receives 100% valid downloadable HTTPS links.
  useEffect(() => {
    if (selectedProducts.length === 0) {
      setSignedUrlMap({});
      return;
    }
    let cancelled = false;
    setIsPreparingUrls(true);
    api
      .prepareShopifyCsvMedia({
        productIds: selectedProducts.map((p) => p.id),
        origin,
      })
      .then((res) => {
        if (!cancelled) setSignedUrlMap(res.signedUrlMap || {});
      })
      .catch(() => {
        // Fallback cleanly to built-in published URL resolution
      })
      .finally(() => {
        if (!cancelled) setIsPreparingUrls(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProducts, origin]);

  const csvPreview = useMemo(
    () => buildShopifyCsv(selectedProducts, { origin, signedUrlMap }),
    [selectedProducts, origin, signedUrlMap]
  );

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
    if (!csvPreview.validation.valid) {
      onToast(`CSV validation error: ${csvPreview.validation.errors[0] || 'Fix missing fields first.'}`);
      return;
    }
    const { skippedInlineImageCount, exportedImageCount } = downloadShopifyCsv(
      selectedProducts,
      'shopify-products.csv',
      { origin, signedUrlMap }
    );
    onToast(
      skippedInlineImageCount > 0
        ? `Downloaded Shopify CSV (${selectedProducts.length} products, ${exportedImageCount} image URLs, ${skippedInlineImageCount} skipped).`
        : `Downloaded Shopify CSV (${selectedProducts.length} product(s), ${exportedImageCount} image URLs).`
    );
  };

  const handleDownloadWooCsv = () => {
    if (selectedProducts.length === 0) {
      onToast('Select at least one product to export.');
      return;
    }
    const out = downloadWooCommerceCsv(selectedProducts, 'woocommerce-products.csv', {
      origin,
      signedUrlMap,
    });
    onToast(`Downloaded WooCommerce CSV (${out.productCount} products, ${out.exportedImageCount} image URLs).`);
  };

  const handleDownloadZip = () => {
    if (selectedProducts.length === 0) {
      onToast('Select at least one product to package.');
      return;
    }
    const woo = buildWooCommerceCsv(selectedProducts, { origin, signedUrlMap });
    const guide = [
      'CATALOG GENIUS — SHOPIFY & WOOCOMMERCE EXPORT PACKAGE',
      '=====================================================',
      '',
      '1. SHOPIFY IMPORT STEPS:',
      '   - Open Shopify Admin -> Products -> Import.',
      '   - Upload `shopify-products.csv` from this archive.',
      '   - Check "Publish new products to all sales channels" if desired, then click Import.',
      '',
      '2. WOOCOMMERCE IMPORT STEPS:',
      '   - Open WordPress Admin -> WooCommerce -> Products -> Import.',
      '   - Upload `woocommerce-products.csv` and confirm column mapping.',
      '',
      `Included products: ${selectedProducts.length}`,
      `Included variants: ${csvPreview.validation.variantsIncluded}`,
      `Hosted Image Src URLs: ${csvPreview.validation.imagesIncluded}`,
    ].join('\n');

    downloadCatalogZip(
      [
        { name: 'shopify-products.csv', content: `\uFEFF${csvPreview.csv}` },
        { name: 'woocommerce-products.csv', content: `\uFEFF${woo.csv}` },
        { name: 'canonical-products.json', content: JSON.stringify(selectedProducts, null, 2) },
        { name: 'IMPORT-GUIDE.txt', content: guide },
      ],
      'catalog-genius-bundle.zip'
    );
    onToast('Downloaded complete Shopify + WooCommerce catalog ZIP bundle.');
  };

  const handleCopyCsv = async () => {
    if (!csvPreview.csv) return;
    try {
      await navigator.clipboard.writeText(csvPreview.csv);
      setCopiedCsv(true);
      onToast('Copied Shopify CSV to clipboard.');
      window.setTimeout(() => setCopiedCsv(false), 2000);
    } catch {
      onToast('Clipboard permission denied.');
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

  const resolvedImageEntries = useMemo(() => {
    const entries: Array<{ productTitle: string; label: string; url: string }> = [];
    for (const product of selectedProducts) {
      for (const img of product.images) {
        const mapped = signedUrlMap[`${product.id}::${img.id}`];
        if (mapped) {
          entries.push({
            productTitle: product.generatedTitle || product.productNameInput,
            label: img.angleLabel || img.name,
            url: mapped,
          });
        }
      }
    }
    return entries;
  }, [selectedProducts, signedUrlMap]);

  return (
    <div className="space-y-4">
      {/* Mode Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-[#262626] bg-[#121212] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center border border-[#444444] bg-[#0A0A0A] text-white">
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-white">
              Shopify Catalog Exporter
            </h2>
            <p className="text-[11px] text-[#8E8E93]">
              Generates Shopify-valid CSVs with hosted HTTPS Image Src links or pushes via Admin API
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode('csv')}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] transition ${
              mode === 'csv'
                ? 'border-white bg-white text-[#0A0A0A]'
                : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA] hover:text-white'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Shopify CSV File
          </button>
          <button
            type="button"
            onClick={() => setMode('api')}
            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] transition ${
              mode === 'api'
                ? 'border-white bg-white text-[#0A0A0A]'
                : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Shopify Admin API
          </button>
        </div>
      </div>

      {/* Product Selector */}
      <div className="border border-[#262626] bg-[#121212] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A1A1AA]">
            Products to Export ({selectedProducts.length}/{products.length})
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  products
                    .filter((p) => p.approvalStatus === 'approved' || p.isPublished)
                    .map((p) => p.id)
                )
              }
              className="text-[11px] font-semibold uppercase tracking-wider text-[#34D399] hover:underline"
            >
              Export Approved Only
            </button>
            <button
              type="button"
              onClick={toggleAll}
              className="text-[11px] font-semibold uppercase tracking-wider text-white hover:underline"
            >
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>
        </div>

        {products.length === 0 ? (
          <p className="text-xs text-[#8E8E93]">No products available in catalog.</p>
        ) : (
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
            {products.map((product) => {
              const checked = selectedIds.includes(product.id);
              const aiCount = product.images.filter(
                (img) =>
                  img.originType === 'ai-generated' ||
                  img.disclosure?.disclosureStatus === 'AI_GENERATED'
              ).length;
              return (
                <label
                  key={product.id}
                  className={`flex cursor-pointer items-center justify-between border px-3 py-2 text-xs transition ${
                    checked
                      ? 'border-white/50 bg-[#1A1A1A]'
                      : 'border-[#262626] bg-[#0A0A0A] hover:border-[#444444]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleProduct(product.id)}
                      className="h-3.5 w-3.5 accent-white"
                    />
                    <div>
                      <div className="font-semibold text-white">
                        {product.generatedTitle || product.productNameInput}
                      </div>
                      <div className="font-mono text-[11px] text-[#8E8E93]">
                        ₹{formatShopifyPrice(product.askingPrice, product.priceCents)} •{' '}
                        {product.images.length} photo(s)
                        {aiCount > 0 ? ` (${aiCount} AI-labeled)` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="border border-[#333333] bg-[#0A0A0A] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-[#A1A1AA]">
                    {product.isPublished ? 'active' : 'draft'}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {mode === 'csv' ? (
        <div className="space-y-3 border border-[#262626] bg-[#121212] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white">
                Shopify Product Import CSV Preview
              </h3>
              <p className="mt-0.5 text-[11px] text-[#8E8E93]">
                All product photos resolve to public HTTPS <code>Image Src</code> endpoints for direct Shopify import.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCsv}
                disabled={selectedProducts.length === 0}
                className="inline-flex items-center gap-1.5 border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-white hover:border-white disabled:opacity-40"
              >
                {copiedCsv ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCsv ? 'Copied' : 'Copy CSV'}
              </button>
              <button
                type="button"
                onClick={handleDownloadWooCsv}
                disabled={selectedProducts.length === 0 || isPreparingUrls}
                className="inline-flex items-center gap-1.5 border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-white hover:border-white disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                WooCommerce CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={selectedProducts.length === 0 || isPreparingUrls}
                className="inline-flex items-center gap-1.5 border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-white hover:border-white disabled:opacity-50"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                Catalogue ZIP
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={selectedProducts.length === 0 || isPreparingUrls}
                className="inline-flex items-center gap-1.5 border border-white bg-white px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:bg-transparent hover:text-white disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download Shopify CSV
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 border border-[#262626] bg-[#0A0A0A] p-3 text-center text-[11px]">
            <div>
              <span className="block uppercase tracking-wider text-[#8E8E93] text-[10px]">Products</span>
              <span className="font-mono text-sm font-bold text-white">
                {csvPreview.validation.productsIncluded}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-wider text-[#8E8E93] text-[10px]">Variants</span>
              <span className="font-mono text-sm font-bold text-white">
                {csvPreview.validation.variantsIncluded}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-wider text-[#8E8E93] text-[10px]">
                Image Src URLs
              </span>
              <span className="font-mono text-sm font-bold text-[#34D399]">
                {isPreparingUrls ? '…' : csvPreview.validation.imagesIncluded}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-wider text-[#8E8E93] text-[10px]">
                Errors
              </span>
              <span
                className={`font-mono text-sm font-bold ${
                  csvPreview.validation.errors.length > 0 ? 'text-[#EF4444]' : 'text-[#34D399]'
                }`}
              >
                {csvPreview.validation.errors.length}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-wider text-[#8E8E93] text-[10px]">
                CSV Status
              </span>
              <span
                className={`font-mono text-xs font-bold uppercase ${
                  csvPreview.validation.valid ? 'text-[#34D399]' : 'text-[#EF4444]'
                }`}
              >
                {csvPreview.validation.valid ? 'Ready' : 'Blocked'}
              </span>
            </div>
          </div>

          {csvPreview.validation.errors.length > 0 && (
            <div className="border border-[#522626] bg-[#1A0D0D] px-3 py-2 text-[11px] text-[#FCA5A5] space-y-1">
              {csvPreview.validation.errors.map((errMsg, idx) => (
                <p key={idx} className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {errMsg}
                </p>
              ))}
            </div>
          )}

          {resolvedImageEntries.length > 0 && (
            <div className="border border-[#262626] bg-[#0A0A0A] p-3 space-y-1.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#A1A1AA]">
                <Link2 className="h-3 w-3 text-[#34D399]" />
                Hosted Image Src URLs Included in CSV ({resolvedImageEntries.length})
              </p>
              <div className="max-h-24 overflow-y-auto space-y-1 text-[11px] font-mono">
                {resolvedImageEntries.map((entry, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 truncate">
                    <span className="text-[#A1A1AA] truncate">
                      {entry.productTitle.slice(0, 22)} ({entry.label}):
                    </span>
                    <a
                      href={entry.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#34D399] hover:underline truncate max-w-[60%]"
                    >
                      {entry.url}
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}

          {csvPreview.warnings.length > 0 && (
            <div className="border border-[#4D3B1A] bg-[#1A150E] px-3 py-2 text-[11px] text-[#FBBF24] space-y-1">
              {csvPreview.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          )}

          <pre className="max-h-52 overflow-auto border border-[#262626] bg-[#0A0A0A] p-3 font-mono text-[11px] text-[#E4E4E7]">
            {csvPreview.csv}
          </pre>

          <div className="border border-[#262626] bg-[#0A0A0A] p-3 text-[11px] text-[#A1A1AA] space-y-1">
            <p className="font-semibold uppercase tracking-wider text-white text-[10px]">
              Shopify Import Instructions
            </p>
            <p>
              1. Click <strong>Download Shopify CSV</strong> (UTF-8 encoded with official 32 Shopify headers).
            </p>
            <p>
              2. In <strong>Shopify Admin → Products → Import</strong>, upload <code>shopify-products.csv</code> and verify preview rows before confirming import.
            </p>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleApiExport}
          className="space-y-3.5 border border-[#262626] bg-[#121212] p-4"
        >
          <div className="border border-[#262626] bg-[#0A0A0A] px-3 py-2 text-[11px] text-[#A1A1AA]">
            Pushes selected products via <code>POST /admin/api/2024-10/products.json</code> cleanly
            with base64 image attachments or public HTTPS URLs. Credentials are never stored.
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block font-semibold uppercase tracking-wider text-[10px] text-[#A1A1AA]">
                Shopify Store Domain
              </span>
              <input
                type="text"
                required
                value={storeDomain}
                onChange={(e) => setStoreDomain(e.target.value)}
                placeholder="your-store.myshopify.com"
                className="w-full border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white focus:border-white focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-semibold uppercase tracking-wider text-[10px] text-[#A1A1AA]">
                Admin API Access Token
              </span>
              <input
                type="password"
                required
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="shpat_..."
                className="w-full border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white focus:border-white focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                Shopify Status:
              </span>
              <button
                type="button"
                onClick={() => setPublishStatus('draft')}
                className={`border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                  publishStatus === 'draft'
                    ? 'border-white bg-white text-[#0A0A0A]'
                    : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA]'
                }`}
              >
                Draft (Recommended)
              </button>
              <button
                type="button"
                onClick={() => setPublishStatus('active')}
                className={`border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider ${
                  publishStatus === 'active'
                    ? 'border-white bg-white text-[#0A0A0A]'
                    : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA]'
                }`}
              >
                Active
              </button>
            </div>

            <button
              type="submit"
              disabled={isExporting || selectedProducts.length === 0}
              className="inline-flex items-center gap-1.5 border border-white bg-white px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] hover:bg-transparent hover:text-white disabled:opacity-50"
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
            <div className="border border-[#522626] bg-[#1A0D0D] px-3 py-2 text-xs text-[#FCA5A5]">
              {apiError}
            </div>
          )}

          {apiResult && (
            <div className="space-y-2 border border-[#262626] bg-[#0A0A0A] p-3 text-xs">
              {apiResult.exported.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between gap-2 text-[#34D399]"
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
                <div key={err.productId} className="text-[#EF4444]">
                  Failed: {err.title} — {err.error}
                </div>
              ))}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
