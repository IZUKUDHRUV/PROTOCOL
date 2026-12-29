import React, { useEffect, useState } from 'react';
import { totalStock } from '../../shared/productModel.mjs';
import type { ProductListing } from '../types/catalog';

interface StockFieldProps {
  id?: string;
  product: ProductListing;
  className: string;
  onSave: (stockQty: number | null) => void;
}

/** The stock count. Empty means that nobody has given one, and 0 means sold out. */
export const StockField: React.FC<StockFieldProps> = ({ id, product, className, onSave }) => {
  const total = totalStock(product.variants || []);
  const current = total ?? product.stockQty ?? null;
  const [text, setText] = useState(current === null ? '' : String(current));
  useEffect(() => setText(current === null ? '' : String(current)), [current]);

  return (
    <input
      id={id}
      type="number"
      min={0}
      aria-label={`Stock of ${product.generatedTitle}`}
      value={text}
      disabled={total !== null}
      title={total !== null ? 'This is the total of the variants. Change it there.' : undefined}
      placeholder="Not set"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const next = text === '' ? null : Math.max(0, Math.floor(Number(text)));
        if (next !== current) onSave(next);
      }}
      className={`${className} disabled:opacity-60`}
    />
  );
};
