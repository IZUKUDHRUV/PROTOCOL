import React, { useState } from 'react';
import type { BatchItem } from '../../types/bulk';
import { PillButton } from '../ui/editorial';

/** Every generated image, shown before it can be saved. Nothing is ticked for the user. */
export const BulkImageReview: React.FC<{
  items: BatchItem[];
  disabled: boolean;
  onApprove: (selections: Array<{ index: number; imageIds: string[] }>) => Promise<boolean>;
  onDiscard: (index: number) => void;
}> = ({ items, disabled, onApprove, onDiscard }) => {
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  if (items.length === 0) return null;
  const selections = items
    .map((item) => ({ index: item.index, imageIds: (item.images || []).filter((img) => ticked[img.imageId]).map((img) => img.imageId) }))
    .filter((s) => s.imageIds.length > 0);
  const single = items.every((item) => (item.images?.length || 0) <= 1);
  const count = selections.reduce((sum, s) => sum + s.imageIds.length, 0);
  return (
    <div className="space-y-4 rounded-lg border border-line bg-sandstone p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium">Images waiting for your approval</h4>
          <p className="text-[11px] text-muted">Tick the images to keep. They are added to the products as AI images, and nothing is published.</p>
        </div>
        <PillButton
          variant="primary"
          disabled={disabled || count === 0}
          onClick={async () => {
            if (await onApprove(selections)) setTicked({});
          }}
        >
          {count ? `Save ${count} ${count === 1 ? 'image' : 'images'} to ${selections.length} ${selections.length === 1 ? 'product' : 'products'}` : 'Tick images to save them'}
        </PillButton>
      </div>
      <div className={`max-h-[48rem] overflow-y-auto ${single ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-4' : 'space-y-4'}`}>
      {items.map((item) => (
        <section key={item.index} aria-label={item.name} className="space-y-2 rounded-lg border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium [overflow-wrap:anywhere]">{item.name}</p>
            <PillButton variant="ghost" disabled={disabled} onClick={() => onDiscard(item.index)}>Use none of these</PillButton>
          </div>
          {!item.images?.length && <p className="text-xs text-danger">{item.reason || 'The images are being loaded.'}</p>}
          <div className={single ? '' : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-4'}>
            {item.images?.map((img) => (
              <div key={img.imageId} className={`space-y-1.5 rounded-lg border p-2 ${ticked[img.imageId] ? 'border-terracotta' : 'border-line'}`}>
                <a href={img.url} target="_blank" rel="noopener noreferrer" title="Open the full image">
                  <img
                    src={img.url}
                    alt={img.altText}
                    onError={() => setBroken((prev) => ({ ...prev, [img.imageId]: true }))}
                    className="aspect-square w-full rounded-md bg-paper object-contain"
                  />
                </a>
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    className="accent-terracotta"
                    disabled={disabled || broken[img.imageId]}
                    checked={Boolean(ticked[img.imageId])}
                    onChange={(e) => setTicked((prev) => ({ ...prev, [img.imageId]: e.target.checked }))}
                  />
                  Keep this image
                </label>
                {broken[img.imageId] && <p className="text-[11px] text-danger">This image could not be shown, so it cannot be approved.</p>}
                <p className={`text-[11px] ${img.validation?.status === 'passed' ? 'text-muted' : 'text-warning'}`}>
                  {img.validation ? img.validation.explanation : 'This image was not checked automatically. Look at it closely.'}
                </p>
              </div>
            ))}
          </div>
          {item.warnings?.map((w) => <p key={w} className="text-[11px] text-warning">{w}</p>)}
        </section>
      ))}
      </div>
    </div>
  );
};
