import React, { useMemo, useState } from 'react';
import { ArrowUpRight, FolderKanban, Plus, Search, Trash2 } from 'lucide-react';
import { MARKETPLACE_PRESETS } from '../data/sampleProducts';
import { AuthenticityStatus, ProductListing } from '../types/catalog';
import { StatusBadge } from './StatusBadge';

interface DraftsLibraryViewProps {
  listings: ProductListing[];
  activeListingId: string;
  onOpenInStudio: (id: string) => void;
  onCreateNew: () => void;
  onDeleteListing: (id: string) => void;
}

export const DraftsLibraryView: React.FC<DraftsLibraryViewProps> = ({
  listings,
  activeListingId,
  onOpenInStudio,
  onCreateNew,
  onDeleteListing,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AuthenticityStatus | 'drafts'>('all');

  const filtered = useMemo(() => {
    return listings.filter((item) => {
      const matchesQuery =
        !query.trim() ||
        item.generatedTitle.toLowerCase().includes(query.toLowerCase()) ||
        item.productNameInput.toLowerCase().includes(query.toLowerCase()) ||
        item.generatedCategory.toLowerCase().includes(query.toLowerCase());

      if (!matchesQuery) return false;

      if (statusFilter === 'all') return true;
      if (statusFilter === 'drafts') return item.draftStatus === 'draft';
      return item.authenticity.status === statusFilter;
    });
  }, [listings, query, statusFilter]);

  const counts = useMemo(
    () => ({
      all: listings.length,
      drafts: listings.filter((l) => l.draftStatus === 'draft').length,
      ok: listings.filter((l) => l.authenticity.status === 'No obvious concerns').length,
      review: listings.filter((l) => l.authenticity.status === 'Needs review').length,
      risk: listings.filter((l) => l.authenticity.status === 'High risk').length,
    }),
    [listings]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Catalog &amp; Saved Drafts
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Manage AI-generated listings, track saved drafts, and inspect flagged items before
            publishing.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Product Listing
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-card">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${counts.all})` },
            { id: 'drafts', label: `Saved Drafts (${counts.drafts})` },
            { id: 'No obvious concerns', label: `No obvious concerns (${counts.ok})` },
            { id: 'Needs review', label: `Needs review (${counts.review})` },
            { id: 'High risk', label: `High risk (${counts.risk})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                statusFilter === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search listings or categories…"
            aria-label="Search listings"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>
      </div>

      {/* Cards Grid */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
          <FolderKanban className="mb-2.5 h-9 w-9 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-800">No matching listings found</p>
          <p className="mt-1 text-xs text-slate-500">
            Try clearing your search filter or create a new product listing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((item) => {
            const preset = MARKETPLACE_PRESETS.find((m) => m.id === item.marketplace);
            const cover = item.images.find((i) => i.isPrimary) || item.images[0];
            const isActive = item.id === activeListingId;

            return (
              <article
                key={item.id}
                className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-card transition hover:shadow-elevated ${
                  isActive ? 'border-indigo-500 ring-2 ring-indigo-500/15' : 'border-slate-200'
                }`}
              >
                <div className="relative h-44 bg-slate-100">
                  {cover ? (
                    <img
                      src={cover.url}
                      alt={item.generatedTitle}
                      className="h-full w-full object-contain bg-slate-50"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">
                      No image
                    </div>
                  )}
                  <div className="absolute left-3 top-3 flex items-center gap-1.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold shadow-sm ${
                        preset?.accentClass || 'bg-white text-slate-700'
                      }`}
                    >
                      {preset?.shortName}
                    </span>
                    {item.draftStatus === 'draft' && (
                      <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                        Saved Draft
                      </span>
                    )}
                    {item.draftStatus === 'sample' && (
                      <span className="rounded-full bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-white">
                        Sample
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-1 flex-col p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <StatusBadge status={item.authenticity.status} size="sm" />
                    <span className="text-xs font-bold text-slate-800">
                      {item.askingPrice || item.suggestedPriceRange}
                    </span>
                  </div>

                  <h2 className="line-clamp-2 text-sm font-bold text-slate-900">
                    {item.generatedTitle}
                  </h2>
                  <p className="mt-1 truncate text-xs text-slate-500">{item.generatedCategory}</p>
                  <p className="mt-2 line-clamp-2 text-xs text-slate-600">
                    {item.authenticity.summary}
                  </p>

                  <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-3 mt-4">
                    <span className="text-[11px] text-slate-400">Updated {item.updatedAt}</span>
                    <div className="flex items-center gap-1.5">
                      {listings.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteListing(item.id)}
                          aria-label={`Delete ${item.generatedTitle}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Delete item"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenInStudio(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                      >
                        Open in Studio
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
