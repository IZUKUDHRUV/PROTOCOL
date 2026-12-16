import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Info,
  Minus,
  Plus,
  Rotate3d,
  ShieldCheck,
  ShoppingBag,
  Star,
  Truck,
  ZoomIn,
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
  const [quantity, setQuantity] = useState(1);

  const sizes = extractAttributeList(product, /size|dimension/i);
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
    setSpinMode(false);
    const nextSizes = extractAttributeList(product, /size|dimension/i);
    const nextColors = extractAttributeList(product, /colou?r|finish|tone/i);
    setSelectedSize(nextSizes[0] || '');
    setSelectedColor(nextColors[0] || '');
  }, [product]);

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
                onMouseMove={(e) => {
                  if (!zoomed) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                  const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                  setZoomOrigin({ x, y });
                }}
                onClick={() => setZoomed((z) => !z)}
                className={`relative h-[340px] sm:h-[480px] w-full overflow-hidden ${
                  zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
                }`}
              >
                <img
                  src={activeImage.url}
                  alt={activeImage.angleLabel || product.generatedTitle}
                  style={
                    zoomed
                      ? {
                          transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                          transform: 'scale(1.85)',
                        }
                      : undefined
                  }
                  className="h-full w-full object-contain p-5 transition-transform duration-200"
                />
              </div>
            ) : (
              <div className="flex h-[340px] items-center justify-center text-xs uppercase tracking-widest text-[#8E8E93]">
                No product photography available
              </div>
            )}

            {/* Top Controls: Zoom & 360 Spin */}
            <div className="absolute right-3 top-3 flex items-center gap-2 z-10">
              {product.images.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSpinMode((s) => !s)}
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
                  onClick={() => setZoomed((z) => !z)}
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

          {/* 360 Multi-Angle Scrubber */}
          {spinMode && product.images.length > 1 && (
            <div className="rounded-none border border-[#262626] bg-[#121212] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-white">
                <span className="inline-flex items-center gap-1.5">
                  <Rotate3d className="h-3.5 w-3.5" />
                  360° Angle Inspection
                </span>
                <span className="font-mono text-[#8E8E93]">
                  {activeImage?.angleLabel || `View ${photoIdx + 1}`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={product.images.length - 1}
                value={photoIdx}
                onChange={(e) => setPhotoIdx(Number(e.target.value))}
                aria-label="Rotate product angles"
                className="w-full accent-white"
              />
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
              {product.generatedTitle}
            </h1>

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
            {product.generatedDescription}
          </p>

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
