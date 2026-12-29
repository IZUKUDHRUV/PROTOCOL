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
import type { ImageCheck } from '../../shared/storeCsv.mjs';
import { api, type StoreConnections, type StoreExportResult } from '../api/client';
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

type ExportMode = 'csv' | 'api' | 'woo';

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
  const [imageChecks, setImageChecks] = useState<Record<string, ImageCheck>>({});
  const [isPreparingUrls, setIsPreparingUrls] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkRun, setCheckRun] = useState(0);
  const [copiedCsv, setCopiedCsv] = useState(false);

  const [storeDomain, setStoreDomain] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [publishStatus, setPublishStatus] = useState<'active' | 'draft'>('draft');
  const [isExporting, setIsExporting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [apiResult, setApiResult] = useState<StoreExportResult | null>(null);
  const [progress, setProgress] = useState('');
  const [storeUrl, setStoreUrl] = useState('');
  const [consumerKey, setConsumerKey] = useState('');
  const [consumerSecret, setConsumerSecret] = useState('');
  const [connections, setConnections] = useState<StoreConnections | null>(null);

  useEffect(() => {
    api
      .getStoreConnections()
      .then((saved) => {
        setConnections(saved);
        setStoreDomain((prev) => prev || saved.shopify.storeDomain);
        setStoreUrl((prev) => prev || saved.woocommerce.storeUrl);
      })
      .catch(() => setConnections(null)); // The fields can still be filled in by hand.
  }, []);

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

  // The server opens every photo. Only the ones it could read get an address in the files.
  const checkedIds = selectedProducts.map((p) => p.id).join('|');
  const checkedPhotos = selectedProducts.flatMap((p) => p.images.map((i) => `${i.id}${i.url.length}${i.url.slice(-24)}`)).join('|');
  useEffect(() => {
    setCheckError(null);
    if (!checkedIds) {
      setImageChecks({});
      return;
    }
    let cancelled = false;
    setIsPreparingUrls(true);
    void (async () => {
      try {
        const ids = checkedIds.split('|');
        const found: Record<string, ImageCheck> = {};
        for (let i = 0; i < ids.length && !cancelled; i += 10) {
          Object.assign(found, (await api.prepareShopifyCsvMedia({ productIds: ids.slice(i, i + 10), origin })).imageChecks);
        }
        if (!cancelled) setImageChecks(found);
      } catch (err) {
        if (!cancelled) setCheckError(err instanceof Error ? err.message : 'The photos could not be checked.');
      } finally {
        if (!cancelled) setIsPreparingUrls(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [checkedIds, checkedPhotos, origin, checkRun]);

  const csvPreview = useMemo(
    () => buildShopifyCsv(selectedProducts, { origin, imageChecks }),
    [selectedProducts, origin, imageChecks]
  );

  const { validation } = csvPreview;
  const csvBusy = selectedProducts.length === 0 || isPreparingUrls || Boolean(checkError) || !validation.productsIncluded;
  const csvStatus = isPreparingUrls
    ? { label: 'Checking photos', tone: 'text-muted' }
    : checkError
    ? { label: 'Not checked', tone: 'text-danger' }
    : !validation.valid
    ? { label: validation.productsIncluded ? 'Products left out' : 'Blocked', tone: 'text-danger' }
    : validation.imagesLeftOut
    ? { label: `${validation.imagesLeftOut} photo${validation.imagesLeftOut === 1 ? '' : 's'} failed`, tone: 'text-warning' }
    : { label: 'Ready', tone: 'text-success' };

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
      { origin, imageChecks }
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
      imageChecks,
    });
    onToast(`Downloaded WooCommerce CSV (${out.productCount} products, ${out.exportedImageCount} image URLs).`);
  };

  const handleDownloadZip = () => {
    if (selectedProducts.length === 0) {
      onToast('Select at least one product to package.');
      return;
    }
    const woo = buildWooCommerceCsv(selectedProducts, { origin, imageChecks });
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
      setApiError('Select at least one product to push.');
      return;
    }
    setIsExporting(true);
    setApiError(null);
    const total: StoreExportResult = { exported: [], errors: [] };
    setApiResult(total);
    try {
      // One at a time, so that a long list never runs into the server's time limit.
      for (const [i, product] of selectedProducts.entries()) {
        setProgress(`Sending ${i + 1} of ${selectedProducts.length}`);
        const productIds = [product.id];
        const result =
          mode === 'woo'
            ? await api.exportToWooCommerce({ storeUrl: storeUrl.trim(), consumerKey: consumerKey.trim(), consumerSecret: consumerSecret.trim(), productIds, publishStatus, origin })
            : await api.exportToShopify({ storeDomain: storeDomain.trim(), accessToken: accessToken.trim(), productIds, publishStatus });
        total.exported.push(...result.exported);
        total.errors.push(...result.errors);
        setApiResult({ exported: [...total.exported], errors: [...total.errors] });
      }
      onToast(`${total.exported.length} of ${selectedProducts.length} product(s) saved in ${mode === 'woo' ? 'WooCommerce' : 'Shopify'}.`);
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'The export failed.');
    } finally {
      setIsExporting(false);
      setProgress('');
    }
  };

  const photoResults = useMemo(
    () =>
      selectedProducts.flatMap((product) =>
        product.images.flatMap((img) => {
          const check = imageChecks[`${product.id}::${img.id}`];
          return check
            ? [{ key: `${product.id}::${img.id}`, title: product.generatedTitle || product.productNameInput, label: img.angleLabel || img.name, check }]
            : [];
        })
      ),
    [selectedProducts, imageChecks]
  );

  const switchMode = (next: ExportMode) => {
    setMode(next);
    setApiError(null);
    setApiResult(null);
  };
  const usesSavedShopify = connections?.shopify.saved && storeDomain.trim() === connections.shopify.storeDomain;
  const usesSavedWoo = connections?.woocommerce.saved && storeUrl.trim() === connections.woocommerce.storeUrl;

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
              Store exporter
            </h2>
            <p className="text-[11px] text-muted">
              Download import files for Shopify and WooCommerce, or send products straight to your store
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isExporting}
            onClick={() => switchMode('csv')}
            className={`rounded-full inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition ${
              mode === 'csv'
                ? 'border-line-strong bg-sandstone text-espresso'
                : 'border-line bg-canvas text-muted hover:text-espresso'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            CSV files
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => switchMode('api')}
            className={`rounded-full inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition ${
              mode === 'api'
                ? 'border-line-strong bg-sandstone text-espresso'
                : 'border-line bg-canvas text-muted hover:text-espresso'
            }`}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Send to Shopify
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => switchMode('woo')}
            className={`rounded-full inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition ${
              mode === 'woo'
                ? 'border-line-strong bg-sandstone text-espresso'
                : 'border-line bg-canvas text-muted hover:text-espresso'
            }`}
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Send to WooCommerce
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
                Each photo is opened first. Photos that fail are left out and listed below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCsv}
                disabled={csvBusy}
                className="rounded-full inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-xs font-medium text-espresso hover:border-line-strong disabled:opacity-40"
              >
                {copiedCsv ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCsv ? 'Copied' : 'Copy CSV'}
              </button>
              <button
                type="button"
                onClick={handleDownloadWooCsv}
                disabled={csvBusy}
                className="rounded-full inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-xs font-medium text-espresso hover:border-line-strong disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                WooCommerce CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={csvBusy}
                className="rounded-full inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-2 text-xs font-medium text-espresso hover:border-line-strong disabled:opacity-50"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                Catalogue ZIP
              </button>
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={csvBusy}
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
                {isPreparingUrls ? '…' : validation.imagesIncluded}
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
                role="status"
                className={`font-mono text-xs font-medium uppercase ${csvStatus.tone}`}
              >
                {csvStatus.label}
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

          {checkError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger-line bg-danger-tint px-3 py-2 text-[11px] text-danger">
              <span>The photos could not be checked. {checkError}</span>
              <button type="button" onClick={() => setCheckRun((n) => n + 1)} className="font-medium underline">Check again</button>
            </div>
          )}

          {photoResults.length > 0 && !isPreparingUrls && (
            <div className="space-y-1.5 rounded-xl border border-line bg-canvas p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-muted">
                <Link2 className="h-3 w-3" />
                Photo check ({photoResults.filter((r) => r.check.status === 'ready').length} of {photoResults.length} ready)
              </p>
              <ul className="max-h-36 space-y-1 overflow-y-auto text-[11px]">
                {photoResults.map(({ key, title, label, check }) => (
                  <li key={key} className="flex items-start justify-between gap-3">
                    <span className="min-w-0 truncate text-muted">{title.slice(0, 28)} ({label})</span>
                    {check.status === 'ready' && check.url ? (
                      <a href={check.url} target="_blank" rel="noreferrer" className="shrink-0 text-success hover:underline">
                        Ready, {check.width} × {check.height}
                      </a>
                    ) : (
                      <span className="max-w-[60%] text-right text-danger">{check.reason}</span>
                    )}
                  </li>
                ))}
              </ul>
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
              1. Click <strong>Download Shopify CSV</strong>.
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
            {mode === 'woo'
              ? 'Sends each product with its sizes, colours, SKUs, prices, stock and photos, then reads it back to compare. Create a Read/Write key in WooCommerce under Settings, Advanced, REST API.'
              : 'Sends each product with its sizes, colours, SKUs, prices, stock and photos, then compares what Shopify saved. The token needs write_products, write_files, write_inventory, read_locations, read_publications and write_publications.'}{' '}
            What you type here is not stored. A product that was sent before is updated, not added twice.
          </div>

          <div className={`grid gap-3 ${mode === 'woo' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
            {(mode === 'woo'
              ? ([
                  ['Store address', storeUrl, setStoreUrl, 'https://my-shop.com', 'url', true],
                  ['Consumer key', consumerKey, setConsumerKey, usesSavedWoo ? 'Saved on the server' : 'ck_...', 'password', !usesSavedWoo],
                  ['Consumer secret', consumerSecret, setConsumerSecret, usesSavedWoo ? 'Saved on the server' : 'cs_...', 'password', !usesSavedWoo],
                ] as const)
              : ([
                  ['Shopify store domain', storeDomain, setStoreDomain, 'your-store.myshopify.com', 'text', true],
                  ['Admin API access token', accessToken, setAccessToken, usesSavedShopify ? 'Saved on the server' : 'shpat_...', 'password', !usesSavedShopify],
                ] as const)
            ).map(([label, value, set, placeholder, type, required]) => (
              <label key={label} className="block text-xs">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-widest text-muted">{label}</span>
                <input
                  type={type}
                  required={required}
                  autoComplete="off"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  placeholder={placeholder}
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-xs text-espresso focus:border-espresso focus:outline-none"
                />
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                Save as:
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
                ? progress || 'Sending'
                : `Send ${selectedProducts.length} product(s) to ${mode === 'woo' ? 'WooCommerce' : 'Shopify'}`}
            </button>
          </div>

          {apiError && (
            <div className="rounded-xl border border-danger-line bg-danger-tint px-3 py-2 text-xs text-danger">
              {apiError}
            </div>
          )}

          {apiResult && apiResult.exported.length + apiResult.errors.length > 0 && (
            <div className="rounded-xl space-y-2 border border-line bg-canvas p-3 text-xs">
              {apiResult.exported.map((item) => (
                <div key={item.productId} className="space-y-1">
                  <div className={`flex items-center justify-between gap-2 ${item.differences.length ? 'text-warning' : 'text-success'}`}>
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      {item.differences.length ? <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
                      {item.title} {item.updated ? 'updated' : 'added'}
                    </span>
                    <a href={item.adminUrl} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1 font-medium underline">
                      Open in store
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </div>
                  <p className="text-[11px] text-muted">
                    Photos: {item.images.ready} ready
                    {item.images.processing > 0 && `, ${item.images.processing} still being processed by the store`}
                    {item.images.failed > 0 && `, ${item.images.failed} failed`}
                  </p>
                  {[...item.differences, ...item.warnings].map((note) => (
                    <p key={note} className="text-[11px] text-warning">{note}</p>
                  ))}
                </div>
              ))}
              {apiResult.errors.map((err) => (
                <div key={err.productId} className="text-danger">
                  {err.title} failed. {err.error}
                </div>
              ))}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
