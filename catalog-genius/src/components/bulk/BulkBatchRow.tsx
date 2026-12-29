import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Eye, Loader2, MinusCircle, RefreshCw, XCircle } from 'lucide-react';
import type { BatchItem, BulkDraftItem, DuplicateAction } from '../../types/bulk';
import { GoldPill, PillButton } from '../ui/editorial';

const FIELDS = [
  ['name', 'Product name'],
  ['price', 'Price (₹)'],
  ['stock', 'Stock'],
  ['sku', 'SKU'],
  ['vendor', 'Brand'],
  ['category', 'Category'],
] as const;
const EXTRA_FIELDS = { compareAtPrice: 'Compare-at price (₹)', variants: 'Variants' } as const;

const STATUS: Record<BatchItem['status'], { label: string; Icon: typeof Clock; className: string }> = {
  waiting: { label: 'Waiting', Icon: Clock, className: 'text-muted' },
  running: { label: 'Running', Icon: Loader2, className: 'text-espresso' },
  needs_review: { label: 'Needs review', Icon: Eye, className: 'text-warning' },
  done: { label: 'Done', Icon: CheckCircle2, className: 'text-success' },
  failed: { label: 'Failed', Icon: AlertTriangle, className: 'text-danger' },
  skipped: { label: 'Skipped', Icon: MinusCircle, className: 'text-muted' },
  cancelled: { label: 'Cancelled', Icon: XCircle, className: 'text-muted' },
};

function describe(item: BatchItem) {
  const parts = [];
  if (item.rowNumber) parts.push(`Row ${item.rowNumber}${item.sheet ? `, ${item.sheet}` : ''}`);
  if (item.status === 'done' || item.status === 'needs_review') parts.push(item.action === 'updated' ? 'product updated' : item.action === 'unchanged' ? 'text, price and stock kept' : 'draft saved');
  if (item.usedAi) parts.push('text written by AI');
  if (item.approvedImages) parts.push(`${item.approvedImages} ${item.approvedImages === 1 ? 'image' : 'images'} added`);
  if (item.providerCalls.total) parts.push(`${item.providerCalls.total} ${item.providerCalls.total === 1 ? 'call' : 'calls'} to the image model${item.providerCalls.failed ? `, ${item.providerCalls.failed} failed` : ''}`);
  if (item.research) {
    const { pages, photos, cached } = item.research;
    parts.push(`${photos} reference ${photos === 1 ? 'photo' : 'photos'} found${cached && !pages ? ' in recent results' : ` on ${pages} opened ${pages === 1 ? 'page' : 'pages'}`}`);
  }
  if (item.credits) parts.push(`${item.credits} credits`);
  return parts.join(' · ');
}

/** What really happened to one product of the batch. A failed one can be corrected and tried again. */
export const BulkBatchRow: React.FC<{
  item: BatchItem;
  hasPhotos: boolean;
  disabled: boolean;
  closed: boolean;
  onRetry: (changes: Partial<BulkDraftItem>, withoutMissingPhotos: boolean) => void;
  onSetRepeat: (action: DuplicateAction) => void;
}> = ({ item, hasPhotos, disabled, closed, onRetry, onSetRepeat }) => {
  const [changes, setChanges] = useState<Partial<BulkDraftItem>>({});
  const { label, Icon, className } = STATUS[item.status];
  const missing = item.photos.filter((p) => !p.uploaded);
  const { row } = item;
  const fields: Array<readonly [keyof typeof EXTRA_FIELDS | (typeof FIELDS)[number][0], string]> = [...FIELDS];
  if (item.field === 'compareAtPrice' || item.field === 'variants') fields.push([item.field, EXTRA_FIELDS[item.field]]);
  return (
    <div className="space-y-2.5 px-3.5 py-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-medium">
            {item.name} {item.priceNeeded && <GoldPill className="ml-1">Price needed</GoldPill>}
          </p>
          {item.title && item.title !== item.name && <p className="text-[11px]">Listing title: {item.title}</p>}
          <p className="text-[11px] text-muted">{describe(item)}</p>
          {item.status === 'running' && <p className="text-[11px] text-espresso">{item.stage || 'Starting'}</p>}
          {item.reason && <p className={`text-[11px] ${item.status === 'failed' ? 'text-danger' : 'text-muted'}`}>{item.reason}</p>}
          {item.notes.map((note) => <p key={note} className="text-[11px] text-muted">{note}</p>)}
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-medium ${className}`}>
          <Icon className={`h-3.5 w-3.5 ${item.status === 'running' ? 'animate-spin' : ''}`} /> {label}
        </span>
      </div>

      {item.status === 'skipped' && !closed && (
        <label className="flex items-center gap-2 text-[11px] text-muted">
          Do this instead:
          <select
            value="skip"
            disabled={disabled}
            onChange={(e) => onSetRepeat(e.target.value as DuplicateAction)}
            className="rounded-lg border px-2 py-1 text-xs"
          >
            <option value="skip">Keep it skipped</option>
            <option value="update">Update existing</option>
            <option value="create">Create new</option>
          </select>
        </label>
      )}

      {item.status === 'failed' && row && !closed && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRetry(changes, missing.length > 0 && !hasPhotos);
          }}
          className="rounded-lg border border-line bg-sandstone p-3"
        >
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {fields.map(([field, name]) => (
              <label key={field} className="block space-y-1 text-[11px] font-medium text-muted">
                <span>{name}</span>
                <input
                  value={changes[field] ?? row[field] ?? ''}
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
              {missing.length > 0 && !hasPhotos
                ? `The page was reloaded, so these photos are gone: ${missing.map((p) => p.name).join(', ')}. The product is made without them, and you can add them to it afterwards.`
                : 'The rest of the row, such as its description and photos, is kept.'}
            </p>
            <PillButton type="submit" disabled={disabled}>
              <RefreshCw className="h-3 w-3" /> {missing.length > 0 && !hasPhotos ? 'Retry without these photos' : 'Retry this row'}
            </PillButton>
          </div>
        </form>
      )}
    </div>
  );
};
