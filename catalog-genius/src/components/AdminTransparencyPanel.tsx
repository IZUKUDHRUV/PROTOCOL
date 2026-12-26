import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileSearch,
  History,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import {
  AdminImageDisclosureRecord,
  DisclosureHistoryEntry,
  DisclosureStatusCode,
  ProductListing,
} from '../types/catalog';
import { AdminForensicsLab } from './AdminForensicsLab';
import { ImageDisclosureBadge } from './ImageDisclosureBadge';

interface AdminTransparencyPanelProps {
  products?: ProductListing[];
  onProductUpdated?: (product: ProductListing) => void;
  onDisclosureUpdated: () => void;
  onToast: (message: string) => void;
}

const STATUS_FILTER_OPTIONS: Array<{ id: 'ALL' | DisclosureStatusCode; label: string }> = [
  { id: 'ALL', label: 'All Images' },
  { id: 'AI_GENERATED', label: 'AI-generated' },
  { id: 'AI_MODIFIED', label: 'AI-modified' },
  { id: 'SELLER_DECLARED_ORIGINAL', label: 'Seller-declared original' },
  { id: 'AI_SUSPECTED', label: 'Possible AI' },
  { id: 'ORIGIN_UNVERIFIED', label: 'Origin unverified' },
];

type AdminActionType =
  | 'confirm_ai_generated'
  | 'confirm_ai_modified'
  | 'mark_seller_original'
  | 'mark_origin_unverified'
  | 'request_review'
  | 'rerun_detection';

const ACTION_TARGET_STATUS: Partial<Record<AdminActionType, DisclosureStatusCode>> = {
  confirm_ai_generated: 'AI_GENERATED',
  confirm_ai_modified: 'AI_MODIFIED',
  mark_seller_original: 'SELLER_DECLARED_ORIGINAL',
  mark_origin_unverified: 'ORIGIN_UNVERIFIED',
};

