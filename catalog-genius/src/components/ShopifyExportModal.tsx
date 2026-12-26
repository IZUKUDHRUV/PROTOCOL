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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shopify-export-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden border border-[#333333] bg-[#0A0A0A] text-white shadow-elevated">
        <div className="flex items-center justify-between border-b border-[#262626] bg-[#121212] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center border border-[#444444] bg-[#0A0A0A] text-white">
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="shopify-export-title"
                className="text-xs font-semibold uppercase tracking-[0.14em] text-white"
              >
                Export Catalog to Shopify
              </h2>
              <p className="text-[11px] text-[#8E8E93]">
                Shopify-compatible CSV &amp; direct Shopify Admin API sync
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 text-[#8E8E93] hover:bg-[#1A1A1A] hover:text-white"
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
