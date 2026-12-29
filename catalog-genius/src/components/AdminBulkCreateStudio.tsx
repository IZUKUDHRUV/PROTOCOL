import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Globe,
  Layers,
  Loader2,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { checkBulkRow, CREDITS_PER_LISTING, findRepeats, MAX_BULK_ROWS } from '../../shared/bulkRows.mjs';
import type { BulkDraftItem, BulkJob, BulkJobItem, BulkRowPayload } from '../types/bulk';
import { ProductListing } from '../types/catalog';
import { columnWarnings, rowFromProduct, rowsFromSpreadsheet } from '../utils/bulkRows';
import { EMPTY_RIGHTS, toConfirmation } from '../utils/imageRights';
import { BulkJobRow } from './bulk/BulkJobRow';
import { BulkQueueChecks } from './bulk/BulkQueueChecks';
import { ImageRightsForm } from './ImageRightsForm';
import {
  CatalogColumnField,
  ParsedSpreadsheet,
  parseCsvText,
  parseXlsxFile,
} from '../utils/spreadsheetParser';

interface BulkCreateStudioProps {
  products: ProductListing[];
  onProductUpdated: (product: ProductListing) => void;
  onToast: (msg: string) => void;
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
  { value: 'stock', label: 'Stock' },
  { value: 'variants', label: 'Variants' },
  { value: 'imageUrl', label: 'Reference Image URL' },
  { value: 'instructions', label: 'Additional Instructions' },
];

