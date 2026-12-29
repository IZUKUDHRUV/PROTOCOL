import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Globe,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { ProductListing } from '../types/catalog';
import { EMPTY_RIGHTS, toConfirmation } from '../utils/imageRights';
import { ImageRightsForm } from './ImageRightsForm';
import {
  CatalogColumnField,
  ParsedSpreadsheet,
  parseCsvText,
  parseXlsxFile,
} from '../utils/spreadsheetParser';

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
  approved?: boolean;
}

const STYLE_TEMPLATES = [
  { id: 'white-background', label: 'Clean White Packshot' },
  { id: 'lifestyle', label: 'Editorial Lifestyle Scene' },
  { id: 'three-quarter', label: 'Three-Quarter Studio Angle' },
  { id: 'minimal-dark', label: 'Dark Luxury Backdrop' },
];

const COLUMN_FIELD_OPTIONS: Array<{ value: CatalogColumnField; label: string }> = [
  { value: 'ignore', label: '— Ignore —' },
  { value: 'name', label: 'Product Name' },
  { value: 'brand', label: 'Brand / Vendor' },
  { value: 'category', label: 'Category' },
  { value: 'description', label: 'Description' },
  { value: 'specs', label: 'Specifications' },
  { value: 'colour', label: 'Colour' },
  { value: 'material', label: 'Material' },
  { value: 'sku', label: 'SKU' },
  { value: 'price', label: 'Price' },
  { value: 'variants', label: 'Variants' },
  { value: 'imageUrl', label: 'Reference Image URL' },
  { value: 'instructions', label: 'Additional Instructions' },
];

