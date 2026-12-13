import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileSearch,
  History,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ScanSearch,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import {
  AdminImageDisclosureRecord,
  DisclosureHistoryEntry,
  DisclosureStatusCode,
  ForensicsReport,
  ProductListing,
} from '../types/catalog';
import { ImageDisclosureBadge } from './ImageDisclosureBadge';

interface AdminTransparencyPanelProps {
  products?: ProductListing[];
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
  onDisclosureUpdated,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'forensics' | 'disclosures'>('forensics');
  const [forensicReports, setForensicReports] = useState<ForensicsReport[]>([]);
  const [loadingForensics, setLoadingForensics] = useState(true);
  const [analyzingCount, setAnalyzingCount] = useState(0);
  const [forensicsError, setForensicsError] = useState<string | null>(null);
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [forensicQuery, setForensicQuery] = useState('');
  const [forensicFilter, setForensicFilter] = useState<string>('ALL');
  const [activeReport, setActiveReport] = useState<ForensicsReport | null>(null);
  const [compareReportIds, setCompareReportIds] = useState<string[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const loadForensics = useCallback(async () => {
    setLoadingForensics(true);
    setForensicsError(null);
    try {
      const list = await api.listForensicsReports();
      setForensicReports(list);
      if (list.length > 0 && !activeReport) {
        setActiveReport(list[0]);
      }
    } catch (err) {
      setForensicsError(err instanceof Error ? err.message : 'Failed to load forensics reports.');
    } finally {
      setLoadingForensics(false);
    }
  }, [activeReport]);

  useEffect(() => {
    loadDisclosures();
    loadForensics();
  }, [loadDisclosures]);

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
      reader.readAsDataURL(file);
    });

  const handleAnalyzeFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files).filter((f) =>
      ['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
    );
    if (fileArray.length === 0) {
      setForensicsError('Please select valid JPEG, PNG, or WebP images.');
      return;
    }

    setForensicsError(null);
    setAnalyzingCount(fileArray.length);
    let newest: ForensicsReport | null = null;
    try {
      for (const file of fileArray) {
        const dataUrl = await readFileAsDataUrl(file);
        const report = await api.analyzeForensics({
          dataUrl,
          mimeType: file.type,
          fileName: file.name,
          productId: selectedProductId || undefined,
        });
        newest = report;
        setForensicReports((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
      }
      if (newest) setActiveReport(newest);
      onToast(`Completed real backend forensics analysis for ${fileArray.length} image(s).`);
    } catch (err) {
      setForensicsError(err instanceof Error ? err.message : 'Image forensics analysis failed.');
    } finally {
      setAnalyzingCount(0);
    }
  };

  const handleAnalyzeExistingImage = async (rec: AdminImageDisclosureRecord) => {
    setForensicsError(null);
    setAnalyzingCount(1);
    setSubTab('forensics');
    try {
      const report = await api.analyzeForensics({
        imageUrl: rec.imageUrl,
        fileName: rec.imageName,
        productId: rec.productId,
        imageId: rec.imageId,
      });
      setForensicReports((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
      setActiveReport(report);
      onToast(`Analysed "${rec.imageName}" in Authenticity Engine.`);
    } catch (err) {
      setForensicsError(err instanceof Error ? err.message : 'Failed to analyse image.');
    } finally {
      setAnalyzingCount(0);
    }
  };

  const downloadReportJson = (report: ForensicsReport) => {
    const blob = new Blob([JSON.stringify(report, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `authenticity-report-${report.imageName.replace(/[^a-z0-9._-]+/gi, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Downloaded JSON authenticity report.');
  };

  const toggleCompare = (id: string) => {
    setCompareReportIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev.slice(-2), id]
    );
  };

  const filteredForensicReports = useMemo(() => {
    return forensicReports.filter((rep) => {
      if (forensicFilter !== 'ALL' && rep.overallStatus !== forensicFilter) return false;
      if (!forensicQuery.trim()) return true;
      const q = forensicQuery.toLowerCase();
      return (
        rep.imageName.toLowerCase().includes(q) ||
        rep.overallStatus.toLowerCase().includes(q) ||
        (rep.exif?.cameraMake || '').toLowerCase().includes(q) ||
        (rep.exif?.software || '').toLowerCase().includes(q)
      );
    });
  }, [forensicReports, forensicFilter, forensicQuery]);

  const compareReports = useMemo(
    () => forensicReports.filter((r) => compareReportIds.includes(r.id)),
    [forensicReports, compareReportIds]
  );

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
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111827] text-white shrink-0">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#111827]">
              Authenticity &amp; Trust Engine
            </h2>
            <p className="text-xs text-[#6B7280]">
              Dual-axis image origin forensics (Camera vs AI vs Manipulated vs Stock) + customer-facing transparency disclosures.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8F7F4] p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setSubTab('forensics')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                subTab === 'forensics'
                  ? 'bg-[#111827] text-white shadow-sm'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <ScanSearch className="h-3.5 w-3.5" />
              Forensics Lab ({forensicReports.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('disclosures')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                subTab === 'disclosures'
                  ? 'bg-[#111827] text-white shadow-sm'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Customer Disclosures ({records.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              loadDisclosures();
              loadForensics();
            }}
            disabled={loading || loadingForensics}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading || loadingForensics ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {subTab === 'forensics' ? (
        <div className="space-y-5">
          {/* Multi-file Drag & Drop Forensics Uploader */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  if (e.dataTransfer.files?.length) {
                    handleAnalyzeFiles(e.dataTransfer.files);
                  }
                }}
                className={`rounded-xl border-2 border-dashed p-6 text-center transition ${
                  dragActive
                    ? 'border-[#DC2626] bg-[#FEF2F2]'
                    : 'border-[#D1D5DB] bg-white hover:border-[#9CA3AF]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      handleAnalyzeFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F3F4F6] text-[#111827]">
                  {analyzingCount > 0 ? (
                    <Loader2 className="h-5 w-5 animate-spin text-[#DC2626]" />
                  ) : (
                    <Upload className="h-5 w-5" />
                  )}
                </div>
                <h3 className="mt-3 text-sm font-bold text-[#111827]">
                  {analyzingCount > 0
                    ? `Analysing ${analyzingCount} image(s) on backend…`
                    : 'Upload or Drop Product Photos for Forensics'}
                </h3>
                <p className="mt-1 text-xs text-[#6B7280]">
                  Inspects JPEG/PNG/WebP byte structure, EXIF/XMP metadata, C2PA Content Credentials, 64-bit structural hash, and vision forensics.
                </p>

                {products.length > 0 && (
                  <div className="mt-4 text-left">
                    <label className="block text-[11px] font-semibold text-[#374151] mb-1">
                      Associate with Product (optional)
                    </label>
                    <select
                      value={selectedProductId}
                      onChange={(e) => setSelectedProductId(e.target.value)}
                      className="w-full rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-1.5 text-xs text-[#111827]"
                    >
                      <option value="">Standalone Forensics Check (no product)</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.generatedTitle || p.productNameInput} {p.sku ? `(${p.sku})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  disabled={analyzingCount > 0}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F2937] disabled:opacity-50"
                >
                  <ScanSearch className="h-3.5 w-3.5" />
                  Select Images to Analyse
                </button>
              </div>

              {forensicsError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{forensicsError}</span>
                </div>
              )}

              {/* Quick Catalog Images Selector */}
              {records.length > 0 && (
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 space-y-2.5">
                  <p className="text-xs font-bold text-[#111827]">
                    Run Forensics on Existing Catalog Images
                  </p>
                  <div className="max-h-56 overflow-y-auto divide-y divide-[#F3F4F6]">
                    {records.slice(0, 8).map((rec) => (
                      <div
                        key={`${rec.productId}-${rec.imageId}`}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <img
                            src={rec.imageUrl}
                            alt={rec.imageName}
                            className="h-8 w-8 rounded border border-[#E5E7EB] object-cover shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-[#111827]">
                              {rec.productTitle}
                            </p>
                            <p className="truncate text-[10px] text-[#6B7280]">{rec.imageName}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={analyzingCount > 0}
                          onClick={() => handleAnalyzeExistingImage(rec)}
                          className="shrink-0 rounded-md border border-[#D1D5DB] px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-[#F3F4F6]"
                        >
                          Analyse
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Active Visual Authenticity Report */}
            <div className="lg:col-span-7">
              {activeReport ? (
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 space-y-4 shadow-card">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F3F4F6] pb-3.5">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-[#111827] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          {activeReport.overallStatus}
                        </span>
                        {activeReport.confidenceScore !== null && (
                          <span className="font-mono text-xs font-semibold text-[#4B5563]">
                            Confidence: {Math.round(activeReport.confidenceScore * 100)}%
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1.5 text-sm font-bold text-[#111827]">
                        {activeReport.imageName}
                      </h3>
                      <p className="text-[11px] text-[#6B7280] font-mono">
                        Model: {activeReport.modelUsed || 'Byte/EXIF/C2PA Structural Engine'} •{' '}
                        {new Date(activeReport.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => downloadReportJson(activeReport)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Report
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                    <div className="sm:col-span-4 space-y-2">
                      <img
                        src={activeReport.imageUrl}
                        alt={activeReport.imageName}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F7F4] object-contain max-h-48"
                      />
                      <div className="rounded-lg bg-[#F9FAFB] p-2.5 font-mono text-[10px] text-[#4B5563] space-y-1">
                        <p>
                          Format:{' '}
                          <strong className="text-[#111827]">
                            {activeReport.exif?.structure?.format?.toUpperCase() || 'IMAGE'}{' '}
                            {activeReport.exif?.structure?.width
                              ? `(${activeReport.exif.structure.width}x${activeReport.exif.structure.height})`
                              : ''}
                          </strong>
                        </p>
                        <p>
                          64-bit dHash:{' '}
                          <strong className="text-[#111827]">{activeReport.perceptualHash}</strong>
                        </p>
                        {activeReport.exif?.shannonEntropy !== undefined && (
                          <p>
                            Entropy:{' '}
                            <strong className="text-[#111827]">
                              {activeReport.exif.shannonEntropy} bits/byte
                            </strong>
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="sm:col-span-8 space-y-3 text-xs">
                      {/* Assessment A: Image Origin */}
                      <div className="rounded-lg border border-[#E5E7EB] p-3 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                            <Camera className="h-3 w-3" />
                            Assessment A: Image Origin
                          </span>
                          <span className="font-mono text-[11px] font-bold text-[#111827]">
                            {activeReport.originAssessment.classification}
                          </span>
                        </div>
                        <p className="text-[#374151] leading-relaxed">
                          {activeReport.originAssessment.explanation}
                        </p>
                        {activeReport.originAssessment.visualEvidence.length > 0 && (
                          <ul className="list-disc pl-4 text-[11px] text-[#4B5563] space-y-0.5">
                            {activeReport.originAssessment.visualEvidence.map((ev, i) => (
                              <li key={i}>{ev}</li>
                            ))}
                          </ul>
                        )}
                        {activeReport.originAssessment.suspiciousRegions.length > 0 && (
                          <div className="rounded bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] text-[#991B1B]">
                            <strong>Suspicious regions:</strong>{' '}
                            {activeReport.originAssessment.suspiciousRegions.join('; ')}
                          </div>
                        )}
                      </div>

                      {/* Assessment B: Stock / Source */}
                      <div className="rounded-lg border border-[#E5E7EB] p-3 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                            <ImageIcon className="h-3 w-3" />
                            Assessment B: Stock &amp; Source
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-[#111827]">
                            {activeReport.stockAssessment.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#4B5563]">
                          {activeReport.stockAssessment.detail}
                        </p>
                      </div>

                      {/* C2PA & EXIF Summary */}
                      <div className="rounded-lg border border-[#E5E7EB] p-3 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                          C2PA Content Credentials &amp; EXIF Metadata
                        </span>
                        <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                          <p>
                            C2PA:{' '}
                            <strong className="text-[#111827]">
                              {activeReport.provenance.c2paPresent
                                ? `Present (${activeReport.provenance.signatureStatus})`
                                : 'Credentials not present'}
                            </strong>
                          </p>
                          <p>
                            EXIF Camera:{' '}
                            <strong className="text-[#111827]">
                              {activeReport.exif.cameraMake || 'None detected'}
                            </strong>
                          </p>
                          <p>
                            Software:{' '}
                            <strong className="text-[#111827]">
                              {activeReport.exif.software || 'None detected'}
                            </strong>
                          </p>
                          <p>
                            Manipulation risk:{' '}
                            <strong className="text-[#111827]">
                              {activeReport.originAssessment.manipulationRisk}
                            </strong>
                          </p>
                        </div>
                        <p className="text-[11px] text-[#6B7280] pt-1">
                          {activeReport.provenance.notes}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Probabilistic Disclaimer */}
                  <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E]">
                    <strong>Probabilistic Notice:</strong>{' '}
                    {activeReport.originAssessment.limitations ||
                      activeReport.disclaimer ||
                      'Automated image authenticity detection is probabilistic and cannot definitively guarantee origin.'}
                  </div>
                </div>
              ) : (
                <div className="flex h-full min-h-[280px] flex-col items-center justify-center rounded-xl border border-dashed border-[#D1D5DB] bg-white p-8 text-center">
                  <Sparkles className="h-8 w-8 text-[#9CA3AF]" />
                  <h3 className="mt-2 text-sm font-bold text-[#111827]">
                    No Image Selected Yet
                  </h3>
                  <p className="mt-1 max-w-sm text-xs text-[#6B7280]">
                    Upload JPEG, PNG, or WebP photographs on the left or pick an analysis record below to view the full dual-axis forensics report.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Side-by-side comparison tray */}
          {compareReports.length >= 2 && (
            <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
                  Side-by-Side Comparison ({compareReports.length} selected)
                </h3>
                <button
                  type="button"
                  onClick={() => setCompareReportIds([])}
                  className="text-xs font-semibold text-[#DC2626] hover:underline"
                >
                  Clear Comparison
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {compareReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3 text-xs space-y-2"
                  >
                    <img
                      src={rep.imageUrl}
                      alt={rep.imageName}
                      className="h-28 w-full rounded object-cover border border-[#E5E7EB]"
                    />
                    <p className="font-bold text-[#111827] truncate">{rep.imageName}</p>
                    <p className="font-semibold text-[#111827]">{rep.overallStatus}</p>
                    <p className="text-[11px] text-[#4B5563]">
                      Origin: {rep.originAssessment.classification} (
                      {rep.confidenceScore !== null
                        ? `${Math.round(rep.confidenceScore * 100)}%`
                        : 'Probabilistic'}
                      )
                    </p>
                    <p className="text-[11px] text-[#4B5563]">
                      Stock: {rep.stockAssessment.status}
                    </p>
                    <p className="font-mono text-[10px] text-[#6B7280]">
                      dHash: {rep.perceptualHash}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Analysis History Table */}
          <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F3F4F6] px-4 py-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
                  Authenticity Analysis History
                </h3>
                <p className="text-[11px] text-[#6B7280]">
                  Check 2-3 rows to compare forensics reports side by side.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={forensicFilter}
                  onChange={(e) => setForensicFilter(e.target.value)}
                  className="rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] px-2.5 py-1 text-xs"
                >
                  <option value="ALL">All Classifications</option>
                  <option value="Likely authentic photograph">Likely authentic</option>
                  <option value="Likely AI-generated">Likely AI-generated</option>
                  <option value="Possible manipulation">Possible manipulation</option>
                  <option value="Known stock match">Known stock match</option>
                  <option value="Inconclusive">Inconclusive</option>
                </select>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                  <input
                    type="search"
                    value={forensicQuery}
                    onChange={(e) => setForensicQuery(e.target.value)}
                    placeholder="Search reports…"
                    className="rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] py-1 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>
            </div>

            {filteredForensicReports.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#6B7280]">
                No forensic reports match the current search. Upload an image above to generate a live report.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F9FAFB] text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-2.5">Compare</th>
                      <th className="px-4 py-2.5">Image</th>
                      <th className="px-4 py-2.5">Classification</th>
                      <th className="px-4 py-2.5">Stock Check</th>
                      <th className="px-4 py-2.5">C2PA / EXIF</th>
                      <th className="px-4 py-2.5">Timestamp</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {filteredForensicReports.map((rep) => (
                      <tr key={rep.id} className="hover:bg-[#F9FAFB]">
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={compareReportIds.includes(rep.id)}
                            onChange={() => toggleCompare(rep.id)}
                            aria-label={`Compare ${rep.imageName}`}
                          />
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={rep.imageUrl}
                              alt={rep.imageName}
                              className="h-9 w-9 rounded border border-[#E5E7EB] object-cover shrink-0"
                            />
                            <span className="font-semibold text-[#111827] max-w-[160px] truncate">
                              {rep.imageName}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-[#111827]">
                          {rep.overallStatus}
                        </td>
                        <td className="px-4 py-2.5 text-[#4B5563]">
                          {rep.stockAssessment.status}
                        </td>
                        <td className="px-4 py-2.5 text-[#4B5563]">
                          {rep.provenance.c2paPresent
                            ? 'C2PA Verified'
                            : rep.exif.cameraMake || 'No EXIF camera'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[10px] text-[#6B7280]">
                          {new Date(rep.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveReport(rep)}
                            className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] px-2 py-1 text-[11px] font-semibold text-[#111827] hover:bg-white"
                          >
                            <Eye className="h-3 w-3" />
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadReportJson(rep)}
                            className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] px-2 py-1 text-[11px] font-semibold text-[#111827] hover:bg-white"
                          >
                            <Download className="h-3 w-3" />
                            JSON
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">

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
