import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Info,
  Minus,
  Palette,
  Pause,
  Play,
  Plus,
  Rotate3d,
  ShieldCheck,
  ShoppingBag,
  Star,
  Truck,
  ZoomIn,
} from 'lucide-react';
import { brandOf, variantTable, type VariantRow } from '../../../shared/productModel.mjs';
import { api, formatCents } from '../../api/client';
import {
  AuthUser,
  ProductImage,
  ProductListing,
  ProductReview,
  ReviewSentimentSummary,
} from '../../types/catalog';
import { ImageDisclosureBadge } from '../ImageDisclosureBadge';
import { StatusBadge } from '../StatusBadge';
import { imageCredits } from '../../utils/imageRights';
import { EditorialProductCard } from './EditorialProductCard';
import { ProvenanceSealCard } from './ProvenanceSealCard';
import { useStorefrontDesign } from './storefrontDesign';
import {
  CartChoice,
  extractAttributeList,
  getCompareAtCents,
  getDiscountPercent,
  getPriceCents,
  getReviewStats,
  getSellable,
} from './storefrontHelpers';

interface ProductDetailPageProps {
  user: AuthUser;
  product: ProductListing;
  allProducts: ProductListing[];
  recentlyViewedIds: string[];
  wishlistIds: string[];
  onBack: () => void;
  onSelectProduct: (p: ProductListing) => void;
  onAddToCart: (p: ProductListing, quantity: number, choice?: CartChoice, openDrawer?: boolean) => void;
  onToggleWishlist: (p: ProductListing) => void;
  onOpenDisclosure: (p: ProductListing, img: ProductImage) => void;
  onToast: (msg: string) => void;
}

const IMAGE_COLOR_PRESETS = [
  { id: 'original', label: 'Original', filter: 'none', swatch: '#D4D4D8' },
  { id: 'noir', label: 'Obsidian', filter: 'grayscale(0.65) contrast(1.18) brightness(0.92)', swatch: '#18181B' },
  { id: 'warm', label: 'Warm Copper', filter: 'sepia(0.32) saturate(1.25) contrast(1.06)', swatch: '#A85D35' },
  { id: 'cool', label: 'Cool Slate', filter: 'hue-rotate(195deg) saturate(1.15) contrast(1.04)', swatch: '#3B82F6' },
  { id: 'mono', label: 'High Mono', filter: 'grayscale(1) contrast(1.3)', swatch: '#71717A' },
];

function colorLabelToFilter(colorLabel: string): string {
  const c = colorLabel.toLowerCase();
  if (c.includes('black') || c.includes('noir') || c.includes('obsidian') || c.includes('midnight')) {
    return 'grayscale(0.55) contrast(1.16) brightness(0.9)';
  }
  if (c.includes('gold') || c.includes('brass') || c.includes('warm') || c.includes('brown') || c.includes('tan') || c.includes('cream')) {
    return 'sepia(0.28) saturate(1.2) contrast(1.05)';
  }
  if (c.includes('blue') || c.includes('navy') || c.includes('indigo') || c.includes('slate') || c.includes('stone')) {
    return 'hue-rotate(190deg) saturate(1.15)';
  }
  if (c.includes('red') || c.includes('crimson') || c.includes('burgundy')) {
    return 'hue-rotate(330deg) saturate(1.35) contrast(1.06)';
  }
  if (c.includes('green') || c.includes('olive') || c.includes('sage')) {
    return 'hue-rotate(90deg) saturate(1.15)';
  }
  return 'none';
}

