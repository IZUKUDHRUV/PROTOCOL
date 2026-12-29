import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { checkBulkRow, rowLabel, type BulkRowRepeat } from '../../../shared/bulkRows.mjs';
import type { BulkDraftItem, DuplicateAction } from '../../types/bulk';

const ACTIONS: Array<{ value: DuplicateAction; label: string }> = [
  { value: 'skip', label: 'Skip' },
  { value: 'update', label: 'Update existing' },
  { value: 'create', label: 'Create new' },
];

const ActionSelect: React.FC<{
  label: string;
  value: DuplicateAction | '';
  onChange: (action: DuplicateAction) => void;
  disabled: boolean;
}> = ({ label, value, onChange, disabled }) => (
  <select
    aria-label={label}
    value={value}
    disabled={disabled}
    onChange={(e) => onChange(e.target.value as DuplicateAction)}
    className="rounded-lg border px-2.5 py-1.5 text-xs"
  >
    {value === '' && <option value="">Mixed</option>}
    {ACTIONS.map((a) => (
      <option key={a.value} value={a.value}>{a.label}</option>
    ))}
  </select>
);

/** What will happen to the queued rows, shown before anything runs. */
export const BulkQueueChecks: React.FC<{
  items: BulkDraftItem[];
  repeats: Array<BulkRowRepeat | null>;
  onSetAction: (indexes: number[], action: DuplicateAction) => void;
  disabled: boolean;
}> = ({ items, repeats, onSetAction, disabled }) => {
  const checks = items.map(checkBulkRow);
  const failing = items.flatMap((item, i) => (checks[i].problems.length ? [{ item, i, problems: checks[i].problems }] : []));
  const valid = checks.filter((c) => c.problems.length === 0);
  const noPrice = items.filter((_, i) => checks[i].priceNeeded && checks[i].problems.length === 0);
  const noStock = valid.filter((c) => c.stockBlank).length;
  const noSku = items.filter((item) => !item.sku && !item.productId).length;
  const repeated = repeats.flatMap((repeat, i) => (repeat ? [{ repeat, i }] : []));
  const actions = new Set(repeated.map(({ i }) => items[i].duplicateAction));
  const names = (list: BulkDraftItem[]) =>
    list.slice(0, 5).map((item) => item.name).join(', ') + (list.length > 5 ? ` and ${list.length - 5} more` : '');

  const notes = [
    noPrice.length > 0 && `Price needed: ${names(noPrice)}. ${noPrice.length === 1 ? 'It is saved as a draft' : 'They are saved as drafts'} and cannot be published without a price.`,
    noStock > 0 && `${noStock} ${noStock === 1 ? 'row has' : 'rows have'} no stock count. New products get a stock of 0.`,
    noSku > 0 && `${noSku} ${noSku === 1 ? 'row has' : 'rows have'} no SKU, so repeats of ${noSku === 1 ? 'it' : 'them'} cannot be found.`,
  ].filter(Boolean);
  if (!failing.length && !repeated.length && !notes.length) return null;

  return (
    <div className="space-y-3 text-xs">
      {failing.length > 0 && (
        <div className="rounded-lg border border-line bg-sandstone p-4">
          <p className="flex items-center gap-1.5 font-medium text-danger">
            <AlertTriangle className="h-3.5 w-3.5" /> {failing.length} {failing.length === 1 ? 'row has' : 'rows have'} an error
          </p>
          <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
            {failing.map(({ item, i, problems }) => (
              <li key={i}>
                <span className="font-medium">{rowLabel(item, i)}{item.name && ` (${item.name})`}:</span>{' '}
                {problems.map((p) => p.message).join(' ')}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-muted">These rows will not be saved. After the run you can correct and retry each one.</p>
        </div>
      )}

      {repeated.length > 0 && (
        <div className="rounded-lg border border-line bg-sandstone p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-medium">{repeated.length} {repeated.length === 1 ? 'product is a repeat' : 'products are repeats'}</p>
            <label className="flex items-center gap-2 text-muted">
              For all of them:
              <ActionSelect
                label="What to do with all repeats"
                value={actions.size === 1 ? [...actions][0] : ''}
                onChange={(action) => onSetAction(repeated.map(({ i }) => i), action)}
                disabled={disabled}
              />
            </label>
          </div>
          <ul className="mt-2 max-h-56 divide-y divide-line overflow-y-auto">
            {repeated.map(({ repeat, i }) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  <span className="font-medium">{rowLabel(items[i], i)}{items[i].name && ` (${items[i].name})`}:</span>{' '}
                  {repeat.productIds.length > 0
                    ? repeat.sku ? `SKU ${repeat.sku} is already in your catalog.` : 'already in your catalog.'
                    : `SKU ${repeat.sku} is also in ${rowLabel(items[repeat.earlierRow!], repeat.earlierRow!).toLowerCase()}.`}
                </span>
                <ActionSelect
                  label={`What to do with ${items[i].name || rowLabel(items[i], i)}`}
                  value={items[i].duplicateAction}
                  onChange={(action) => onSetAction([i], action)}
                  disabled={disabled}
                />
              </li>
            ))}
          </ul>
          {!(actions.size === 1 && actions.has('skip')) && (
            <p className="mt-2 text-muted">
              Update existing never clears a value because a cell is blank. A live product only gets the new price, stock, brand and category.
            </p>
          )}
        </div>
      )}

      {notes.length > 0 && (
        <ul className="space-y-1 rounded-lg border border-gold bg-gold-tint p-3 text-warning">
          {notes.map((note) => <li key={String(note)}>{note}</li>)}
        </ul>
      )}
    </div>
  );
};