export const AdminBulkCreateStudio: React.FC<BulkCreateStudioProps> = ({
  products,
  onProductUpdated,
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
  const isUpload = (item: { imageUrl?: string }) =>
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

  const [jobs, setJobs] = useState<BulkJob[]>([]);
  const [retrying, setRetrying] = useState<number | null>(null);
  // Uploaded photos are too large for the saved job, so a retry in this visit takes them from here.
  const sentUploads = useRef(new Map<string, BulkRowPayload>());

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
        description: '',
        category: '',
        vendor: '',
        price: '',
        stock: '',
        sku: '',
        imageUrl: dataUrl,
        duplicateAction: 'skip',
      });
    }
    setDraftItems((prev) => [...prev, ...next]);
    if (next.length > 0) setRights(EMPTY_RIGHTS); // New photos need their own answer.
    onToast(
      files.length > 30
        ? `Queued ${next.length} image(s). Only the first 30 of ${files.length} files were read. Add the others separately.`
        : `Queued ${next.length} image(s) for bulk creation.`
    );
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
    const mapped = rowsFromSpreadsheet(parsedSheet, columnMapping);
    const unnamed = mapped.filter((item) => !item.name).length;
    setDraftItems((prev) => [...prev, ...mapped]);
    setParsedSheet(null);
    onToast(`Queued ${mapped.length} row(s) from the spreadsheet.${unnamed ? ` ${unnamed} without a product name.` : ''}`);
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
    const queued = new Set(draftItems.map((item) => item.productId));
    const mapped = products.filter((p) => !queued.has(p.id)).slice(0, 10).map(rowFromProduct);
    setDraftItems((prev) => [...prev, ...mapped]);
    onToast(`Queued ${mapped.length} of your ${products.length} catalog products.${mapped.length ? ' Choose what to do with them below.' : ''}`);
  };

  /** The product list belongs to the page, so it has to hear about what the server saved. */
  const refreshSaved = async (items: BulkJobItem[]) => {
    const ids = new Set(items.flatMap((item) => (item.productId ? [item.productId] : [])));
    if (ids.size === 0) return;
    const latest = await api.listProducts();
    latest.filter((p) => ids.has(p.id)).reverse().forEach(onProductUpdated);
  };

  const handleRunBulk = async () => {
    if (!canRun) return;
    setRunning(true);
    try {
      const selectedRef = discoveredRefs.find((r) => r.selected);
      const enriched: BulkRowPayload[] = draftItems.map((item) => ({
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
        const { job } = res;
        sentUploads.current.clear();
        enriched.forEach((item, i) => {
          if (isUpload(item)) sentUploads.current.set(`${job.id}:${i}`, item);
        });
        setJobs((prev) => [job, ...prev]);
        setDraftItems([]); // Running the same queue twice would make the products twice.
        onToast(
          `Saved ${job.succeededCount} of ${job.totalCount} as drafts or updates. Skipped ${job.skippedCount ?? 0}, failed ${job.failedCount} (${job.creditsConsumed} credits used).`
        );
        await refreshSaved(job.items);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bulk Create failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleRetryRow = async (jobId: string, item: BulkJobItem, changes: Partial<BulkDraftItem>) => {
    setRetrying(item.index);
    try {
      const { imageUrl, rightsConfirmation } = sentUploads.current.get(`${jobId}:${item.index}`) || {};
      const res = await api.retryBulkRow(jobId, item.index, { ...(imageUrl && { imageUrl, rightsConfirmation }), ...changes });
      setJobs((prev) => prev.map((job) => (job.id === jobId ? res.job : job)));
      setRemainingCredits(res.remainingCredits);
      onToast(res.item.status === 'failed' ? `Still failed: ${res.item.error}` : `${res.item.name}: ${res.item.status}.`);
      await refreshSaved([res.item]);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'The retry failed.');
    } finally {
      setRetrying(null);
    }
  };

  const latestJob = jobs[0];
  const repeats = useMemo(() => findRepeats(draftItems, products), [draftItems, products]);
  const runCount = draftItems.filter(
    (item, i) => checkBulkRow(item).problems.length === 0 && !(repeats[i] && item.duplicateAction === 'skip')
  ).length;
  const tooMany = draftItems.length > MAX_BULK_ROWS;
  const canRun = draftItems.length > 0 && !running && !tooMany && !(hasUploads && !confirmation);
  const estimatedCost = runCount * CREDITS_PER_LISTING;

  const handleExportLatestCsv = () => {
    if (!latestJob) return;
    const rows = [
      'Handle,Title,Body (HTML),Vendor,Tags,Status',
      ...latestJob.items
        .filter((i) => i.status === 'completed')
        .map((i) => {
          const handle = i.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const tags = (i.tags || []).join(', ');
          return `"${handle}","${i.name.replace(/"/g, '""')}","<p>${(i.seoTitle || i.name).replace(/"/g, '""')}</p>","","${tags}","draft"`;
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
                onChange={(e) => {
                  handleSpreadsheetUpload(e.target.files?.[0]);
                  e.target.value = ''; // Lets the same file be chosen again.
                }}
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
            {columnWarnings(parsedSheet.headers, columnMapping).map((warning) => (
              <p key={warning} role="alert" className="rounded-lg border border-gold bg-gold-tint p-3 text-xs text-warning">{warning}</p>
            ))}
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

        <BulkQueueChecks
          items={draftItems}
          repeats={repeats}
          disabled={running}
          onSetAction={(indexes, duplicateAction) =>
            setDraftItems((prev) => prev.map((item, i) => (indexes.includes(i) ? { ...item, duplicateAction } : item)))
          }
        />
        {tooMany && (
          <p role="alert" className="text-xs text-danger">
            A batch can have up to {MAX_BULK_ROWS} rows. This queue has {draftItems.length}, so split the file.
          </p>
        )}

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
              disabled={!canRun}
              onClick={handleRunBulk}
              className="inline-flex items-center gap-2 rounded-full bg-terracotta px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Orchestrating...
                </>
              ) : (
                `Run Orchestrator (${runCount} of ${draftItems.length} rows · up to ${estimatedCost} credits)`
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
              <BulkJobRow
                key={`${latestJob.id}-${item.index}`}
                item={item}
                hasPhotoInMemory={sentUploads.current.has(`${latestJob.id}:${item.index}`)}
                busy={retrying === item.index}
                disabled={retrying !== null || running}
                onRetry={(changes) => handleRetryRow(latestJob.id, item, changes)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
