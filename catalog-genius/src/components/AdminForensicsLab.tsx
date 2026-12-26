import React, { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  Flame,
  Loader2,
  Plus,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { api } from '../api/client';
import { ForensicsReport, ProductListing } from '../types/catalog';

interface AdminForensicsLabProps {
  products?: ProductListing[];
  onProductUpdated?: (product: ProductListing) => void;
  onToast: (message: string) => void;
}

interface LabReportEntry {
  dataUrl: string;
  report: ForensicsReport;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    r.readAsDataURL(file);
  });
}

function classificationTone(cls: ForensicsReport['classification']) {
  if (cls === 'Likely AI-generated image') {
    return 'border-[#522626] bg-[#1A0D0D] text-[#FCA5A5]';
  }
  if (cls === 'Potentially manipulated or partially AI-edited image') {
    return 'border-[#4D3B1A] bg-[#1A150E] text-[#FBBF24]';
  }
  if (cls === 'Likely authentic photograph') {
    return 'border-[#166534] bg-[#EFF6F2] text-[#34D399]';
  }
  return 'border-[#333333] bg-[#121212] text-[#A1A1AA]';
}

export const AdminForensicsLab: React.FC<AdminForensicsLabProps> = ({
  products = [],
  onProductUpdated,
  onToast,
}) => {
  const [queued, setQueued] = useState<Array<{ fileName: string; mimeType: string; dataUrl: string }>>([]);
  const [entries, setEntries] = useState<LabReportEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [attachProductId, setAttachProductId] = useState<string>(products[0]?.id || '');
  const [attachingIdx, setAttachingIdx] = useState<number | null>(null);

  const enqueueFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList).slice(0, 8);
    const items: Array<{ fileName: string; mimeType: string; dataUrl: string }> = [];
    for (const file of picked) {
      if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
        onToast(`Skipped ${file.name}: only JPEG, PNG, and WebP images are supported.`);
        continue;
      }
      const dataUrl = await readAsDataUrl(file);
      items.push({ fileName: file.name, mimeType: file.type, dataUrl });
    }
    if (items.length > 0) {
      setQueued((prev) => [...prev, ...items].slice(0, 10));
    }
  };

  const runForensics = async () => {
    if (queued.length === 0 || running) return;
    setRunning(true);
    try {
      const res = await api.analyzeForensicsImages(queued);
      const nextEntries: LabReportEntry[] = res.reports.map((report, i) => ({
        dataUrl: queued[i]?.dataUrl || '',
        report,
      }));
      setEntries((prev) => [...nextEntries, ...prev]);
      setQueued([]);
      onToast(`Analyzed ${nextEntries.length} image(s) using content-based forensics.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Forensics analysis failed.');
    } finally {
      setRunning(false);
    }
  };

  const downloadReport = (report: ForensicsReport) => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `forensics-${report.fileName.replace(/[^a-z0-9._-]/gi, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const attachToProduct = async (entry: LabReportEntry, index: number) => {
    if (!attachProductId || !entry.dataUrl) return;
    setAttachingIdx(index);
    try {
      const sellerDecl =
        entry.report.disclosureStatus === 'AI_GENERATED'
          ? 'ai_generated'
          : entry.report.disclosureStatus === 'AI_MODIFIED'
          ? 'ai_modified'
          : 'unsure';
      const out = await api.declareImageOrigin({
        productId: attachProductId,
        imageId: `forensic-${Date.now()}`,
        sellerDeclaration: sellerDecl,
        dataUrl: entry.dataUrl,
        mimeType: entry.report.mimeType,
        fileName: entry.report.fileName,
        newImage: {
          name: entry.report.fileName,
          url: entry.dataUrl,
          angleLabel: 'Forensics Checked',
          isPrimary: false,
          dimensions: entry.report.technicalEvidence.dimensions,
        },
      });
      if (onProductUpdated) onProductUpdated(out.product);
      onToast(`Attached "${entry.report.fileName}" to selected product.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not attach image to product.');
    } finally {
      setAttachingIdx(null);
    }
  };

  return (
    <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#1C1917]">
            Content-Based Image Authenticity &amp; Manipulation Lab
          </h3>
          <p className="text-xs text-[#78716C]">
            Upload individual or multiple photos (JPEG, PNG, WebP — including compressed, resized, or cropped variants). Evaluates spatial pixel variance, localized patch splicing, compression quantization, EXIF, and C2PA provenance.
          </p>
        </div>

        <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={showHeatmap}
            onChange={(e) => setShowHeatmap(e.target.checked)}
          />
          <Flame className="h-3.5 w-3.5 text-[#A85D35]" />
          Show Heatmap Overlay
        </label>
      </div>

      {/* Drag & Drop Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void enqueueFiles(e.dataTransfer.files);
        }}
        className={`border-2 border-dashed p-5 text-center transition ${
          isDragging ? 'border-white bg-[#1A1A1A]' : 'border-[#333333] bg-[#0A0A0A]'
        }`}
      >
        <UploadCloud className="mx-auto h-7 w-7 text-[#8E8E93]" />
        <p className="mt-2 text-xs font-semibold text-white">
          Drag &amp; drop test photos here, or select multiple JPEG / PNG / WebP files
        </p>
        <p className="mt-0.5 text-[11px] text-[#8E8E93]">
          Probabilistic assessment: outputs &ldquo;Inconclusive&rdquo; when evidence is ambiguous instead of guessing from filenames.
        </p>
        <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 border border-white bg-white px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A]">
          <Plus className="h-3.5 w-3.5" />
          Choose Images
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => void enqueueFiles(e.target.files)}
          />
        </label>
      </div>

      {/* Queued Batch */}
      {queued.length > 0 && (
        <div className="border border-[#262626] bg-[#0A0A0A] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              Queued for Analysis ({queued.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setQueued([])}
                className="border border-[#333333] px-3 py-1.5 text-[11px] font-semibold text-[#8E8E93] hover:text-white"
              >
                Clear Queue
              </button>
              <button
                type="button"
                disabled={running}
                onClick={runForensics}
                className="inline-flex items-center gap-1.5 border border-white bg-white px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] disabled:opacity-50"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {running ? 'Running Forensics…' : `Analyze ${queued.length} Image(s)`}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {queued.map((q, idx) => (
              <div key={idx} className="w-20 border border-[#262626] bg-[#121212] p-1 text-center">
                <img src={q.dataUrl} alt={q.fileName} className="h-14 w-full object-contain" />
                <p className="mt-1 truncate text-[10px] text-[#A1A1AA]">{q.fileName}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Detailed Forensic Reports */}
      {entries.length > 0 && (
        <div className="space-y-4">
          {entries.map((entry, idx) => {
            const { report, dataUrl } = entry;
            return (
              <div
                key={report.id || idx}
                className="border border-[#262626] bg-[#0A0A0A] p-4 space-y-4"
              >
                <div className="grid gap-4 lg:grid-cols-12">
                  {/* Image + 4x4 Interactive Heatmap Overlay */}
                  <div className="lg:col-span-4 space-y-2">
                    <div className="relative overflow-hidden border border-[#262626] bg-[#121212]">
                      <img
                        src={dataUrl}
                        alt={report.fileName}
                        className="h-56 w-full object-contain"
                      />
                      {showHeatmap && report.visualEvidence.heatmapGrid?.length > 0 && (
                        <div
                          className="pointer-events-none absolute inset-0 grid"
                          style={{
                            gridTemplateRows: `repeat(${report.visualEvidence.heatmapGrid.length}, minmax(0, 1fr))`,
                            gridTemplateColumns: `repeat(${
                              report.visualEvidence.heatmapGrid[0]?.length || 4
                            }, minmax(0, 1fr))`,
                          }}
                        >
                          {report.visualEvidence.heatmapGrid.flatMap((row, rIdx) =>
                            row.map((val, cIdx) => {
                              const alpha = Math.max(0.04, Math.min(0.62, val * 0.65));
                              const color =
                                val >= 0.55
                                  ? `rgba(239, 68, 68, ${alpha})`
                                  : val >= 0.35
                                  ? `rgba(245, 158, 11, ${alpha})`
                                  : `rgba(16, 185, 129, ${alpha * 0.45})`;
                              return (
                                <div
                                  key={`${rIdx}-${cIdx}`}
                                  style={{ backgroundColor: color }}
                                  className="border border-white/10"
                                />
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-[#8E8E93] flex items-center justify-between">
                      <span className="truncate">{report.fileName}</span>
                      <span>
                        {report.technicalEvidence.dimensions} ({report.analysisMs}ms)
                      </span>
                    </p>
                  </div>

                  {/* Assessments & Evidence */}
                  <div className="lg:col-span-8 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider ${classificationTone(
                            report.classification
                          )}`}
                        >
                          {report.classification}
                        </span>
                        <span className="border border-[#333333] bg-[#121212] px-2.5 py-1 font-mono text-[11px] font-bold text-white">
                          Confidence: {report.confidencePercent}%
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => downloadReport(report)}
                        className="inline-flex items-center gap-1 border border-[#333333] px-2.5 py-1 text-[10px] font-semibold uppercase text-white hover:border-white"
                      >
                        <Download className="h-3 w-3" />
                        Download Report
                      </button>
                    </div>

                    <p className="leading-relaxed text-[#E4E4E7]">{report.humanExplanation}</p>

                    {report.insufficientEvidenceWarning && (
                      <div className="border border-[#4D3B1A] bg-[#1A150E] p-2.5 text-[11px] text-[#FBBF24] flex items-start gap-2">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>{report.insufficientEvidenceWarning}</span>
                      </div>
                    )}

                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="border border-[#262626] bg-[#121212] p-2.5 space-y-1">
                        <p className="text-[10px] font-semibold uppercase text-[#8E8E93]">
                          Stock / Source Assessment
                        </p>
                        <p className="font-semibold text-white">{report.stockAssessment.status}</p>
                        <p className="text-[11px] text-[#8E8E93]">{report.stockAssessment.note}</p>
                      </div>
                      <div className="border border-[#262626] bg-[#121212] p-2.5 space-y-1">
                        <p className="text-[10px] font-semibold uppercase text-[#8E8E93]">
                          Manipulation &amp; Provenance
                        </p>
                        <p className="font-semibold text-white">
                          C2PA: {report.technicalEvidence.c2paStatus} • EXIF:{' '}
                          {report.technicalEvidence.exifPresent ? 'Present (not proof)' : 'None'}
                        </p>
                        <p className="text-[11px] text-[#8E8E93]">
                          {report.manipulationSignals.summary}
                        </p>
                      </div>
                    </div>

                    <div className="border border-[#262626] bg-[#121212] p-2.5 space-y-1">
                      <p className="text-[10px] font-semibold uppercase text-[#8E8E93]">
                        Measured Visual &amp; Compression Evidence
                      </p>
                      <ul className="list-disc list-inside text-[11px] text-[#A1A1AA] space-y-0.5">
                        <li>Format &amp; Compression: {report.technicalEvidence.compressionNote}</li>
                        {report.visualEvidence.artefacts.map((art, i) => (
                          <li key={i}>{art}</li>
                        ))}
                      </ul>
                      <p className="pt-1 text-[10px] text-[#8E8E93]">
                        Pipeline: {report.technicalEvidence.modelsUsed.join(', ')} • Automated image
                        forensics is probabilistic and cannot guarantee photographic authenticity.
                      </p>
                    </div>

                    {products.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <select
                          aria-label="Associate analyzed image with product"
                          value={attachProductId}
                          onChange={(e) => setAttachProductId(e.target.value)}
                          className="border border-[#333333] bg-[#121212] px-2.5 py-1 text-[11px] text-white"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.generatedTitle.slice(0, 36)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={attachingIdx === idx}
                          onClick={() => void attachToProduct(entry, idx)}
                          className="inline-flex items-center gap-1 border border-[#333333] bg-[#121212] px-3 py-1 text-[11px] font-semibold text-white hover:border-white"
                        >
                          <Eye className="h-3 w-3" />
                          {attachingIdx === idx ? 'Attaching…' : 'Attach to Product'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
