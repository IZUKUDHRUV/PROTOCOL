import React from 'react';
import { ImagePlus, Trash2, X } from 'lucide-react';
import { checkBulkRow, MAX_PHOTOS_PER_ROW, rowLabel, splitImageLinks, type BulkRowRepeat } from '../../../shared/bulkRows.mjs';
import type { BulkDraftItem, QueuedRow } from '../../types/bulk';
import type { ProductListing } from '../../types/catalog';

const COLUMNS = [
  ['name', 'Name', 'min-w-44'],
  ['vendor', 'Brand', 'min-w-28'],
  ['price', 'Price (₹)', 'min-w-24'],
  ['stock', 'Stock', 'min-w-20'],
  ['sku', 'SKU', 'min-w-28'],
] as const;

/** Every queued product before the run. Values can be corrected here, and rows removed. */
export const BulkPreviewTable: React.FC<{
  rows: QueuedRow[];
  products: ProductListing[];
  repeats: Array<BulkRowRepeat | null>;
  disabled: boolean;
  onChange: (id: string, changes: Partial<BulkDraftItem>) => void;
  onRemove: (id: string) => void;
  onAddPhotos: (id: string, files: FileList | null) => void;
  onRemovePhoto: (id: string, key: string) => void;
}> = ({ rows, products, repeats, disabled, onChange, onRemove, onAddPhotos, onRemovePhoto }) => (
  <div className="max-h-[32rem] overflow-auto rounded-lg border border-line">
    <table className="w-full text-left text-xs">
      <thead className="sticky top-0 z-10 bg-sandstone text-[11px] text-muted">
        <tr>
          <th className="px-3 py-2 font-medium">Row</th>
          <th className="px-3 py-2 font-medium">Photo</th>
          {COLUMNS.map(([key, label]) => <th key={key} className="px-2 py-2 font-medium">{label}</th>)}
          <th className="px-3 py-2 font-medium">Problems</th>
          <th className="px-2 py-2"><span className="sr-only">Remove</span></th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map(({ id, row, photos }, i) => {
          const check = checkBulkRow(row);
          const links = splitImageLinks(row.imageUrl);
          const saved = row.productId ? products.find((p) => p.id === row.productId)?.images[0] : undefined;
          const label = `${rowLabel(row, i)}${row.sheet ? `, ${row.sheet}` : ''}`;
          return (
            <tr key={id} className="align-top">
              <td className="whitespace-nowrap px-3 py-2.5 text-muted">{label}</td>
              <td className="px-3 py-2">
                <div className="flex min-w-24 flex-wrap items-center gap-1.5">
                  {saved && <img src={saved.url} alt={`Saved photo of ${row.name}`} title="Already saved on this product" className="h-10 w-10 rounded-md border border-line bg-paper object-contain opacity-80" />}
                  {photos.map((photo) => (
                    <span key={photo.key} className="relative">
                      <img src={photo.previewUrl} alt={photo.name} title={photo.name} className="h-10 w-10 rounded-md border border-line bg-paper object-contain" />
                      <button
                        type="button"
                        aria-label={`Remove photo ${photo.name}`}
                        disabled={disabled}
                        onClick={() => onRemovePhoto(id, photo.key)}
                        className="absolute -right-1.5 -top-1.5 rounded-full border border-line bg-surface p-0.5 text-muted"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  ))}
                  {links.length > 0 && <span className="text-[11px] text-muted" title={links.join('\n')}>{links.length} {links.length === 1 ? 'link' : 'links'}</span>}
                  {photos.length < MAX_PHOTOS_PER_ROW && (
                    <label className="cursor-pointer rounded-md border border-dashed border-line-strong p-2 text-muted hover:text-espresso" title="Add photos">
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span className="sr-only">Add photos to {row.name || label}</span>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        disabled={disabled}
                        className="hidden"
                        onChange={(e) => {
                          onAddPhotos(id, e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              </td>
              {COLUMNS.map(([field, name, width]) => {
                const bad = check.problems.some((p) => p.field === field);
                return (
                  <td key={field} className={`px-2 py-2 ${width}`}>
                    <input
                      aria-label={`${name} of ${row.name || label}`}
                      aria-invalid={bad}
                      value={row[field]}
                      disabled={disabled}
                      onChange={(e) => onChange(id, { [field]: e.target.value })}
                      className={`w-full rounded-lg border px-2 py-1.5 text-xs text-espresso ${bad ? 'border-danger' : 'border-line'}`}
                    />
                  </td>
                );
              })}
              <td className="min-w-44 space-y-0.5 px-3 py-2.5 text-[11px]">
                {check.problems.map((p) => <p key={p.message} className="text-danger">{p.message}</p>)}
                {check.priceNeeded && <p className="text-warning">Price needed</p>}
                {repeats[i] && (
                  <p className="text-warning">
                    Repeat: {row.duplicateAction === 'skip' ? 'will be skipped' : row.duplicateAction === 'update' ? 'updates the existing product' : 'makes a new product'}
                  </p>
                )}
                {!check.problems.length && !check.priceNeeded && !repeats[i] && <p className="text-muted">None</p>}
              </td>
              <td className="px-2 py-2">
                <button
                  type="button"
                  aria-label={`Remove ${row.name || label}`}
                  disabled={disabled}
                  onClick={() => onRemove(id)}
                  className="rounded-lg p-1.5 text-muted hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
