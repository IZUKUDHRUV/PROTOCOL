import React, { useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Info, ShieldCheck, Store, X } from 'lucide-react';
import { MARKETPLACE_PRESETS } from '../data/sampleProducts';
import { ProductListing } from '../types/catalog';
import { StatusBadge } from './StatusBadge';

interface ListingPreviewModalProps {
  listing: ProductListing;
  isOpen: boolean;
  onClose: () => void;
  onSaveDraft: () => void;
}

export const ListingPreviewModal: React.FC<ListingPreviewModalProps> = ({
  listing,
  isOpen,
  onClose,
  onSaveDraft,
}) => {
  const [photoIdx, setPhotoIdx] = useState(0);

  if (!isOpen) return null;

  const preset =
    MARKETPLACE_PRESETS.find((p) => p.id === listing.marketplace) ?? MARKETPLACE_PRESETS[0];
  const images = listing.images;
  const activeImg = images[photoIdx] || images[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated">
        {/* Top Chrome */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Store className="h-4 w-4 text-indigo-600" aria-hidden="true" />
            <h2 id="preview-modal-title" className="text-sm font-bold text-slate-900">
              Buyer Listing Preview
            </h2>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${preset.accentClass}`}>
              {preset.name}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close listing preview"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Preview Body */}
        <div className="overflow-y-auto p-6">
          {/* Seller Risk Reminder inside Preview if Needs Review or High Risk */}
          {listing.authenticity.status !== 'No obvious concerns' && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  <strong>Seller Pre-Publish Reminder:</strong> This item is flagged as{' '}
                  <strong>{listing.authenticity.status}</strong>. Resolve authenticity signals
                  before publishing live.
                </span>
              </div>
              <StatusBadge status={listing.authenticity.status} size="sm" />
            </div>
          )}

          {/* Category Breadcrumb */}
          <p className="mb-4 text-xs font-medium text-slate-500">{listing.generatedCategory}</p>

          <div className="grid grid-cols-1 gap-7 md:grid-cols-12">
            {/* Gallery */}
            <div className="md:col-span-5 space-y-3">
              <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                {activeImg ? (
                  <img
                    src={activeImg.url}
                    alt={activeImg.angleLabel}
                    className="h-72 w-full object-contain"
                  />
                ) : (
                  <div className="flex h-72 items-center justify-center text-xs text-slate-400">
                    No photo uploaded
                  </div>
                )}

                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPhotoIdx((prev) => (prev - 1 + images.length) % images.length)}
                      aria-label="Previous photo"
                      className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 text-slate-700 shadow hover:bg-white"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoIdx((prev) => (prev + 1) % images.length)}
                      aria-label="Next photo"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 text-slate-700 shadow hover:bg-white"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>

              {images.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {images.map((img, i) => (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setPhotoIdx(i)}
                      className={`h-14 w-16 shrink-0 overflow-hidden rounded-lg border ${
                        i === photoIdx ? 'border-indigo-600 ring-2 ring-indigo-600/20' : 'border-slate-200'
                      }`}
                    >
                      <img src={img.url} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Listing Details */}
            <div className="md:col-span-7 space-y-4">
              <div>
                <h3 className="text-xl font-bold leading-snug text-slate-900">
                  {listing.generatedTitle}
                </h3>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <span className="text-2xl font-extrabold text-slate-900">
                    {listing.askingPrice || listing.suggestedPriceRange}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                    Est. Market Range: {listing.suggestedPriceRange}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <ShieldCheck className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
                <span>
                  Internal Screening: <strong>{listing.authenticity.status}</strong> (automated
                  seller screening only — not a guarantee of authenticity)
                </span>
              </div>

              <div>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Description
                </h4>
                <div className="whitespace-pre-line rounded-xl border border-slate-100 bg-slate-50/50 p-3.5 text-sm leading-relaxed text-slate-700">
                  {listing.generatedDescription}
                </div>
              </div>

              <div>
                <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Item Specifics &amp; Attributes
                </h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {listing.attributes
                    .filter((a) => a.key.trim() && a.value.trim())
                    .map((attr) => (
                      <div
                        key={attr.id}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-slate-500">{attr.key}</span>
                        <span className="font-semibold text-slate-900 text-right ml-2">
                          {attr.value}
                        </span>
                      </div>
                    ))}
                </div>
              </div>

              {listing.generatedTags.length > 0 && (
                <div>
                  <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Tags
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {listing.generatedTags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <p className="text-xs text-slate-500">
            Preview simulates buyer layout for {preset.name}.
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Back to Editor
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveDraft();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Save as Draft
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
