import React, { useState } from 'react';
import { Check, Copy, Plus, RefreshCw, Sparkles, Tag, Trash2, X } from 'lucide-react';
import { MARKETPLACE_PRESETS } from '../data/sampleProducts';
import { ProductAttribute, ProductListing } from '../types/catalog';

interface ListingEditorPanelProps {
  listing: ProductListing;
  isGenerating: boolean;
  onUpdateField: <K extends keyof ProductListing>(field: K, value: ProductListing[K]) => void;
  onRegenerate: () => void;
}

export const ListingEditorPanel: React.FC<ListingEditorPanelProps> = ({
  listing,
  isGenerating,
  onUpdateField,
  onRegenerate,
}) => {
  const [newTag, setNewTag] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const preset =
    MARKETPLACE_PRESETS.find((p) => p.id === listing.marketplace) ?? MARKETPLACE_PRESETS[0];

  const titleLength = listing.generatedTitle.length;
  const titleOverLimit = titleLength > preset.titleMaxLength;

  const handleCopy = (label: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1600);
  };

  const handleAddTag = () => {
    const cleaned = newTag.trim().toLowerCase();
    if (!cleaned) return;
    if (!listing.generatedTags.includes(cleaned)) {
      onUpdateField('generatedTags', [...listing.generatedTags, cleaned]);
    }
    setNewTag('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onUpdateField(
      'generatedTags',
      listing.generatedTags.filter((t) => t !== tagToRemove)
    );
  };

  const handleUpdateAttribute = (id: string, field: 'key' | 'value', val: string) => {
    const updated: ProductAttribute[] = listing.attributes.map((attr) =>
      attr.id === id ? { ...attr, [field]: val, source: 'user' } : attr
    );
    onUpdateField('attributes', updated);
  };

  const handleAddAttribute = () => {
    const newAttr: ProductAttribute = {
      id: `user-attr-${Date.now()}`,
      key: '',
      value: '',
      source: 'user',
    };
    onUpdateField('attributes', [...listing.attributes, newAttr]);
  };

  const handleRemoveAttribute = (id: string) => {
    onUpdateField(
      'attributes',
      listing.attributes.filter((a) => a.id !== id)
    );
  };

  return (
    <section
      aria-labelledby="listing-editor-heading"
      className="rounded-2xl border border-slate-200 bg-white shadow-card overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 id="listing-editor-heading" className="text-base font-bold text-slate-900">
                Generated Listing Fields
              </h2>
              {listing.isEdited ? (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 border border-indigo-200">
                  Edited
                </span>
              ) : (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  AI Draft
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Tailored for <span className="font-semibold text-slate-700">{preset.name}</span> •
              Suggested range:{' '}
              <span className="font-semibold text-slate-700">{listing.suggestedPriceRange}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRegenerate}
          disabled={isGenerating}
          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {isGenerating ? 'Regenerating…' : 'Regenerate'}
        </button>
      </div>

      {/* Editable Form Fields */}
      <div className="space-y-5 p-5">
        {/* Title */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="generated-title" className="text-xs font-bold text-slate-700">
              Product Title
            </label>
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] font-mono font-medium ${
                  titleOverLimit ? 'text-rose-700 font-semibold' : 'text-slate-500'
                }`}
              >
                {titleLength}/{preset.titleMaxLength} chars
              </span>
              <button
                type="button"
                onClick={() => handleCopy('title', listing.generatedTitle)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-indigo-600"
              >
                {copiedField === 'title' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>
          <input
            id="generated-title"
            type="text"
            value={listing.generatedTitle}
            onChange={(e) => onUpdateField('generatedTitle', e.target.value)}
            className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 shadow-sm transition focus:outline-none focus:ring-2 ${
              titleOverLimit
                ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-200'
                : 'border-slate-200 focus:border-indigo-500 focus:ring-indigo-200'
            }`}
          />
        </div>

        {/* Category */}
        <div>
          <label htmlFor="generated-category" className="mb-1.5 block text-xs font-bold text-slate-700">
            Suggested Category
          </label>
          <input
            id="generated-category"
            type="text"
            value={listing.generatedCategory}
            onChange={(e) => onUpdateField('generatedCategory', e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-800 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>

        {/* Description */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="generated-description" className="text-xs font-bold text-slate-700">
              Product Description
            </label>
            <button
              type="button"
              onClick={() => handleCopy('description', listing.generatedDescription)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-indigo-600"
            >
              {copiedField === 'description' ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy
                </>
              )}
            </button>
          </div>
          <textarea
            id="generated-description"
            rows={6}
            value={listing.generatedDescription}
            onChange={(e) => onUpdateField('generatedDescription', e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-800 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>

        {/* Tags */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="new-tag-input" className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Tag className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              Search Tags
            </label>
            <span className="text-[11px] text-slate-500">
              {listing.generatedTags.length} / {preset.maxTags} recommended
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
            {listing.generatedTags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-sm"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveTag(tag)}
                  aria-label={`Remove tag ${tag}`}
                  className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ))}

            <div className="flex items-center gap-1.5 ml-auto">
              <input
                id="new-tag-input"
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
                className="w-32 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-300"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Add
              </button>
            </div>
          </div>
        </div>

        {/* Suggested Product Attributes */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold text-slate-700">Suggested Product Attributes</h3>
              <p className="text-[11px] text-slate-500">
                Edit values or add item specifics required by your marketplace.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddAttribute}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              Add Attribute
            </button>
          </div>

          <div className="space-y-2">
            {listing.attributes.map((attr) => (
              <div
                key={attr.id}
                className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/50 p-2"
              >
                <div className="col-span-5 sm:col-span-4">
                  <input
                    type="text"
                    value={attr.key}
                    onChange={(e) => handleUpdateAttribute(attr.id, 'key', e.target.value)}
                    placeholder="Attribute name"
                    aria-label="Attribute name"
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="col-span-6 sm:col-span-6">
                  <input
                    type="text"
                    value={attr.value}
                    onChange={(e) => handleUpdateAttribute(attr.id, 'value', e.target.value)}
                    placeholder="Value"
                    aria-label={`Value for ${attr.key || 'attribute'}`}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div className="col-span-1 sm:col-span-2 flex items-center justify-end gap-1.5">
                  <span
                    className={`hidden sm:inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      attr.source === 'ai'
                        ? 'bg-indigo-50 text-indigo-700'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {attr.source}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveAttribute(attr.id)}
                    aria-label={`Remove attribute ${attr.key}`}
                    className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
