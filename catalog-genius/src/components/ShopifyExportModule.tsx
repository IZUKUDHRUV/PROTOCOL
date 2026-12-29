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
import { isExportable, withoutPrivateRights } from '../utils/imageRights';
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
      `Included products: ${csvPreview.validation.productsIncluded}`,
      `Included variants: ${csvPreview.validation.variantsIncluded}`,
      `Hosted Image Src URLs: ${csvPreview.validation.imagesIncluded}`,
    ].join('\n');

    downloadCatalogZip(
      [
        { name: 'shopify-products.csv', content: `\uFEFF${csvPreview.csv}` },
        { name: 'woocommerce-products.csv', content: `\uFEFF${woo.csv}` },
        { name: 'canonical-products.json', content: JSON.stringify(selectedProducts.filter(isExportable).map(withoutPrivateRights), null, 2) },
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
      <div className="rounded-xl flex flex-wrap items-center justify-between gap-3 border border-line bg-surface px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl flex h-8 w-8 items-center justify-center border border-line bg-canvas text-espresso">
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
              Shopify Catalog Exporter
            </h2>
            <p className="text-[11px] text-muted">
              Generates Shopify-valid CSVs with hosted HTTPS Image Src links or pushes via Admin API
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode('csv')}
            className={`rounded-full inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition ${
              mode === 'csv'
                ? 'border-line-strong bg-sandstone text-espresso'
                : 'border-line bg-canvas text-muted hover:text-espresso'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Shopify CSV File
          </button>
          <button
            type="button"
            onClick={() => setMode('api')}
            className={`rounded-full inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition ${
              mode === 'api'
                ? 'border-line-strong bg-sandstone text-espresso'
                : 'border-line bg-canvas text-muted hover:text-espresso'
            }`}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Shopify Admin API
          </button>
        </div>
      </div>

      {/* Product Selector */}
      <div className="rounded-xl border border-line bg-surface p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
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
              className="text-xs font-medium text-success hover:underline"
            >
              Export Approved Only
            </button>
            <button
              type="button"
              onClick={toggleAll}
              className="text-xs font-medium text-espresso hover:underline"
            >
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
          </div>
        </div>

        {products.length === 0 ? (
          <p className="text-xs text-muted">No products available in catalog.</p>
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
                  className={`rounded-xl flex cursor-pointer items-center justify-between border px-3 py-2 text-xs transition ${
                    checked
                      ? 'border-white/50 bg-sandstone'
                      : 'border-line bg-canvas hover:border-line-strong'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleProduct(product.id)}
                      className="h-3.5 w-3.5 accent-espresso"
                    />
                    <div>
                      <div className="font-medium text-espresso">
                        {product.generatedTitle || product.productNameInput}
                      </div>
                      <div className="font-mono text-[11px] text-muted">
                        ₹{formatShopifyPrice(product.askingPrice, product.priceCents)} •{' '}
                        {product.images.length} photo(s)
                        {aiCount > 0 ? ` (${aiCount} AI-labeled)` : ''}
                      </div>
                    </div>
                  </div>
                  <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium uppercase tracking-widest text-muted">
                    {product.isPublished ? 'active' : 'draft'}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {mode === 'csv' ? (
        <div className="rounded-xl space-y-3 border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[11px] font-medium uppercase tracking-widest text-espresso">
                Shopify Product Import CSV Preview
              </h3>
              <p className="mt-0.5 text-[11px] text-muted">
                All product photos resolve to public HTTPS <code>Image Src</code> endpoints for direct Shopify import.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCsv}
                disabled={selectedProducts.length === 0}
                className="rounded-full inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-xs font-medium text-espresso hover:border-line-strong disabled:opacity-40"
              >
                {copiedCsv ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCsv ? 'Copied' : 'Copy CSV'}
              </button>
              <button
                type="button"
                onClick={handleDownloadWooCsv}
                disabled={selectedProducts.length === 0 || isPreparingUrls}
                className="rounded-full inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-xs font-medium text-espresso hover:border-line-strong disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                WooCommerce CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={selectedProducts.length === 0 || isPreparingUrls}
                className="rounded-full inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-xs font-medium text-espresso hover:border-line-strong disabled:opacity-50"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                Catalogue ZIP
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={selectedProducts.length === 0 || isPreparingUrls}
                className="rounded-full inline-flex items-center gap-1.5 border border-terracotta bg-terracotta px-3.5 py-2 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Download Shopify CSV
              </button>
            </div>
          </div>

          <div className="rounded-xl grid grid-cols-2 sm:grid-cols-5 gap-2 border border-line bg-canvas p-3 text-center text-[11px]">
            <div>
              <span className="block uppercase tracking-widest text-muted text-[11px]">Products</span>
              <span className="font-mono text-sm font-medium text-espresso">
                {csvPreview.validation.productsIncluded}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-widest text-muted text-[11px]">Variants</span>
              <span className="font-mono text-sm font-medium text-espresso">
                {csvPreview.validation.variantsIncluded}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-widest text-muted text-[11px]">
                Image Src URLs
              </span>
              <span className="font-mono text-sm font-medium text-success">
                {isPreparingUrls ? '…' : csvPreview.validation.imagesIncluded}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-widest text-muted text-[11px]">
                Errors
              </span>
              <span
                className={`font-mono text-sm font-medium ${
                  csvPreview.validation.errors.length > 0 ? 'text-danger' : 'text-success'
                }`}
              >
                {csvPreview.validation.errors.length}
              </span>
            </div>
            <div>
              <span className="block uppercase tracking-widest text-muted text-[11px]">
                CSV Status
              </span>
              <span
                className={`font-mono text-xs font-medium uppercase ${
                  csvPreview.validation.valid ? 'text-success' : 'text-danger'
                }`}
              >
                {csvPreview.validation.valid ? 'Ready' : 'Blocked'}
              </span>
            </div>
          </div>

          {csvPreview.validation.errors.length > 0 && (
            <div className="rounded-xl border border-danger-line bg-danger-tint px-3 py-2 text-[11px] text-danger space-y-1">
              {csvPreview.validation.errors.map((errMsg, idx) => (
                <p key={idx} className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {errMsg}
                </p>
              ))}
            </div>
          )}

          {resolvedImageEntries.length > 0 && (
            <div className="rounded-xl border border-line bg-canvas p-3 space-y-1.5">
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-muted">
                <Link2 className="h-3 w-3 text-success" />
                Hosted Image Src URLs Included in CSV ({resolvedImageEntries.length})
              </p>
              <div className="max-h-24 overflow-y-auto space-y-1 text-[11px] font-mono">
                {resolvedImageEntries.map((entry, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 truncate">
                    <span className="text-muted truncate">
                      {entry.productTitle.slice(0, 22)} ({entry.label}):
                    </span>
                    <a
                      href={entry.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-success hover:underline truncate max-w-[60%]"
                    >
                      {entry.url}
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}

          {csvPreview.warnings.length > 0 && (
            <div className="rounded-xl border border-gold bg-gold-tint px-3 py-2 text-[11px] text-warning space-y-1">
              {csvPreview.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          )}

          <pre className="rounded-xl max-h-52 overflow-auto border border-line bg-canvas p-3 font-mono text-[11px] text-espresso">
            {csvPreview.csv}
          </pre>

          <div className="rounded-xl border border-line bg-canvas p-3 text-[11px] text-muted space-y-1">
            <p className="font-medium uppercase tracking-widest text-espresso text-[11px]">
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
          className="rounded-xl space-y-3.5 border border-line bg-surface p-4"
        >
          <div className="rounded-xl border border-line bg-canvas px-3 py-2 text-[11px] text-muted">
            Pushes selected products via <code>POST /admin/api/2024-10/products.json</code> cleanly
            with base64 image attachments or public HTTPS URLs. Credentials are never stored.
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block font-medium uppercase tracking-widest text-[11px] text-muted">
                Shopify Store Domain
              </span>
              <input
                type="text"
                required
                value={storeDomain}
                onChange={(e) => setStoreDomain(e.target.value)}
                placeholder="your-store.myshopify.com"
                className="rounded-lg w-full border border-line bg-paper px-3 py-2 text-xs text-espresso focus:border-espresso focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium uppercase tracking-widest text-[11px] text-muted">
                Admin API Access Token
              </span>
              <input
                type="password"
                required
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="shpat_..."
                className="rounded-lg w-full border border-line bg-paper px-3 py-2 text-xs text-espresso focus:border-espresso focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                Shopify Status:
              </span>
              <button
                type="button"
                onClick={() => setPublishStatus('draft')}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  publishStatus === 'draft'
                    ? 'border-line-strong bg-sandstone text-espresso'
                    : 'border-line bg-canvas text-muted'
                }`}
              >
                Draft (Recommended)
              </button>
              <button
                type="button"
                onClick={() => setPublishStatus('active')}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  publishStatus === 'active'
                    ? 'border-line-strong bg-sandstone text-espresso'
                    : 'border-line bg-canvas text-muted'
                }`}
              >
                Active
              </button>
            </div>

            <button
              type="submit"
              disabled={isExporting || selectedProducts.length === 0}
              className="rounded-full inline-flex items-center gap-1.5 border border-terracotta bg-terracotta px-4 py-2 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover disabled:opacity-50"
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
            <div className="rounded-xl border border-danger-line bg-danger-tint px-3 py-2 text-xs text-danger">
              {apiError}
            </div>
          )}

          {apiResult && (
            <div className="rounded-xl space-y-2 border border-line bg-canvas p-3 text-xs">
              {apiResult.exported.map((item) => (
                <div
                  key={item.productId}
                  className="flex items-center justify-between gap-2 text-success"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {item.title} (#{item.shopifyProductId})
                  </span>
                  <a
                    href={item.adminUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium underline"
                  >
                    Open in Shopify
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              ))}
              {apiResult.errors.map((err) => (
                <div key={err.productId} className="text-danger">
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
