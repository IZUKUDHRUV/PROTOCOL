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
import { GoldPill } from './ui/editorial';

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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-soft">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sandstone text-espresso shrink-0">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">AI Transparency &amp; Image Disclosures</h2>
            <p className="text-xs text-muted">
              Manage individual-image origin disclosures, provenance, detector evidence, and immutable override audit logs.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={loadDisclosures}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-espresso hover:bg-sandstone/60"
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
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-muted">Tracked Images</p>
          <p className="mt-1 font-serif text-3xl text-espresso font-medium lining-nums">{summary.total}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-warning">AI-generated</p>
          <p className="mt-1 font-serif text-3xl text-warning font-medium lining-nums">
            {summary.counts.AI_GENERATED}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-terracotta-deep">AI-modified</p>
          <p className="mt-1 font-serif text-3xl text-terracotta-deep font-medium lining-nums">
            {summary.counts.AI_MODIFIED}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-muted">Seller Original</p>
          <p className="mt-1 font-serif text-3xl text-espresso font-medium lining-nums">
            {summary.counts.SELLER_DECLARED_ORIGINAL}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-terracotta-deep">Possible AI</p>
          <p className="mt-1 font-serif text-3xl text-terracotta-deep font-medium lining-nums">
            {summary.counts.AI_SUSPECTED}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5 shadow-soft">
          <p className="text-[11px] font-medium text-muted">Needs Review</p>
          <p className="mt-1 font-serif text-3xl text-warning font-medium lining-nums">
            {summary.pendingReviews}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-danger-line bg-danger-tint px-4 py-3 text-xs text-danger"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5 shadow-soft">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                statusFilter === opt.id
                  ? 'bg-sandstone text-espresso'
                  : 'bg-canvas text-muted hover:text-espresso'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by product or image…"
            className="w-full rounded-lg border border-line bg-paper py-1.5 pl-8 pr-3 text-xs focus:border-terracotta focus:outline-none"
          />
        </div>
      </div>

      {/* Records List */}
      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-line bg-surface py-16 text-xs text-muted">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-terracotta-deep" />
          Loading individual-image disclosure records…
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface py-14 text-center text-xs text-muted">
          No image disclosure records match the current filter.
        </div>
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
          {filteredRecords.map((rec) => {
            const key = `${rec.productId}::${rec.imageId}`;
            const isBusy = busyKey === key;
            return (
              <div
                key={key}
                className="space-y-4 p-5"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  {/* Image + Identity */}
                  <div className="flex items-start gap-3.5 min-w-0">
                    <img
                      src={rec.imageUrl}
                      alt={rec.imageName}
                      className="h-20 w-20 shrink-0 rounded-lg bg-sandstone object-contain p-1.5"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-serif text-lg font-medium leading-snug tracking-tight text-espresso">{rec.productTitle}</p>
                        <span className="rounded-full bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted">
                          v{rec.imageVersion}
                        </span>
                      </div>
                      <p className="text-xs text-muted">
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
                        <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[10px] font-medium text-muted">
                          Review: {rec.reviewStatus}
                        </span>
                        {rec.imageHash && (
                          <GoldPill title={`SHA-256 ${rec.imageHash}`} className="font-mono">
                            {rec.imageHash.slice(0, 12)}
                          </GoldPill>
                        )}
                        {rec.adminDecision && (
                          <span className="rounded-full border border-success-line bg-success-tint px-2 py-0.5 text-[10px] font-medium text-success">
                            Admin decision on file
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Forensics Summary Grid */}
                  <div className="grid shrink-0 grid-cols-1 gap-x-6 gap-y-3 text-[11px] sm:grid-cols-2 lg:w-[420px]">
                    <div className="min-w-0 break-words border-t border-line pt-2">
                      <span className="block font-medium text-muted">Detection Result</span>
                      <span className="text-espresso">
                        {rec.detectorResult}
                        {typeof rec.detectorScore === 'number'
                          ? ` (${Math.round(rec.detectorScore * 100)}% indicator)`
                          : ''}
                      </span>
                      {rec.detectorModel && (
                        <span className="block font-mono text-[10px] text-muted">
                          {rec.detectorModel}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 break-words border-t border-line pt-2">
                      <span className="block font-medium text-muted">Provenance (C2PA)</span>
                      <span className="text-espresso">{rec.provenanceStatus}</span>
                      <span className="block text-[10px] text-muted">
                        EXIF present: {rec.provenance?.hasExif ? 'Yes (unverified)' : 'No'}
                      </span>
                    </div>
                    <div className="min-w-0 break-words border-t border-line pt-2">
                      <span className="block font-medium text-muted">Seller Declaration</span>
                      <span className="text-espresso">
                        {rec.sellerDeclaration || 'None on file'}
                      </span>
                    </div>
                    <div className="min-w-0 break-words border-t border-line pt-2">
                      <span className="block font-medium text-muted">
                        Generation Source / Updated
                      </span>
                      <span className="text-espresso">
                        {rec.generationRecordId
                          ? `${rec.generationModel || 'Studio'} (${rec.generationRecordId})`
                          : 'External upload / legacy'}
                      </span>
                      <span className="block font-mono text-[10px] text-muted">
                        {new Date(rec.updatedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Admin Actions Row */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'confirm_ai_generated')}
                    className="rounded-full border border-gold bg-gold-tint px-2.5 py-1 text-[11px] font-medium text-warning hover:bg-gold-tint disabled:opacity-50"
                  >
                    Confirm AI-generated
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'confirm_ai_modified')}
                    className="rounded-full border border-terracotta bg-gold-tint px-2.5 py-1 text-[11px] font-medium text-terracotta-deep hover:bg-gold-tint disabled:opacity-50"
                  >
                    Confirm AI-modified
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'mark_seller_original')}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-espresso hover:bg-sandstone/60 disabled:opacity-50"
                  >
                    Mark seller-declared original
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'mark_origin_unverified')}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-muted hover:bg-sandstone/60 disabled:opacity-50"
                  >
                    Mark origin unverified
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'request_review')}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-warning hover:bg-gold-tint disabled:opacity-50"
                  >
                    Request additional review
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => submitAction(rec, 'rerun_detection')}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-terracotta-deep hover:bg-success-tint disabled:opacity-50"
                  >
                    Re-run Detector
                  </button>
                  <button
                    type="button"
                    onClick={() => openEvidenceAndHistory(rec)}
                    className="order-first inline-flex items-center gap-1 rounded-full border border-terracotta bg-terracotta px-3 py-1 text-[11px] font-medium text-white hover:bg-terracotta-hover"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-line bg-surface p-5 shadow-lift space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">Override Reason Required</h3>
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="rounded-full p-1 text-muted hover:bg-sandstone/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted">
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
              className="w-full rounded-lg border border-line p-3 text-xs focus:border-terracotta focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="rounded-full border border-line px-3 py-1.5 text-xs font-medium text-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={overrideReason.trim().length < 3 || busyKey !== null}
                onClick={() =>
                  submitAction(overrideTarget.record, overrideTarget.action, overrideReason)
                }
                className="rounded-full bg-terracotta px-4 py-1.5 text-xs font-medium text-white hover:bg-terracotta-hover disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line bg-canvas shadow-lift">
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5">
              <div className="flex items-center gap-2">
                <FileSearch className="h-4 w-4 text-terracotta-deep" />
                <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
                  Evidence &amp; Disclosure History — {evidenceRecord.disclosure.imageName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEvidenceRecord(null)}
                className="rounded-full p-1 text-muted hover:bg-sandstone/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-line bg-surface p-3.5 space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                    Original Automated Result (Preserved)
                  </span>
                  <p className="font-mono font-medium text-espresso">
                    {evidenceRecord.disclosure.automatedDecision?.disclosureStatus}
                  </p>
                  <p className="text-[11px] text-muted">
                    Source: {evidenceRecord.disclosure.automatedDecision?.evidenceSource}
                  </p>
                  <p className="text-[11px] text-muted">
                    {evidenceRecord.disclosure.automatedDecision?.explanationDetail}
                  </p>
                </div>

                <div className="rounded-xl border border-line bg-surface p-3.5 space-y-1">
                  <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                    Final Admin Decision
                  </span>
                  {evidenceRecord.disclosure.adminDecision ? (
                    <>
                      <p className="inline-flex items-center gap-1 font-mono font-medium text-terracotta-deep">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {evidenceRecord.disclosure.adminDecision.disclosureStatus}
                      </p>
                      <p className="text-[11px] text-espresso">
                        Reason: {evidenceRecord.disclosure.adminDecision.reason}
                      </p>
                      <p className="text-[10px] text-muted">
                        By @{evidenceRecord.disclosure.adminDecision.adminUsername}
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] text-muted">
                      No manual admin override applied yet.
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-3.5 space-y-1.5">
                <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                  Provenance &amp; Integrity Hash
                </span>
                <p className="font-mono text-[11px] text-muted break-all">
                  SHA-256: {evidenceRecord.disclosure.imageHash} (v
                  {evidenceRecord.disclosure.imageVersion})
                </p>
                <p className="text-[11px] text-muted">
                  {evidenceRecord.disclosure.provenance?.notes}
                </p>
                {evidenceRecord.disclosure.detectorExplanation && (
                  <p className="text-[11px] text-muted">
                    <strong>Detector:</strong> {evidenceRecord.disclosure.detectorExplanation} (
                    {evidenceRecord.disclosure.calibrationStatus})
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-line bg-surface p-3.5 space-y-2.5">
                <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-muted">
                  <Clock className="h-3.5 w-3.5" />
                  Immutable Audit Timeline
                </span>
                {loadingHistory ? (
                  <p className="text-xs text-muted">Loading audit entries…</p>
                ) : evidenceRecord.history.length === 0 ? (
                  <p className="text-xs text-muted">No history records recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-line">
                    {evidenceRecord.history.map((h) => (
                      <li key={h.id} className="py-2 space-y-0.5">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-espresso">
                            {h.eventType} —{' '}
                            <span className="font-mono">{h.newStatus}</span>
                            {h.previousStatus && h.previousStatus !== h.newStatus
                              ? ` (from ${h.previousStatus})`
                              : ''}
                          </span>
                          <span className="font-mono text-[10px] text-muted">
                            v{h.imageVersion} • {new Date(h.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {h.reason && <p className="text-[11px] text-muted">{h.reason}</p>}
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
