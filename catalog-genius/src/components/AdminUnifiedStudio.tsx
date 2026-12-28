import { parsePrice, resolvePriceCents } from '../../shared/price.mjs';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronRight,
  Eye,
  FileSpreadsheet,
  Globe,
  Languages,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api, formatCents } from '../api/client';
import {
  CanonicalApprovalStatus,
  ListingTone,
  MarketplaceGuidelineResult,
  MarketplaceStyleId,
  ProductImage,
  ProductListing,
  ProductVariant,
  SellerDeclarationOption,
} from '../types/catalog';
import { AdminImageProcessingPanel } from './AdminImageProcessingPanel';
import { AdminListingBuilder } from './AdminListingBuilder';
import { AdminProductStudio } from './AdminProductStudio';

export type UnifiedStudioStep = 1 | 2 | 3 | 4 | 5;

interface AdminUnifiedStudioProps {
  products: ProductListing[];
  activeListing?: ProductListing;
  activeProductId: string;
  initialSubStep?: UnifiedStudioStep;
  isGenerating: boolean;
  isSaving: boolean;
  onSelectProduct: (id: string) => void;
  onCreateProduct: () => void;
  onChangeField: <K extends keyof ProductListing>(field: K, value: ProductListing[K]) => void;
  onAddImages: (files: FileList, sellerDeclaration: SellerDeclarationOption) => void;
  onRemoveImage: (id: string) => void;
  onSetPrimaryImage: (id: string) => void;
  onRegenerate: (marketplace?: MarketplaceStyleId, tone?: ListingTone) => void;
  onSaveBuilder: (publish: boolean) => void;
  onProductUpdated: (product: ProductListing) => void;
  onCreateProductWithImage: (promptText: string, image: ProductImage) => void;
  onOpenStorefrontPreview: () => void;
  onOpenShopifyExport: () => void;
  onToast: (msg: string) => void;
}

const STEPS: Array<{ id: UnifiedStudioStep; label: string; subtitle: string }> = [
  { id: 1, label: '1. Product Input', subtitle: 'Specs, category & batch CSV' },
  { id: 2, label: '2. AI Generation & Enhance', subtitle: 'Packshots, angles & cleanup' },
  { id: 3, label: '3. Fidelity Review', subtitle: 'Shape, logo & identity check' },
  { id: 4, label: '4. Listing & Languages', subtitle: 'Grounded copy, SEO & EN/HI/KN' },
  { id: 5, label: '5. Final Review', subtitle: 'Approve, preview & export' },
];

function parseBatchCsvRows(csvText: string) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const parseLine = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = parseLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (names: string[]) => headers.findIndex((h) => names.some((n) => h.includes(n)));
  const nameIdx = Math.max(0, idx(['name', 'title', 'product']));
  const descIdx = idx(['desc', 'notes', 'body']);
  const catIdx = idx(['cat', 'type']);
  const brandIdx = idx(['brand', 'vendor']);
  const priceIdx = idx(['price', 'mrp']);
  const skuIdx = idx(['sku']);
  const stockIdx = idx(['stock', 'qty']);
  const imgIdx = idx(['image', 'img', 'src']);

  return lines.slice(1).map((line) => {
    const cols = parseLine(line);
    return {
      name: cols[nameIdx] || '',
      description: descIdx >= 0 ? cols[descIdx] || '' : '',
      category: catIdx >= 0 ? cols[catIdx] || '' : '',
      vendor: brandIdx >= 0 ? cols[brandIdx] || '' : '',
      price: priceIdx >= 0 ? cols[priceIdx] || '' : '',
      sku: skuIdx >= 0 ? cols[skuIdx] || '' : '',
      stock: stockIdx >= 0 ? cols[stockIdx] || '' : '',
      imageUrl: imgIdx >= 0 ? cols[imgIdx] || '' : '',
    };
  });
}

