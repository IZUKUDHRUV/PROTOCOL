import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { BatchJobRecord, MarketplaceStyleId, ProductListing } from '../types/catalog';
import { downloadShopifyCsv, downloadWooCommerceCsv } from '../utils/shopifyCsv';

interface CataloguesBatchViewProps {
  products: ProductListing[];
  onProductsCreated: () => void;
  onToast: (msg: string) => void;
}

const LANGUAGE_OPTIONS = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi (हिन्दी)' },
  { id: 'ta', label: 'Tamil (தமிழ்)' },
  { id: 'bn', label: 'Bengali (বাংলা)' },
  { id: 'mr', label: 'Marathi (मराठी)' },
];

export const CataloguesBatchView: React.FC<CataloguesBatchViewProps> = ({
  products,
  onProductsCreated,
  onToast,
}) => {
  const [batches, setBatches] = useState<BatchJobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fileName, setFileName] = useState('merchant-batch-50.csv');
  const [csvText, setCsvText] = useState('');
  const [marketplace, setMarketplace] = useState<MarketplaceStyleId>('shopify');
  const [language, setLanguage] = useState('en');

  const loadBatches = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listBatches();
      setBatches(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load batch jobs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const handleLoadSample50 = () => {
    const categories = ['Home & Lighting', 'Footwear & Leather', 'Apparel', 'Electronics', 'Kitchen & Dining'];
    const brands = ['KoraLiving', 'VastraCraft', 'LoomStudio', 'DeccanGoods', 'ArtisanBay'];
    const colors = ['Walnut Brown', 'Matte Black', 'Ivory White', 'Indigo', 'Terracotta'];
    const materials = ['Teak Wood', 'Full-Grain Leather', 'Organic Cotton', 'Anodised Aluminum', 'Stoneware'];

    const header = 'title,sku,category,brand,priceInr,stock,color,material,description';
    const rows = Array.from({ length: 50 }, (_, idx) => {
      const num = idx + 1;
      const cat = categories[idx % categories.length];
      const brand = brands[idx % brands.length];
      const color = colors[idx % colors.length];
      const mat = materials[idx % materials.length];
      const price = 799 + (idx % 12) * 250;
      const stock = 10 + (idx % 40);
      return `"${brand} Classic Edition Item #${num}","CG-BATCH-${String(num).padStart(3, '0')}","${cat}","${brand}",${price},${stock},"${color}","${mat}","Hand-finished ${color} ${mat} product tailored for Indian retail storefronts."`;
    });

    setFileName('sample-50-products.csv');
    setCsvText([header, ...rows].join('\n'));
    onToast('Loaded a realistic 50-product CSV into the batch queue.');
  };

  const handleFileChange = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.onerror = () => setError(`Failed to read ${file.name}.`);
    reader.readAsText(file);
  };

  const handleRunBatch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!csvText.trim()) {
      setError('Upload a CSV file or load the sample 50-product CSV first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { batch } = await api.createBatchJob({
        csvText,
        fileName,
        marketplace,
        language,
      });
      setBatches((prev) => [batch, ...prev.filter((b) => b.id !== batch.id)]);
      onProductsCreated();
      onToast(
        `Batch completed: ${batch.successCount} listing(s) created, ${batch.failedCount} failed.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch catalogue job failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const parsedRowCount = Math.max(0, csvText.trim().split(/\r?\n/).filter(Boolean).length - 1);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111827] text-white shrink-0">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#111827]">
              Catalogues &amp; Batch Generation (50+ Products)
            </h2>
            <p className="text-xs text-[#6B7280]">
              Upload a merchant CSV of 50+ SKUs to generate SEO titles, multilingual copy, tags, and compliance-ready drafts.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleLoadSample50}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#DC2626]" />
            Load 50-Product Sample CSV
          </button>
          <button
            type="button"
            onClick={() => downloadShopifyCsv(products)}
            disabled={products.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export Shopify CSV
          </button>
          <button
            type="button"
            onClick={() => downloadWooCommerceCsv(products)}
            disabled={products.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1F2937] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export WooCommerce CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Batch Builder Form */}
      <form
        onSubmit={handleRunBatch}
        className="grid grid-cols-1 gap-5 lg:grid-cols-12 rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card"
      >
        <div className="lg:col-span-4 space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#111827] mb-1.5">
              1. Upload Merchant CSV File
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#D1D5DB] bg-[#F9FAFB] p-5 text-center hover:border-[#111827]">
              <Upload className="h-5 w-5 text-[#4B5563]" />
              <span className="mt-2 text-xs font-semibold text-[#111827]">
                {fileName || 'Choose CSV file'}
              </span>
              <span className="mt-0.5 text-[11px] text-[#6B7280]">
                Columns: title, sku, category, brand, priceInr, stock, color, material, description
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleFileChange(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                Target Channel
              </label>
              <select
                value={marketplace}
                onChange={(e) => setMarketplace(e.target.value as MarketplaceStyleId)}
                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-2 text-xs"
              >
                <option value="shopify">Shopify</option>
                <option value="woocommerce">WooCommerce</option>
                <option value="amazon">Amazon India</option>
                <option value="flipkart">Flipkart</option>
                <option value="myntra">Myntra</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                Listing Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-2 text-xs"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.id} value={lang.id}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !csvText.trim()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#DC2626] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Processing {parsedRowCount} rows…
              </>
            ) : (
              <>
                <Play className="h-4 w-4" />
                Generate Catalogue ({parsedRowCount} rows)
              </>
            )}
          </button>
        </div>

        <div className="lg:col-span-8 flex flex-col">
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-[#111827]">
              2. CSV Data Preview &amp; Inline Editor
            </label>
            <span className="font-mono text-[11px] text-[#6B7280]">
              {parsedRowCount} data row(s) detected
            </span>
          </div>
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={10}
            placeholder="title,sku,category,brand,priceInr,stock,color,material,description"
            className="flex-1 w-full rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] p-3 font-mono text-[11px] text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
          />
        </div>
      </form>

      {/* Batch Job History */}
      <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#F3F4F6] px-5 py-3.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
            Batch Processing Jobs
          </h3>
          <button
            type="button"
            onClick={loadBatches}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#4B5563] hover:text-[#111827]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[#6B7280]">Loading batch history…</div>
        ) : batches.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#6B7280]">
            No batch jobs run yet. Load the 50-product sample or upload your own CSV above.
          </div>
        ) : (
          <div className="divide-y divide-[#F3F4F6]">
            {batches.map((job) => {
              const pct =
                job.totalCount > 0 ? Math.round((job.processedCount / job.totalCount) * 100) : 0;
              return (
                <div key={job.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 min-w-[220px]">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-[#059669]" />
                      <span className="text-xs font-bold text-[#111827]">{job.fileName}</span>
                      <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#374151]">
                        {job.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6B7280] font-mono">
                      {job.successCount}/{job.totalCount} succeeded • {job.failedCount} failed •{' '}
                      {new Date(job.createdAt).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 flex-1 max-w-xs">
                    <div className="h-2 flex-1 rounded-full bg-[#F3F4F6] overflow-hidden">
                      <div
                        className="h-full bg-[#111827] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono text-xs font-bold text-[#111827]">{pct}%</span>
                  </div>

                  {job.errors.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const failedHeader = 'title,sku,description';
                        const failedLines = job.errors.map(
                          (er) => `"Retry Item ${er.sku || er.rowIndex}","${er.sku || ''}","Retry item"`
                        );
                        setCsvText([failedHeader, ...failedLines].join('\n'));
                        setFileName(`retry-${job.fileName}`);
                        onToast(`Prepared ${job.errors.length} failed row(s) for retry.`);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D1D5DB] px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Retry Failed ({job.errors.length})
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