export const AdminBulkCreateStudio: React.FC<BulkCreateStudioProps> = ({
  products,
  onToast,
}) => {
  const [draftItems, setDraftItems] = useState<BulkDraftItem[]>([]);
  const [parsedSheet, setParsedSheet] = useState<ParsedSpreadsheet | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<number, CatalogColumnField>>({});
  const [orchestratorPrompt, setOrchestratorPrompt] = useState(
    'Generate professional e-commerce images for every product, preserve brand identity, create SEO-friendly descriptions, and prepare everything for Shopify.'
  );
  const [plannedSteps, setPlannedSteps] = useState<
    Array<{ id: string; toolGroup: string; action: string }>
  >([]);
  const [styleTemplate, setStyleTemplate] = useState('white-background');
  const [running, setRunning] = useState(false);
  const [rights, setRights] = useState(EMPTY_RIGHTS);

  // Uploaded files need an answer. Links are checked by the server, and saved photos keep their own record.
  const isUpload = (item: BulkDraftItem) =>
    Boolean(item.imageUrl?.startsWith('data:')) &&
    !products.some((p) =>
      p.images.some((img) => img.url === item.imageUrl && img.rights && img.rights.basis !== 'UNCONFIRMED')
    );
  const hasUploads = draftItems.some(isUpload);
  const confirmation = toConfirmation(rights);
  const [remainingCredits, setRemainingCredits] = useState<number>(1000);

  // Reference Discovery state
  const [refQuery, setRefQuery] = useState('');
  const [refUrl, setRefUrl] = useState('');
  const [discoveringRefs, setDiscoveringRefs] = useState(false);
  const [discoveredRefs, setDiscoveredRefs] = useState<
    Array<{
      id: string;
      imageUrl: string;
      sourceUrl: string;
      sourceName: string;
      sourceTier: string;
      licenseNote: string;
      selected: boolean;
    }>
  >([]);
  const [refNotice, setRefNotice] = useState<string | null>(null);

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
        photoNote?: string;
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
        description: `Uploaded via Bulk AI Catalog Studio (${file.name})`,
        category: 'General',
        vendor: 'Catalog Genius',
        price: '₹999',
        sku: `BULK-${Date.now().toString().slice(-4)}-${next.length + 1}`,
        imageUrl: dataUrl,
        approved: true,
      });
    }
    setDraftItems((prev) => [...prev, ...next]);
    if (next.length > 0) setRights(EMPTY_RIGHTS); // New photos need their own answer.
    onToast(`Queued ${next.length} image(s) for bulk creation.`);
  };

  const handleSpreadsheetUpload = async (file?: File | null) => {
    if (!file) return;
    try {
      const parsed = file.name.toLowerCase().endsWith('.xlsx')
        ? await parseXlsxFile(file)
        : parseCsvText(await file.text(), file.name);
      setParsedSheet(parsed);
      setColumnMapping(parsed.suggestedMapping);
      onToast(`Loaded ${parsed.rows.length} row(s) from ${file.name}. Confirm column mapping below.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to parse spreadsheet.');
    }
  };

  const applyMappedSpreadsheet = () => {
    if (!parsedSheet) return;
    const mapped: BulkDraftItem[] = parsedSheet.rows
      .map((row, idx) => {
        const record: Record<string, string> = {};
        row.forEach((val, colIdx) => {
          const field = columnMapping[colIdx];
          if (field && field !== 'ignore' && val) {
            record[field] = record[field] ? `${record[field]} · ${val}` : val;
          }
        });
        const extraSpecs = [record.specs, record.colour, record.material, record.variants, record.instructions]
          .filter(Boolean)
          .join(' | ');
        return {
          name: record.name || '',
          description: [record.description, extraSpecs].filter(Boolean).join('\n'),
          category: record.category || 'General',
          vendor: record.brand || 'Catalog Genius',
          price: record.price || '₹999',
          sku: record.sku || `SHEET-${idx + 1}`,
          imageUrl: record.imageUrl || '',
          approved: true,
        };
      })
      .filter((item) => Boolean(item.name));

    setDraftItems((prev) => [...prev, ...mapped]);
    setParsedSheet(null);
    onToast(`Mapped and queued ${mapped.length} product(s) from spreadsheet.`);
  };

  const handleDiscoverReferences = async () => {
    if ((!refQuery.trim() && !refUrl.trim()) || discoveringRefs) return;
    setDiscoveringRefs(true);
    setRefNotice(null);
    try {
      const res = await api.discoverReferences({
        productName: refQuery.trim(),
        sourceUrl: refUrl.trim() || undefined,
      });
      setDiscoveredRefs(
        (res.references || []).map((r, i) => ({
          ...r,
          selected: i === 0,
        }))
      );
      if (res.awaitingCredentials && res.message) {
        setRefNotice(res.message);
      } else if (res.references.length === 0) {
        setRefNotice('No permitted references found. You can upload photos or continue without references.');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Reference discovery failed.');
    } finally {
      setDiscoveringRefs(false);
    }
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
      approved: true,
    }));
    setDraftItems(mapped);
    onToast(`Loaded ${mapped.length} existing catalog item(s) into Bulk Studio.`);
  };

  const handleRunBulk = async (itemsToRun = draftItems) => {
    if (itemsToRun.length === 0 || running || (itemsToRun.some(isUpload) && !confirmation)) return;
    setRunning(true);
    try {
      const selectedRef = discoveredRefs.find((r) => r.selected);
      const enriched = itemsToRun.map((item) => ({
        ...item,
        imageUrl: item.imageUrl || selectedRef?.imageUrl || undefined,
        sourceUrl: item.imageUrl ? undefined : selectedRef?.sourceUrl,
        rightsConfirmation: isUpload(item) && confirmation ? confirmation : undefined,
      }));
      const res = await api.orchestrateBulkCatalog({
        instruction: orchestratorPrompt,
        styleTemplate,
        items: enriched,
      });
      setPlannedSteps(res.steps || []);
      if (typeof res.remainingCredits === 'number') {
        setRemainingCredits(res.remainingCredits);
      }
      if (res.job) {
        setJobs((prev) => [res.job!, ...prev]);
        onToast(
          `Bulk Orchestrator finished: ${res.job.succeededCount}/${res.job.totalCount} succeeded (${res.job.creditsConsumed} credits used).`
        );
      }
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
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-widest text-muted">Queued Products</p>
          <p className="mt-1 font-serif text-3xl font-medium tracking-tight">{draftItems.length}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-widest text-muted">Last Job Succeeded</p>
          <p className="mt-1 font-serif text-3xl font-medium tracking-tight text-success">{latestJob?.succeededCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-widest text-muted">Last Job Failed</p>
          <p className="mt-1 font-serif text-3xl font-medium tracking-tight text-danger">{latestJob?.failedCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-widest text-muted">Est. Credit Cost</p>
          <p className="mt-1 font-serif text-3xl font-medium tracking-tight">{estimatedCost}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-widest text-muted">Remaining Credits</p>
          <p className="mt-1 font-serif text-3xl font-medium tracking-tight">{remainingCredits}</p>
        </div>
      </div>

      {/* Single-Prompt AI Orchestrator + Spreadsheet Import */}
      <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg flex items-center gap-2 font-medium tracking-tight">
              <Layers className="h-4 w-4" /> Bulk AI Catalog Studio (Excel .xlsx &amp; CSV)
            </h3>
            <p className="text-xs text-muted mt-0.5">
              Upload an .xlsx or .csv spreadsheet (or drag &amp; drop photos), map columns, and run one natural-language instruction across your catalog.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadExistingProducts}
              className="rounded-full border border-line px-3 py-2 text-xs font-medium hover:opacity-80"
            >
              Load Existing Catalog
            </button>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-3 py-2 text-xs font-medium hover:opacity-80">
              <FileSpreadsheet className="h-3.5 w-3.5" /> Import .XLSX / .CSV
              <input
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => handleSpreadsheetUpload(e.target.files?.[0])}
              />
            </label>
          </div>
        </div>

        {/* Flexible Column Mapping Drawer */}
        {parsedSheet && (
          <div className="rounded-lg border border-line bg-sandstone p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium">
                Map Columns from {parsedSheet.fileName} ({parsedSheet.rows.length} rows)
              </p>
              <button
                type="button"
                onClick={applyMappedSpreadsheet}
                className="rounded-full bg-terracotta px-3 py-1.5 text-xs font-medium text-white"
              >
                Apply Mapping &amp; Queue Rows
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              {parsedSheet.headers.map((header, idx) => (
                <label key={`${header}-${idx}`} className="block space-y-1">
                  <span className="text-[11px] font-medium text-muted truncate block">
                    {header}
                  </span>
                  <select
                    value={columnMapping[idx] || 'ignore'}
                    onChange={(e) =>
                      setColumnMapping((prev) => ({
                        ...prev,
                        [idx]: e.target.value as CatalogColumnField,
                      }))
                    }
                    className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                  >
                    {COLUMN_FIELD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Single Natural-Language Instruction */}
        <label className="block space-y-1.5">
          <span className="text-xs font-medium flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" /> Single-Prompt AI Orchestrator Instruction
          </span>
          <textarea
            rows={2}
            value={orchestratorPrompt}
            onChange={(e) => setOrchestratorPrompt(e.target.value)}
            className="w-full rounded-lg border px-3 py-2 text-xs"
          />
        </label>

        {/* Drag & Drop Zone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleImageDrop(e.dataTransfer.files);
          }}
          className="rounded-lg border border-dashed border-line bg-sandstone p-5 text-center space-y-2"
        >
          <Upload className="h-5 w-5 mx-auto text-muted" />
          <p className="text-xs font-medium">Drag &amp; drop multiple product images here</p>
          <label className="inline-block cursor-pointer rounded-lg border border-line px-3 py-1.5 text-[11px] font-medium">
            Browse Images
            <input
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handleImageDrop(e.target.files)}
            />
          </label>
        </div>

        {hasUploads && <ImageRightsForm value={rights} onChange={setRights} disabled={running} />}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium text-muted">Style Template:</span>
            <select
              value={styleTemplate}
              onChange={(e) => setStyleTemplate(e.target.value)}
              className="rounded-lg border px-3 py-2 text-xs"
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
                className="rounded-full border border-line px-3 py-2 text-xs font-medium text-muted"
              >
                Clear Queue
              </button>
            )}
            <button
              type="button"
              disabled={running || draftItems.length === 0 || (hasUploads && !confirmation)}
              onClick={() => handleRunBulk(draftItems)}
              className="inline-flex items-center gap-2 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Orchestrating...
                </>
              ) : (
                `Run Orchestrator (${draftItems.length} items · Est. ${estimatedCost} credits)`
              )}
            </button>
          </div>
        </div>

        {plannedSteps.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-3 pt-2">
            {plannedSteps.map((st, idx) => (
              <div key={st.id} className="rounded-lg border border-line bg-sandstone p-2.5 text-[11px]">
                <span className="font-medium">{idx + 1}. {st.toolGroup}</span>
                <p className="text-muted">{st.action}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Automatic Product Reference Discovery */}
      <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
        <div>
          <h3 className="font-serif text-lg flex items-center gap-2 font-medium tracking-tight">
            <Globe className="h-4 w-4" /> Automatic Product Reference Discovery
          </h3>
          <p className="text-xs text-muted">
            Search permitted product sources or paste an official brand/retailer product URL to retrieve reference photos and metadata before generation.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3 text-xs">
          <input
            type="text"
            value={refQuery}
            onChange={(e) => setRefQuery(e.target.value)}
            placeholder="e.g., Nike Air Force 1 Low '07 Triple White"
            className="rounded-lg border px-3 py-2"
          />
          <input
            type="url"
            value={refUrl}
            onChange={(e) => setRefUrl(e.target.value)}
            placeholder="Optional direct brand/retailer URL"
            className="rounded-lg border px-3 py-2"
          />
          <button
            type="button"
            disabled={discoveringRefs || (!refQuery.trim() && !refUrl.trim())}
            onClick={handleDiscoverReferences}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
          >
            {discoveringRefs ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            Discover References
          </button>
        </div>

        {refNotice && (
          <p className="rounded-lg border border-gold bg-gold-tint p-3 text-xs text-warning">
            {refNotice}
          </p>
        )}

        {discoveredRefs.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-3">
            {discoveredRefs.map((ref) => (
              <div
                key={ref.id}
                onClick={() =>
                  setDiscoveredRefs((prev) =>
                    prev.map((r) => (r.id === ref.id ? { ...r, selected: !r.selected } : r))
                  )
                }
                className={`cursor-pointer rounded-lg border p-2.5 text-xs space-y-1.5 ${
                  ref.selected
                    ? 'border-terracotta bg-sandstone'
                    : 'border-line opacity-75'
                }`}
              >
                <img src={ref.imageUrl} alt={ref.sourceName} className="h-28 w-full object-contain rounded-lg bg-black/30" />
                <p className="font-medium truncate">{ref.sourceName}</p>
                <p className="text-[10px] text-muted">{ref.licenseNote}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Soft Accent Shimmer Placeholder Rows While AI Is Generating */}
      {running && (
        <div className="rounded-xl border border-line bg-surface p-5 space-y-2.5" aria-busy="true" aria-label="Generating catalog content">
          <p className="text-xs font-medium text-muted">
            AI is generating catalog listings…
          </p>
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-11 w-full rounded-lg cg-shimmer" />
          ))}
        </div>
      )}

      {/* Latest Job Results */}
      {latestJob && (
        <div className="rounded-xl border border-line bg-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif text-lg font-medium tracking-tight">
              Batch Results ({latestJob.id}) — {latestJob.styleTemplate}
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
                  className="inline-flex items-center gap-1 rounded-full border border-gold px-3 py-1.5 text-xs font-medium text-warning"
                >
                  <RefreshCw className="h-3 w-3" /> Retry Failed
                </button>
              )}
              <button
                type="button"
                onClick={handleExportLatestCsv}
                className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-xs font-medium"
              >
                <Download className="h-3.5 w-3.5" /> Export Completed CSV
              </button>
            </div>
          </div>
          <div className="divide-y divide-line rounded-lg border border-line text-sm">
            {latestJob.items.map((item) => (
              <div key={`${latestJob.id}-${item.index}`} className="cg-row-arrive flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div>
                  <p className="font-medium">{item.name}</p>
                  {item.error ? (
                    <p className="text-[11px] text-danger">{item.error}</p>
                  ) : (
                    <p className="text-[11px] text-muted">
                      SEO: {item.seoTitle} • Tags: {(item.tags || []).slice(0, 4).join(', ')}
                    </p>
                  )}
                  {item.photoNote && <p className="text-[11px] text-warning">Photo not added. {item.photoNote}</p>}
                </div>
                {item.status === 'completed' ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Completed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-danger">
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