export const AdminUnifiedStudio: React.FC<AdminUnifiedStudioProps> = ({
  products,
  activeListing,
  activeProductId,
  initialSubStep = 1,
  isGenerating,
  isSaving,
  onSelectProduct,
  onCreateProduct,
  onChangeField,
  onAddImages,
  onRemoveImage,
  onSetPrimaryImage,
  onRegenerate,
  onSaveBuilder,
  onProductUpdated,
  onCreateProductWithImage,
  onOpenStorefrontPreview,
  onOpenShopifyExport,
  onToast,
}) => {
  const [step, setStep] = useState<UnifiedStudioStep>(initialSubStep);
  useEffect(() => {
    setStep(initialSubStep);
  }, [initialSubStep]);
  const [mediaTool, setMediaTool] = useState<'generate' | 'enhance'>('generate');
  const [targetLang, setTargetLang] = useState<'en' | 'hi' | 'kn'>('en');
  const [isGeneratingGrounded, setIsGeneratingGrounded] = useState(false);
  const [guidelines, setGuidelines] = useState<MarketplaceGuidelineResult | null>(null);
  const [checkingGuidelines, setCheckingGuidelines] = useState(false);
  const [previewPlatform, setPreviewPlatform] = useState<'shopify' | 'woocommerce'>('shopify');

  // Batch CSV processing state
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchRows, setBatchRows] = useState<ReturnType<typeof parseBatchCsvRows>>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchResult, setBatchResult] = useState<{
    processedCount: number;
    failedCount: number;
    failedRows: Array<{ index: number; name: string; error: string }>;
  } | null>(null);

  const [newVariantOpt, setNewVariantOpt] = useState('');
  const [newVariantSku, setNewVariantSku] = useState('');
  const [newVariantPrice, setNewVariantPrice] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);

  const handleImportFromUrl = async () => {
    if (!activeListing || importingUrl) return;
    const trimmed = importUrl.trim();
    if (!trimmed) {
      onToast('Enter a public product URL to import.');
      return;
    }
    setImportingUrl(true);
    try {
      const res = await api.importProductFromUrl(trimmed);
      const p = res.product;
      if (p.name) onChangeField('productNameInput', p.name);
      if (p.vendor) onChangeField('vendor', p.vendor);
      if (p.sku) onChangeField('sku', p.sku);
      if (p.category) onChangeField('generatedCategory', p.category);
      if (p.askingPrice) onChangeField('askingPrice', p.askingPrice);
      if (p.description) onChangeField('sellerNotes', p.description);
      if (Array.isArray(p.imageUrls) && p.imageUrls.length > 0) {
        const existingUrls = new Set(activeListing.images.map((img) => img.url));
        const hasPrimary = activeListing.images.some((img) => img.isPrimary);
        const importedImgs: ProductImage[] = p.imageUrls
          .filter((u) => !existingUrls.has(u))
          .map((u, idx) => ({
            id: `url-import-${Date.now()}-${idx}`,
            name: `Imported Image ${idx + 1}`,
            url: u,
            angleLabel: idx === 0 ? 'Primary / Imported' : `Imported View ${idx + 1}`,
            isPrimary: !hasPrimary && idx === 0,
            source: 'upload',
            disclosureStatus: 'ORIGIN_UNVERIFIED',
            sellerDeclaration: 'unsure',
            originLabel: 'Imported via URL (unverified)',
          }));
        if (importedImgs.length > 0) {
          onChangeField('images', [...activeListing.images, ...importedImgs]);
        }
      }
      onToast(
        `Imported product data (${res.extractionMethod}) with ${p.imageUrls.length} image(s).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to import from URL.');
    } finally {
      setImportingUrl(false);
    }
  };

  const handleRunGroundedListing = async (sections?: string[]) => {
    if (!activeListing || isGeneratingGrounded) return;
    setIsGeneratingGrounded(true);
    try {
      const res = await api.generateGroundedListing({
        productNameInput: activeListing.productNameInput || activeListing.generatedTitle,
        sellerNotes: activeListing.sellerNotes,
        category: activeListing.generatedCategory,
        vendor: activeListing.vendor,
        askingPrice: activeListing.askingPrice,
        sku: activeListing.sku,
        attributes: activeListing.attributes,
        images: activeListing.images,
        targetLanguage: targetLang,
        sections: sections || null,
      });

      const gen = res.listing;
      if (!sections || sections.includes('title')) onChangeField('generatedTitle', gen.generatedTitle);
      if (!sections || sections.includes('shortDescription'))
        onChangeField('shortDescription', gen.shortDescription);
      if (!sections || sections.includes('description'))
        onChangeField('generatedDescription', gen.generatedDescription);
      if (!sections || sections.includes('highlights'))
        onChangeField('highlights', gen.highlights);
      if (!sections || sections.includes('seo')) {
        onChangeField('seoTitle', gen.seoTitle);
        onChangeField('seoDescription', gen.seoDescription);
        onChangeField('generatedTags', gen.generatedTags);
      }
      onChangeField('generatedCategory', gen.generatedCategory);
      onChangeField('productType', gen.productType);
      onChangeField('vendor', gen.vendor);
      onChangeField('attributes', gen.attributes);
      onChangeField('listingConfidenceNotes', gen.listingConfidenceNotes);
      onChangeField('translations', {
        ...(activeListing.translations || {}),
        ...(gen.translations || {}),
      });
      onChangeField('approvalStatus', 'generated');
      onToast(
        `Generated grounded ${targetLang.toUpperCase()} listing using ${gen.model}. Verify any unspecified attributes.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Grounded listing generation failed.');
    } finally {
      setIsGeneratingGrounded(false);
    }
  };

  const handleCheckGuidelines = async () => {
    if (!activeListing || checkingGuidelines) return;
    setCheckingGuidelines(true);
    try {
      const res = await api.checkMarketplaceGuidelines(activeListing);
      setGuidelines(res.guidelines);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Guideline check failed.');
    } finally {
      setCheckingGuidelines(false);
    }
  };

  const handleRunBatch = async () => {
    if (batchRows.length === 0 || batchRunning) return;
    setBatchRunning(true);
    setBatchResult(null);
    try {
      const res = await api.batchGenerateListings({
        items: batchRows,
        targetLanguage: targetLang,
      });
      setBatchResult({
        processedCount: res.processedCount,
        failedCount: res.failedCount,
        failedRows: res.failedRows,
      });
      for (const created of res.products) {
        onProductUpdated(created);
      }
      onToast(
        `Batch complete: ${res.processedCount} generated, ${res.failedCount} failed.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Batch CSV processing failed.');
    } finally {
      setBatchRunning(false);
    }
  };

  const handleAddVariant = () => {
    if (!activeListing || !newVariantOpt.trim()) return;
    const variantPrice = newVariantPrice.trim() ? parsePrice(newVariantPrice) : null;
    if (variantPrice && !variantPrice.ok) {
      onToast(variantPrice.error);
      return;
    }
    const nextVar: ProductVariant = {
      id: `var-${Date.now()}`,
      option1Name: 'Option',
      option1Value: newVariantOpt.trim(),
      sku: newVariantSku.trim() || `${activeListing.sku || activeListing.id}-${(activeListing.variants?.length || 0) + 1}`,
      priceCents: variantPrice?.paise || resolvePriceCents(activeListing) || undefined,
      stockQty: activeListing.stockQty ?? 5,
    };
    onChangeField('variants', [...(activeListing.variants || []), nextVar]);
    setNewVariantOpt('');
    setNewVariantSku('');
    setNewVariantPrice('');
  };

  const referencePhotos = useMemo(
    () => (activeListing?.images || []).filter((i) => i.originType !== 'ai-generated'),
    [activeListing]
  );
  const aiPhotos = useMemo(
    () =>
      (activeListing?.images || []).filter(
        (i) => i.originType === 'ai-generated' || i.disclosure?.disclosureStatus === 'AI_GENERATED'
      ),
    [activeListing]
  );

  return (
    <div className="space-y-5">
      {/* Unified Header Bar */}
      <div className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1B4332] text-white shrink-0">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1C1917]">AI Studio — Product Creation</h2>
              <p className="text-xs text-[#78716C]">
                Unified workflow: Product Input → AI Images &amp; Enhancement → Fidelity Verification → Grounded Listing → Storefront &amp; Shopify Export.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setBatchOpen((b) => !b)}
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider transition ${
                batchOpen
                  ? 'border-white bg-white text-[#0A0A0A]'
                  : 'border-[#D6D3CD] bg-[#FAF9F6] text-[#1C1917]'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Batch CSV (50+)
            </button>
            {products.length > 0 && (
              <select
                aria-label="Active workspace product"
                value={activeListing?.id || ''}
                onChange={(e) => onSelectProduct(e.target.value)}
                className="border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
              >
                {products.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.generatedTitle.slice(0, 42)}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* 5-Step Guided Pipeline */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-5 border-t border-[#E5E2DC] pt-3">
          {STEPS.map((s) => {
            const active = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`text-left border p-2.5 transition ${
                  active
                    ? 'border-white bg-white text-[#0A0A0A]'
                    : 'border-[#262626] bg-[#121212] text-[#A1A1AA] hover:text-white'
                }`}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider">{s.label}</div>
                <div className={`text-[10px] mt-0.5 ${active ? 'opacity-80' : 'text-[#8E8E93]'}`}>
                  {s.subtitle}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Optional Batch CSV Drawer */}
      {batchOpen && (
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#1C1917]">Batch CSV Catalog Processing</h3>
              <p className="text-xs text-[#78716C]">
                Upload a CSV (`name, description, category, brand, price, sku, stock, imageUrl`) for 50+ products. Processed sequentially with failed-row reporting.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 border border-[#D6D3CD] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" />
              Upload Product CSV
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const text = await file.text();
                  const parsed = parseBatchCsvRows(text);
                  setBatchRows(parsed);
                  setBatchResult(null);
                  onToast(`Parsed ${parsed.length} row(s) from ${file.name}.`);
                }}
              />
            </label>
          </div>

          {batchRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  Ready to process <strong>{batchRows.length}</strong> catalog rows ({targetLang.toUpperCase()}).
                </span>
                <button
                  type="button"
                  disabled={batchRunning}
                  onClick={handleRunBatch}
                  className="inline-flex items-center gap-1.5 border border-white bg-white px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] disabled:opacity-50"
                >
                  {batchRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {batchRunning ? 'Processing Batch…' : 'Generate Batch Listings'}
                </button>
              </div>
              {batchResult && (
                <div className="border border-[#262626] bg-[#0A0A0A] p-3 text-xs space-y-2">
                  <p className="text-[#34D399] font-semibold">
                    Processed {batchResult.processedCount} product(s) • Failed: {batchResult.failedCount}
                  </p>
                  {batchResult.failedRows.length > 0 && (
                    <div className="text-[#FCA5A5] space-y-1">
                      {batchResult.failedRows.map((f, i) => (
                        <p key={i}>
                          Row {f.index} ({f.name}): {f.error}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!activeListing ? (
        <div className="mx-auto max-w-lg rounded-xl border border-dashed border-[#D6D3CD] bg-white p-10 text-center">
          <h2 className="text-base font-bold text-[#1C1917]">No active product selected</h2>
          <p className="mt-1 text-xs text-[#78716C]">
            Create a product from a text prompt or reference photo to launch AI Studio.
          </p>
          <button
            type="button"
            onClick={onCreateProduct}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white"
          >
            Create New Product
          </button>
        </div>
      ) : (
        <>
          {/* STEP 1 — PRODUCT INPUT */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#1C1917] flex items-center gap-1.5">
                      <Globe className="h-3.5 w-3.5 text-[#A85D35]" /> Import from Product URL (Web Scraper)
                    </h3>
                    <p className="text-[11px] text-[#78716C]">
                      Paste an existing public store/supplier product URL to auto-fill title, price, specs, and product images.
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                    placeholder="https://example.com/products/leather-wallet"
                    className="flex-1 border border-[#D6D3CD] px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={importingUrl || !importUrl.trim()}
                    onClick={handleImportFromUrl}
                    className="inline-flex items-center justify-center gap-1.5 border border-[#1C1917] bg-[#1C1917] px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-white disabled:opacity-50"
                  >
                    {importingUrl ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Importing...
                      </>
                    ) : (
                      'Fetch & Fill'
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#1C1917]">Canonical Product Input &amp; Variants</h3>
                    <p className="text-xs text-[#78716C]">
                      Changes here automatically feed AI Image Generation, Storefront Preview, Shopify CSV, and WooCommerce Export.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="inline-flex items-center gap-1.5 border border-white bg-white px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A]"
                  >
                    Next: AI Image Generation <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  <label className="block">
                    <span className="mb-1 block font-semibold">Vendor / Brand</span>
                    <input
                      type="text"
                      value={activeListing.vendor || ''}
                      onChange={(e) => onChangeField('vendor', e.target.value)}
                      placeholder="e.g., NOIRÉ Studio"
                      className="w-full border border-[#D6D3CD] px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold">Canonical SKU</span>
                    <input
                      type="text"
                      value={activeListing.sku || ''}
                      onChange={(e) => onChangeField('sku', e.target.value)}
                      placeholder="e.g., CG-SKU-01"
                      className="w-full border border-[#D6D3CD] px-3 py-2 text-xs font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold">Weight (grams)</span>
                    <input
                      type="number"
                      min={0}
                      value={activeListing.weightGrams ?? ''}
                      onChange={(e) =>
                        onChangeField('weightGrams', Math.max(0, Number(e.target.value) || 0))
                      }
                      placeholder="e.g., 450"
                      className="w-full border border-[#D6D3CD] px-3 py-2 text-xs font-mono"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold">Compare-at MRP (INR)</span>
                    <input
                      type="number"
                      min={0}
                      value={
                        typeof activeListing.compareAtPriceCents === 'number' &&
                        activeListing.compareAtPriceCents > 0
                          ? Math.round(activeListing.compareAtPriceCents / 100)
                          : ''
                      }
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value) || 0);
                        onChangeField('compareAtPriceCents', val > 0 ? val * 100 : undefined);
                      }}
                      placeholder="Optional strikethrough MRP"
                      className="w-full border border-[#D6D3CD] px-3 py-2 text-xs font-mono"
                    />
                  </label>
                </div>

                {/* Variants Editor */}
                <div className="border-t border-[#E5E2DC] pt-3 space-y-2.5 text-xs">
                  <div className="font-semibold text-[#1C1917]">
                    Shopify / WooCommerce Variants ({activeListing.variants?.length || 0})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={newVariantOpt}
                      onChange={(e) => setNewVariantOpt(e.target.value)}
                      placeholder="Variant value (e.g., Medium / Obsidian)"
                      className="border border-[#D6D3CD] px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={newVariantSku}
                      onChange={(e) => setNewVariantSku(e.target.value)}
                      placeholder="Variant SKU (optional)"
                      className="border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={newVariantPrice}
                      onChange={(e) => setNewVariantPrice(e.target.value)}
                      placeholder="Price ₹ (optional)"
                      className="w-28 border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleAddVariant}
                      className="border border-white bg-white px-3 py-1.5 text-[11px] font-semibold uppercase text-[#0A0A0A]"
                    >
                      Add Variant
                    </button>
                  </div>
                  {(activeListing.variants || []).length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {(activeListing.variants || []).map((v) => (
                        <span
                          key={v.id}
                          className="inline-flex items-center gap-2 border border-[#333333] bg-[#0A0A0A] px-2.5 py-1 text-[11px] text-white"
                        >
                          {v.option1Value} ({v.sku})
                          <button
                            type="button"
                            onClick={() =>
                              onChangeField(
                                'variants',
                                (activeListing.variants || []).filter((x) => x.id !== v.id)
                              )
                            }
                            className="text-[#8E8E93] hover:text-white"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <AdminListingBuilder
                listing={activeListing}
                isGenerating={isGenerating}
                isSaving={isSaving}
                onChangeField={onChangeField}
                onAddImages={onAddImages}
                onRemoveImage={onRemoveImage}
                onSetPrimaryImage={onSetPrimaryImage}
                onRegenerate={onRegenerate}
                onSave={onSaveBuilder}
              />
            </div>
          )}

          {/* STEP 2 — AI IMAGE GENERATION & ENHANCEMENT */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E2DC] bg-white px-4 py-3 shadow-card">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMediaTool('generate')}
                    className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                      mediaTool === 'generate'
                        ? 'border-white bg-white text-[#0A0A0A]'
                        : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA]'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Reference-Conditioned Generation &amp; Views
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaTool('enhance')}
                    className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                      mediaTool === 'enhance'
                        ? 'border-white bg-white text-[#0A0A0A]'
                        : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA]'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Background &amp; Lighting Enhancement
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCheckGuidelines}
                    disabled={checkingGuidelines}
                    className="inline-flex items-center gap-1.5 border border-[#D6D3CD] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {checkingGuidelines ? 'Checking…' : 'Marketplace Guidelines'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="inline-flex items-center gap-1.5 border border-white bg-white px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A]"
                  >
                    Next: Fidelity Verification <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {guidelines && (
                <div className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#1C1917]">
                      Marketplace Compliance Checker — Score: {guidelines.score}% (
                      {guidelines.enforcedPassed ? 'Enforced Rules Passed' : 'Enforced Fixes Needed'})
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                    {guidelines.rules.map((r) => (
                      <div
                        key={r.id}
                        className="border border-[#262626] bg-[#0A0A0A] p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white">{r.label}</span>
                          <span
                            className={`text-[10px] uppercase font-bold ${
                              r.passed
                                ? 'text-[#34D399]'
                                : r.level === 'enforced'
                                ? 'text-[#EF4444]'
                                : 'text-[#FBBF24]'
                            }`}
                          >
                            {r.passed ? 'Pass' : r.level === 'enforced' ? 'Enforced Fail' : 'Warning'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#8E8E93]">{r.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {mediaTool === 'generate' ? (
                <AdminProductStudio
                  products={products}
                  activeProductId={activeProductId}
                  onProductUpdated={onProductUpdated}
                  onCreateProductWithImage={onCreateProductWithImage}
                  onToast={onToast}
                />
              ) : (
                <AdminImageProcessingPanel
                  products={products}
                  onProductUpdated={onProductUpdated}
                  onToast={onToast}
                />
              )}
            </div>
          )}

          {/* STEP 3 — PRODUCT FIDELITY VERIFICATION */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#1C1917]">
                      Product Identity &amp; Visual Fidelity Verification
                    </h3>
                    <p className="text-xs text-[#78716C]">
                      Compare supplied reference photographs against AI-generated views. Flag outputs with altered branding, text, colour, or shape before publishing.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="border border-[#D6D3CD] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider"
                    >
                      Back to Image Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="inline-flex items-center gap-1.5 border border-white bg-white px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A]"
                    >
                      Next: Generate Listing <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="border border-[#262626] bg-[#0A0A0A] p-4 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                      Supplied Reference Photos ({referencePhotos.length})
                    </p>
                    {referencePhotos.length === 0 ? (
                      <p className="text-xs text-[#8E8E93]">
                        No camera reference photos uploaded yet. Upload references in Step 1 or Step 2 to enable visual fidelity comparison.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {referencePhotos.map((img) => (
                          <div key={img.id} className="border border-[#262626] bg-[#121212] p-2">
                            <img src={img.url} alt={img.angleLabel} className="h-28 w-full object-contain" />
                            <p className="mt-1 text-[10px] text-[#A1A1AA] truncate">
                              {img.angleLabel} • {img.disclosure?.customerLabel || 'Reference'}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="border border-[#262626] bg-[#0A0A0A] p-4 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                      AI-Generated Product Views ({aiPhotos.length})
                    </p>
                    {aiPhotos.length === 0 ? (
                      <p className="text-xs text-[#8E8E93]">
                        No AI-generated gallery views saved yet. Use Step 2 (AI Photo Generation) to create white-background and lifestyle angles.
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {aiPhotos.map((img) => (
                          <div key={img.id} className="border border-[#262626] bg-[#121212] p-2 space-y-1">
                            <img src={img.url} alt={img.angleLabel} className="h-28 w-full object-contain" />
                            <p className="text-[10px] text-white truncate">{img.angleLabel}</p>
                            <p className="text-[10px] text-[#8E8E93] line-clamp-2">
                              {img.originReason || 'AI-generated asset — inspect logos & shape manually.'}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E2DC] pt-3 text-xs">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-[#FBBF24]" />
                    <span>
                      Current Authenticity Screening: <strong>{activeListing.authenticity.status}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onChangeField('approvalStatus', 'needs_review');
                        onToast('Marked product as Needs Manual Review.');
                      }}
                      className="border border-[#4D3B1A] bg-[#1A150E] px-3 py-1.5 text-[11px] font-semibold uppercase text-[#FBBF24]"
                    >
                      Flag for Manual Review
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onChangeField('approvalStatus', 'approved');
                        onToast('Fidelity verified and listing approved.');
                      }}
                      className="border border-[#166534] bg-[#EFF6F2] px-3 py-1.5 text-[11px] font-semibold uppercase text-[#34D399]"
                    >
                      Approve Visual Fidelity
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4 — GENERATE LISTING & MULTILINGUAL TRANSLATIONS */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#1C1917]">
                      Grounded Listing, SEO &amp; Multilingual Generator
                    </h3>
                    <p className="text-xs text-[#78716C]">
                      Generates grounded product copy, highlights, SEO tags, and Hindi/Kannada translations without inventing unverified claims.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs border border-[#D6D3CD] px-2.5 py-1.5">
                      <Languages className="h-3.5 w-3.5" />
                      <select
                        value={targetLang}
                        onChange={(e) => setTargetLang(e.target.value as 'en' | 'hi' | 'kn')}
                        className="bg-transparent text-xs font-semibold focus:outline-none"
                      >
                        <option value="en">English (Primary)</option>
                        <option value="hi">Hindi (हिन्दी)</option>
                        <option value="kn">Kannada (ಕನ್ನಡ)</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={isGeneratingGrounded}
                      onClick={() => handleRunGroundedListing()}
                      className="inline-flex items-center gap-1.5 border border-white bg-white px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] disabled:opacity-50"
                    >
                      {isGeneratingGrounded ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {isGeneratingGrounded ? 'Generating…' : 'Generate Complete Listing'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(5)}
                      className="inline-flex items-center gap-1.5 border border-[#D6D3CD] px-3 py-2 text-[11px] font-semibold uppercase tracking-wider"
                    >
                      Step 5: Final Review <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Section-level quick regeneration */}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[11px] text-[#78716C]">Regenerate Section Only:</span>
                  {[
                    { key: 'title', label: 'Title' },
                    { key: 'description', label: 'Description' },
                    { key: 'highlights', label: 'Highlights' },
                    { key: 'seo', label: 'SEO & Tags' },
                  ].map((sec) => (
                    <button
                      key={sec.key}
                      type="button"
                      disabled={isGeneratingGrounded}
                      onClick={() => handleRunGroundedListing([sec.key])}
                      className="inline-flex items-center gap-1 border border-[#333333] bg-[#0A0A0A] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white hover:border-white disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3" /> {sec.label}
                    </button>
                  ))}
                </div>

                {/* Grounding & Missing Claims Alerts */}
                {activeListing.listingConfidenceNotes &&
                  activeListing.listingConfidenceNotes.length > 0 && (
                    <div className="border border-[#4D3B1A] bg-[#1A150E] p-3 text-xs text-[#FBBF24] space-y-1">
                      <p className="font-semibold uppercase tracking-wider text-[10px]">
                        Seller Confirmation Needed (Unspecified Attributes Never Invented):
                      </p>
                      {activeListing.listingConfidenceNotes.map((note, idx) => (
                        <p key={idx} className="text-[11px]">
                          • {note}
                        </p>
                      ))}
                    </div>
                  )}

                {/* Grounded Fields + Highlights + SEO Editor */}
                <div className="grid gap-3 md:grid-cols-2 text-xs">
                  <label className="block">
                    <span className="mb-1 block font-semibold">Short Description</span>
                    <input
                      type="text"
                      value={activeListing.shortDescription || ''}
                      onChange={(e) => onChangeField('shortDescription', e.target.value)}
                      placeholder="Concise 1–2 sentence storefront & WooCommerce summary"
                      className="w-full border border-[#D6D3CD] px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block font-semibold">SEO Meta Title (≤70 chars)</span>
                    <input
                      type="text"
                      maxLength={70}
                      value={activeListing.seoTitle || ''}
                      onChange={(e) => onChangeField('seoTitle', e.target.value)}
                      placeholder="Search engine title"
                      className="w-full border border-[#D6D3CD] px-3 py-2 text-xs"
                    />
                  </label>
                </div>

                <label className="block text-xs">
                  <span className="mb-1 block font-semibold">SEO Meta Description (≤160 chars)</span>
                  <input
                    type="text"
                    maxLength={160}
                    value={activeListing.seoDescription || ''}
                    onChange={(e) => onChangeField('seoDescription', e.target.value)}
                    placeholder="Concise search engine snippet for Shopify & WooCommerce"
                    className="w-full border border-[#D6D3CD] px-3 py-2 text-xs"
                  />
                </label>

                {activeListing.highlights && activeListing.highlights.length > 0 && (
                  <div className="border border-[#262626] bg-[#0A0A0A] p-3 text-xs space-y-1">
                    <p className="font-semibold uppercase tracking-wider text-[10px] text-[#8E8E93]">
                      Key Selling Points / Grounded Highlights
                    </p>
                    {activeListing.highlights.map((h, i) => (
                      <p key={i} className="text-[#E4E4E7]">
                        • {h}
                      </p>
                    ))}
                  </div>
                )}

                {/* Translation Output Card */}
                {(activeListing.translations?.hi || activeListing.translations?.kn) && (
                  <div className="grid gap-3 md:grid-cols-2 border-t border-[#E5E2DC] pt-3 text-xs">
                    {activeListing.translations?.hi && (
                      <div className="border border-[#262626] bg-[#0A0A0A] p-3 space-y-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#34D399]">
                          Hindi Listing Translation (हिन्दी)
                        </p>
                        <p className="font-semibold text-white">
                          {activeListing.translations.hi.title}
                        </p>
                        <p className="text-[11px] text-[#A1A1AA]">
                          {activeListing.translations.hi.shortDescription}
                        </p>
                      </div>
                    )}
                    {activeListing.translations?.kn && (
                      <div className="border border-[#262626] bg-[#0A0A0A] p-3 space-y-1">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-[#34D399]">
                          Kannada Listing Translation (ಕನ್ನಡ)
                        </p>
                        <p className="font-semibold text-white">
                          {activeListing.translations.kn.title}
                        </p>
                        <p className="text-[11px] text-[#A1A1AA]">
                          {activeListing.translations.kn.shortDescription}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Platform Preview Toggle (Shopify vs WooCommerce) */}
                <div className="border border-[#262626] bg-[#0A0A0A] p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase tracking-wider text-[10px] text-[#8E8E93]">
                      Marketplace Mapping Preview
                    </span>
                    <div className="flex gap-1.5">
                      {(['shopify', 'woocommerce'] as const).map((plat) => (
                        <button
                          key={plat}
                          type="button"
                          onClick={() => setPreviewPlatform(plat)}
                          className={`border px-2.5 py-1 text-[10px] font-semibold uppercase ${
                            previewPlatform === plat
                              ? 'border-white bg-white text-[#0A0A0A]'
                              : 'border-[#333333] text-[#8E8E93]'
                          }`}
                        >
                          {plat}
                        </button>
                      ))}
                    </div>
                  </div>
                  {previewPlatform === 'shopify' ? (
                    <p className="font-mono text-[11px] text-[#E4E4E7]">
                      Shopify Product • Title: {activeListing.generatedTitle} • Vendor:{' '}
                      {activeListing.vendor || 'Catalog Genius'} • Type:{' '}
                      {activeListing.productType || activeListing.generatedCategory} • Images:{' '}
                      {activeListing.images.length} • Status:{' '}
                      {activeListing.isPublished ? 'active' : 'draft'}
                    </p>
                  ) : (
                    <p className="font-mono text-[11px] text-[#E4E4E7]">
                      WooCommerce Product • Type:{' '}
                      {activeListing.variants?.length ? 'variable' : 'simple'} • SKU:{' '}
                      {activeListing.sku || activeListing.id} • Regular Price:{' '}
                      {activeListing.askingPrice} • Categories: {activeListing.generatedCategory}
                    </p>
                  )}
                </div>
              </div>

              <AdminListingBuilder
                listing={activeListing}
                isGenerating={isGenerating}
                isSaving={isSaving}
                onChangeField={onChangeField}
                onAddImages={onAddImages}
                onRemoveImage={onRemoveImage}
                onSetPrimaryImage={onSetPrimaryImage}
                onRegenerate={onRegenerate}
                onSave={onSaveBuilder}
              />
            </div>
          )}

          {/* STEP 5 — FINAL CANONICAL REVIEW, SAVE & EXPORT */}
          {step === 5 && (
            <div className="rounded-xl border border-[#E5E2DC] bg-white p-6 shadow-card space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DC] pb-4">
                <div>
                  <h3 className="text-base font-bold text-[#1C1917]">
                    Final Canonical Review &amp; Launch Readiness
                  </h3>
                  <p className="text-xs text-[#78716C]">
                    Single source of truth shared between AI Studio, Storefront Preview, Shopify CSV, and WooCommerce Export.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Canonical approval status"
                    value={activeListing.approvalStatus || (activeListing.isPublished ? 'approved' : 'edited')}
                    onChange={(e) =>
                      onChangeField('approvalStatus', e.target.value as CanonicalApprovalStatus)
                    }
                    className="border border-[#D6D3CD] px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="generated">Status: Generated</option>
                    <option value="edited">Status: Edited</option>
                    <option value="needs_review">Status: Needs Review</option>
                    <option value="approved">Status: Approved</option>
                  </select>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => onSaveBuilder(true)}
                    className="inline-flex items-center gap-1.5 border border-white bg-white px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A] disabled:opacity-50"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    {isSaving ? 'Saving…' : 'Save & Approve Product'}
                  </button>
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-12">
                <div className="md:col-span-5 grid grid-cols-2 gap-2.5">
                  {activeListing.images.length === 0 ? (
                    <div className="col-span-2 border border-dashed border-[#333333] p-8 text-center text-xs text-[#8E8E93]">
                      No product images attached.
                    </div>
                  ) : (
                    activeListing.images.map((img) => (
                      <div key={img.id} className="border border-[#262626] bg-[#0A0A0A] p-2">
                        <img src={img.url} alt={img.angleLabel} className="h-28 w-full object-contain" />
                        <p className="mt-1 text-[10px] font-semibold text-white truncate">
                          {img.angleLabel}
                        </p>
                        <p className="text-[10px] text-[#8E8E93] truncate">
                          {img.disclosure?.customerLabel || 'Unverified'}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                <div className="md:col-span-7 space-y-3 text-xs">
                  <h4 className="text-lg font-bold text-[#1C1917]">{activeListing.generatedTitle}</h4>
                  <p className="font-mono text-sm font-semibold">
                    {formatCents(activeListing.priceCents ?? 0)} • SKU:{' '}
                    {activeListing.sku || activeListing.id} • {activeListing.generatedCategory}
                  </p>
                  {activeListing.shortDescription && (
                    <p className="font-medium text-[#57534E]">{activeListing.shortDescription}</p>
                  )}
                  <p className="whitespace-pre-line text-[#78716C]">
                    {activeListing.generatedDescription}
                  </p>

                  <div className="flex flex-wrap gap-2 pt-3 border-t border-[#E5E2DC]">
                    <button
                      type="button"
                      onClick={onOpenStorefrontPreview}
                      className="inline-flex items-center gap-1.5 border border-[#D6D3CD] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Open Storefront Preview
                    </button>
                    <button
                      type="button"
                      onClick={onOpenShopifyExport}
                      className="inline-flex items-center gap-1.5 border border-white bg-white px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#0A0A0A]"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Proceed to Shopify CSV Export
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
