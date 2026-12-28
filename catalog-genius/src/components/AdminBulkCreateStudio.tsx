import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { ProductListing } from '../types/catalog';

interface BulkCreateStudioProps {
  products: ProductListing[];
  onRefreshProducts?: () => void;
  onToast: (msg: string) => void;
}

interface BulkDraftItem {
  name: string;
  description: string;
  category: string;
  vendor: string;
  price: string;
  sku: string;
  imageUrl?: string;
}

const STYLE_TEMPLATES = [
  { id: 'white-background', label: 'Clean White Packshot' },
  { id: 'lifestyle', label: 'Editorial Lifestyle Scene' },
  { id: 'three-quarter', label: 'Three-Quarter Studio Angle' },
  { id: 'minimal-dark', label: 'Dark Luxury Backdrop' },
];

export const AdminBulkCreateStudio: React.FC<BulkCreateStudioProps> = ({
  products,
  onToast,
}) => {
  const [draftItems, setDraftItems] = useState<BulkDraftItem[]>([]);
  const [styleTemplate, setStyleTemplate] = useState('white-background');
  const [running, setRunning] = useState(false);
  const [remainingCredits, setRemainingCredits] = useState<number>(1000);
  const [jobs, setJobs] = useState<
    Array<{
      id: string;
      createdAt: string;
      styleTemplate: string;
      totalCount: number;
      succeededCount: number;
      failedCount: number;
      creditsConsumed: number;
      items: Array<{
        index: number;
        productId?: string;
        name: string;
        status: 'completed' | 'failed';
        error?: string;
        seoTitle?: string;
        tags?: string[];
      }>;
    }>
  >([]);

  const loadJobs = useCallback(async () => {
    try {
      const res = await api.getBulkJobs();
      setJobs(res.jobs || []);
      if (typeof res.remainingCredits === 'number') {
        setRemainingCredits(res.remainingCredits);
      }
    } catch {
      // Ignore initial load error if unauthenticated
    }
  }, []);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const handleImageDrop = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const next: BulkDraftItem[] = [];
    for (const file of Array.from(files).slice(0, 30)) {
      if (!file.type.startsWith('image/')) continue;
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.readAsDataURL(file);
      });
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
      next.push({
        name: cleanName || 'New Product',
        description: `Uploaded via Bulk Create Studio (${file.name})`,
        category: 'General',
        vendor: 'Catalog Genius',
        price: '₹999',
        sku: `BULK-${Date.now().toString().slice(-4)}-${next.length + 1}`,
        imageUrl: dataUrl,
      });
    }
    setDraftItems((prev) => [...prev, ...next]);
    onToast(`Queued ${next.length} image(s) for bulk creation.`);
  };

  const handleCsvUpload = async (file?: File | null) => {
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      onToast('CSV must contain a header row and at least one product row.');
      return;
    }
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const idxName = headers.findIndex((h) => h.includes('name') || h.includes('title'));
    const idxPrice = headers.findIndex((h) => h.includes('price'));
    const idxCat = headers.findIndex((h) => h.includes('category'));
    const idxDesc = headers.findIndex((h) => h.includes('desc'));
    const idxSku = headers.findIndex((h) => h.includes('sku'));
    const idxVendor = headers.findIndex((h) => h.includes('vendor') || h.includes('brand'));
    const idxImg = headers.findIndex((h) => h.includes('image'));

    const parsed: BulkDraftItem[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const name = idxName >= 0 ? cols[idxName] : cols[0];
      if (!name) continue;
      parsed.push({
        name,
        price: (idxPrice >= 0 && cols[idxPrice]) || '₹999',
        category: (idxCat >= 0 && cols[idxCat]) || 'General',
        description: (idxDesc >= 0 && cols[idxDesc]) || '',
        sku: (idxSku >= 0 && cols[idxSku]) || `CSV-${i}`,
        vendor: (idxVendor >= 0 && cols[idxVendor]) || 'Catalog Genius',
        imageUrl: idxImg >= 0 ? cols[idxImg] : '',
      });
    }
    setDraftItems((prev) => [...prev, ...parsed]);
    onToast(`Imported ${parsed.length} row(s) from ${file.name}.`);
  };

  const handleLoadExistingProducts = () => {
    const mapped: BulkDraftItem[] = products.slice(0, 10).map((p) => ({
      name: p.generatedTitle || p.productNameInput || 'Untitled',
      description: p.generatedDescription || p.sellerNotes || '',
      category: p.generatedCategory || 'General',
      vendor: p.vendor || 'Catalog Genius',
      price: p.askingPrice || '₹999',
      sku: p.sku || p.id,
      imageUrl: p.images?.[0]?.url || '',
    }));
    setDraftItems(mapped);
    onToast(`Loaded ${mapped.length} existing catalog item(s) into Bulk Studio.`);
  };

  const handleRunBulk = async (itemsToRun = draftItems) => {
    if (itemsToRun.length === 0 || running) return;
    setRunning(true);
    try {
      const res = await api.runBulkCreateJob({
        styleTemplate,
        items: itemsToRun,
      });
      setRemainingCredits(res.remainingCredits);
      setJobs((prev) => [res.job, ...prev]);
      onToast(
        `Bulk Create finished: ${res.job.succeededCount}/${res.job.totalCount} succeeded (${res.job.creditsConsumed} credits used).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bulk Create failed.');
    } finally {
      setRunning(false);
    }
  };

  const latestJob = jobs[0];
  const estimatedCost = draftItems.length * 2;

  const handleExportLatestCsv = () => {
    if (!latestJob) return;
    const rows = [
      'Handle,Title,Body (HTML),Vendor,Tags,Status',
      ...latestJob.items
        .filter((i) => i.status === 'completed')
        .map((i) => {
          const handle = i.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const tags = (i.tags || []).join(', ');
          return `"${handle}","${i.name.replace(/"/g, '""')}","<p>${(i.seoTitle || i.name).replace(/"/g, '""')}</p>","Catalog Genius","${tags}","draft"`;
        }),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bulk-catalog-${latestJob.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="border border-[#262626] bg-[#121212] p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#8E8E93]">Queued Items</p>
          <p className="mt-1 text-2xl font-bold text-white">{draftItems.length}</p>
        </div>
        <div className="border border-[#262626] bg-[#121212] p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#8E8E93]">Last Job Succeeded</p>
          <p className="mt-1 text-2xl font-bold text-[#34D399]">{latestJob?.succeededCount ?? 0}</p>
        </div>
        <div className="border border-[#262626] bg-[#121212] p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#8E8E93]">Last Job Failed</p>
          <p className="mt-1 text-2xl font-bold text-[#EF4444]">{latestJob?.failedCount ?? 0}</p>
        </div>
        <div className="border border-[#262626] bg-[#121212] p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#8E8E93]">Est. Credit Cost</p>
          <p className="mt-1 text-2xl font-bold text-white">{estimatedCost}</p>
        </div>
        <div className="border border-[#262626] bg-[#121212] p-4">
          <p className="text-[10px] uppercase tracking-wider text-[#8E8E93]">Remaining Credits</p>
          <p className="mt-1 text-2xl font-bold text-[#A85D35]">{remainingCredits}</p>
        </div>
      </div>

      {/* Upload & Controls */}
      <div className="border border-[#262626] bg-[#121212] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#A85D35]" /> Bulk Create Studio
            </h2>
            <p className="text-xs text-[#8E8E93] mt-0.5">
              Drop multiple product photos, import a CSV catalog, or select existing listings to generate grounded SEO titles, tags, and styled variants in bulk.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadExistingProducts}
              className="border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-[11px] font-semibold text-white hover:border-white"
            >
              Load Existing Catalog
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-[11px] font-semibold text-white hover:border-white">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Import CSV
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => handleCsvUpload(e.target.files?.[0])}
              />
            </label>
          </div>
        </div>

        {/* Drag & Drop Zone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleImageDrop(e.dataTransfer.files);
          }}
          className="border border-dashed border-[#444444] bg-[#0A0A0A] p-6 text-center space-y-2"
        >
          <Upload className="h-6 w-6 text-[#A85D35] mx-auto" />
          <p className="text-xs font-semibold text-white">
            Drag &amp; drop multiple product images here
          </p>
          <label className="inline-block cursor-pointer border border-[#333333] px-3 py-1.5 text-[11px] text-[#D4D4D8] hover:border-white">
            Browse Files
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handleImageDrop(e.target.files)}
            />
          </label>
        </div>

        {/* Template + Execute */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#8E8E93] font-semibold">Shared Style Template:</span>
            <select
              value={styleTemplate}
              onChange={(e) => setStyleTemplate(e.target.value)}
              className="border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-white"
            >
              {STYLE_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            {draftItems.length > 0 && (
              <button
                type="button"
                onClick={() => setDraftItems([])}
                className="border border-[#333333] px-3 py-2 text-[11px] font-semibold text-[#8E8E93] hover:text-white"
              >
                Clear Queue
              </button>
            )}
            <button
              type="button"
              disabled={running || draftItems.length === 0}
              onClick={() => handleRunBulk(draftItems)}
              className="inline-flex items-center gap-2 border border-white bg-white px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing...
                </>
              ) : (
                `Generate ${draftItems.length} Listing(s) (${estimatedCost} Credits)`
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Latest Job Results */}
      {latestJob && (
        <div className="border border-[#262626] bg-[#121212] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white">
              Latest Bulk Job ({latestJob.id}) — {latestJob.styleTemplate}
            </h3>
            <div className="flex items-center gap-2">
              {latestJob.failedCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    handleRunBulk(
                      latestJob.items
                        .filter((i) => i.status === 'failed')
                        .map((i) => ({
                          name: i.name,
                          description: '',
                          category: 'General',
                          vendor: 'Catalog Genius',
                          price: '₹999',
                          sku: `RETRY-${i.index + 1}`,
                        }))
                    )
                  }
                  className="inline-flex items-center gap-1 border border-[#D58B43] px-3 py-1.5 text-[11px] font-semibold text-[#D58B43]"
                >
                  <RefreshCw className="h-3 w-3" /> Retry Failed
                </button>
              )}
              <button
                type="button"
                onClick={handleExportLatestCsv}
                className="inline-flex items-center gap-1.5 border border-[#333333] bg-[#0A0A0A] px-3 py-1.5 text-[11px] font-semibold text-white hover:border-white"
              >
                <Download className="h-3.5 w-3.5" /> Export Completed CSV
              </button>
            </div>
          </div>
          <div className="divide-y divide-[#262626] border border-[#262626] bg-[#0A0A0A] text-xs">
            {latestJob.items.map((item) => (
              <div key={`${latestJob.id}-${item.index}`} className="flex items-center justify-between gap-3 px-3 py-2">
                <div>
                  <p className="font-semibold text-white">{item.name}</p>
                  {item.error ? (
                    <p className="text-[11px] text-[#EF4444]">{item.error}</p>
                  ) : (
                    <p className="text-[11px] text-[#8E8E93]">
                      SEO: {item.seoTitle} • Tags: {(item.tags || []).slice(0, 4).join(', ')}
                    </p>
                  )}
                </div>
                {item.status === 'completed' ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#34D399]">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Completed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EF4444]">
                    <AlertTriangle className="h-3.5 w-3.5" /> Failed
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
