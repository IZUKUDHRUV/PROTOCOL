import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MinusCircle, RefreshCw } from 'lucide-react';
import type { BulkDraftItem, BulkJobItem } from '../../types/bulk';

const FIELDS = [
  ['name', 'Product name'],
  ['price', 'Price (₹)'],
  ['stock', 'Stock'],
  ['sku', 'SKU'],
  ['vendor', 'Brand'],
  ['category', 'Category'],
] as const;

const STATUS = {
  completed: { Icon: CheckCircle2, className: 'text-success' },
  failed: { Icon: AlertTriangle, className: 'text-danger' },
  skipped: { Icon: MinusCircle, className: 'text-muted' },
};

const statusLabel = (item: BulkJobItem) =>
  item.status === 'failed' ? 'Failed' : item.status === 'skipped' ? 'Skipped' : item.action === 'updated' ? 'Updated' : 'Draft saved';

/** One product of a finished batch. A failed one can be corrected and tried again. */
export const BulkJobRow: React.FC<{
  item: BulkJobItem;
  hasPhotoInMemory: boolean;
  busy: boolean;
  disabled: boolean;
  onRetry: (changes: Partial<BulkDraftItem>) => void;
}> = ({ item, hasPhotoInMemory, busy, disabled, onRetry }) => {
  const [changes, setChanges] = useState<Partial<BulkDraftItem>>({});
  const { Icon, className } = STATUS[item.status];
  const { input } = item;
  return (
    <div className="cg-row-arrive space-y-2.5 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-medium">
            {item.name}
            {item.priceNeeded && (
              <span className="ml-2 rounded-full border border-gold bg-gold-tint px-2 py-0.5 text-[11px] font-medium text-warning">Price needed</span>
            )}
          </p>
          {item.error && (
            <p className="text-[11px] text-danger">{item.rowNumber ? `Row ${item.rowNumber}: ` : ''}{item.error}</p>
          )}
          {item.reason && <p className="text-[11px] text-muted">{item.reason}</p>}
          {item.seoTitle && (
            <p className="text-[11px] text-muted">SEO: {item.seoTitle} • Tags: {(item.tags || []).slice(0, 4).join(', ')}</p>
          )}
          {item.notes?.map((note) => <p key={note} className="text-[11px] text-muted">{note}</p>)}
          {item.photoNote && <p className="text-[11px] text-warning">Photo not added. {item.photoNote}</p>}
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-medium ${className}`}>
          <Icon className="h-3.5 w-3.5" /> {statusLabel(item)}
        </span>
      </div>

      {item.status === 'failed' && input && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRetry(changes);
          }}
          className="rounded-lg border border-line bg-sandstone p-3"
        >
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {FIELDS.map(([field, label]) => (
              <label key={field} className="block space-y-1 text-[11px] font-medium text-muted">
                <span>{label}</span>
                <input
                  value={changes[field] ?? input[field] ?? ''}
                  onChange={(e) => setChanges((prev) => ({ ...prev, [field]: e.target.value }))}
                  aria-invalid={item.field === field}
                  disabled={disabled}
                  className={`w-full rounded-lg border px-2.5 py-1.5 text-xs text-espresso ${item.field === field ? 'border-danger' : 'border-line'}`}
                />
              </label>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-muted">
              {input.photoMissing && !hasPhotoInMemory
                ? 'The uploaded photo of this row is no longer available. Add it to the product after the retry.'
                : 'The rest of the row, such as its description and photo, is kept.'}
            </p>
            <button
              type="submit"
              disabled={disabled}
              className="inline-flex items-center gap-1 rounded-full border border-gold px-3 py-1.5 text-xs font-medium text-warning disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Retry this row
            </button>
          </div>
        </form>
      )}
      {item.status === 'failed' && !input && (
        <p className="text-[11px] text-muted">This row is from an older batch and its data was not kept. Import it again.</p>
      )}
    </div>
  );
};
