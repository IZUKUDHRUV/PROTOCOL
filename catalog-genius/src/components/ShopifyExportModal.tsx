import React from 'react';
import { ShoppingBag, X } from 'lucide-react';
import { ProductListing } from '../types/catalog';
import { ShopifyExportModule } from './ShopifyExportModule';

interface ShopifyExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: ProductListing[];
  initialSelectedIds?: string[];
  onToast: (message: string) => void;
}

export const ShopifyExportModal: React.FC<ShopifyExportModalProps> = ({
  isOpen,
  onClose,
  products,
  initialSelectedIds,
  onToast,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shopify-export-title"
    >
      <div className="rounded-xl flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden border border-line bg-canvas text-espresso shadow-lift">
        <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl flex h-9 w-9 items-center justify-center border border-line bg-canvas text-espresso">
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="shopify-export-title"
                className="font-serif text-2xl text-espresso font-medium tracking-tight"
              >
                Export Catalog to Shopify
              </h2>
              <p className="text-[11px] text-muted">
                Shopify-compatible CSV &amp; direct Shopify Admin API sync
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 text-muted hover:bg-sandstone hover:text-espresso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <ShopifyExportModule
            products={products}
            initialSelectedIds={initialSelectedIds}
            onToast={onToast}
          />
        </div>
      </div>
    </div>
  );
};
