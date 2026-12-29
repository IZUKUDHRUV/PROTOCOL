import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { makesImages, STYLE_TEMPLATES } from '../../../shared/bulkRows.mjs';
import { exportBatch, type ExportKind } from '../../utils/exportBatch';
import { PillButton } from '../ui/editorial';
import { BulkBatchRow } from './BulkBatchRow';
import { BulkImageReview } from './BulkImageReview';
import type { useBulkBatch } from './useBulkBatch';

const MODE_LABEL = { images: 'Listings and images', photos: 'Images only', listings: 'Listings only', import: 'Import without AI' };
const EXPORTS: Array<{ kind: ExportKind; label: string }> = [
  { kind: 'shopify', label: 'Export Completed CSV (Shopify)' },
  { kind: 'catalog', label: 'All columns (CSV)' },
  { kind: 'excel', label: 'Excel with pictures' },
];

/** The newest batch: live progress, images to approve, and exports. */
export const BulkBatchPanel: React.FC<{ state: ReturnType<typeof useBulkBatch> }> = ({ state }) => {
  const { batch, looping, uploading, busy } = state;
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [messages, setMessages] = useState<string[]>([]);
  if (!batch) return null;
  const { counts } = batch;
  const left = counts.waiting + counts.running;
  const finished = batch.items.filter((i) => (i.status === 'done' || i.status === 'needs_review') && i.productId);
  const style = STYLE_TEMPLATES.find((t) => t.id === batch.styleTemplate)?.label;
  const summary = [
    [counts.done, 'done'], [counts.needs_review, 'to review'], [counts.running, 'running'], [counts.waiting, 'waiting'], [counts.failed, 'failed'],
    [counts.skipped, 'skipped'], [counts.cancelled, 'cancelled'],
  ].filter(([n]) => n).map(([n, label]) => `${n} ${label}`).join(' · ');

  const runExport = async (kind: ExportKind) => {
    setExporting(kind);
    setMessages([]);
    try {
      setMessages(await exportBatch(kind, batch.id, finished.map((i) => i.productId!)));
    } catch (err) {
      setMessages([err instanceof Error ? err.message : 'The export failed.']);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-medium tracking-tight">{batch.status === 'done' && counts.needs_review > 0 ? 'Batch to Review' : 'Latest Batch'}</h3>
          <p className="text-xs text-muted">
            {MODE_LABEL[batch.mode]}{makesImages(batch.mode) && style ? ` · ${style}` : ''} · {new Date(batch.createdAt).toLocaleString()} · {batch.credits} credits used
            {makesImages(batch.mode) && ` · ${batch.imageModelCalls} calls to ${batch.imageModel}`}
            {batch.researchPages > 0 && ` · ${batch.researchPages} web pages opened`}
          </p>
          <p role="status" className="mt-1 text-xs font-medium">{summary}</p>
          {uploading && <p className="mt-1 text-xs text-muted">{uploading}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {batch.status === 'running' && left > 0 && !looping && !uploading && (
            <PillButton variant="primary" disabled={busy} onClick={state.goOn}>Continue ({left} left)</PillButton>
          )}
          {(batch.status === 'running' || batch.status === 'paused') && left > 0 && (
            <PillButton disabled={busy && !uploading} onClick={state.cancel}>Cancel waiting products</PillButton>
          )}
        </div>
      </div>

      {state.toReview.length > 0 && !looping && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gold bg-gold-tint p-3 text-xs text-warning">
          <span className="font-medium">Other batches have images waiting for your approval:</span>
          {state.toReview.map((b) => (
            <PillButton key={b.id} disabled={busy} onClick={() => state.open(b.id)}>
              {new Date(b.createdAt).toLocaleString()} ({b.counts.needs_review})
            </PillButton>
          ))}
        </div>
      )}

      {batch.status === 'paused' && batch.pause && (
        <div role="alert" className="space-y-2 rounded-lg border border-gold bg-gold-tint p-3 text-xs text-warning">
          <p><span className="font-medium">The batch is paused.</span> {batch.pause.message} The remaining products were not started and nothing was charged for them.</p>
          <div className="flex flex-wrap gap-2">
            <PillButton disabled={busy} onClick={() => state.resume(false)}>Try again</PillButton>
            {batch.pause.code !== 'INSUFFICIENT_CREDITS' && batch.mode !== 'photos' && (
              <PillButton disabled={busy} onClick={() => state.resume(true)}>Finish without AI{batch.mode === 'images' ? ' and without images' : ''}</PillButton>
            )}
          </div>
        </div>
      )}

      <BulkImageReview
        items={batch.items.filter((i) => i.status === 'needs_review')}
        disabled={busy}
        onApprove={state.approve}
        onDiscard={state.discard}
      />

      <div className="max-h-[36rem] divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm">
        {batch.items.map((item) => (
          <BulkBatchRow
            key={`${batch.id}-${item.index}-${item.status}`}
            item={item}
            hasPhotos={state.hasPhotos(item.index)}
            disabled={busy}
            closed={batch.status === 'cancelled'}
            onRetry={(changes, withoutMissingPhotos) => state.retry(item, changes, { withoutMissingPhotos })}
            onSetRepeat={(action) => state.setRepeat(item.index, action)}
          />
        ))}
      </div>

      {finished.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {EXPORTS.map(({ kind, label }) => (
              <PillButton key={kind} disabled={exporting !== null} onClick={() => runExport(kind)}>
                {exporting === kind ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} {label}
              </PillButton>
            ))}
          </div>
          {messages.map((m) => <p key={m} className="text-xs text-muted">{m}</p>)}
        </div>
      )}
    </div>
  );
};
