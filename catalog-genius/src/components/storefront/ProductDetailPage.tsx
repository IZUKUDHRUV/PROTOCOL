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
import { EditorialProductCard } from './EditorialProductCard';
import {
  extractAttributeList,
  extractAttributeValue,
  getCompareAtCents,
  getDiscountPercent,
  getPriceCents,
  getReviewStats,
} from './storefrontHelpers';

interface ProductDetailPageProps {
  user: AuthUser;
  product: ProductListing;
  allProducts: ProductListing[];
  recentlyViewedIds: string[];
  wishlistIds: string[];
  onBack: () => void;
  onSelectProduct: (p: ProductListing) => void;
  onAddToCart: (p: ProductListing, quantity: number, variant?: string, openDrawer?: boolean) => void;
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

  const sizes = extractAttributeList(product, /size|dimension/i);
  const colors = extractAttributeList(product, /colou?r|finish|tone/i);
  const brand = extractAttributeValue(product, /brand|maker|artisan|vendor/i);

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

  const stock = product.stockQty ?? 1;
  const priceCents = getPriceCents(product);
  const compareAtCents = getCompareAtCents(product);
  const discountPct = getDiscountPercent(product);
  const isWishlisted = wishlistIds.includes(product.id);
  const displayedImages = spinMode ? orderedSpinImages : product.images;
  const activeImage = displayedImages[photoIdx] || displayedImages[0];
  const hasMultiAngle360 = orderedSpinImages.length >= 2;
  const localizedCopy =
    shopLang !== 'en' ? product.translations?.[shopLang] || null : null;
  const displayTitle = localizedCopy?.title || product.generatedTitle;
  const displayDescription = localizedCopy?.description || product.generatedDescription;
  const displayHighlights = localizedCopy?.highlights?.length
    ? localizedCopy.highlights
    : product.highlights || [];
  const reviewStats = getReviewStats(reviews);