export const ProductDetailPage: React.FC<ProductDetailPageProps> = ({
  user,
  product,
  allProducts,
  recentlyViewedIds,
  wishlistIds,
  onBack,
  onSelectProduct,
  onAddToCart,
  onToggleWishlist,
  onOpenDisclosure,
  onToast,
}) => {
  const [photoIdx, setPhotoIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [spinMode, setSpinMode] = useState(false);
  const [spinDegrees, setSpinDegrees] = useState(0);
  const [autoSpin, setAutoSpin] = useState(false);
  const dragStartXRef = useRef<number | null>(null);
  const dragBaseDegRef = useRef<number>(0);
  const [colorToneIdx, setColorToneIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);

  // Variants decide what can be bought. Older products only list sizes and colours as details.
  const table = React.useMemo(() => variantTable(product), [product]);
  const hasVariants = table.options.length > 0;
  const sizes = hasVariants ? [] : extractAttributeList(product, /size|dimension/i);
  const colors = hasVariants ? [] : extractAttributeList(product, /colou?r|finish|tone/i);
  const brand = brandOf(product);
  const firstInStock = (list = table.variants) =>
    list.find((v) => getSellable(product, v.id || undefined).stock > 0) || list[0];
  const [variantId, setVariantId] = useState<string | null>(() => firstInStock()?.id ?? null);
  const chosen = hasVariants ? table.variants.find((v) => v.id === variantId) || firstInStock() : null;

  const [selectedSize, setSelectedSize] = useState<string>(sizes[0] || '');
  const [selectedColor, setSelectedColor] = useState<string>(colors[0] || '');

  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewSummary, setReviewSummary] = useState<ReviewSentimentSummary | null>(null);
  const [shopLang, setShopLang] = useState<'en' | 'hi' | 'kn'>('en');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  const orderedSpinImages = React.useMemo(() => {
    const scoreAngle = (img: ProductImage) => {
      const label = `${img.angleLabel || ''} ${img.name || ''}`.toLowerCase();
      if (/front|primary|white|packshot/.test(label)) return 1;
      if (/three|3\/4|angle/.test(label)) return 2;
      if (/side/.test(label)) return 3;
      if (/rear|back/.test(label)) return 4;
      return 5;
    };
    return [...product.images].sort((a, b) => scoreAngle(a) - scoreAngle(b));
  }, [product.images]);

  useEffect(() => {
    setPhotoIdx(0);
    setQuantity(1);
    setVariantId(firstInStock()?.id ?? null);
    setZoomed(false);
    setSpinMode(false);
    setSpinDegrees(0);
    setAutoSpin(false);
    setColorToneIdx(0);
    setShopLang('en');
    const nextSizes = extractAttributeList(product, /size|dimension/i);
    const nextColors = extractAttributeList(product, /colou?r|finish|tone/i);
    setSelectedSize(nextSizes[0] || '');
    setSelectedColor(nextColors[0] || '');
    // Preload multi-angle frames so 360 scrubbing feels crisp
    for (const img of product.images) {
      const pre = new Image();
      pre.src = img.url;
    }
  }, [product]);

  useEffect(() => {
    if (!spinMode || !autoSpin || orderedSpinImages.length < 2) return;
    const timer = window.setInterval(() => {
      setPhotoIdx((prev) => {
        const nextIdx = (prev + 1) % orderedSpinImages.length;
        setSpinDegrees(Math.round((nextIdx / orderedSpinImages.length) * 360));
        return nextIdx;
      });
    }, 680);
    return () => window.clearInterval(timer);
  }, [spinMode, autoSpin, orderedSpinImages.length]);

  useEffect(() => {
    let cancelled = false;
    setReviewsLoading(true);
    Promise.all([
      api.listReviews(product.id),
      api.getReviewSummary(product.id).catch(() => ({ summary: null })),
    ])
      .then(([list, sumRes]) => {
        if (!cancelled) {
          setReviews(list);
          setReviewSummary(sumRes?.summary || null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReviews([]);
          setReviewSummary(null);
        }
      })
      .finally(() => {
        if (!cancelled) setReviewsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [product.id]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewComment.trim() || isSubmittingReview) return;
    setIsSubmittingReview(true);
    try {
      const created = await api.createReview(product.id, {
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      setReviews((prev) => [created, ...prev]);
      api
        .getReviewSummary(product.id)
        .then((res) => setReviewSummary(res.summary))
        .catch(() => {});
      setReviewComment('');
      setReviewRating(5);
      onToast('Your review has been published.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  const { stock, priceCents } = getSellable(product, chosen?.id || undefined);
  const ownPrice = !chosen || priceCents === getPriceCents(product);
  const compareAtCents = ownPrice ? getCompareAtCents(product) : null;
  const discountPct = ownPrice ? getDiscountPercent(product) : null;
  const isWishlisted = wishlistIds.includes(product.id);
  const displayedImages = spinMode ? orderedSpinImages : product.images;
  const activeImage = displayedImages[photoIdx] || displayedImages[0];
  const design = useStorefrontDesign();
  const hasMultiAngle360 = orderedSpinImages.length >= 2;
  const localizedCopy =
    shopLang !== 'en' ? product.translations?.[shopLang] || null : null;
  const displayTitle = localizedCopy?.title || product.generatedTitle;
  const displayDescription = localizedCopy?.description || product.generatedDescription;
  const displayHighlights = localizedCopy?.highlights?.length
    ? localizedCopy.highlights
    : product.highlights || [];
  const reviewStats = getReviewStats(reviews);

  const choice: CartChoice = chosen
    ? { variantId: chosen.id || undefined, option: chosen.options.map((o) => o.value).join(' / ') }
    : { option: [selectedSize, selectedColor].filter(Boolean).join(' / ') || undefined };

  const chooseOption = (name: string, value: string) => {
    const has = (v: VariantRow, n: string, x: string) => v.options.some((o) => o.name === n && o.value === x);
    const matching = table.variants.filter((v) => has(v, name, value));
    // Keeps the other options when that combination exists.
    const same = matching.filter((v) => chosen?.options.every((o) => o.name === name || has(v, o.name, o.value)));
    setVariantId(firstInStock(same.length ? same : matching)?.id ?? null);
    setQuantity(1);
  };

  const relatedProducts = allProducts
    .filter(
      (p) =>
        p.id !== product.id &&
        p.isPublished !== false &&
        p.generatedCategory.split('>')[0]?.trim() ===
          product.generatedCategory.split('>')[0]?.trim()
    )
    .slice(0, 4);

  const recentlyViewedProducts = recentlyViewedIds
    .filter((id) => id !== product.id)
    .map((id) => allProducts.find((p) => p.id === id && p.isPublished !== false))
    .filter((p): p is ProductListing => Boolean(p))
    .slice(0, 4);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-12 pb-24 sm:pb-10"
    >
      {/* Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-espresso hover:text-muted transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Catalog
        </button>
        <p className="text-[11px] uppercase tracking-widest text-muted">
          Shop / {product.generatedCategory.split('>').pop()?.trim() || 'Collection'} /{' '}
          <span className="text-espresso font-medium">{product.generatedTitle}</span>
        </p>
      </div>

      {/* Main Split Gallery + Info */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left: Studio Image Gallery + 360 / Zoom */}
        <div className="lg:col-span-6 space-y-4">
          <div className="relative overflow-hidden rounded-xl border border-line bg-sandstone">
            {activeImage ? (
              <div
                onPointerDown={(e) => {
                  if (!spinMode) return;
                  dragStartXRef.current = e.clientX;
                  dragBaseDegRef.current = spinDegrees;
                  setAutoSpin(false);
                }}
                onPointerMove={(e) => {
                  if (spinMode && dragStartXRef.current !== null && orderedSpinImages.length >= 2) {
                    const delta = e.clientX - dragStartXRef.current;
                    const normalized = ((dragBaseDegRef.current + Math.round(delta * 1.1)) % 360 + 360) % 360;
                    setSpinDegrees(normalized);
                    const nextIdx =
                      Math.floor((normalized / 360) * orderedSpinImages.length) %
                      orderedSpinImages.length;
                    setPhotoIdx(nextIdx);
                    return;
                  }
                  if (!zoomed) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                  const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                  setZoomOrigin({ x, y });
                }}
                onPointerUp={() => {
                  dragStartXRef.current = null;
                }}
                onPointerLeave={() => {
                  dragStartXRef.current = null;
                }}
                onClick={() => {
                  if (!spinMode) setZoomed((z) => !z);
                }}
                className={`relative h-[340px] sm:h-[480px] w-full overflow-hidden select-none ${
                  spinMode
                    ? 'cursor-grab active:cursor-grabbing'
                    : zoomed
                    ? 'cursor-zoom-out'
                    : 'cursor-zoom-in'
                }`}
              >
                <span
                  className="pedestal absolute inset-x-[14%] bottom-6 h-10 rounded-[50%] border border-line bg-canvas"
                  style={{ boxShadow: 'var(--pedestal-shadow)' }}
                  aria-hidden="true"
                />
                <img
                  src={activeImage.url}
                  alt={activeImage.angleLabel || product.generatedTitle}
                  draggable={false}
                  style={{
                    filter:
                      colorToneIdx > 0
                        ? IMAGE_COLOR_PRESETS[colorToneIdx]?.filter
                        : selectedColor && colors.length > 1 && selectedColor !== colors[0]
                        ? colorLabelToFilter(selectedColor)
                        : undefined,
                    ...(zoomed && !spinMode
                      ? {
                          transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                          transform: 'scale(1.85)',
                        }
                      : {}),
                  }}
                  className="relative h-full w-full object-contain px-8 pb-16 pt-16 transition-transform duration-150"
                />
                {spinMode && (
                  <span className="rounded-full pointer-events-none absolute left-3 top-3 border border-line bg-surface px-2.5 py-1 tabular-nums text-[11px] uppercase tracking-widest text-espresso">
                    {hasMultiAngle360
                      ? `360° Angle ${photoIdx + 1}/${orderedSpinImages.length} (${spinDegrees}°) · Drag to step`
                      : `Single Angle Only (${orderedSpinImages.length}/2+ angles needed)`}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex h-[340px] items-center justify-center text-xs uppercase tracking-widest text-muted">
                No product photography available
              </div>
            )}

            {/* Top Controls: Image Color Switcher, 360 Spin & Zoom */}
            <div className="absolute right-3 top-3 flex flex-wrap items-center justify-end gap-1.5 z-10">
              {activeImage && (
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = (colorToneIdx + 1) % IMAGE_COLOR_PRESETS.length;
                    setColorToneIdx(nextIdx);
                    onToast(`Image finish preview: ${IMAGE_COLOR_PRESETS[nextIdx].label}`);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-medium transition ${
                    colorToneIdx > 0
                      ? 'border-line-strong bg-sandstone text-espresso'
                      : 'border-line bg-surface text-espresso hover:border-line-strong'
                  }`}
                >
                  <Palette className="h-3.5 w-3.5" />
                  Color: {IMAGE_COLOR_PRESETS[colorToneIdx].label}
                </button>
              )}
              {product.images.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setZoomed(false);
                    setSpinMode((s) => {
                      const next = !s;
                      setAutoSpin(next);
                      return next;
                    });
                  }}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    spinMode
                      ? 'border-line-strong bg-sandstone text-espresso'
                      : 'border-line bg-surface text-espresso hover:border-line-strong'
                  }`}
                >
                  <Rotate3d className="h-3.5 w-3.5" />
                  360°
                </button>
              )}
              {activeImage && (
                <button
                  type="button"
                  onClick={() => {
                    setSpinMode(false);
                    setAutoSpin(false);
                    setZoomed((z) => !z);
                  }}
                  aria-label={zoomed ? 'Exit image zoom' : 'Zoom image'}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    zoomed
                      ? 'border-line-strong bg-sandstone text-espresso'
                      : 'border-line bg-surface text-espresso hover:border-line-strong'
                  }`}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  {zoomed ? 'Zoomed' : 'Zoom'}
                </button>
              )}
            </div>

            {product.images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setPhotoIdx((prev) => (prev - 1 + product.images.length) % product.images.length)
                  }
                  aria-label="Previous angle"
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-line bg-surface p-2 text-espresso hover:border-line-strong"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoIdx((prev) => (prev + 1) % product.images.length)}
                  aria-label="Next angle"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-line bg-surface p-2 text-espresso hover:border-line-strong"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}

            {/* Active Image Disclosure Footer */}
            {activeImage && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-4 py-2.5">
                <ImageDisclosureBadge
                  image={activeImage}
                  onClick={() => onOpenDisclosure(product, activeImage)}
                />
                <span className="text-xs tabular-nums text-muted">
                  {activeImage.angleLabel || 'Photo'} · {photoIdx + 1} / {product.images.length}
                </span>
                {imageCredits(activeImage).map((credit) => (
                  <p key={credit} className="w-full text-[11px] text-muted [overflow-wrap:anywhere]">
                    Photo credit: {credit}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* 360 Multi-Angle Turntable Controls */}
          {spinMode && product.images.length > 0 && (
            <div className="rounded-xl border border-line bg-surface p-3.5 space-y-2">
              {!hasMultiAngle360 ? (
                <div className="flex items-start gap-2 text-xs text-warning">
                  <Info className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    More angle views are required for true 360° rotation ({orderedSpinImages.length}/2+ photos present). Add Front, Three-Quarter, Side, and Rear views in AI Studio instead of rotating a static image.
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-widest text-espresso">
                    <span className="inline-flex items-center gap-1.5">
                      <Rotate3d className="h-3.5 w-3.5" />
                      360° Multi-Angle Sequence ({photoIdx + 1}/{orderedSpinImages.length} · {spinDegrees}°)
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums text-[10px] text-muted">
                        {activeImage?.angleLabel || `View ${photoIdx + 1}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAutoSpin((a) => !a)}
                        className="rounded-full inline-flex items-center gap-1 border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-espresso hover:border-line-strong"
                      >
                        {autoSpin ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        {autoSpin ? 'Pause' : 'Auto Spin'}
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    value={spinDegrees}
                    onChange={(e) => {
                      const deg = Number(e.target.value);
                      setAutoSpin(false);
                      setSpinDegrees(deg);
                      const nextIdx =
                        Math.floor((deg / 360) * orderedSpinImages.length) %
                        orderedSpinImages.length;
                      setPhotoIdx(nextIdx);
                    }}
                    aria-label="Rotate product across angle photos"
                    className="w-full accent-espresso"
                  />
                </>
              )}
            </div>
          )}

          {/* Customer Image Color / Finish Switcher Bar */}
          {activeImage && (
            <div className="rounded-xl border border-line bg-surface p-3 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-muted">
                <Palette className="h-3.5 w-3.5 text-espresso" />
                Image Color Tone
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {IMAGE_COLOR_PRESETS.map((preset, idx) => {
                  const active = colorToneIdx === idx;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setColorToneIdx(idx)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'border-line-strong bg-sandstone text-espresso'
                          : 'border-line bg-canvas text-espresso hover:border-line-strong'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-line-strong"
                        style={{ backgroundColor: preset.swatch }}
                        aria-hidden="true"
                      />
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Individual Image Thumbnails with own Disclosure Tags */}
          {product.images.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {product.images.map((img, idx) => (
                <div
                  key={img.id}
                  className={`overflow-hidden rounded-xl border bg-surface transition ${
                    idx === photoIdx
                      ? 'border-espresso'
                      : 'border-line hover:border-line-strong'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPhotoIdx(idx)}
                    aria-label={`View ${img.angleLabel || `photo ${idx + 1}`}`}
                    className="block w-full bg-sandstone p-1.5"
                  >
                    <img
                      src={img.url}
                      alt={img.angleLabel || img.name}
                      className="h-16 w-full object-contain"
                    />
                  </button>
                  <div className="border-t border-line p-1.5 bg-surface">
                    <ImageDisclosureBadge
                      image={img}
                      compact
                      onClick={() => onOpenDisclosure(product, img)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Minimalist Brutalist Details & Purchase Controls */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-3 border-b border-line pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                {brand || product.generatedCategory.split('>').pop()?.trim() || 'Collection'}
              </span>
              {(design.badges.aiVerification ||
                product.authenticity.status !== 'No obvious concerns') && (
                <StatusBadge status={product.authenticity.status} size="sm" />
              )}
            </div>

            <h1 className="font-serif text-4xl sm:text-5xl leading-[0.95] text-espresso font-medium tracking-tight">
              {displayTitle}
            </h1>

            {(product.translations?.hi || product.translations?.kn) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] uppercase tracking-widest text-muted">Language:</span>
                {(['en', 'hi', 'kn'] as const).map((lang) => {
                  if (lang !== 'en' && !product.translations?.[lang]) return null;
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setShopLang(lang)}
                      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                        shopLang === lang
                          ? 'border-line-strong bg-sandstone text-espresso'
                          : 'border-line text-muted'
                      }`}
                    >
                      {lang === 'en' ? 'EN' : lang === 'hi' ? 'हिन्दी' : 'ಕನ್ನಡ'}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-baseline gap-3">
                <span className="font-serif text-3xl font-medium tracking-tight text-espresso">
                  {formatCents(priceCents)}
                </span>
                {compareAtCents && (
                  <span className="text-sm text-muted line-through">
                    {formatCents(compareAtCents)}
                  </span>
                )}
                {discountPct && (
                  <span className="rounded-full border border-espresso px-2 py-0.5 text-[11px] font-medium uppercase tracking-widest text-espresso">
                    -{discountPct}%
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 text-[11px] uppercase tracking-widest">
                {reviewStats.average !== null && (
                  <span className="inline-flex items-center gap-1 font-medium text-espresso">
                    <Star className="h-3.5 w-3.5 fill-gold text-gold" />
                    {reviewStats.average} · {reviewStats.count} review
                    {reviewStats.count === 1 ? '' : 's'}
                  </span>
                )}
                <span className={stock > 0 ? 'text-success' : 'text-danger'}>
                  {stock > 0 ? `${stock} in stock` : 'Out of stock'}
                </span>
              </div>
            </div>
          </div>

          <p className="whitespace-pre-line text-sm leading-relaxed text-muted">
            {displayDescription}
          </p>

          {displayHighlights.length > 0 && (
            <ul className="rounded-xl border border-line bg-surface p-4 space-y-1.5 text-xs text-espresso">
              <li className="text-[11px] font-medium uppercase tracking-widest text-muted">
                Product Highlights
              </li>
              {displayHighlights.map((h, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 mt-0.5 text-success" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}

          {chosen && (
            <div className="space-y-4 rounded-xl border border-line bg-surface p-4">
              {table.options.map((option) => {
                const current = chosen.options.find((o) => o.name === option.name)?.value;
                return (
                  <div key={option.name} className="space-y-2" role="group" aria-label={option.name}>
                    <p className="text-[11px] font-medium uppercase tracking-widest text-espresso">
                      {option.name}: <span className="text-muted">{current}</span>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {option.values.map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={current === value}
                          onClick={() => chooseOption(option.name, value)}
                          className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                            current === value
                              ? 'border-line-strong bg-sandstone text-espresso'
                              : 'border-line bg-canvas text-espresso hover:border-line-strong'
                          }`}
                        >
                          {value}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Attribute Variant Selectors */}
          {(colors.length > 0 || sizes.length > 0) && (
            <div className="space-y-4 rounded-xl border border-line bg-surface p-4">
              {colors.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-medium uppercase tracking-widest text-espresso">
                    Color / finish: <span className="text-muted">{selectedColor}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {colors.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSelectedColor(c)}
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                          selectedColor === c
                            ? 'border-line-strong bg-sandstone text-espresso'
                            : 'border-line bg-canvas text-espresso hover:border-line-strong'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {sizes.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-medium uppercase tracking-widest text-espresso">
                    Size / dimensions: <span className="text-muted">{selectedSize}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {sizes.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSelectedSize(s)}
                        className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                          selectedSize === s
                            ? 'border-line-strong bg-sandstone text-espresso'
                            : 'border-line bg-canvas text-espresso hover:border-line-strong'
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Quantity + Action Buttons */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center overflow-hidden rounded-full border border-line bg-surface">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="px-3.5 py-3 text-espresso hover:bg-sandstone"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="px-4 tabular-nums text-sm font-medium text-espresso">{quantity}</span>
                <button
                  type="button"
                  disabled={quantity >= Math.max(1, stock)}
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, stock), q + 1))}
                  aria-label="Increase quantity"
                  className="px-3.5 py-3 text-espresso hover:bg-sandstone disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => onAddToCart(product, quantity, choice, false)}
                className="flex-1 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-terracotta bg-terracotta px-6 py-3 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover disabled:border-line disabled:bg-sandstone disabled:text-muted transition"
              >
                <ShoppingBag className="h-4 w-4" />
                {stock > 0 ? 'Add to Bag' : 'Sold Out'}
              </button>

              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                className="inline-flex h-[46px] w-[46px] items-center justify-center rounded-full border border-line bg-surface text-espresso hover:border-line-strong transition"
              >
                <Heart
                  className={`h-5 w-5 ${isWishlisted ? 'fill-gold text-gold' : ''}`}
                />
              </button>
            </div>

            {stock > 0 && (
              <button
                type="button"
                onClick={() => onAddToCart(product, quantity, choice, true)}
                className="w-full rounded-full border border-line-strong bg-transparent py-3 text-xs font-medium text-espresso hover:border-line-strong hover:bg-sandstone transition"
              >
                Buy now with express checkout
              </button>
            )}
          </div>

          {/* Specifications & Policy Cards */}
          <div className="space-y-4 pt-2">
            {design.badges.ledgerSeal && activeImage && (
              <ProvenanceSealCard
                image={activeImage}
                onOpenRecord={() => onOpenDisclosure(product, activeImage)}
              />
            )}
            {product.attributes.length > 0 && (
              <div className="rounded-xl border border-line bg-surface p-4 space-y-2.5">
                <h2 className="font-sans text-[11px] font-medium uppercase tracking-widest text-muted">
                  Specifications
                </h2>
                <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-line bg-line text-xs sm:grid-cols-2">
                  {product.attributes.map((attr) => (
                    <div
                      key={attr.id}
                      className="flex items-center justify-between gap-3 bg-surface px-3 py-2.5 sm:last:odd:col-span-2"
                    >
                      <dt className="text-muted">
                        {attr.key}
                      </dt>
                      <dd className="text-right font-medium text-espresso">{attr.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-line bg-surface p-3.5 flex items-start gap-2.5">
                <Truck className="h-4 w-4 text-espresso shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium uppercase tracking-widest text-[11px] text-espresso">
                    Shipping &amp; Delivery
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Complimentary courier above ₹2,999. Dispatches in 24–48h.
                  </p>
                </div>
              </div>
              <div className="rounded-xl border border-line bg-surface p-3.5 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-espresso shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium uppercase tracking-widest text-[11px] text-espresso">
                    Returns &amp; Origin
                  </p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    14-day returns. Tap any image badge for provenance details.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-3 text-[11px] text-muted flex items-start gap-2">
              <Info className="h-4 w-4 shrink-0 text-muted mt-0.5" />
              <span>
                Per-image disclosure badges indicate whether product photography is seller-declared,
                AI-modified, AI-generated, or unverified.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Real Customer Reviews Section */}
      <section className="rounded-xl border border-line bg-surface p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
              Shopper feedback
            </p>
            <h2 className="mt-1 font-serif text-3xl text-espresso font-medium tracking-tight">
              Customer reviews ({reviews.length})
            </h2>
          </div>
          {reviewStats.average !== null && (
            <div className="rounded-xl inline-flex items-center gap-2 border border-line bg-canvas px-4 py-2 tabular-nums text-xs font-medium text-espresso">
              <Star className="h-3.5 w-3.5 fill-gold text-gold" />
              {reviewStats.average} / 5 average
            </div>
          )}
        </div>

        {/* AI Customer Review Analysis Card (Strict real-review summary) */}
        {reviewSummary && reviewSummary.reviewsAnalyzed > 0 && (
          <div className="rounded-xl border border-line bg-canvas p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                Customer Review Summary ({reviewSummary.reviewsAnalyzed} review
                {reviewSummary.reviewsAnalyzed === 1 ? '' : 's'} analyzed)
              </span>
              <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-widest text-espresso">
                Sentiment: {reviewSummary.overallSentiment}
              </span>
            </div>
            <p className="leading-relaxed text-espresso">{reviewSummary.summary}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {reviewSummary.positiveThemes.length > 0 && (
                <div>
                  <p className="text-[11px] font-medium uppercase text-success">
                    Common Positive Feedback
                  </p>
                  <ul className="mt-1 list-disc list-inside text-[11px] text-muted">
                    {reviewSummary.positiveThemes.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
              {(reviewSummary.concernThemes.length > 0 || reviewSummary.recurringIssues.length > 0) && (
                <div>
                  <p className="text-[11px] font-medium uppercase text-warning">
                    Concerns &amp; Recurring Notes
                  </p>
                  <ul className="mt-1 list-disc list-inside text-[11px] text-muted">
                    {(reviewSummary.recurringIssues.length > 0
                      ? reviewSummary.recurringIssues
                      : reviewSummary.concernThemes
                    ).map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <form
            onSubmit={handleSubmitReview}
            className="lg:col-span-5 rounded-xl border border-line bg-canvas p-5 space-y-4 h-fit"
          >
            <div>
              <p className="text-xs font-medium uppercase tracking-widest text-espresso">
                Write a Review
              </p>
              <p className="text-[11px] text-muted">
                Posting as {user.displayName} (@{user.username})
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setReviewRating(star)}
                  aria-label={`Rate ${star} stars`}
                  className="p-0.5"
                >
                  <Star
                    className={`h-4 w-4 ${
                      star <= reviewRating ? 'fill-gold text-gold' : 'text-line-strong'
                    }`}
                  />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share honest feedback about finish, materials, or photo accuracy…"
              className="w-full rounded-lg border border-line bg-paper p-3 text-xs text-espresso placeholder:text-muted focus:border-espresso focus:outline-none"
            />
            <button
              type="submit"
              disabled={!reviewComment.trim() || isSubmittingReview}
              className="w-full rounded-full border border-terracotta bg-terracotta py-2.5 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover disabled:opacity-45 transition"
            >
              {isSubmittingReview ? 'Publishing Review…' : 'Submit Review'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {reviewsLoading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="rounded-xl h-24 animate-pulse bg-sandstone border border-line" />
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs uppercase tracking-widest text-muted">
                No verified reviews yet. Be the first shopper to leave feedback.
              </div>
            ) : (
              reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl border border-line bg-canvas p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium uppercase tracking-widest text-espresso">
                        {rev.displayName}
                      </span>
                      {rev.verifiedPurchase && (
                        <span className="rounded-full inline-flex items-center gap-1 border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium uppercase text-success">
                          <Check className="h-3 w-3" /> Verified Buyer
                        </span>
                      )}
                    </div>
                    <span className="tabular-nums text-[10px] text-muted">
                      {new Date(rev.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`h-3 w-3 ${
                          s <= rev.rating ? 'fill-gold text-gold' : 'text-line-strong'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-espresso">{rev.comment}</p>
                  {rev.adminReply && (
                    <div className="mt-2 border-l-2 border-espresso bg-surface px-3 py-2 text-[11px] text-muted">
                      <strong className="text-espresso uppercase tracking-widest">Merchant Reply:</strong>{' '}
                      {rev.adminReply}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section className="space-y-5">
          <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
            Related pieces
          </h2>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {relatedProducts.map((rel) => (
              <EditorialProductCard
                key={rel.id}
                product={rel}
                isWishlisted={wishlistIds.includes(rel.id)}
                onToggleWishlist={onToggleWishlist}
                onQuickView={onSelectProduct}
                onOpenDetail={onSelectProduct}
                onAddToBag={(item) => onAddToCart(item, 1, undefined, false)}
                onOpenDisclosure={onOpenDisclosure}
              />
            ))}
          </div>
        </section>
      )}

      {/* Recently Viewed */}
      {recentlyViewedProducts.length > 0 && (
        <section className="space-y-5">
          <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
            Recently viewed
          </h2>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {recentlyViewedProducts.map((rv) => (
              <EditorialProductCard
                key={rv.id}
                product={rv}
                isWishlisted={wishlistIds.includes(rv.id)}
                onToggleWishlist={onToggleWishlist}
                onQuickView={onSelectProduct}
                onOpenDetail={onSelectProduct}
                onAddToBag={(item) => onAddToCart(item, 1, undefined, false)}
                onOpenDisclosure={onOpenDisclosure}
              />
            ))}
          </div>
        </section>
      )}

      {/* Mobile Sticky Bottom Add to Bag Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-canvas px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium uppercase tracking-widest text-espresso">
              {product.generatedTitle}
            </p>
            <p className="tabular-nums text-sm font-medium text-espresso">
              {formatCents(priceCents)}
            </p>
          </div>
          <button
            type="button"
            disabled={stock <= 0}
            onClick={() => onAddToCart(product, quantity, choice, true)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-terracotta bg-terracotta px-5 py-2.5 text-xs font-medium text-white disabled:border-line disabled:bg-sandstone disabled:text-muted"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {stock > 0 ? 'Add to Bag' : 'Sold Out'}
          </button>
        </div>
      </div>
    </motion.div>
  );
};
