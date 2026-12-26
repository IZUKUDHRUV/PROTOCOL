import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Heart,
  Info,
  Leaf,
  Minus,
  Palette,
  Pause,
  Play,
  Plus,
  Rotate3d,
  RotateCcw,
  Ruler,
  Scan,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
  X,
} from 'lucide-react';
import { api, formatCents } from '../../api/client';
import { AuthUser, ProductImage, ProductListing, ProductReview } from '../../types/catalog';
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
  { id: 'original', label: 'Original', filter: 'none', swatch: '#E2E8F0' },
  { id: 'obsidian', label: 'Obsidian', filter: 'grayscale(0.65) contrast(1.18) brightness(0.9)', swatch: '#141920' },
  { id: 'cyan-tint', label: 'Arctic Blue', filter: 'hue-rotate(185deg) saturate(1.22) contrast(1.06)', swatch: '#00D4FF' },
  { id: 'warm-copper', label: 'Bronze', filter: 'sepia(0.32) saturate(1.25) contrast(1.06)', swatch: '#B45309' },
  { id: 'stealth-mono', label: 'Stealth Mono', filter: 'grayscale(1) contrast(1.3)', swatch: '#64748B' },
];

function colorLabelToFilter(colorLabel: string): string {
  const c = colorLabel.toLowerCase();
  if (c.includes('black') || c.includes('noir') || c.includes('obsidian') || c.includes('midnight')) {
    return 'grayscale(0.55) contrast(1.16) brightness(0.9)';
  }
  if (c.includes('gold') || c.includes('brass') || c.includes('warm') || c.includes('brown') || c.includes('tan') || c.includes('cream')) {
    return 'sepia(0.28) saturate(1.2) contrast(1.05)';
  }
  if (c.includes('blue') || c.includes('navy') || c.includes('indigo') || c.includes('cyan') || c.includes('slate') || c.includes('stone')) {
    return 'hue-rotate(185deg) saturate(1.18)';
  }
  if (c.includes('red') || c.includes('crimson') || c.includes('burgundy')) {
    return 'hue-rotate(330deg) saturate(1.35) contrast(1.06)';
  }
  if (c.includes('green') || c.includes('olive') || c.includes('sage')) {
    return 'hue-rotate(90deg) saturate(1.15)';
  }
  return 'none';
}