  const variantLabel = [selectedColor, selectedSize].filter(Boolean).join(' / ') || undefined;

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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F1F1F] pb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white hover:text-[#A1A1AA] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Catalog
        </button>
        <p className="text-[11px] uppercase tracking-[0.12em] text-[#8E8E93]">
          SHOP / {product.generatedCategory.split('>').pop()?.trim() || 'COLLECTION'} /{' '}
          <span className="text-white font-semibold">{product.generatedTitle}</span>
        </p>
      </div>

      {/* Main Split Gallery + Info */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left: Studio Image Gallery + 360 / Zoom */}
        <div className="lg:col-span-6 space-y-4">
          <div className="relative overflow-hidden rounded-none border border-[#262626] bg-[#2A2A2A]">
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
                  className="h-full w-full object-contain p-5 transition-transform duration-150"
                />
                {spinMode && (
                  <span className="pointer-events-none absolute left-3 top-3 border border-[#444444] bg-[#111111]/90 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-white keep-dark-pill">
                    {hasMultiAngle360
                      ? `360° Angle ${photoIdx + 1}/${orderedSpinImages.length} (${spinDegrees}°) · Drag to step`
                      : `Single Angle Only (${orderedSpinImages.length}/2+ angles needed)`}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex h-[340px] items-center justify-center text-xs uppercase tracking-widest text-[#8E8E93]">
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
                  className={`inline-flex items-center gap-1 rounded-none border px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                    colorToneIdx > 0
                      ? 'border-white bg-white text-[#0A0A0A]'
                      : 'border-[#444444] bg-[#111111]/95 text-white hover:border-white'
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
                  className={`inline-flex items-center gap-1 rounded-none border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                    spinMode
                      ? 'border-white bg-white text-[#0A0A0A]'
                      : 'border-[#444444] bg-[#111111]/95 text-white hover:border-white'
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
                  className={`inline-flex items-center gap-1 rounded-none border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                    zoomed
                      ? 'border-white bg-white text-[#0A0A0A]'
                      : 'border-[#444444] bg-[#111111]/95 text-white hover:border-white'
                  }`}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  {zoomed ? 'ZOOMED' : 'ZOOM'}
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
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-none border border-[#444444] bg-[#111111]/90 p-2 text-white hover:border-white"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoIdx((prev) => (prev + 1) % product.images.length)}
                  aria-label="Next angle"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-none border border-[#444444] bg-[#111111]/90 p-2 text-white hover:border-white"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}

            {/* Active Image Disclosure Footer */}
            {activeImage && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#262626] bg-[#121212] px-4 py-2.5">
                <ImageDisclosureBadge
                  image={activeImage}
                  onClick={() => onOpenDisclosure(product, activeImage)}
                />
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#8E8E93]">
                  ANGLE {photoIdx + 1} / {product.images.length}
                </span>
              </div>
            )}
          </div>

          {/* 360 Multi-Angle Turntable Controls */}
          {spinMode && product.images.length > 0 && (
            <div className="rounded-none border border-[#262626] bg-[#121212] p-3.5 space-y-2">
              {!hasMultiAngle360 ? (
                <div className="flex items-start gap-2 text-xs text-[#FBBF24]">
                  <Info className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    More angle views are required for true 360° rotation ({orderedSpinImages.length}/2+ photos present). Add Front, Three-Quarter, Side, and Rear views in AI Studio instead of rotating a static image.
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-white">
                    <span className="inline-flex items-center gap-1.5">
                      <Rotate3d className="h-3.5 w-3.5" />
                      360° Multi-Angle Sequence ({photoIdx + 1}/{orderedSpinImages.length} · {spinDegrees}°)
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-[#8E8E93]">
                        {activeImage?.angleLabel || `View ${photoIdx + 1}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAutoSpin((a) => !a)}
                        className="inline-flex items-center gap-1 border border-[#333333] bg-[#0A0A0A] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white hover:border-white"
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
                    className="w-full accent-white"
                  />
                </>
              )}
            </div>
          )}

          {/* Customer Image Color / Finish Switcher Bar */}
          {activeImage && (
            <div className="rounded-none border border-[#262626] bg-[#121212] p-3 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                <Palette className="h-3.5 w-3.5 text-white" />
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
                      className={`inline-flex items-center gap-1.5 rounded-none border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.1em] transition ${
                        active
                          ? 'border-white bg-white text-[#0A0A0A]'
                          : 'border-[#333333] bg-[#0A0A0A] text-white hover:border-white'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-full border border-[#555555]"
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
                  className={`overflow-hidden rounded-none border bg-[#121212] transition ${
                    idx === photoIdx
                      ? 'border-white'
                      : 'border-[#262626] hover:border-[#555555]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPhotoIdx(idx)}
                    aria-label={`View ${img.angleLabel || `photo ${idx + 1}`}`}
                    className="block w-full bg-[#2A2A2A] p-1.5"
                  >
                    <img
                      src={img.url}
                      alt={img.angleLabel || img.name}
                      className="h-16 w-full object-contain"
                    />
                  </button>
                  <div className="border-t border-[#222222] p-1.5 bg-[#0E0E0E]">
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
          <div className="space-y-3 border-b border-[#1F1F1F] pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8E8E93]">
                — {brand || product.generatedCategory.split('>').pop()?.trim() || 'DROP'}
              </span>
              <StatusBadge status={product.authenticity.status} size="sm" />
            </div>

            <h1 className="font-display text-4xl sm:text-5xl font-bold uppercase leading-[0.95] tracking-wide text-white">
              {displayTitle}
            </h1>

            {(product.translations?.hi || product.translations?.kn) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] uppercase tracking-wider text-[#8E8E93]">Language:</span>
                {(['en', 'hi', 'kn'] as const).map((lang) => {
                  if (lang !== 'en' && !product.translations?.[lang]) return null;
                  return (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setShopLang(lang)}
                      className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        shopLang === lang
                          ? 'border-white bg-white text-[#0A0A0A]'
                          : 'border-[#333333] text-[#8E8E93]'
                      }`}
                    >
                      {lang === 'en' ? 'EN' : lang === 'hi' ? 'हिन्दी' : 'ಕನ್ನಡ'}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex items-baseline gap-3 font-mono">
                <span className="text-2xl font-semibold text-white">
                  {formatCents(priceCents)}
                </span>
                {compareAtCents && (
                  <span className="text-sm text-[#8E8E93] line-through">
                    {formatCents(compareAtCents)}
                  </span>
                )}
                {discountPct && (
                  <span className="border border-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-white">
                    -{discountPct}%
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 text-[11px] uppercase tracking-[0.12em]">
                {reviewStats.average !== null && (
                  <span className="inline-flex items-center gap-1 font-semibold text-white">
                    <Star className="h-3.5 w-3.5 fill-white text-white" />
                    {reviewStats.average} · {reviewStats.count} REVIEW
                    {reviewStats.count === 1 ? '' : 'S'}
                  </span>
                )}
                <span className={stock > 0 ? 'text-[#34D399]' : 'text-[#EF4444]'}>
                  {stock > 0 ? `${stock} IN STOCK` : 'OUT OF STOCK'}
                </span>
              </div>
            </div>
          </div>

          <p className="whitespace-pre-line text-sm leading-relaxed text-[#A1A1AA]">
            {displayDescription}
          </p>

          {displayHighlights.length > 0 && (
            <ul className="border border-[#262626] bg-[#121212] p-4 space-y-1.5 text-xs text-[#E4E4E7]">
              <li className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                Product Highlights
              </li>
              {displayHighlights.map((h, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Check className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#34D399]" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Attribute Variant Selectors */}
          {(colors.length > 0 || sizes.length > 0) && (
            <div className="space-y-4 rounded-none border border-[#262626] bg-[#121212] p-4">
              {colors.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
                    COLOR / FINISH: <span className="text-[#8E8E93]">{selectedColor}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {colors.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSelectedColor(c)}
                        className={`rounded-none border px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.1em] transition ${
                          selectedColor === c
                            ? 'border-white bg-white text-[#0A0A0A]'
                            : 'border-[#333333] bg-[#0A0A0A] text-white hover:border-white'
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
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white">
                    SIZE / DIMENSIONS: <span className="text-[#8E8E93]">{selectedSize}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {sizes.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSelectedSize(s)}
                        className={`rounded-none border px-3.5 py-1.5 text-[11px] font-medium uppercase tracking-[0.1em] transition ${
                          selectedSize === s
                            ? 'border-white bg-white text-[#0A0A0A]'
                            : 'border-[#333333] bg-[#0A0A0A] text-white hover:border-white'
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
              <div className="inline-flex items-center rounded-none border border-[#333333] bg-[#121212]">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="px-3.5 py-3 text-white hover:bg-[#1F1F1F]"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="px-4 font-mono text-sm font-semibold text-white">{quantity}</span>
                <button
                  type="button"
                  disabled={quantity >= Math.max(1, stock)}
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, stock), q + 1))}
                  aria-label="Increase quantity"
                  className="px-3.5 py-3 text-white hover:bg-[#1F1F1F] disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => onAddToCart(product, quantity, variantLabel, false)}
                className="flex-1 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-none border border-white bg-white px-6 py-3 text-xs font-semibold uppercase tracking-[0.16em] text-[#0A0A0A] hover:bg-transparent hover:text-white disabled:border-[#333333] disabled:bg-[#1A1A1A] disabled:text-[#8E8E93] transition"
              >
                <ShoppingBag className="h-4 w-4" />
                {stock > 0 ? 'Add to Bag' : 'Sold Out'}
              </button>

              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                className="inline-flex h-[46px] w-[46px] items-center justify-center rounded-none border border-[#333333] bg-[#121212] text-white hover:border-white transition"
              >
                <Heart
                  className={`h-5 w-5 ${isWishlisted ? 'fill-white text-white' : ''}`}
                />
              </button>
            </div>

            {stock > 0 && (
              <button
                type="button"
                onClick={() => onAddToCart(product, quantity, variantLabel, true)}
                className="w-full rounded-none border border-[#444444] bg-transparent py-3 text-xs font-semibold uppercase tracking-[0.16em] text-white hover:border-white hover:bg-[#1A1A1A] transition"
              >
                BUY NOW → EXPRESS DRAWER
              </button>
            )}
          </div>

          {/* Specifications & Policy Cards */}
          <div className="space-y-4 pt-2">
            {product.attributes.length > 0 && (
              <div className="rounded-none border border-[#262626] bg-[#121212] p-4 space-y-2.5">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                  Specifications
                </h2>
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                  {product.attributes.map((attr) => (
                    <div
                      key={attr.id}
                      className="flex items-center justify-between border-b border-[#1F1F1F] pb-1.5"
                    >
                      <dt className="text-[#8E8E93] uppercase text-[10px] tracking-wider">
                        {attr.key}
                      </dt>
                      <dd className="font-mono font-medium text-white">{attr.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-none border border-[#262626] bg-[#121212] p-3.5 flex items-start gap-2.5">
                <Truck className="h-4 w-4 text-white shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold uppercase tracking-wider text-[11px] text-white">
                    Shipping &amp; Delivery
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8E8E93]">
                    Complimentary courier above ₹2,999. Dispatches in 24–48h.
                  </p>
                </div>
              </div>
              <div className="rounded-none border border-[#262626] bg-[#121212] p-3.5 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-white shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold uppercase tracking-wider text-[11px] text-white">
                    Returns &amp; Origin
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#8E8E93]">
                    14-day returns. Tap any image badge for provenance details.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-none border border-[#262626] bg-[#0E0E0E] p-3 text-[11px] text-[#8E8E93] flex items-start gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#8E8E93] mt-0.5" />
              <span>
                Per-image disclosure badges indicate whether product photography is seller-declared,
                AI-modified, AI-generated, or unverified.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Real Customer Reviews Section */}
      <section className="rounded-none border border-[#262626] bg-[#121212] p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1F1F1F] pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8E8E93]">
              — VERIFIED BUYER FEEDBACK
            </p>
            <h2 className="mt-1 font-display text-3xl uppercase tracking-wide text-white">
              CUSTOMER REVIEWS ({reviews.length})
            </h2>
          </div>
          {reviewStats.average !== null && (
            <div className="inline-flex items-center gap-2 border border-[#333333] bg-[#0A0A0A] px-4 py-2 font-mono text-xs font-semibold text-white">
              <Star className="h-3.5 w-3.5 fill-white text-white" />
              {reviewStats.average} / 5 AVG
            </div>
          )}
        </div>

        {/* AI Customer Review Analysis Card (Strict real-review summary) */}
        {reviewSummary && reviewSummary.reviewsAnalyzed > 0 && (
          <div className="border border-[#262626] bg-[#0A0A0A] p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                Customer Review Summary ({reviewSummary.reviewsAnalyzed} review
                {reviewSummary.reviewsAnalyzed === 1 ? '' : 's'} analyzed)
              </span>
              <span className="border border-[#333333] bg-[#121212] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
                Sentiment: {reviewSummary.overallSentiment}
              </span>
            </div>
            <p className="leading-relaxed text-[#E4E4E7]">{reviewSummary.summary}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {reviewSummary.positiveThemes.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold uppercase text-[#34D399]">
                    Common Positive Feedback
                  </p>
                  <ul className="mt-1 list-disc list-inside text-[11px] text-[#A1A1AA]">
                    {reviewSummary.positiveThemes.map((t, i) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
              {(reviewSummary.concernThemes.length > 0 || reviewSummary.recurringIssues.length > 0) && (
                <div>
                  <p className="text-[10px] font-semibold uppercase text-[#FBBF24]">
                    Concerns &amp; Recurring Notes
                  </p>
                  <ul className="mt-1 list-disc list-inside text-[11px] text-[#A1A1AA]">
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
            className="lg:col-span-5 rounded-none border border-[#262626] bg-[#0A0A0A] p-5 space-y-4 h-fit"
          >
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white">
                Write a Review
              </p>
              <p className="text-[11px] text-[#8E8E93]">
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
                      star <= reviewRating ? 'fill-white text-white' : 'text-[#333333]'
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
              className="w-full rounded-none border border-[#333333] bg-[#121212] p-3 text-xs text-white placeholder-[#77736D] focus:border-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!reviewComment.trim() || isSubmittingReview}
              className="w-full rounded-none border border-white bg-white py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#0A0A0A] hover:bg-transparent hover:text-white disabled:opacity-45 transition"
            >
              {isSubmittingReview ? 'Publishing Review…' : 'Submit Review'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {reviewsLoading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-24 animate-pulse bg-[#1A1A1A] border border-[#262626]" />
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-none border border-dashed border-[#333333] p-8 text-center text-xs uppercase tracking-[0.1em] text-[#8E8E93]">
                No verified reviews yet. Be the first shopper to leave feedback.
              </div>
            ) : (
              reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-none border border-[#262626] bg-[#0A0A0A] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-white">
                        {rev.displayName}
                      </span>
                      {rev.verifiedPurchase && (
                        <span className="inline-flex items-center gap-1 border border-[#333333] bg-[#161616] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#34D399]">
                          <Check className="h-3 w-3" /> Verified Buyer
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-[#8E8E93]">
                      {new Date(rev.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`h-3 w-3 ${
                          s <= rev.rating ? 'fill-white text-white' : 'text-[#333333]'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-[#E4E4E7]">{rev.comment}</p>
                  {rev.adminReply && (
                    <div className="mt-2 border-l-2 border-white bg-[#121212] px-3 py-2 text-[11px] text-[#A1A1AA]">
                      <strong className="text-white uppercase tracking-wider">Merchant Reply:</strong>{' '}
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
          <h2 className="font-display text-2xl uppercase tracking-wider text-white">
            RELATED PIECES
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
          <h2 className="font-display text-2xl uppercase tracking-wider text-white">
            RECENTLY VIEWED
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
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#262626] bg-[#0A0A0A]/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-white">
              {product.generatedTitle}
            </p>
            <p className="font-mono text-sm font-bold text-[#E4E4E7]">
              {formatCents(priceCents)}
            </p>
          </div>
          <button
            type="button"
            disabled={stock <= 0}
            onClick={() => onAddToCart(product, quantity, variantLabel, true)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-none border border-white bg-white px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A0A0A] disabled:border-[#333333] disabled:bg-[#1A1A1A] disabled:text-[#8E8E93]"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {stock > 0 ? 'Add to Bag' : 'Sold Out'}
          </button>
        </div>
      </div>
    </motion.div>
  );
};
