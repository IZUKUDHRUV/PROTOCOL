import React, { useRef, useState } from 'react';
import {
  Camera,
  Eye,
  FileText,
  Globe,
  ImagePlus,
  Info,
  Plus,
  RefreshCw,
  Save,
  Star,
  Tag,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { MARKETPLACE_PRESETS } from '../data/sampleProducts';
import {
  ListingTone,
  MarketplaceStyleId,
  ProductAttribute,
  ProductImage,
  ProductListing,
} from '../types/catalog';
import { SeverityPill, StatusBadge } from './StatusBadge';

interface AdminListingBuilderProps {
  listing: ProductListing;
  isGenerating: boolean;
  isSaving: boolean;
  onChangeField: <K extends keyof ProductListing>(field: K, value: ProductListing[K]) => void;
  onAddImages: (files: FileList) => void;
  onRemoveImage: (id: string) => void;
  onSetPrimaryImage: (id: string) => void;
  onRegenerate: (marketplace?: MarketplaceStyleId, tone?: ListingTone) => void;
  onSave: (publish: boolean) => void;
}

export const AdminListingBuilder: React.FC<AdminListingBuilderProps> = ({
  listing,
  isGenerating,
  isSaving,
  onChangeField,
  onAddImages,
  onRemoveImage,
  onSetPrimaryImage,
  onRegenerate,
  onSave,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [newTag, setNewTag] = useState('');

  const activeImage = listing.images[activeImgIdx] || listing.images[0];
  const preset =
    MARKETPLACE_PRESETS.find((m) => m.id === listing.marketplace) ?? MARKETPLACE_PRESETS[0];
  const titleOver = listing.generatedTitle.length > preset.titleMaxLength;

  const handleAddTag = () => {
    const cleaned = newTag.trim().toLowerCase();
    if (!cleaned) return;
    if (!listing.generatedTags.includes(cleaned)) {
      onChangeField('generatedTags', [...listing.generatedTags, cleaned]);
    }
    setNewTag('');
  };

  const handleUpdateAttr = (id: string, keyOrVal: 'key' | 'value', val: string) => {
    const next: ProductAttribute[] = listing.attributes.map((a) =>
      a.id === id ? { ...a, [keyOrVal]: val, source: 'user' } : a
    );
    onChangeField('attributes', next);
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2DC] bg-white px-5 py-3.5 shadow-card">
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusBadge status={listing.authenticity.status} size="md" />
          <span
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-xs font-medium ${
              listing.isPublished
                ? 'border-[#C2DDD0] bg-[#EFF6F2] text-[#1B4332]'
                : 'border-[#E5E2DC] bg-[#F7F6F2] text-[#57534E]'
            }`}
          >
            <Globe className="h-3 w-3" aria-hidden="true" />
            {listing.isPublished ? 'Published' : 'Hidden Draft'}
          </span>
          <span className="text-xs text-[#78716C]">
            {listing.isEdited ? 'Unsaved changes' : `Updated ${listing.updatedAt}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onRegenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
            Re-draft Copy
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => onSave(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" />
            Save Draft
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => onSave(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#143628]"
          >
            <Globe className="h-3.5 w-3.5" />
            {listing.isPublished ? 'Save & Update' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {/* 2-Column Builder */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Left: Photos + Source Inputs */}
        <div ref={photoRef} className="lg:col-span-5 rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#1C1917]">Product Photos</h2>
              <p className="text-xs text-[#78716C]">Upload front views, tags, or serial photos.</p>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
            >
              <ImagePlus className="h-3.5 w-3.5 text-[#1B4332]" />
              Upload
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onAddImages(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </div>

          {activeImage ? (
            <div className="overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#FAF9F6]">
              <img
                src={activeImage.url}
                alt={activeImage.angleLabel}
                className="h-52 w-full object-contain p-2"
              />
              <div className="flex items-center justify-between border-t border-[#E5E2DC] bg-white px-3 py-2 text-xs">
                <span className="truncate font-medium text-[#1C1917]">{activeImage.name}</span>
                <div className="flex items-center gap-1.5">
                  {!activeImage.isPrimary ? (
                    <button
                      type="button"
                      onClick={() => onSetPrimaryImage(activeImage.id)}
                      className="rounded border border-[#D6D3CD] px-2 py-0.5 text-[11px] font-medium hover:bg-[#F7F6F2]"
                    >
                      Set Cover
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-[#EFF6F2] px-2 py-0.5 text-[11px] font-semibold text-[#1B4332]">
                      <Star className="h-3 w-3 fill-[#1B4332]" /> Cover
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveImage(activeImage.id)}
                    aria-label="Remove photo"
                    className="rounded border border-[#D6D3CD] p-1 text-[#78716C] hover:text-[#991B1B]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-44 w-full flex-col items-center justify-center rounded-lg border border-dashed border-[#D6D3CD] bg-[#FAF9F6] text-center hover:border-[#1B4332]"
            >
              <Camera className="mb-2 h-7 w-7 text-[#A8A29E]" />
              <p className="text-xs font-semibold text-[#1C1917]">Upload product photos</p>
              <p className="mt-0.5 text-[11px] text-[#78716C]">PNG, JPG, or WEBP</p>
            </button>
          )}

          <div className="grid grid-cols-4 gap-2">
            {listing.images.map((img: ProductImage, idx: number) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setActiveImgIdx(idx)}
                className={`h-14 overflow-hidden rounded border ${
                  idx === activeImgIdx ? 'border-[#1B4332] ring-1 ring-[#1B4332]' : 'border-[#E5E2DC]'
                }`}
              >
                <img src={img.url} alt="" className="h-full w-full object-cover" />
              </button>
            ))}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex h-14 flex-col items-center justify-center rounded border border-dashed border-[#D6D3CD] text-[11px] text-[#57534E] hover:border-[#1B4332]"
            >
              <UploadCloud className="h-4 w-4" />
              Add
            </button>
          </div>

          <hr className="border-[#F0EDE8]" />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label htmlFor="builder-name" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Product Name / Model
              </label>
              <input
                id="builder-name"
                type="text"
                value={listing.productNameInput}
                onChange={(e) => onChangeField('productNameInput', e.target.value)}
                className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs focus:border-[#1B4332] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="builder-price" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Price
              </label>
              <input
                id="builder-price"
                type="text"
                value={listing.askingPrice}
                onChange={(e) => onChangeField('askingPrice', e.target.value)}
                className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 font-mono text-xs focus:border-[#1B4332] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="builder-stock" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Stock
              </label>
              <input
                id="builder-stock"
                type="number"
                min={0}
                value={listing.stockQty ?? 1}
                onChange={(e) =>
                  onChangeField('stockQty', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 font-mono text-xs focus:border-[#1B4332] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="builder-notes" className="mb-1 block text-xs font-semibold text-[#44403C]">
              Condition &amp; Provenance Notes
            </label>
            <textarea
              id="builder-notes"
              rows={3}
              value={listing.sellerNotes}
              onChange={(e) => onChangeField('sellerNotes', e.target.value)}
              className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs focus:border-[#1B4332] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="builder-mkt" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Marketplace Format
              </label>
              <select
                id="builder-mkt"
                value={listing.marketplace}
                onChange={(e) =>
                  onRegenerate(e.target.value as MarketplaceStyleId, listing.tone)
                }
                className="w-full rounded-lg border border-[#D6D3CD] bg-white px-3 py-2 text-xs font-medium focus:border-[#1B4332] focus:outline-none"
              >
                {MARKETPLACE_PRESETS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="builder-tone" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Copy Tone
              </label>
              <select
                id="builder-tone"
                value={listing.tone}
                onChange={(e) =>
                  onRegenerate(listing.marketplace, e.target.value as ListingTone)
                }
                className="w-full rounded-lg border border-[#D6D3CD] bg-white px-3 py-2 text-xs font-medium focus:border-[#1B4332] focus:outline-none"
              >
                <option value="balanced">Balanced</option>
                <option value="storytelling">Storytelling</option>
                <option value="concise">Concise</option>
                <option value="technical">Technical Specs</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onRegenerate()}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1C1917] py-2.5 text-xs font-semibold text-white hover:bg-[#292524] disabled:opacity-60"
          >
            <FileText className="h-4 w-4" />
            {isGenerating ? 'Drafting & Screening…' : 'Generate Listing & Screen Signals'}
          </button>
        </div>

        {/* Right: Editable Fields + Authenticity Screening */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between border-b border-[#F0EDE8] pb-3">
              <div>
                <h2 className="text-sm font-bold text-[#1C1917]">Listing Details</h2>
                <p className="text-xs text-[#78716C]">
                  Format: {preset.name} • Suggested range: {listing.suggestedPriceRange}
                </p>
              </div>
              <span className="font-mono text-[11px] text-[#57534E]">
                {listing.generatedTitle.length}/{preset.titleMaxLength} chars
              </span>
            </div>

            <div>
              <label htmlFor="edit-title" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Title
              </label>
              <input
                id="edit-title"
                type="text"
                value={listing.generatedTitle}
                onChange={(e) => onChangeField('generatedTitle', e.target.value)}
                className={`w-full rounded-lg border px-3 py-2 text-sm font-medium focus:outline-none ${
                  titleOver ? 'border-[#991B1B]' : 'border-[#D6D3CD] focus:border-[#1B4332]'
                }`}
              />
            </div>

            <div>
              <label htmlFor="edit-cat" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Category
              </label>
              <input
                id="edit-cat"
                type="text"
                value={listing.generatedCategory}
                onChange={(e) => onChangeField('generatedCategory', e.target.value)}
                className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs focus:border-[#1B4332] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="edit-desc" className="mb-1 block text-xs font-semibold text-[#44403C]">
                Description
              </label>
              <textarea
                id="edit-desc"
                rows={5}
                value={listing.generatedDescription}
                onChange={(e) => onChangeField('generatedDescription', e.target.value)}
                className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs leading-relaxed focus:border-[#1B4332] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-[#44403C]">
                <Tag className="h-3.5 w-3.5" /> Tags
              </label>
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] p-2.5">
                {listing.generatedTags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded border border-[#D6D3CD] bg-white px-2 py-0.5 text-xs"
                  >
                    {t}
                    <button
                      type="button"
                      onClick={() =>
                        onChangeField(
                          'generatedTags',
                          listing.generatedTags.filter((x) => x !== t)
                        )
                      }
                      aria-label={`Remove ${t}`}
                      className="text-[#78716C] hover:text-[#991B1B]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <div className="ml-auto flex gap-1.5">
                  <input
                    type="text"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="Add tag…"
                    className="w-28 rounded border border-[#D6D3CD] bg-white px-2 py-1 text-xs focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="rounded bg-[#1C1917] px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#44403C]">Attributes</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeField('attributes', [
                      ...listing.attributes,
                      { id: `attr-${Date.now()}`, key: '', value: '', source: 'user' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded border border-[#D6D3CD] px-2 py-1 text-xs font-semibold hover:bg-[#F7F6F2]"
                >
                  <Plus className="h-3 w-3" /> Add
                </button>
              </div>
              <div className="space-y-2">
                {listing.attributes.map((attr) => (
                  <div key={attr.id} className="grid grid-cols-12 gap-2">
                    <input
                      type="text"
                      value={attr.key}
                      onChange={(e) => handleUpdateAttr(attr.id, 'key', e.target.value)}
                      placeholder="Key"
                      className="col-span-5 rounded border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-semibold"
                    />
                    <input
                      type="text"
                      value={attr.value}
                      onChange={(e) => handleUpdateAttr(attr.id, 'value', e.target.value)}
                      placeholder="Value"
                      className="col-span-6 rounded border border-[#D6D3CD] px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChangeField(
                          'attributes',
                          listing.attributes.filter((a) => a.id !== attr.id)
                        )
                      }
                      aria-label="Remove attribute"
                      className="col-span-1 flex items-center justify-center text-[#78716C] hover:text-[#991B1B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Authenticity Screening */}
          <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EDE8] pb-3">
              <div>
                <h2 className="text-sm font-bold text-[#1C1917]">Authenticity Screening</h2>
                <p className="text-xs text-[#78716C]">{listing.authenticity.confidenceNote}</p>
              </div>
              <StatusBadge status={listing.authenticity.status} />
            </div>

            <p className="text-xs leading-relaxed text-[#44403C]">{listing.authenticity.summary}</p>

            <ul className="space-y-2">
              {listing.authenticity.signals.map((sig) => (
                <li
                  key={sig.id}
                  className="rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#78716C]">
                      {sig.category}
                    </span>
                    <SeverityPill severity={sig.severity} />
                  </div>
                  <p className="font-semibold text-[#1C1917]">{sig.label}</p>
                  <p className="text-[#57534E]">{sig.detail}</p>
                  {sig.photoIndex !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveImgIdx(sig.photoIndex!);
                        photoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }}
                      className="inline-flex items-center gap-1 pt-1 text-[11px] font-semibold text-[#1B4332] hover:underline"
                    >
                      <Eye className="h-3 w-3" /> Inspect Photo {sig.photoIndex + 1}
                    </button>
                  )}
                </li>
              ))}
            </ul>

            <div className="flex items-start gap-2 rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] p-3 text-[11px] text-[#57534E]">
              <Info className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>Not a guarantee of authenticity:</strong> Automated screening highlights
                possible inconsistencies and does not replace physical inspection.
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
