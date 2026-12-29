import React from 'react';
import { rowLabel } from '../../../shared/bulkRows.mjs';
import type { QueuedRow, UnmatchedPhoto } from '../../types/bulk';
import { PillButton } from '../ui/editorial';

/** Photos that fit no row, or more than one. They are never attached by guessing. */
export const UnmatchedPhotos: React.FC<{
  photos: UnmatchedPhoto[];
  rows: QueuedRow[];
  disabled: boolean;
  onAssign: (keys: string[], target: string | 'new' | 'remove') => void;
}> = ({ photos, rows, disabled, onAssign }) => {
  if (photos.length === 0) return null;
  const all = photos.map((p) => p.photo.key);
  return (
    <div className="space-y-3 rounded-lg border border-gold bg-gold-tint p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-warning">
          {photos.length} {photos.length === 1 ? 'photo needs' : 'photos need'} a product. Choose one for each.
        </p>
        <div className="flex gap-2">
          <PillButton disabled={disabled} onClick={() => onAssign(all, 'new')}>Make a new product from each</PillButton>
          <PillButton variant="ghost" disabled={disabled} onClick={() => onAssign(all, 'remove')}>Remove all</PillButton>
        </div>
      </div>
      <ul className="max-h-80 space-y-2 overflow-y-auto">
        {photos.map(({ photo, reason, candidates }) => {
          const likely = rows.filter((r) => candidates.includes(r.id));
          const others = rows.filter((r) => !candidates.includes(r.id));
          const option = (r: QueuedRow) => (
            <option key={r.id} value={r.id}>{rowLabel(r.row, rows.indexOf(r))}: {r.row.name || 'no name'}</option>
          );
          return (
            <li key={photo.key} className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-2">
              <img src={photo.previewUrl} alt={photo.name} className="h-14 w-14 rounded-md border border-line bg-paper object-contain" />
              <div className="min-w-40 flex-1 [overflow-wrap:anywhere]">
                <p className="font-medium">{photo.name}</p>
                <p className="text-[11px] text-muted">{reason}</p>
              </div>
              <select
                aria-label={`Product for ${photo.name}`}
                value=""
                disabled={disabled}
                onChange={(e) => onAssign([photo.key], e.target.value)}
                className="max-w-56 rounded-lg border px-2.5 py-1.5 text-xs"
              >
                <option value="" disabled>Choose…</option>
                {likely.length > 0 && <optgroup label="Could be">{likely.map(option)}</optgroup>}
                <option value="new">New product</option>
                <option value="remove">Do not use this photo</option>
                {others.length > 0 && <optgroup label="Queued products">{others.map(option)}</optgroup>}
              </select>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