export const AdminTransparencyPanel: React.FC<AdminTransparencyPanelProps> = ({
  products = [],
  onProductUpdated,
  onDisclosureUpdated,
  onToast,
}) => {
  const [records, setRecords] = useState<AdminImageDisclosureRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DisclosureStatusCode>('ALL');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [overrideTarget, setOverrideTarget] = useState<{
    record: AdminImageDisclosureRecord;
    action: AdminActionType;
  } | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  const [evidenceRecord, setEvidenceRecord] = useState<{
    disclosure: AdminImageDisclosureRecord;
    history: DisclosureHistoryEntry[];
  } | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadDisclosures = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listAdminDisclosures();
      setRecords(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI transparency records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDisclosures();
  }, [loadDisclosures]);

  const filteredRecords = useMemo(() => {
    return records.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.disclosureStatus !== statusFilter) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        rec.productTitle.toLowerCase().includes(q) ||
        rec.imageName.toLowerCase().includes(q) ||
        rec.disclosureStatus.toLowerCase().includes(q) ||
        rec.evidenceSource.toLowerCase().includes(q)
      );
    });
  }, [records, statusFilter, query]);

  const summary = useMemo(() => {
    const counts: Record<DisclosureStatusCode, number> = {
      AI_GENERATED: 0,
      AI_MODIFIED: 0,
      SELLER_DECLARED_ORIGINAL: 0,
      AI_SUSPECTED: 0,
      ORIGIN_UNVERIFIED: 0,
    };
    let pendingReviews = 0;
    for (const r of records) {
      if (counts[r.disclosureStatus] !== undefined) counts[r.disclosureStatus] += 1;
      if (
        r.reviewStatus === 'pending_admin_review' ||
        r.reviewStatus === 'review_requested'
      ) {
        pendingReviews += 1;
      }
    }
    return { total: records.length, counts, pendingReviews };
  }, [records]);

  const submitAction = async (
    record: AdminImageDisclosureRecord,
    action: AdminActionType,
    reason?: string
  ) => {
    const targetStatus = ACTION_TARGET_STATUS[action];
    const automatedStatus = record.automatedDecision?.disclosureStatus;
    const needsOverrideReason =
      Boolean(targetStatus && automatedStatus && targetStatus !== automatedStatus);

    if (needsOverrideReason && !reason?.trim()) {
      setOverrideTarget({ record, action });
      setOverrideReason('');
      return;
    }

    const key = `${record.productId}::${record.imageId}`;
    setBusyKey(key);
    setError(null);
    try {
      const updated = await api.updateAdminDisclosure(record.productId, record.imageId, {
        action,
        reason: reason?.trim(),
      });
      setRecords((prev) =>
        prev.map((r) =>
          r.productId === record.productId && r.imageId === record.imageId
            ? { ...r, ...updated }
            : r
        )
      );
      setOverrideTarget(null);
      setOverrideReason('');
      onDisclosureUpdated();
      onToast(`Updated disclosure status for "${record.imageName}" (${updated.customerLabel}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update disclosure.');
    } finally {
      setBusyKey(null);
    }
  };

  const openEvidenceAndHistory = async (record: AdminImageDisclosureRecord) => {
    setLoadingHistory(true);
    setEvidenceRecord({ disclosure: record, history: [] });
    try {
      const res = await api.getAdminDisclosureHistory(record.productId, record.imageId);
      setEvidenceRecord({
        disclosure: { ...record, ...res.disclosure },
        history: res.history,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch disclosure history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1B4332] text-white shrink-0">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#1C1917]">AI Transparency &amp; Image Disclosures</h2>
            <p className="text-xs text-[#78716C]">
              Manage individual-image origin disclosures, provenance, detector evidence, and immutable override audit logs.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadDisclosures}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Multi-Image Forensics & Heatmap Lab */}
      <AdminForensicsLab
        products={products}
        onProductUpdated={(prod) => {
          if (onProductUpdated) onProductUpdated(prod);
          void loadDisclosures();
        }}
        onToast={onToast}
      />

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 shadow-card">
          <p className="text-[11px] font-medium text-[#78716C]">Tracked Images</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#1C1917]">{summary.total}</p>
        </div>
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 shadow-card">
          <p className="text-[11px] font-medium text-[#92400E]">AI-generated</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#92400E]">
            {summary.counts.AI_GENERATED}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 shadow-card">
          <p className="text-[11px] font-medium text-[#7C2D12]">AI-modified</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#7C2D12]">
            {summary.counts.AI_MODIFIED}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 shadow-card">
          <p className="text-[11px] font-medium text-[#44403C]">Seller Original</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#1C1917]">
            {summary.counts.SELLER_DECLARED_ORIGINAL}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 shadow-card">
          <p className="text-[11px] font-medium text-[#9A3412]">Possible AI</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#9A3412]">
            {summary.counts.AI_SUSPECTED}
          </p>
        </div>
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 shadow-card">
          <p className="text-[11px] font-medium text-[#57534E]">Needs Review</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#B45309]">
            {summary.pendingReviews}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[#F3C5C5] bg-[#FDF2F2] px-4 py-3 text-xs text-[#991B1B]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2DC] bg-white p-3.5 shadow-card">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                statusFilter === opt.id
                  ? 'bg-[#1C1917] text-white'
                  : 'bg-[#FAF9F6] text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A8A29E]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by product or image…"
            className="w-full rounded-lg border border-[#D6D3CD] bg-[#FAF9F6] py-1.5 pl-8 pr-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Records List */}
      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-[#E5E2DC] bg-white py-16 text-xs text-[#57534E]">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#1B4332]" />
          Loading individual-image disclosure records…
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D6D3CD] bg-white py-14 text-center text-xs text-[#78716C]">
          No image disclosure records match the current filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((rec) => {
            const key = `${rec.productId}::${rec.imageId}`;
            const isBusy = busyKey === key;
            return (
              <div
                key={key}
                className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card space-y-3"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  {/* Image + Identity */}
                  <div className="flex items-start gap-3.5 min-w-0">
                    <img
                      src={rec.imageUrl}
                      alt={rec.imageName}
                      className="h-20 w-20 rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] object-contain p-1 shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#1C1917]">{rec.productTitle}</p>
                        <span className="rounded bg-[#F7F6F2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#57534E]">
                          v{rec.imageVersion}
                        </span>
                      </div>
                      <p className="text-xs text-[#57534E]">
                        {rec.angleLabel} • <span className="font-mono text-[11px]">{rec.imageName}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <ImageDisclosureBadge
                          disclosure={{
                            disclosureStatus: rec.disclosureStatus,
                            customerLabel: rec.customerLabel,
                            evidenceBasis: rec.evidenceSource,
                            hasGenerationRecord: Boolean(rec.generationRecordId),
                            provenanceVerified: rec.provenanceStatus.startsWith('c2pa_verified'),
                            detectorPerformed: rec.detectorResult !== 'unavailable',
                            determinationSummary: rec.description,
                            limitation: '',
                            assignedAt: rec.assignedAt,
                            reviewStatus: rec.reviewStatus,
                          }}
                        />
                        <span className="rounded border border-[#E5E2DC] bg-[#FAF9F6] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
                          Review: {rec.reviewStatus}
                        </span>
                        {rec.adminDecision && (
                          <span className="rounded border border-[#C2DDD0] bg-[#EFF6F2] px-2 py-0.5 text-[10px] font-semibold text-[#1B4332]">
                            Admin decision on file
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Forensics Summary Grid */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:w-[460px] text-[11px]">
                    <div className="rounded-lg border border-[#F0EDE8] bg-[#FAF9F6] p-2.5">
                      <span className="block font-bold text-[#57534E]">Detection Result</span>
                      <span className="text-[#1C1917]">
                        {rec.detectorResult}
                        {typeof rec.detectorScore === 'number'
                          ? ` (${Math.round(rec.detectorScore * 100)}% indicator)`
                          : ''}
                      </span>
                      {rec.detectorModel && (
                        <span className="block font-mono text-[10px] text-[#78716C]">
                          {rec.detectorModel}
                        </span>
                      )}
                    </div>
                    <div className="rounded-lg border border-[#F0EDE8] bg-[#FAF9F6] p-2.5">
                      <span className="block font-bold text-[#57534E]">Provenance (C2PA)</span>
                      <span className="text-[#1C1917]">{rec.provenanceStatus}</span>
                      <span className="block text-[10px] text-[#78716C]">
                        EXIF present: {rec.provenance?.hasExif ? 'Yes (unverified)' : 'No'}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#F0EDE8] bg-[#FAF9F6] p-2.5">
                      <span className="block font-bold text-[#57534E]">Seller Declaration</span>
                      <span className="text-[#1C1917]">
                        {rec.sellerDeclaration || 'None on file'}
                      </span>
                    </div>
                    <div className="rounded-lg border border-[#F0EDE8] bg-[#FAF9F6] p-2.5">
                      <span className="block font-bold text-[#57534E]">
                        Generation Source / Updated
                      </span>
                      <span className="text-[#1C1917]">
                        {rec.generationRecordId
                          ? `${rec.generationModel || 'Studio'} (${rec.generationRecordId})`
                          : 'External upload / legacy'}
                      </span>
                      <span className="block font-mono text-[10px] text-[#78716C]">
                        {new Date(rec.updatedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Admin Actions Row */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#F0EDE8] pt-3">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'confirm_ai_generated')}
                    className="rounded-lg border border-[#E7C68E] bg-[#FEF7EC] px-2.5 py-1 text-[11px] font-semibold text-[#92400E] hover:bg-[#FDEFD9] disabled:opacity-50"
                  >
                    Confirm AI-generated
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'confirm_ai_modified')}
                    className="rounded-lg border border-[#E6C9B0] bg-[#FDF4EC] px-2.5 py-1 text-[11px] font-semibold text-[#7C2D12] hover:bg-[#FAE7D6] disabled:opacity-50"
                  >
                    Confirm AI-modified
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'mark_seller_original')}
                    className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] hover:bg-[#F7F6F2] disabled:opacity-50"
                  >
                    Mark seller-declared original
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'mark_origin_unverified')}
                    className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#57534E] hover:bg-[#F7F6F2] disabled:opacity-50"
                  >
                    Mark origin unverified
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'request_review')}
                    className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B45309] hover:bg-[#FEF7EC] disabled:opacity-50"
                  >
                    Request additional review
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'rerun_detection')}
                    className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1B4332] hover:bg-[#EFF6F2] disabled:opacity-50"
                  >
                    Re-run Detector
                  </button>
                  <button
                    type="button"
                    onClick={() => openEvidenceAndHistory(rec)}
                    className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#1C1917] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#292524]"
                  >
                    <History className="h-3 w-3" />
                    Evidence &amp; History
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Mandatory Reason Modal for Manual Override */}
      {overrideTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E2DC] bg-white p-5 shadow-elevated space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#1C1917]">Override Reason Required</h3>
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="rounded p-1 text-[#78716C] hover:bg-[#F7F6F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#57534E]">
              Overriding automated status{' '}
              <strong className="font-mono">
                {overrideTarget.record.automatedDecision?.disclosureStatus}
              </strong>{' '}
              for <strong>{overrideTarget.record.imageName}</strong> preserves the original
              automated record in audit history. Provide a factual reason below:
            </p>
            <textarea
              rows={3}
              required
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Explain why this automated status is being overridden..."
              className="w-full rounded-lg border border-[#D6D3CD] p-3 text-xs focus:border-[#1B4332] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="rounded-lg border border-[#D6D3CD] px-3 py-1.5 text-xs font-semibold text-[#57534E]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={overrideReason.trim().length < 3 || busyKey !== null}
                onClick={() =>
                  submitAction(overrideTarget.record, overrideTarget.action, overrideReason)
                }
                className="rounded-lg bg-[#1B4332] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#143628] disabled:opacity-50"
              >
                Save Override
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Evidence & Immutable History Drawer Modal */}
      {evidenceRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E5E2DC] bg-[#F7F6F2] shadow-elevated">
            <div className="flex items-center justify-between border-b border-[#E5E2DC] bg-white px-5 py-3.5">
              <div className="flex items-center gap-2">
                <FileSearch className="h-4 w-4 text-[#1B4332]" />
                <h3 className="text-sm font-bold text-[#1C1917]">
                  Evidence &amp; Disclosure History — {evidenceRecord.disclosure.imageName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEvidenceRecord(null)}
                className="rounded p-1 text-[#78716C] hover:bg-[#F7F6F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#57534E]">
                    Original Automated Result (Preserved)
                  </span>
                  <p className="font-mono font-bold text-[#1C1917]">
                    {evidenceRecord.disclosure.automatedDecision?.disclosureStatus}
                  </p>
                  <p className="text-[11px] text-[#57534E]">
                    Source: {evidenceRecord.disclosure.automatedDecision?.evidenceSource}
                  </p>
                  <p className="text-[11px] text-[#78716C]">
                    {evidenceRecord.disclosure.automatedDecision?.explanationDetail}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#57534E]">
                    Final Admin Decision
                  </span>
                  {evidenceRecord.disclosure.adminDecision ? (
                    <>
                      <p className="inline-flex items-center gap-1 font-mono font-bold text-[#1B4332]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {evidenceRecord.disclosure.adminDecision.disclosureStatus}
                      </p>
                      <p className="text-[11px] text-[#1C1917]">
                        Reason: {evidenceRecord.disclosure.adminDecision.reason}
                      </p>
                      <p className="text-[10px] text-[#78716C]">
                        By @{evidenceRecord.disclosure.adminDecision.adminUsername}
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] text-[#78716C]">
                      No manual admin override applied yet.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#57534E]">
                  Provenance &amp; Integrity Hash
                </span>
                <p className="font-mono text-[11px] text-[#44403C] break-all">
                  SHA-256: {evidenceRecord.disclosure.imageHash} (v
                  {evidenceRecord.disclosure.imageVersion})
                </p>
                <p className="text-[11px] text-[#57534E]">
                  {evidenceRecord.disclosure.provenance?.notes}
                </p>
                {evidenceRecord.disclosure.detectorExplanation && (
                  <p className="text-[11px] text-[#57534E]">
                    <strong>Detector:</strong> {evidenceRecord.disclosure.detectorExplanation} (
                    {evidenceRecord.disclosure.calibrationStatus})
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[#E5E2DC] bg-white p-3.5 space-y-2.5">
                <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#57534E]">
                  <Clock className="h-3.5 w-3.5" />
                  Immutable Audit Timeline
                </span>
                {loadingHistory ? (
                  <p className="text-xs text-[#78716C]">Loading audit entries…</p>
                ) : evidenceRecord.history.length === 0 ? (
                  <p className="text-xs text-[#78716C]">No history records recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-[#F0EDE8]">
                    {evidenceRecord.history.map((h) => (
                      <li key={h.id} className="py-2 space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#1C1917]">
                            {h.eventType} —{' '}
                            <span className="font-mono">{h.newStatus}</span>
                            {h.previousStatus && h.previousStatus !== h.newStatus
                              ? ` (from ${h.previousStatus})`
                              : ''}
                          </span>
                          <span className="font-mono text-[10px] text-[#78716C]">
                            v{h.imageVersion} • {new Date(h.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {h.reason && <p className="text-[11px] text-[#57534E]">{h.reason}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
