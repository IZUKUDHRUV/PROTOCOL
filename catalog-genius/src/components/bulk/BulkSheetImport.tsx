import React, { useState } from 'react';
import { columnWarnings, sortPictures, type CatalogColumnField, type ColumnMapping, type ParsedSheet, type ParsedSpreadsheet } from '../../../shared/spreadsheet.mjs';
import { PillButton } from '../ui/editorial';

const COLUMN_FIELD_OPTIONS: Array<{ value: CatalogColumnField; label: string }> = [
  { value: 'ignore', label: '— Ignore —' },
  { value: 'name', label: 'Product Name' },
  { value: 'brand', label: 'Brand / Vendor' },
  { value: 'category', label: 'Category' },
  { value: 'description', label: 'Description' },
  { value: 'sku', label: 'SKU' },
  { value: 'model', label: 'Model' },
  { value: 'price', label: 'Price' },
  { value: 'compareAtPrice', label: 'Compare-at Price' },
  { value: 'stock', label: 'Stock' },
  { value: 'colour', label: 'Colour' },
  { value: 'size', label: 'Size' },
  { value: 'material', label: 'Material' },
  { value: 'specs', label: 'Specifications' },
  { value: 'options', label: 'Other Options' },
  { value: 'variants', label: 'Variants' },
  { value: 'tags', label: 'Tags' },
  { value: 'imageUrl', label: 'Reference Image URL' },
  { value: 'referenceUrls', label: 'Product Page Links' },
  { value: 'instructions', label: 'Image Prompt / Instructions' },
  { value: 'title', label: 'Listing Title' },
  { value: 'seoTitle', label: 'SEO Title' },
  { value: 'seoDescription', label: 'SEO Description' },
  { value: 'productId', label: 'Product ID' },
];

export interface ChosenSheet {
  sheet: ParsedSheet;
  mapping: ColumnMapping;
}
const hasNames = (sheet: ParsedSheet) => Object.values(sheet.suggestedMapping).includes('name');

/** Choose the sheets of a file and what each column means, before anything is queued. */
export const BulkSheetImport: React.FC<{
  file: ParsedSpreadsheet;
  onApply: (sheets: ChosenSheet[], start: boolean) => void;
  /** What starting right away makes, such as "1 image and AI text for each product". */
  startNote: string;
  startLabel: string;
  /** Whether pictures in the file still need an answer about where they are from. */
  rightsMissing: boolean;
  rightsForm: React.ReactNode;
  onClose: () => void;
}> = ({ file, onApply, startNote, startLabel, rightsMissing, rightsForm, onClose }) => {
  const [mappings, setMappings] = useState(file.sheets.map((s) => s.suggestedMapping));
  const [chosen, setChosen] = useState(file.sheets.map((s, i) => file.sheets.length === 1 || hasNames(s) || (i === 0 && !file.sheets.some(hasNames))));
  const count = file.sheets.reduce((sum, s, i) => sum + (chosen[i] ? s.rows.length : 0), 0);
  const picked = file.sheets.flatMap((sheet, i) => (chosen[i] ? [{ sheet, mapping: mappings[i] }] : []));
  const hasPictures = picked.some(({ sheet }) => sheet.pictures.some((p) => !p.problem));
  return (
    <div className="space-y-4 rounded-lg border border-line bg-sandstone p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium [overflow-wrap:anywhere]">Map Columns from {file.fileName} ({count} rows)</p>
        <div className="flex gap-2">
          <PillButton onClick={onClose}>Cancel</PillButton>
          <PillButton disabled={count === 0} onClick={() => onApply(picked, false)}>Check the rows first</PillButton>
          <PillButton variant="primary" disabled={count === 0 || (hasPictures && rightsMissing)} onClick={() => onApply(picked, true)}>
            {startLabel}
          </PillButton>
        </div>
      </div>
      <p className="text-xs text-muted">{startNote}</p>
      {hasPictures && rightsForm}
      {file.warnings.map((w) => <p key={w} className="text-xs text-warning">{w}</p>)}
      {file.sheets.map((sheet, s) => {
        const { matched, undecided, unreadable } = sortPictures(sheet);
        return (
          <div key={sheet.name || s} className="space-y-2">
            {file.sheets.length > 1 && (
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  className="accent-terracotta"
                  checked={chosen[s]}
                  onChange={(e) => setChosen((prev) => prev.map((c, i) => (i === s ? e.target.checked : c)))}
                />
                Import sheet “{sheet.name}” ({sheet.rows.length} rows)
              </label>
            )}
            {chosen[s] && (
              <>
                <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  {sheet.headers.map((header, idx) => (
                    <label key={`${header}-${idx}`} className="block space-y-1">
                      <span className="block truncate text-[11px] font-medium text-muted">{header}</span>
                      <select
                        value={mappings[s][idx] || 'ignore'}
                        onChange={(e) =>
                          setMappings((prev) => prev.map((m, i) => (i === s ? { ...m, [idx]: e.target.value as CatalogColumnField } : m)))
                        }
                        className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                      >
                        {COLUMN_FIELD_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                {sheet.pictures.length > 0 && (
                  <p className="text-xs text-muted">
                    Pictures in this sheet: {matched.length} matched to their row, {undecided.length} for you to decide, {unreadable.length} that cannot be read.
                  </p>
                )}
                {[...columnWarnings(sheet.headers, mappings[s]), ...sheet.warnings, ...unreadable].map((warning) => (
                  <p key={warning} role="alert" className="rounded-lg border border-gold bg-gold-tint p-3 text-xs text-warning">{warning}</p>
                ))}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};