function colorNameToSwatchHex(label: string, idx: number): string {
  const n = label.toLowerCase();
  if (n.includes('black') || n.includes('obsidian') || n.includes('noir')) return '#11161C';
  if (n.includes('white') || n.includes('ivory') || n.includes('chalk')) return '#F1F5F9';
  if (n.includes('blue') || n.includes('cyan') || n.includes('navy') || n.includes('indigo')) return '#00D4FF';
  if (n.includes('gold') || n.includes('copper') || n.includes('brown') || n.includes('tan')) return '#B45309';
  if (n.includes('red') || n.includes('crimson')) return '#DC2626';
  if (n.includes('green') || n.includes('olive')) return '#10B981';
  return IMAGE_COLOR_PRESETS[idx % IMAGE_COLOR_PRESETS.length].swatch;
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
  const [spinMode, setSpinMode] = useState(true);
  const [spinDegrees, setSpinDegrees] = useState(0);
  const [autoSpin, setAutoSpin] = useState(false);
  const dragStartXRef = useRef<number | null>(null);
  const dragBaseDegRef = useRef<number>(0);
  const [colorToneIdx, setColorToneIdx] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);

  const extractedSizes = extractAttributeList(product, /size|dimension/i);
  const isFootwearOrWearable = /shoe|sneaker|boot|fleece|apparel|jacket|scarf|bag/i.test(
    `${product.generatedCategory} ${product.generatedTitle}`
  );
  const sizes =
    extractedSizes.length > 0
      ? extractedSizes
      : isFootwearOrWearable
      ? ['7', '8', '9', '10', '11', '12']
      : [];
  const colors = extractAttributeList(product, /colou?r|finish|tone/i);
  const brand = extractAttributeValue(product, /brand|maker|artisan|vendor/i);

  const [selectedSize, setSelectedSize] = useState<string>(sizes[0] || '');
  const [selectedColor, setSelectedColor] = useState<string>(colors[0] || '');

  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  useEffect(() => {
    setPhotoIdx(0);
    setQuantity(1);
    setZoomed(false);
    setSpinMode(true);
    setSpinDegrees(0);
    setAutoSpin(false);
    setColorToneIdx(0);
    const nextExtracted = extractAttributeList(product, /size|dimension/i);
    const nextWearable = /shoe|sneaker|boot|fleece|apparel|jacket|scarf|bag/i.test(
      `${product.generatedCategory} ${product.generatedTitle}`
    );
    const nextSizes =
      nextExtracted.length > 0
        ? nextExtracted
        : nextWearable
        ? ['7', '8', '9', '10', '11', '12']
        : [];
    const nextColors = extractAttributeList(product, /colou?r|finish|tone/i);
    setSelectedSize(nextSizes[0] || '');
    setSelectedColor(nextColors[0] || '');
  }, [product]);

  useEffect(() => {
    if (!spinMode || !autoSpin) return;
    const timer = window.setInterval(() => {
      setSpinDegrees((prev) => {
        const next = (prev + 4) % 360;
        if (product.images.length > 1) {
          const nextIdx = Math.floor((next / 360) * product.images.length) % product.images.length;
          setPhotoIdx(nextIdx);
        }
        return next;
      });
    }, 55);
    return () => window.clearInterval(timer);
  }, [spinMode, autoSpin, product.images.length]);

  useEffect(() => {
    let cancelled = false;
    setReviewsLoading(true);
    api
      .listReviews(product.id)
      .then((list) => {
        if (!cancelled) setReviews(list);
      })
      .catch(() => {
        if (!cancelled) setReviews([]);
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
  const activeImage = product.images[photoIdx] || product.images[0];
  const reviewStats = getReviewStats(reviews);

  const variantLabel =
    [selectedColor || (colorToneIdx > 0 ? IMAGE_COLOR_PRESETS[colorToneIdx].label : ''), selectedSize]
      .filter(Boolean)
      .join(' / ') || undefined;

  const shortCategory = product.generatedCategory.split('>').pop()?.trim() || 'CATALOG';
  const tagline =
    product.generatedDescription.split(/[.!\n]/).find((s) => s.trim().length > 8)?.trim() ||
    'Engineered for motion. Verified by AI transparency.';

  const embedCode = `<iframe\n  src="${
    typeof window !== 'undefined' ? window.location.origin : 'https://catalog-genius.vercel.app'
  }/?product=${product.id}&view=3d"\n  width="100%" height="540"\n  frameborder="0" allowfullscreen>\n</iframe>`;

  const handleCopyEmbed = async () => {
    try {
      await navigator.clipboard.writeText(embedCode);
      setCopiedEmbed(true);
      onToast('Copied 3D viewer <iframe> embed code.');
      window.setTimeout(() => setCopiedEmbed(false), 2000);
    } catch {
      onToast('Clipboard unavailable.');
    }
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
      className="space-y-12 pb-24 sm:pb-12"
    >
      {/* Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#00D4FF]/15 pb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white hover:text-[#00D4FF] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Shop
        </button>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#8E8E93]">
          {shortCategory} / <span className="text-[#00D4FF]">{product.generatedTitle}</span>
        </p>
      </div>

      {/* FORMA APEX-01 Split-Screen Hero */}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
        {/* LEFT COLUMN: Product Info, Size Grid, Color Swatches, Dual CTAs & Trust List */}
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-3 border-b border-[#1E293B] pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-[#00D4FF]">
                {brand || shortCategory} · IN STOCK ({stock})
              </span>
              <StatusBadge status={product.authenticity.status} size="sm" />
            </div>

            <h1 className="font-sans text-3xl sm:text-4xl font-bold uppercase tracking-tight text-white leading-[1.04]">
              {product.generatedTitle}
            </h1>

            <p className="text-xs sm:text-sm text-[#8E8E93] leading-relaxed">{tagline}.</p>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-baseline gap-3 font-mono">
                <span className="text-2xl sm:text-3xl font-bold text-[#00D4FF]">
                  {formatCents(priceCents)}
                </span>
                {compareAtCents && (
                  <span className="text-sm text-[#8E8E93] line-through">
                    {formatCents(compareAtCents)}
                  </span>
                )}
                {discountPct && (
                  <span className="border border-[#00D4FF] px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-[#00D4FF]">
                    -{discountPct}%
                  </span>
                )}
              </div>

              {reviewStats.average !== null && (
                <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-white">
                  <Star className="h-3.5 w-3.5 fill-[#00D4FF] text-[#00D4FF]" />
                  {reviewStats.average} ({reviewStats.count})
                </span>
              )}
            </div>
          </div>

          {/* SELECT SIZE Grid + Size Guide */}
          {sizes.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em]">
                <span className="text-[#8E8E93]">
                  SELECT SIZE: <span className="text-white">{selectedSize}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setSizeGuideOpen(true)}
                  className="inline-flex items-center gap-1 text-[#00D4FF] hover:underline"
                >
                  <Ruler className="h-3 w-3" />
                  SIZE GUIDE
                </button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {sizes.map((s) => {
                  const active = selectedSize === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSelectedSize(s)}
                      className={`py-2.5 border font-mono text-xs font-semibold uppercase transition ${
                        active
                          ? 'border-[#00D4FF] bg-[#00D4FF]/15 text-[#00D4FF] shadow-cyanGlow'
                          : 'border-[#1E293B] bg-[#0B1117] text-[#A1A1AA] hover:border-[#00D4FF]/60 hover:text-white'
                      }`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* SELECT COLOR + Customer Panel Image Color Switcher */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.16em]">
              <span className="inline-flex items-center gap-1.5 text-[#8E8E93]">
                <Palette className="h-3.5 w-3.5 text-[#00D4FF]" />
                SELECT COLOR / IMAGE TONE:{' '}
                <span className="text-white">
                  {colors.length > 0 && selectedColor
                    ? selectedColor
                    : IMAGE_COLOR_PRESETS[colorToneIdx].label}
                </span>
              </span>
            </div>

            {colors.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 pb-1">
                {colors.map((c, idx) => {
                  const active = selectedColor === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setSelectedColor(c);
                        setColorToneIdx(0);
                      }}
                      title={c}
                      aria-label={`Select product color ${c}`}
                      className={`flex items-center gap-2 border px-2.5 py-1.5 text-[11px] font-medium uppercase tracking-wider transition ${
                        active
                          ? 'border-[#00D4FF] bg-[#00D4FF]/10 text-white'
                          : 'border-[#1E293B] bg-[#0B1117] text-[#8E8E93] hover:text-white'
                      }`}
                    >
                      <span
                        className={`h-3.5 w-3.5 rounded-full border border-white/30 ${
                          active ? 'ring-2 ring-[#00D4FF] ring-offset-2 ring-offset-[#05080B]' : ''
                        }`}
                        style={{ backgroundColor: colorNameToSwatchHex(c, idx) }}
                      />
                      {c}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              {IMAGE_COLOR_PRESETS.map((preset, idx) => {
                const active = colorToneIdx === idx;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setColorToneIdx(idx)}
                    aria-label={`Preview ${preset.label} color finish`}
                    className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition ${
                      active
                        ? 'border-[#00D4FF] bg-[#00D4FF]/15 text-[#00D4FF]'
                        : 'border-[#1E293B] bg-[#0B1117] text-[#A1A1AA] hover:border-[#00D4FF]/50 hover:text-white'
                    }`}
                  >
                    <span
                      className={`h-3 w-3 rounded-full border border-white/30 ${
                        active ? 'ring-2 ring-[#00D4FF] ring-offset-1 ring-offset-[#05080B]' : ''
                      }`}
                      style={{ backgroundColor: preset.swatch }}
                    />
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quantity & Dual Action Buttons */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center border border-[#1E293B] bg-[#0B1117]">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="px-3 py-3 text-white hover:text-[#00D4FF]"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="px-4 font-mono text-sm font-semibold text-white">{quantity}</span>
                <button
                  type="button"
                  disabled={quantity >= Math.max(1, stock)}
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, stock), q + 1))}
                  aria-label="Increase quantity"
                  className="px-3 py-3 text-white hover:text-[#00D4FF] disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => onAddToCart(product, quantity, variantLabel, true)}
                className="flex-1 inline-flex min-h-[46px] items-center justify-center gap-2 bg-[#00D4FF] px-6 py-3 text-xs font-bold uppercase tracking-[0.16em] text-[#05080B] shadow-cyanGlow hover:bg-[#00E5FF] disabled:bg-[#1E293B] disabled:text-[#8E8E93] transition"
              >
                <ShoppingBag className="h-4 w-4" />
                {stock > 0 ? 'ADD TO CART →' : 'SOLD OUT'}
              </button>
            </div>

            <button
              type="button"
              onClick={() => onToggleWishlist(product)}
              className="w-full inline-flex items-center justify-center gap-2 border border-[#1E293B] bg-[#0B1117] py-3 text-xs font-semibold uppercase tracking-[0.16em] text-white hover:border-[#00D4FF] hover:text-[#00D4FF] transition"
            >
              <Heart
                className={`h-4 w-4 ${isWishlisted ? 'fill-[#00D4FF] text-[#00D4FF]' : ''}`}
              />
              {isWishlisted ? 'SAVED IN WISHLIST' : 'ADD TO WISHLIST'}
            </button>
          </div>

          {/* 3 Vertical Trust Items */}
          <ul className="space-y-2.5 border-t border-[#1E293B] pt-4 text-xs text-[#A1A1AA]">
            <li className="flex items-center gap-2.5">
              <Truck className="h-4 w-4 text-[#00D4FF] shrink-0" />
              <span>Free courier shipping on orders over ₹2,999</span>
            </li>
            <li className="flex items-center gap-2.5">
              <RotateCcw className="h-4 w-4 text-[#00D4FF] shrink-0" />
              <span>Free 30 day hassle-free returns</span>
            </li>
            <li className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#00D4FF] shrink-0" />
              <span>2 year quality &amp; verified provenance guarantee</span>
            </li>
          </ul>
        </div>

        {/* RIGHT COLUMN: Interactive 3D Viewer Container + Left Toolbar + Bottom 360° + Floating HTML Embed Snippet */}
        <div className="lg:col-span-7 space-y-5">
          <div className="relative pb-6 sm:pb-8">
            <div className="relative overflow-hidden border border-[#00D4FF]/65 bg-[#05080B] shadow-cyanGlow">
              {/* Left-Edge Floating Vertical 3-Icon Toolbar */}
              <div className="absolute left-3 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1.5 border border-[#00D4FF]/35 bg-[#0B1117]/95 p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setZoomed(false);
                    setSpinMode((s) => !s);
                  }}
                  title="3D Turntable Mode"
                  aria-label="Toggle 3D rotation mode"
                  className={`flex h-9 w-9 items-center justify-center transition ${
                    spinMode
                      ? 'bg-[#00D4FF] text-[#05080B]'
                      : 'text-[#8E8E93] hover:text-[#00D4FF]'
                  }`}
                >
                  <Box className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSpinMode(false);
                    setAutoSpin(false);
                    setZoomed((z) => !z);
                  }}
                  title="Focus & Lens Zoom"
                  aria-label="Toggle focus zoom"
                  className={`flex h-9 w-9 items-center justify-center transition ${
                    zoomed
                      ? 'bg-[#00D4FF] text-[#05080B]'
                      : 'text-[#8E8E93] hover:text-[#00D4FF]'
                  }`}
                >
                  <Scan className="h-4 w-4" />
                </button>
                {activeImage && (
                  <a
                    href={activeImage.url}
                    download={`${product.id}-view.png`}
                    title="Export High-Res View"
                    aria-label="Download active product view"
                    className="flex h-9 w-9 items-center justify-center text-[#8E8E93] hover:text-[#00D4FF] transition"
                  >
                    <Download className="h-4 w-4" />
                  </a>
                )}
              </div>

              {/* Active Image Badge Top-Right */}
              {activeImage && (
                <div className="absolute right-3 top-3 z-20">
                  <ImageDisclosureBadge
                    image={activeImage}
                    onClick={() => onOpenDisclosure(product, activeImage)}
                  />
                </div>
              )}

              {/* Interactive Viewer Canvas */}
              {activeImage ? (
                <div
                  onPointerDown={(e) => {
                    if (!spinMode) return;
                    dragStartXRef.current = e.clientX;
                    dragBaseDegRef.current = spinDegrees;
                    setAutoSpin(false);
                  }}
                  onPointerMove={(e) => {
                    if (spinMode && dragStartXRef.current !== null) {
                      const delta = e.clientX - dragStartXRef.current;
                      const normalized =
                        (((dragBaseDegRef.current + Math.round(delta * 1.1)) % 360) + 360) % 360;
                      setSpinDegrees(normalized);
                      if (product.images.length > 1) {
                        const nextIdx =
                          Math.floor((normalized / 360) * product.images.length) %
                          product.images.length;
                        setPhotoIdx(nextIdx);
                      }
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
                  className={`relative h-[360px] sm:h-[480px] w-full overflow-hidden select-none ${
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
                        : spinMode
                        ? {
                            transform:
                              product.images.length > 1
                                ? `perspective(1100px) rotateY(${((spinDegrees % 90) - 45) * 0.45}deg)`
                                : `perspective(1100px) rotateY(${spinDegrees}deg)`,
                          }
                        : {}),
                    }}
                    className="h-full w-full object-contain p-8 transition-transform duration-150"
                  />
                </div>
              ) : (
                <div className="flex h-[380px] items-center justify-center text-xs uppercase tracking-widest text-[#8E8E93]">
                  No product photography available
                </div>
              )}

              {product.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoIdx((prev) => (prev - 1 + product.images.length) % product.images.length)
                    }
                    aria-label="Previous angle"
                    className="absolute right-14 bottom-14 z-20 border border-[#00D4FF]/40 bg-[#0B1117]/90 p-2 text-white hover:border-[#00D4FF]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPhotoIdx((prev) => (prev + 1) % product.images.length)}
                    aria-label="Next angle"
                    className="absolute right-3 bottom-14 z-20 border border-[#00D4FF]/40 bg-[#0B1117]/90 p-2 text-white hover:border-[#00D4FF]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}

              {/* Bottom Center Interactive 360° Curved Indicator + Drag Control */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-[#00D4FF]/25 bg-[#0B1117] px-5 py-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[#00D4FF]">
                    <Rotate3d className="h-4 w-4" />
                    360° ({spinDegrees}°)
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8E8E93]">
                    DRAG TO ROTATE
                  </span>
                </div>
                <div className="flex items-center gap-2.5 w-full sm:w-56">
                  <input
                    type="range"
                    min={0}
                    max={359}
                    value={spinDegrees}
                    onChange={(e) => {
                      const deg = Number(e.target.value);
                      setAutoSpin(false);
                      setSpinMode(true);
                      setSpinDegrees(deg);
                      if (product.images.length > 1) {
                        const nextIdx =
                          Math.floor((deg / 360) * product.images.length) % product.images.length;
                        setPhotoIdx(nextIdx);
                      }
                    }}
                    aria-label="Rotate product 360 degrees"
                    className="flex-1 accent-[#00D4FF]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSpinMode(true);
                      setAutoSpin((a) => !a);
                    }}
                    className="inline-flex items-center gap-1 border border-[#00D4FF]/50 bg-[#05080B] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#00D4FF] hover:bg-[#00D4FF] hover:text-[#05080B] transition"
                  >
                    {autoSpin ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    {autoSpin ? 'Pause' : 'Spin'}
                  </button>
                </div>
              </div>
            </div>

            {/* Overlapping Bottom-Right Floating macOS-style HTML Embed Window */}
            <div className="mt-3 sm:mt-0 sm:absolute sm:-bottom-2 sm:right-4 z-30 w-full sm:w-72 border border-[#1E293B] bg-[#0B1117]/95 shadow-elevated backdrop-blur-md">
              <div className="flex items-center justify-between border-b border-[#1E293B] px-3 py-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FF5F56]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#FFBD2E]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#27C93F]" />
                  <span className="ml-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-[#8E8E93]">
                    HTML
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyEmbed}
                  className="inline-flex items-center gap-1 font-mono text-[10px] text-[#00D4FF] hover:underline"
                >
                  {copiedEmbed ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedEmbed ? 'Copied' : 'Copy'}
                </button>
              </div>
              <pre className="p-2.5 font-mono text-[10px] leading-relaxed text-[#E2E8F0] overflow-x-auto">
                {embedCode}
              </pre>
            </div>
          </div>

          {/* Per-Image Thumbnails Strip */}
          {product.images.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {product.images.map((img, idx) => (
                <div
                  key={img.id}
                  className={`overflow-hidden border bg-[#0B1117] transition ${
                    idx === photoIdx
                      ? 'border-[#00D4FF] shadow-cyanGlow'
                      : 'border-[#1E293B] hover:border-[#00D4FF]/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPhotoIdx(idx)}
                    aria-label={`View ${img.angleLabel || `photo ${idx + 1}`}`}
                    className="block w-full bg-[#101922] p-1.5"
                  >
                    <img
                      src={img.url}
                      alt={img.angleLabel || img.name}
                      className="h-16 w-full object-contain"
                    />
                  </button>
                  <div className="border-t border-[#1E293B] p-1.5 bg-[#05080B]">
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
      </div>

      {/* FORMA Bottom 4-Block Feature Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-y border-[#00D4FF]/20 py-8">
        {[
          {
            Icon: Box,
            title: '3D EXPERIENCE',
            desc: 'Explore every detail in interactive 360°.',
          },
          {
            Icon: Scan,
            title: 'AUGMENTED REALITY',
            desc: 'Inspect finishes & color variants live.',
          },
          {
            Icon: Award,
            title: 'PREMIUM QUALITY',
            desc: 'Built with verified materials & provenance.',
          },
          {
            Icon: Leaf,
            title: 'SUSTAINABLE',
            desc: 'Transparent listings for informed buying.',
          },
        ].map(({ Icon, title, desc }) => (
          <div
            key={title}
            className="flex items-start gap-3.5 border border-[#1E293B] bg-[#0B1117] p-4"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#00D4FF]/40 bg-[#05080B] text-[#00D4FF]">
              <Icon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-white">{title}</h2>
              <p className="mt-1 text-xs text-[#8E8E93] leading-relaxed">{desc}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Full Description & Attributes Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 border border-[#1E293B] bg-[#0B1117] p-6 space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#00D4FF]">
            PRODUCT BRIEF
          </p>
          <p className="whitespace-pre-line text-sm leading-relaxed text-[#A1A1AA]">
            {product.generatedDescription}
          </p>
        </div>

        <div className="lg:col-span-5 border border-[#1E293B] bg-[#0B1117] p-6 space-y-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#00D4FF]">
            TECHNICAL SPECIFICATIONS
          </p>
          {product.attributes.length === 0 ? (
            <p className="text-xs text-[#8E8E93]">No extra attributes supplied.</p>
          ) : (
            <dl className="grid grid-cols-1 gap-2 text-xs">
              {product.attributes.map((attr) => (
                <div
                  key={attr.id}
                  className="flex items-center justify-between border-b border-[#1E293B] pb-1.5"
                >
                  <dt className="text-[#8E8E93] uppercase text-[10px] tracking-wider">{attr.key}</dt>
                  <dd className="font-mono font-medium text-white">{attr.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <div className="pt-2 flex items-start gap-2 text-[11px] text-[#8E8E93]">
            <Info className="h-4 w-4 shrink-0 text-[#00D4FF] mt-0.5" />
            <span>
              Tap any AI disclosure tag on thumbnails above to verify whether photography is AI-generated, modified, or seller-declared.
            </span>
          </div>
        </div>
      </div>

      {/* Verified Buyer Reviews */}
      <section className="border border-[#1E293B] bg-[#0B1117] p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#00D4FF]">
              VERIFIED BUYER FEEDBACK
            </p>
            <h2 className="mt-1 text-xl font-bold uppercase tracking-wide text-white">
              CUSTOMER REVIEWS ({reviews.length})
            </h2>
          </div>
          {reviewStats.average !== null && (
            <div className="inline-flex items-center gap-2 border border-[#00D4FF]/50 bg-[#05080B] px-4 py-2 font-mono text-xs font-bold text-[#00D4FF]">
              <Star className="h-3.5 w-3.5 fill-[#00D4FF] text-[#00D4FF]" />
              {reviewStats.average} / 5 AVG
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <form
            onSubmit={handleSubmitReview}
            className="lg:col-span-5 border border-[#1E293B] bg-[#05080B] p-5 space-y-4 h-fit"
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
                      star <= reviewRating ? 'fill-[#00D4FF] text-[#00D4FF]' : 'text-[#334155]'
                    }`}
                  />
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share feedback about finish, sizing, or photo accuracy…"
              className="w-full border border-[#1E293B] bg-[#0B1117] p-3 text-xs text-white placeholder-[#64748B] focus:border-[#00D4FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!reviewComment.trim() || isSubmittingReview}
              className="w-full bg-[#00D4FF] py-2.5 text-xs font-bold uppercase tracking-[0.14em] text-[#05080B] hover:bg-[#00E5FF] disabled:opacity-45 transition"
            >
              {isSubmittingReview ? 'Publishing Review…' : 'Submit Review'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {reviewsLoading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-24 animate-pulse bg-[#101922] border border-[#1E293B]" />
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="border border-dashed border-[#1E293B] p-8 text-center text-xs uppercase tracking-[0.1em] text-[#8E8E93]">
                No verified reviews yet. Be the first shopper to leave feedback.
              </div>
            ) : (
              reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="border border-[#1E293B] bg-[#05080B] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-white">
                        {rev.displayName}
                      </span>
                      {rev.verifiedPurchase && (
                        <span className="inline-flex items-center gap-1 border border-[#00D4FF]/40 bg-[#0B1117] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#00D4FF]">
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
                          s <= rev.rating ? 'fill-[#00D4FF] text-[#00D4FF]' : 'text-[#334155]'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-[#E2E8F0]">{rev.comment}</p>
                  {rev.adminReply && (
                    <div className="mt-2 border-l-2 border-[#00D4FF] bg-[#0B1117] px-3 py-2 text-[11px] text-[#A1A1AA]">
                      <strong className="text-[#00D4FF] uppercase tracking-wider">Merchant Reply:</strong>{' '}
                      {rev.adminReply}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Related & Recently Viewed */}
      {relatedProducts.length > 0 && (
        <section className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-[0.18em] text-white">
              RELATED PIECES
            </h2>
            <ArrowRight className="h-4 w-4 text-[#00D4FF]" />
          </div>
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

      {recentlyViewedProducts.length > 0 && (
        <section className="space-y-5">
          <h2 className="text-sm font-bold uppercase tracking-[0.18em] text-white">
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

      {/* Size Guide Modal */}
      {sizeGuideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setSizeGuideOpen(false)}
        >
          <div
            className="w-full max-w-md border border-[#00D4FF]/60 bg-[#05080B] p-6 space-y-4 shadow-cyanGlow"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#1E293B] pb-3">
              <div className="flex items-center gap-2 text-[#00D4FF]">
                <Sparkles className="h-4 w-4" />
                <h3 className="text-xs font-bold uppercase tracking-[0.16em]">Size &amp; Fit Guide</h3>
              </div>
              <button
                type="button"
                onClick={() => setSizeGuideOpen(false)}
                aria-label="Close size guide"
              >
                <X className="h-4 w-4 text-[#8E8E93]" />
              </button>
            </div>
            <table className="w-full text-left font-mono text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#1E293B] text-[#00D4FF]">
                  <th className="py-2">US / Size</th>
                  <th className="py-2">UK</th>
                  <th className="py-2">EU</th>
                  <th className="py-2">CM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B] text-[#A1A1AA]">
                {[
                  ['7', '6', '40', '25.0'],
                  ['8', '7', '41', '26.0'],
                  ['9', '8', '42.5', '27.0'],
                  ['10', '9', '44', '28.0'],
                  ['11', '10', '45', '29.0'],
                  ['12', '11', '46', '30.0'],
                ].map(([us, uk, eu, cm]) => (
                  <tr key={us}>
                    <td className="py-2 font-bold text-white">{us}</td>
                    <td className="py-2">{uk}</td>
                    <td className="py-2">{eu}</td>
                    <td className="py-2">{cm}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mobile Sticky Bottom Add to Cart Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#00D4FF]/30 bg-[#05080B]/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-white">
              {product.generatedTitle}
            </p>
            <p className="font-mono text-sm font-bold text-[#00D4FF]">
              {formatCents(priceCents)}
            </p>
          </div>
          <button
            type="button"
            disabled={stock <= 0}
            onClick={() => onAddToCart(product, quantity, variantLabel, true)}
            className="shrink-0 inline-flex items-center gap-1.5 bg-[#00D4FF] px-5 py-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#05080B] disabled:bg-[#1E293B] disabled:text-[#8E8E93]"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {stock > 0 ? 'ADD TO CART' : 'SOLD OUT'}
          </button>
        </div>
      </div>
    </motion.div>
  );
};
