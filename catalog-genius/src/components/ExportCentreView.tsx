import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileCheck2,
  XCircle,
} from 'lucide-react';
import { ProductListing } from '../types/catalog';
import {
  buildShopifyCsv,
  buildWooCommerceCsv,
  downloadShopifyCsv,
  downloadWooCommerceCsv,
  validateShopifyCsv,
} from '../utils/shopifyCsv';
import { buildZipArchive } from '../utils/zipBuilder';

interface ExportCentreViewProps {
  products: ProductListing[];
  onToast: (msg: string) => void;
}

export const ExportCentreView: React.FC<ExportCentreViewProps> = ({ products, onToast }) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const targetProducts = useMemo(() => {
    if (selectedIds.length === 0) return products;
    return products.filter((p) => selectedIds.includes(p.id));
  }, [products, selectedIds]);

  const validation = useMemo(() => validateShopifyCsv(targetProducts), [targetProducts]);

  const handleShopifyDownload = () => {
    if (!validation.valid) {
      onToast('Export blocked: resolve CSV validation errors first.');
      return;
    }
    const res = downloadShopifyCsv(targetProducts);
    onToast(
      res.skippedInlineImageCount > 0
        ? `Downloaded Shopify CSV (${validation.productsCount} products). Skipped ${res.skippedInlineImageCount} private/inline image(s) lacking public URLs.`
        : `Downloaded validated Shopify CSV (${validation.productsCount} products, ${validation.variantsCount} variants).`
    );
  };

  const handleWooDownload = () => {
    if (targetProducts.length === 0) {
      onToast('No products selected to export.');
      return;
    }
    downloadWooCommerceCsv(targetProducts);
    onToast(`Downloaded WooCommerce CSV (${targetProducts.length} product(s)).`);
  };

  const handleZipDownload = () => {
    if (!validation.valid) {
      onToast('ZIP export blocked: resolve Shopify CSV validation errors first.');
      return;
    }
    const shopify = buildShopifyCsv(targetProducts).csv;
    const woocommerce = buildWooCommerceCsv(targetProducts).csv;
    const catalogJson = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        productCount: targetProducts.length,
        validationSummary: validation,
        products: targetProducts,
      },
      null,
      2
    );

    const blob = buildZipArchive([
      { name: 'shopify-products.csv', content: shopify },
      { name: 'woocommerce-products.csv', content: woocommerce },
      { name: 'catalog-genius-manifest.json', content: catalogJson },
    ]);

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `catalog-genius-export-${new Date().toISOString().slice(0, 10)}.zip`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Downloaded Complete Catalogue ZIP (${targetProducts.length} product(s)).`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111827] text-white shrink-0">
            <FileCheck2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#111827]">
              Export Centre &amp; CSV Schema Validator
            </h2>
            <p className="text-xs text-[#6B7280]">
              Validates all 32 official Shopify CSV columns, multi-variant handles, public image URLs, UTF-8 escaping, and builds WooCommerce &amp; ZIP bundles.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!validation.valid}
            onClick={handleShopifyDownload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1F2937] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Download Shopify CSV
          </button>
          <button
            type="button"
            disabled={targetProducts.length === 0}
            onClick={handleWooDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Download WooCommerce CSV
          </button>
          <button
            type="button"
            disabled={!validation.valid}
            onClick={handleZipDownload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-40"
          >
            <Archive className="h-3.5 w-3.5" />
            Complete Catalogue ZIP
          </button>
        </div>
      </div>

      {/* Validation Metrics */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Schema Status</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-bold">
            {validation.valid ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-[#059669]" />
                <span className="text-[#065F46]">Shopify Ready</span>
              </>
            ) : (
              <>
                <XCircle className="h-4 w-4 text-[#DC2626]" />
                <span className="text-[#991B1B]">Validation Errors</span>
              </>
            )}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Products Included</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111827]">
            {validation.productsCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Variants Included</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111827]">
            {validation.variantsCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Public Images</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#111827]">
            {validation.imagesCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <p className="text-[11px] font-medium text-[#6B7280]">Warnings / Errors</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#B45309]">
            {validation.warnings.length} / {validation.errors.length}
          </p>
        </div>
      </div>

      {/* Errors & Warnings */}
      {(validation.errors.length > 0 || validation.warnings.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {validation.errors.length > 0 && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#991B1B]">
                <XCircle className="h-4 w-4" />
                Blocking Errors ({validation.errors.length})
              </h3>
              <ul className="list-disc pl-5 text-xs text-[#991B1B] space-y-1">
                {validation.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          {validation.warnings.length > 0 && (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#92400E]">
                <AlertTriangle className="h-4 w-4" />
                Export Warnings ({validation.warnings.length})
              </h3>
              <ul className="list-disc pl-5 text-xs text-[#92400E] space-y-1 max-h-40 overflow-y-auto">
                {validation.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Optional Subset Filter */}
      <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
            Filter Export Scope (default: all {products.length} products)
          </h3>
          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs font-semibold text-[#DC2626] hover:underline"
            >
              Reset to All Products
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-64 overflow-y-auto">
          {products.map((p) => {
            const checked = selectedIds.includes(p.id);
            return (
              <label
                key={p.id}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs hover:bg-[#F9FAFB]"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setSelectedIds((prev) =>
                      checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                    )
                  }
                />
                <span className="truncate font-medium text-[#111827]">
                  {p.generatedTitle || p.productNameInput}
                </span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
};
