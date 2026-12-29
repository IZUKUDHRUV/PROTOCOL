import React, { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { parsePrice } from '../../shared/price.mjs';
import { combineOptions, MAX_VARIANTS, splitValues, variantLabel, variantProblems, variantTable } from '../../shared/productModel.mjs';
import type { ProductListing, ProductVariant } from '../types/catalog';

interface VariantEditorProps {
  listing: ProductListing;
  onChange: (variants: ProductVariant[]) => void;
}

const inputClass = 'w-full rounded-lg border border-line bg-paper px-2.5 py-1.5 text-xs text-espresso focus:border-espresso focus:outline-none';

/** Sizes, colours and one more option, with an own SKU, price and stock for every combination. */
export const VariantEditor: React.FC<VariantEditorProps> = ({ listing, onChange }) => {
  const variants = useMemo(() => listing.variants || [], [listing.variants]);
  const [options, setOptions] = useState(() => {
    const saved = variantTable(listing).options.map((o) => ({ name: o.name, values: o.values.join(', ') }));
    const suggested = [{ name: 'Size', values: '' }, { name: 'Colour', values: '' }, { name: '', values: '' }];
    return saved.length ? [...saved, { name: '', values: '' }, { name: '', values: '' }].slice(0, 3) : suggested;
  });
  const [error, setError] = useState<string | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});

  const used = options.map((o) => ({ name: o.name.trim(), values: splitValues(o.values) })).filter((o) => o.values.length);
  const count = used.reduce((n, o) => n * o.values.length, used.length ? 1 : 0);
  const problems = variantProblems(variants);

  const setOption = (index: number, patch: Partial<{ name: string; values: string }>) =>
    setOptions((prev) => prev.map((o, i) => (i === index ? { ...o, ...patch } : o)));

  const apply = () => {
    if (used.some((o) => !o.name)) return setError('Give every option a name, such as Size or Colour.');
    if (new Set(used.map((o) => o.name.toLowerCase())).size < used.length) return setError('Two options have the same name.');
    if (count > MAX_VARIANTS) return setError(`These options make ${count} combinations. A product can have up to ${MAX_VARIANTS}.`);
    setError(null);
    onChange(combineOptions(used, variants));
  };

  const update = (id: string, patch: Partial<ProductVariant>) => onChange(variants.map((v) => (v.id === id ? { ...v, ...patch } : v)));

  const savePrice = (v: ProductVariant, text: string) => {
    const parsed = text.trim() ? parsePrice(text) : null;
    if (parsed && !parsed.ok) return setError(`${variantLabel(v)}: ${parsed.error}`);
    setError(null);
    setPrices(({ [v.id]: _done, ...rest }) => rest);
    update(v.id, { priceCents: parsed?.paise });
  };

  return (
    <div className="space-y-3 border-t border-line pt-3 text-xs">
      <div>
        <p className="font-medium text-espresso">Sizes, colours and other variants ({variants.length})</p>
        <p className="mt-0.5 text-[11px] text-muted">Type the values with commas between them. Every combination gets its own SKU, price and stock.</p>
      </div>
      <div className="space-y-2">
        {options.map((o, i) => (
          <div key={i} className="grid grid-cols-[7rem_1fr] gap-2 sm:grid-cols-[9rem_1fr]">
            <input aria-label={`Option ${i + 1} name`} value={o.name} onChange={(e) => setOption(i, { name: e.target.value })} placeholder="Option name" className={inputClass} />
            <input
              aria-label={`Option ${i + 1} values`}
              value={o.values}
              onChange={(e) => setOption(i, { values: e.target.value })}
              placeholder={i === 0 ? 'S, M, L, XL' : i === 1 ? 'Black, White, Blue' : 'Optional third option'}
              className={inputClass}
            />
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={apply}
        disabled={count === 0 && variants.length === 0}
        className="rounded-full border border-terracotta bg-terracotta px-3.5 py-1.5 text-xs font-medium text-white hover:bg-terracotta-hover disabled:opacity-50"
      >
        {count ? `${variants.length ? 'Update to' : 'Create'} ${count} variant${count === 1 ? '' : 's'}` : 'Remove all variants'}
      </button>
      {[error, ...problems].filter(Boolean).map((message) => (
        <p key={message} role="alert" className="text-[11px] text-danger">{message}</p>
      ))}

      {variants.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[30rem] text-left">
            <thead className="border-b border-line bg-canvas text-[11px] uppercase tracking-widest text-muted">
              <tr>
                {['Variant', 'SKU', 'Price ₹', 'Stock', ''].map((h) => <th key={h} className="px-3 py-2 font-medium">{h || <span className="sr-only">Remove</span>}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {variants.map((v) => {
                const name = variantLabel(v);
                return (
                  <tr key={v.id}>
                    <td className="px-3 py-2 font-medium text-espresso">{name}</td>
                    <td className="px-3 py-2">
                      <input aria-label={`SKU of ${name}`} value={v.sku || ''} onChange={(e) => update(v.id, { sku: e.target.value })} placeholder="No SKU" className={inputClass} />
                    </td>
                    <td className="w-28 px-3 py-2">
                      <input
                        aria-label={`Price of ${name}`}
                        inputMode="decimal"
                        value={prices[v.id] ?? (v.priceCents ? String(v.priceCents / 100) : '')}
                        onChange={(e) => setPrices((prev) => ({ ...prev, [v.id]: e.target.value }))}
                        onBlur={(e) => prices[v.id] !== undefined && savePrice(v, e.target.value)}
                        placeholder="As product"
                        className={inputClass}
                      />
                    </td>
                    <td className="w-24 px-3 py-2">
                      <input
                        aria-label={`Stock of ${name}`}
                        type="number"
                        min={0}
                        value={v.stockQty ?? ''}
                        onChange={(e) => update(v.id, { stockQty: e.target.value === '' ? undefined : Math.max(0, Math.floor(Number(e.target.value))) })}
                        placeholder="Not set"
                        className={inputClass}
                      />
                    </td>
                    <td className="w-10 px-2 py-2">
                      <button type="button" aria-label={`Remove ${name}`} onClick={() => onChange(variants.filter((x) => x.id !== v.id))} className="p-1 text-muted hover:text-danger">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
