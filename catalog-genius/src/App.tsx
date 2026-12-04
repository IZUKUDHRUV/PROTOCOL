import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  FolderKanban,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { AuthenticityPanel } from './components/AuthenticityPanel';
import { DraftsLibraryView } from './components/DraftsLibraryView';
import { GuidelinesView } from './components/GuidelinesView';
import { ImageUploaderPanel } from './components/ImageUploaderPanel';
import { ListingEditorPanel } from './components/ListingEditorPanel';
import { ListingPreviewModal } from './components/ListingPreviewModal';
import { StatusBadge } from './components/StatusBadge';
import { MARKETPLACE_PRESETS, SAMPLE_PRODUCTS } from './data/sampleProducts';
import { generateListingFromInput } from './engine/aiCatalogEngine';
import { ListingTone, MarketplaceStyleId, ProductImage, ProductListing } from './types/catalog';

type NavTab = 'studio' | 'drafts' | 'guide';

const STORAGE_KEY = 'catalog_genius_listings_v1';

function loadInitialListings(): ProductListing[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ProductListing[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to built-in samples if localStorage is unavailable or malformed
  }
  return SAMPLE_PRODUCTS;
}

export function App() {
  const [navTab, setNavTab] = useState<NavTab>('studio');
  const [listings, setListings] = useState<ProductListing[]>(loadInitialListings);
  const [activeId, setActiveId] = useState<string>(() => loadInitialListings()[0].id);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [variationSeed, setVariationSeed] = useState(0);

  const photoSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(listings));
    } catch {
      // Ignore quota errors on large local image uploads
    }
  }, [listings]);

  const activeListing = listings.find((l) => l.id === activeId) || listings[0];

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 2800);
  };

  const updateActiveListing = (updater: (current: ProductListing) => ProductListing) => {
    setListings((prev) =>
      prev.map((item) => (item.id === activeListing.id ? updater(item) : item))
    );
  };

  const handleFieldChange = <K extends keyof ProductListing>(
    field: K,
    value: ProductListing[K]
  ) => {
    updateActiveListing((current) => ({
      ...current,
      [field]: value,
      isEdited: true,
      updatedAt: 'Just now',
    }));
  };

  const handleSelectProduct = (id: string) => {
    setActiveId(id);
    setActiveImageIndex(0);
    setNavTab('studio');
  };

  const handleCreateNewProduct = () => {
    const newId = `product-${Date.now()}`;
    const blankInput = {
      productNameInput: 'New Product Listing',
      sellerNotes: '',
      askingPrice: '',
      marketplace: 'shopify' as MarketplaceStyleId,
      tone: 'balanced' as ListingTone,
      images: [] as ProductImage[],
      variationSeed: 0,
    };
    const generated = generateListingFromInput(blankInput);
    const created: ProductListing = {
      ...generated,
      id: newId,
      draftStatus: 'draft',
      isEdited: false,
      updatedAt: 'Just now',
    };
    setListings((prev) => [created, ...prev]);
    setActiveId(newId);
    setActiveImageIndex(0);
    setNavTab('studio');
    showToast('Started a fresh product workspace. Upload photos and enter product details.');
  };

  const handleDeleteListing = (id: string) => {
    setListings((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (activeId === id && next.length > 0) {
        setActiveId(next[0].id);
      }
      return next;
    });
    showToast('Listing removed from workspace.');
  };

  const handleAddImages = (files: FileList) => {
    const fileArray = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArray.length === 0) return;

    Promise.all(
      fileArray.map(
        (file, idx) =>
          new Promise<ProductImage>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const url = typeof reader.result === 'string' ? reader.result : '';
              const imgObj = new Image();
              imgObj.onload = () => {
                resolve({
                  id: `upload-${Date.now()}-${idx}`,
                  name: file.name,
                  url,
                  angleLabel:
                    activeListing.images.length === 0 && idx === 0
                      ? 'Uploaded Primary Photo'
                      : `Uploaded Angle ${activeListing.images.length + idx + 1}`,
                  isPrimary: activeListing.images.length === 0 && idx === 0,
                  dimensions: `${imgObj.width} × ${imgObj.height}`,
                  fileSizeLabel: `${Math.max(1, Math.round(file.size / 1024))} KB`,
                });
              };
              imgObj.onerror = () => {
                resolve({
                  id: `upload-${Date.now()}-${idx}`,
                  name: file.name,
                  url,
                  angleLabel: 'Uploaded Photo',
                  isPrimary: activeListing.images.length === 0 && idx === 0,
                });
              };
              imgObj.src = url;
            };
            reader.readAsDataURL(file);
          })
      )
    ).then((newImages) => {
      updateActiveListing((current) => {
        const updatedImages = [...current.images, ...newImages];
        return {
          ...current,
          images: updatedImages,
          isEdited: true,
          updatedAt: 'Just now',
        };
      });
      setActiveImageIndex(activeListing.images.length);
      showToast(`Added ${newImages.length} photo${newImages.length > 1 ? 's' : ''}.`);
    });
  };

  const handleRemoveImage = (imageId: string) => {
    updateActiveListing((current) => {
      const remaining = current.images.filter((img) => img.id !== imageId);
      if (remaining.length > 0 && !remaining.some((i) => i.isPrimary)) {
        remaining[0] = { ...remaining[0], isPrimary: true };
      }
      return {
        ...current,
        images: remaining,
        isEdited: true,
        updatedAt: 'Just now',
      };
    });
    setActiveImageIndex(0);
  };

  const handleSetPrimaryImage = (imageId: string) => {
    updateActiveListing((current) => ({
      ...current,
      images: current.images.map((img) => ({
        ...img,
        isPrimary: img.id === imageId,
      })),
      isEdited: true,
    }));
  };

  const handleRegenerate = (customMarketplace?: MarketplaceStyleId, customTone?: ListingTone) => {
    setIsGenerating(true);
    const nextSeed = variationSeed + 1;
    setVariationSeed(nextSeed);

    window.setTimeout(() => {
      updateActiveListing((current) => {
        const targetMarketplace = customMarketplace ?? current.marketplace;
        const targetTone = customTone ?? current.tone;
        const generated = generateListingFromInput({
          productNameInput: current.productNameInput,
          sellerNotes: current.sellerNotes,
          askingPrice: current.askingPrice,
          marketplace: targetMarketplace,
          tone: targetTone,
          images: current.images,
          variationSeed: nextSeed,
        });
        return {
          ...current,
          ...generated,
          marketplace: targetMarketplace,
          tone: targetTone,
          isEdited: false,
          updatedAt: 'Just now',
        };
      });
      setIsGenerating(false);
      showToast('AI listing and authenticity signals regenerated.');
    }, 350);
  };

  const handleSaveDraft = () => {
    updateActiveListing((current) => ({
      ...current,
      draftStatus: 'draft',
      isEdited: false,
      updatedAt: 'Just now',
    }));
    showToast('Saved to Catalog & Drafts.');
  };

  const handleInspectPhoto = (photoIndex: number) => {
    if (photoIndex >= 0 && photoIndex < activeListing.images.length) {
      setActiveImageIndex(photoIndex);
      photoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const draftsCount = listings.filter((l) => l.draftStatus === 'draft').length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <span className="text-base font-extrabold tracking-tight text-slate-900">
                Catalog Genius
              </span>
              <p className="text-[11px] font-medium text-slate-500">
                AI Listing Studio &amp; Authenticity Screening
              </p>
            </div>
          </div>

          <nav aria-label="Primary navigation" className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setNavTab('studio')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                navTab === 'studio'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              Listing Studio
            </button>

            <button
              type="button"
              onClick={() => setNavTab('drafts')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                navTab === 'drafts'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
              Catalog &amp; Drafts
              <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                {listings.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setNavTab('guide')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                navTab === 'guide'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Trust Guide
            </button>
          </nav>

          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateNewProduct}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              New Product
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {navTab === 'drafts' && (
          <DraftsLibraryView
            listings={listings}
            activeListingId={activeListing.id}
            onOpenInStudio={handleSelectProduct}
            onCreateNew={handleCreateNewProduct}
            onDeleteListing={handleDeleteListing}
          />
        )}

        {navTab === 'guide' && <GuidelinesView />}

        {navTab === 'studio' && (
          <div className="space-y-5">
            {/* Sample Switcher Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-card">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
                  <Layers className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  Products:
                </span>
                {listings.map((item) => {
                  const selected = item.id === activeListing.id;
                  const shortLabel =
                    item.productNameInput.length > 26
                      ? `${item.productNameInput.slice(0, 26)}…`
                      : item.productNameInput || 'Untitled Product';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectProduct(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        selected
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          item.authenticity.status === 'No obvious concerns'
                            ? 'bg-emerald-500'
                            : item.authenticity.status === 'Needs review'
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{shortLabel}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleCreateNewProduct}
                className="inline-flex md:hidden items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New
              </button>
            </div>

            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-card">
              <div className="flex flex-wrap items-center gap-2.5">
                <StatusBadge status={activeListing.authenticity.status} size="md" />
                <span className="text-xs text-slate-500">
                  {activeListing.draftStatus === 'draft'
                    ? 'Saved draft'
                    : 'Sample catalog item'}
                  {activeListing.isEdited ? ' • Unsaved edits' : ` • Updated ${activeListing.updatedAt}`}
                </span>
                {draftsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setNavTab('drafts')}
                    className="hidden sm:inline-flex text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                  >
                    View {draftsCount} draft{draftsCount > 1 ? 's' : ''} →
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRegenerate()}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  Regenerate
                </button>

                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                >
                  <Eye className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                  Preview Listing
                </button>

                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  Save as Draft
                </button>
              </div>
            </div>

            {/* Main 2-Column Studio Grid */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* LEFT COLUMN: Photo Upload, Inputs & Marketplace Style */}
              <div className="space-y-5 lg:col-span-5">
                <section
                  ref={photoSectionRef}
                  aria-label="Product inputs and photos"
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card space-y-5"
                >
                  <ImageUploaderPanel
                    images={activeListing.images}
                    activeImageIndex={activeImageIndex}
                    onSelectImage={setActiveImageIndex}
                    onAddImages={handleAddImages}
                    onRemoveImage={handleRemoveImage}
                    onSetPrimary={handleSetPrimaryImage}
                  />

                  <hr className="border-slate-100" />

                  {/* Product Name & Price */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="product-name-input"
                        className="mb-1.5 block text-xs font-bold text-slate-700"
                      >
                        Product Name / Model Hint
                      </label>
                      <input
                        id="product-name-input"
                        type="text"
                        value={activeListing.productNameInput}
                        onChange={(e) => handleFieldChange('productNameInput', e.target.value)}
                        placeholder="e.g., Sony WH-1000XM5 Headphones"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="asking-price-input"
                        className="mb-1.5 block text-xs font-bold text-slate-700"
                      >
                        Asking Price
                      </label>
                      <input
                        id="asking-price-input"
                        type="text"
                        value={activeListing.askingPrice}
                        onChange={(e) => handleFieldChange('askingPrice', e.target.value)}
                        placeholder="$195.00"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                      />
                    </div>
                  </div>

                  {/* Seller Notes */}
                  <div>
                    <label
                      htmlFor="seller-notes-input"
                      className="mb-1.5 block text-xs font-bold text-slate-700"
                    >
                      Seller Notes, Condition &amp; Provenance
                    </label>
                    <textarea
                      id="seller-notes-input"
                      rows={3}
                      value={activeListing.sellerNotes}
                      onChange={(e) => handleFieldChange('sellerNotes', e.target.value)}
                      placeholder="Condition, serial/style code, included box or receipt, flaws..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                    />
                  </div>

                  {/* Marketplace & Listing Style */}
                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-slate-700">
                      Target Marketplace
                    </label>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {MARKETPLACE_PRESETS.map((preset) => {
                        const selected = activeListing.marketplace === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => handleRegenerate(preset.id, activeListing.tone)}
                            className={`rounded-xl border px-3 py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                              selected
                                ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600/20'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <p className="text-xs font-bold text-slate-900">{preset.shortName}</p>
                            <p className="mt-0.5 text-[10px] text-slate-500">{preset.styleBadge}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Listing Tone */}
                  <div>
                    <label htmlFor="listing-tone-select" className="mb-1.5 block text-xs font-bold text-slate-700">
                      Listing Style / Tone
                    </label>
                    <select
                      id="listing-tone-select"
                      value={activeListing.tone}
                      onChange={(e) =>
                        handleRegenerate(activeListing.marketplace, e.target.value as ListingTone)
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                    >
                      <option value="balanced">Balanced &amp; Trustworthy (Recommended)</option>
                      <option value="storytelling">Storytelling &amp; Lifestyle SEO</option>
                      <option value="concise">Concise &amp; Fast-Scan</option>
                      <option value="technical">Technical Specs &amp; Bullets</option>
                    </select>
                  </div>

                  {/* Generate CTA */}
                  <button
                    type="button"
                    onClick={() => handleRegenerate()}
                    disabled={isGenerating}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <Sparkles className="h-4 w-4 text-indigo-300" aria-hidden="true" />
                    {isGenerating
                      ? 'Analyzing Photos & Generating…'
                      : 'Generate Listing & Screen Authenticity'}
                  </button>
                </section>
              </div>

              {/* RIGHT COLUMN: Generated Editable Listing + Authenticity Screening */}
              <div className="space-y-6 lg:col-span-7">
                <ListingEditorPanel
                  listing={activeListing}
                  isGenerating={isGenerating}
                  onUpdateField={handleFieldChange}
                  onRegenerate={() => handleRegenerate()}
                />

                <AuthenticityPanel
                  assessment={activeListing.authenticity}
                  onInspectPhoto={handleInspectPhoto}
                  onReRunCheck={() => handleRegenerate()}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Preview Modal */}
      <ListingPreviewModal
        listing={activeListing}
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        onSaveDraft={handleSaveDraft}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-elevated"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
