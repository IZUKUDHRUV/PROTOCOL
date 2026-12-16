import React, { useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  FileText,
  Globe,
  ImagePlus,
  Info,
  Plus,
  RefreshCw,
  Save,
  ScanSearch,
  Star,
  Tag,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { MARKETPLACE_PRESETS } from '../data/sampleProducts';
import {
  ListingTone,
  MarketplaceStyleId,
  ProductAttribute,
  ProductImage,
  ProductListing,
  SellerDeclarationOption,
} from '../types/catalog';
import { applyAiWatermarkToDataUrl } from '../utils/imageWatermark';
import { ImageDisclosureBadge } from './ImageDisclosureBadge';
import { SeverityPill, StatusBadge } from './StatusBadge';

interface AdminListingBuilderProps {
  listing: ProductListing;
  isGenerating: boolean;
  isSaving: boolean;
  onChangeField: <K extends keyof ProductListing>(field: K, value: ProductListing[K]) => void;
  onAddImages: (files: FileList, sellerDeclaration: SellerDeclarationOption) => void;
  onRemoveImage: (id: string) => void;
  onSetPrimaryImage: (id: string) => void;
  onRegenerate: (marketplace?: MarketplaceStyleId, tone?: ListingTone) => void;
  onSave: (publish: boolean) => void;
}

const SELLER_DISCLOSURE_CHOICES: Array<{
  value: SellerDeclarationOption;
  label: string;
  helper: string;
}> = [
  {
    value: 'ai_generated',
    label: 'Entirely AI-generated.',
    helper: 'Created completely using generative AI tools.',
  },
  {
    value: 'ai_modified',
    label: 'Original photograph modified using AI.',
    helper: 'Camera photo meaningfully altered, relit, or background-replaced using AI.',
  },
  {
    value: 'original',
    label: 'Original photograph with no meaningful AI modification.',
    helper: 'Direct camera photo (light crop or rotation only).',
  },
  {
    value: 'unsure',
    label: 'Unsure.',
    helper: 'Origin cannot be confirmed with certainty.',
  },
];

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
  const [previewIdx, setPreviewIdx] = useState(0);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isClassifyingImg, setIsClassifyingImg] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [newTag, setNewTag] = useState('');
  const [pendingUploadFiles, setPendingUploadFiles] = useState<FileList | null>(null);
  const [pendingDeclaration, setPendingDeclaration] = useState<SellerDeclarationOption | ''>('');

  const handleClassifyActiveImage = async () => {
    if (!activeImage || isClassifyingImg) return;
    setIsClassifyingImg(true);
    try {
      const updated = await api.updateAdminDisclosure(listing.id, activeImage.id, {
        action: 'rerun_detection',
      });
      const nextImages = listing.images.map((img) =>
        img.id === activeImage.id
          ? {
              ...img,
              originType:
                updated.disclosureStatus === 'AI_GENERATED' ||
                updated.disclosureStatus === 'AI_MODIFIED' ||
                updated.disclosureStatus === 'AI_SUSPECTED'
                  ? ('ai-generated' as const)
                  : ('original' as const),
              originConfidence: updated.detectorResult,
              originReason: updated.detectorExplanation || updated.description,
              disclosure: {
                disclosureStatus: updated.disclosureStatus,
                customerLabel: updated.customerLabel,
                evidenceBasis: updated.evidenceSource,
                hasGenerationRecord: Boolean(updated.generationRecordId),
                provenanceVerified: updated.provenanceStatus.startsWith('c2pa_verified'),
                detectorPerformed: updated.detectorResult !== 'unavailable',
                determinationSummary: updated.description,
                limitation: '',
                assignedAt: updated.assignedAt,
                reviewStatus: updated.reviewStatus,
                imageVersion: updated.imageVersion,
              },
            }
          : img
      );
      onChangeField('images', nextImages);
    } catch {
      // Fallback to basic classifier endpoint if record wasn't persisted yet
      const res = await api
        .classifyImageOrigin({
          dataUrl: activeImage.url,
          fileName: activeImage.name,
        })
        .catch(() => null);
      if (res) {
        const nextImages = listing.images.map((img) =>
          img.id === activeImage.id
            ? {
                ...img,
                originType: res.originType,
                originConfidence: res.confidence,
                originReason: res.reason,
              }
            : img
        );
        onChangeField('images', nextImages);
      }
    } finally {
      setIsClassifyingImg(false);
    }
  };

  const handleMarkAsAiAndWatermark = async () => {
    if (!activeImage) return;
    const nextUrl = activeImage.isWatermarked
      ? activeImage.url
      : await applyAiWatermarkToDataUrl(activeImage.url).catch(() => activeImage.url);
    const nextImages = listing.images.map((img) =>
      img.id === activeImage.id
        ? {
            ...img,
            url: nextUrl,
            originType: 'ai-generated' as const,
            originConfidence: 'Manual / Watermarked',
            originReason: 'Marked as AI-generated and watermarked by Admin.',
            isWatermarked: true,
          }
        : img
    );
    onChangeField('images', nextImages);
  };

  const activeImage = listing.images[activeImgIdx] || listing.images[0];
  const preset =
    MARKETPLACE_PRESETS.find((m) => m.id === listing.marketplace) ?? MARKETPLACE_PRESETS[0];
  const titleOver = listing.generatedTitle.length > preset.titleMaxLength;

  const handleCopy = (label: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedField(label);
    window.setTimeout(() => setCopiedField(null), 1500);
  };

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

  const stepUploadDone = listing.images.length > 0;
  const stepGenerateDone = Boolean(listing.generatedTitle?.trim() && listing.generatedDescription?.trim());
  const stepReviewDone = listing.authenticity.status === 'No obvious concerns' && listing.images.every((i) => i.originReason || i.disclosure);
  const stepPublishDone = Boolean(listing.isPublished);

  const referenceCandidate = listing.images.find((i) => i.originType !== 'ai-generated');
  const generatedCandidate = listing.images.find(
    (i) => i.originType === 'ai-generated' || i.isWatermarked || i.disclosure?.disclosureStatus === 'AI_GENERATED'
  );

  return (
    <div className="space-y-5">
      {/* 4-Step Listing Workflow Progress */}
      <div className="rounded-xl border border-[#E4E0D8] bg-white px-5 py-3.5 shadow-card">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          {[
            { num: '1', label: 'Upload Photos', done: stepUploadDone },
            { num: '2', label: 'Generate Copy', done: stepGenerateDone },
            { num: '3', label: 'Review Origin', done: stepReviewDone },
            { num: '4', label: 'Publish Live', done: stepPublishDone },
          ].map((s) => (
            <div key={s.num} className="flex items-center gap-2.5">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  s.done
                    ? 'bg-[#38845A] text-white'
                    : 'border border-[#E4E0D8] bg-[#F8F7F3] text-[#77736D]'
                }`}
              >
                {s.num}
              </span>
              <span className={s.done ? 'font-semibold text-[#191919]' : 'text-[#77736D]'}>
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>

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
            Regenerate
          </button>

          <button
            type="button"
            onClick={() => {
              setPreviewIdx(0);
              setIsPreviewOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
          >
            <Eye className="h-3.5 w-3.5" />
            Preview
          </button>

          <button
            type="button"
            disabled={isSaving}
            onClick={() => onSave(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
          >
            <Save className="h-3.5 w-3.5" />
            Save as Draft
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
        <div
          ref={photoRef}
          className="lg:col-span-5 rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-5"
        >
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
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files?.length) {
                  const dt = new DataTransfer();
                  Array.from(e.target.files).forEach((f) => dt.items.add(f));
                  setPendingUploadFiles(dt.files);
                  setPendingDeclaration('');
                  e.target.value = '';
                }
              }}
            />
          </div>

          {activeImage ? (
            <div className="overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#FAF9F6]">
              <div className="relative">
                <img
                  src={activeImage.url}
                  alt={activeImage.angleLabel}
                  className="h-52 w-full object-contain p-2"
                />
                <div className="absolute left-2.5 top-2.5">
                  <ImageDisclosureBadge image={activeImage} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E2DC] bg-white px-3 py-2 text-xs">
                <span className="truncate font-medium text-[#1C1917] max-w-[160px]">
                  {activeImage.name}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isClassifyingImg}
                    onClick={handleClassifyActiveImage}
                    className="inline-flex items-center gap-1 rounded border border-[#D6D3CD] px-2 py-0.5 text-[11px] font-medium hover:bg-[#F7F6F2] disabled:opacity-60"
                    title="Classify whether this photo is AI-generated or original"
                  >
                    <ScanSearch className="h-3 w-3 text-[#1B4332]" />
                    {isClassifyingImg ? 'Scanning…' : 'Check AI'}
                  </button>
                  {activeImage.originType !== 'ai-generated' && (
                    <button
                      type="button"
                      onClick={handleMarkAsAiAndWatermark}
                      className="rounded border border-[#F3D3A3] bg-[#FEF7EC] px-2 py-0.5 text-[11px] font-medium text-[#92400E] hover:bg-[#FDE6C4]"
                      title="Burn AI-generated watermark onto this photo"
                    >
                      Watermark AI
                    </button>
                  )}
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
              {activeImage.originReason && (
                <div className="border-t border-[#F0EDE8] bg-[#FAF9F6] px-3 py-1.5 text-[11px] text-[#57534E]">
                  <strong>Origin Check ({activeImage.originConfidence || 'Checked'}):</strong>{' '}
                  {activeImage.originReason}
                </div>
              )}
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

          {/* Side-by-Side Reference vs Generated Comparison */}
          {(referenceCandidate || generatedCandidate) && (
            <div className="rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] p-3 space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#77736D]">
                Reference vs Generated Comparison
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded border border-[#E4E0D8] bg-white p-2 text-center space-y-1">
                  <span className="block text-[10px] font-semibold text-[#191919]">Reference Photo</span>
                  {referenceCandidate ? (
                    <img
                      src={referenceCandidate.url}
                      alt={referenceCandidate.angleLabel}
                      className="h-20 w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-20 items-center justify-center text-[10px] text-[#77736D]">
                      No reference uploaded
                    </div>
                  )}
                </div>
                <div className="rounded border border-[#E4E0D8] bg-white p-2 text-center space-y-1">
                  <span className="block text-[10px] font-semibold text-[#A85D35]">AI Generated</span>
                  {generatedCandidate ? (
                    <img
                      src={generatedCandidate.url}
                      alt={generatedCandidate.angleLabel}
                      className="h-20 w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-20 items-center justify-center text-[10px] text-[#77736D]">
                      Generate in AI Studio
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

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
                Listing Style / Tone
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
            {isGenerating ? 'Drafting & Screening…' : 'Generate Listing & Screen Authenticity'}
          </button>
        </div>

        {/* Right: Editable Fields + Authenticity Screening */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-4">
            <div className="flex items-center justify-between border-b border-[#F0EDE8] pb-3">
              <div>
                <h2 className="text-sm font-bold text-[#1C1917]">Generated Listing Fields</h2>
                <p className="text-xs text-[#78716C]">
                  Format: {preset.name} • Suggested range: {listing.suggestedPriceRange}
                </p>
              </div>
              <span className="font-mono text-[11px] text-[#57534E]">
                {listing.generatedTitle.length}/{preset.titleMaxLength} chars
              </span>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="edit-title" className="text-xs font-semibold text-[#44403C]">
                  Title
                </label>
                <button
                  type="button"
                  onClick={() => handleCopy('title', listing.generatedTitle)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#57534E] hover:text-[#1B4332]"
                >
                  {copiedField === 'title' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedField === 'title' ? 'Copied' : 'Copy'}
                </button>
              </div>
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
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="edit-desc" className="text-xs font-semibold text-[#44403C]">
                  Description
                </label>
                <button
                  type="button"
                  onClick={() => handleCopy('desc', listing.generatedDescription)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#57534E] hover:text-[#1B4332]"
                >
                  {copiedField === 'desc' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedField === 'desc' ? 'Copied' : 'Copy'}
                </button>
              </div>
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
                <span className="text-xs font-semibold text-[#44403C]">Suggested Product Attributes</span>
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
                  <Plus className="h-3 w-3" /> Add Attribute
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
                <h2 className="text-sm font-bold text-[#1C1917]">Authenticity Assessment</h2>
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
                  {(sig.recommendation || sig.photoIndex !== undefined) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E5E2DC]">
                      <span className="text-[11px] text-[#44403C]">
                        {sig.recommendation ? `Next step: ${sig.recommendation}` : ''}
                      </span>
                      {sig.photoIndex !== undefined && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveImgIdx(sig.photoIndex!);
                            photoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B4332] hover:underline shrink-0"
                        >
                          <Eye className="h-3 w-3" /> Inspect Photo {sig.photoIndex + 1}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>

            <div className="flex items-start gap-2 rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] p-3 text-[11px] text-[#57534E]">
              <Info className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>Not a guarantee of authenticity:</strong> Automated screening highlights
                potential inconsistencies from photos and notes and does not guarantee authenticity.
              </span>
            </div>
          </section>
        </div>
      </div>

      {/* Preview Listing Modal */}
      {isPreviewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#E5E2DC] bg-white shadow-elevated">
            <div className="flex items-center justify-between border-b border-[#E5E2DC] bg-[#FAF9F6] px-5 py-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#1C1917]">Listing Preview</span>
                <span className="rounded border border-[#D6D3CD] bg-white px-2 py-0.5 text-[11px] font-medium text-[#57534E]">
                  {preset.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                aria-label="Close preview"
                className="rounded p-1 text-[#57534E] hover:bg-[#E5E2DC]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 grid grid-cols-1 gap-6 md:grid-cols-12">
              <div className="md:col-span-5 space-y-2">
                <div className="relative overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#FAF9F6]">
                  {listing.images[previewIdx] ? (
                    <>
                      <img
                        src={listing.images[previewIdx].url}
                        alt={listing.images[previewIdx].angleLabel}
                        className="h-64 w-full object-contain p-2"
                      />
                      <div className="border-t border-[#E5E2DC] bg-white px-3 py-1.5">
                        <ImageDisclosureBadge image={listing.images[previewIdx]} />
                      </div>
                    </>
                  ) : (
                    <div className="flex h-64 items-center justify-center text-xs text-[#A8A29E]">
                      No photo
                    </div>
                  )}
                  {listing.images.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewIdx(
                            (p) => (p - 1 + listing.images.length) % listing.images.length
                          )
                        }
                        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full border border-[#E5E2DC] bg-white p-1 shadow-sm"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewIdx((p) => (p + 1) % listing.images.length)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-[#E5E2DC] bg-white p-1 shadow-sm"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="md:col-span-7 space-y-3">
                <p className="text-xs text-[#78716C]">{listing.generatedCategory}</p>
                <h3 className="text-lg font-bold text-[#1C1917]">{listing.generatedTitle}</h3>
                <p className="font-mono text-xl font-bold text-[#1C1917]">
                  {listing.askingPrice || listing.suggestedPriceRange}
                </p>
                <div className="whitespace-pre-line rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] p-3 text-xs leading-relaxed text-[#44403C]">
                  {listing.generatedDescription}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {listing.attributes.map((a) => (
                    <div
                      key={a.id}
                      className="flex justify-between rounded border border-[#E5E2DC] px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-[#78716C]">{a.key}</span>
                      <span className="font-semibold text-[#1C1917]">{a.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E2DC] bg-[#FAF9F6] px-5 py-3">
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                className="rounded-lg border border-[#D6D3CD] bg-white px-4 py-1.5 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  onSave(false);
                  setIsPreviewOpen(false);
                }}
                className="rounded-lg bg-[#1B4332] px-4 py-1.5 text-xs font-semibold text-white"
              >
                Save as Draft
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Seller AI Disclosure Prompt Before Uploading New Images */}
      {pendingUploadFiles && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="seller-disclosure-prompt-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E2DC] bg-white p-5 shadow-elevated space-y-4">
            <div className="flex items-center justify-between">
              <h3
                id="seller-disclosure-prompt-title"
                className="text-sm font-bold text-[#1C1917]"
              >
                Required Seller Image Disclosure ({pendingUploadFiles.length} file
                {pendingUploadFiles.length > 1 ? 's' : ''})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setPendingUploadFiles(null);
                  setPendingDeclaration('');
                }}
                aria-label="Cancel upload"
                className="rounded p-1 text-[#78716C] hover:bg-[#F7F6F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs font-semibold text-[#1C1917]">
              Was this image created or meaningfully modified using AI?
            </p>

            <div className="space-y-2">
              {SELLER_DISCLOSURE_CHOICES.map((opt) => (
                <label
                  key={opt.value}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs transition ${
                    pendingDeclaration === opt.value
                      ? 'border-[#1B4332] bg-[#EFF6F2]'
                      : 'border-[#E5E2DC] hover:bg-[#FAF9F6]'
                  }`}
                >
                  <input
                    type="radio"
                    name="seller-ai-disclosure"
                    value={opt.value}
                    checked={pendingDeclaration === opt.value}
                    onChange={() => setPendingDeclaration(opt.value)}
                    className="mt-0.5 accent-[#1B4332]"
                  />
                  <div>
                    <p className="font-semibold text-[#1C1917]">{opt.label}</p>
                    <p className="text-[11px] text-[#78716C]">{opt.helper}</p>
                  </div>
                </label>
              ))}
            </div>

            <p className="text-[11px] text-[#78716C]">
              Seller declarations are recorded alongside provenance checks and automated detection
              and are not presented as independent verification.
            </p>

            <div className="flex justify-end gap-2 border-t border-[#F0EDE8] pt-3">
              <button
                type="button"
                onClick={() => {
                  setPendingUploadFiles(null);
                  setPendingDeclaration('');
                }}
                className="rounded-lg border border-[#D6D3CD] px-3 py-1.5 text-xs font-semibold text-[#57534E]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!pendingDeclaration}
                onClick={() => {
                  if (!pendingDeclaration || !pendingUploadFiles) return;
                  onAddImages(pendingUploadFiles, pendingDeclaration);
                  setPendingUploadFiles(null);
                  setPendingDeclaration('');
                }}
                className="rounded-lg bg-[#1B4332] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#143628] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Confirm &amp; Upload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
