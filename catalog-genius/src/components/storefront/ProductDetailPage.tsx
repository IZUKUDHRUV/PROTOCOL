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
import {
  extractAttributeList,
  extractAttributeValue,
  getCompareAtCents,
  getDiscountPercent,
  getPriceCents,
  getReviewStats,
} from './storefrontHelpers';
import { EditorialProductCard } from './EditorialProductCard';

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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E0D8] pb-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#191919] hover:text-[#A85D35] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Catalog
        </button>
        <p className="text-[11px] text-[#77736D]">
          Shop / {product.generatedCategory.split('>').pop()?.trim() || 'Collection'} /{' '}
          <span className="text-[#191919] font-medium">{product.generatedTitle}</span>
        </p>
      </div>

      {/* Main Split Gallery + Info */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left: Editorial Image Gallery + 360 / Zoom */}
        <div className="lg:col-span-6 space-y-4">
          <div className="relative overflow-hidden rounded-2xl border border-[#E4E0D8] bg-[#EEECE5]/60">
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
                className={`relative h-[340px] sm:h-[460px] w-full overflow-hidden ${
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
              <div className="flex h-[340px] items-center justify-center text-xs text-[#77736D]">
                No product photography available
              </div>
            )}

            {/* Top Controls: Zoom & 360 Spin */}
            <div className="absolute right-3 top-3 flex items-center gap-2 z-10">
              {product.images.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSpinMode((s) => !s)}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-medium shadow-sm backdrop-blur transition ${
                    spinMode
                      ? 'border-[#A85D35] bg-[#A85D35] text-white'
                      : 'border-[#E4E0D8] bg-white/95 text-[#191919]'
                  }`}
                >
                  <Rotate3d className="h-3.5 w-3.5" />
                  360° Angles
                </button>
              )}
              {activeImage && (
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  aria-label={zoomed ? 'Exit image zoom' : 'Zoom image'}
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-medium shadow-sm backdrop-blur transition ${
                    zoomed
                      ? 'border-[#191919] bg-[#191919] text-white'
                      : 'border-[#E4E0D8] bg-white/95 text-[#191919]'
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
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-[#E4E0D8] bg-white/95 p-2 shadow-sm hover:bg-white"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoIdx((prev) => (prev + 1) % product.images.length)}
                  aria-label="Next angle"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-[#E4E0D8] bg-white/95 p-2 shadow-sm hover:bg-white"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}

            {/* Active Image Disclosure Footer */}
            {activeImage && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E0D8] bg-white px-4 py-2.5">
                <ImageDisclosureBadge
                  image={activeImage}
                  onClick={() => onOpenDisclosure(product, activeImage)}
                />
                <span className="text-[11px] text-[#77736D]">
                  Angle {photoIdx + 1} of {product.images.length} · Tap disclosure badge for explanation
                </span>
              </div>
            )}
          </div>

          {/* 360 Multi-Angle Scrubber */}
          {spinMode && product.images.length > 1 && (
            <div className="rounded-xl border border-[#E4E0D8] bg-white p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-[#191919]">
                <span className="inline-flex items-center gap-1">
                  <Rotate3d className="h-3.5 w-3.5 text-[#A85D35]" />
                  Interactive Angle Inspection
                </span>
                <span className="text-[#77736D]">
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
                className="w-full accent-[#A85D35]"
              />
            </div>
          )}

          {/* Individual Image Thumbnails with own Disclosure Tags */}
          {product.images.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
              {product.images.map((img, idx) => (
                <div
                  key={img.id}
                  className={`overflow-hidden rounded-xl border bg-white transition ${
                    idx === photoIdx
                      ? 'border-[#191919] ring-1 ring-[#191919]'
                      : 'border-[#E4E0D8] hover:border-[#A85D35]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPhotoIdx(idx)}
                    aria-label={`View ${img.angleLabel || `photo ${idx + 1}`}`}
                    className="block w-full bg-[#EEECE5]/50 p-1.5"
                  >
                    <img
                      src={img.url}
                      alt={img.angleLabel || img.name}
                      className="h-16 w-full object-contain"
                    />
                  </button>
                  <div className="border-t border-[#EEECE5] p-1.5 bg-white">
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

        {/* Right: Editorial Details & Purchase Controls */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-3 border-b border-[#E4E0D8] pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-[0.16em] text-[#A85D35]">
                {brand || product.generatedCategory.split('>').pop()?.trim() || 'Featured'}
              </span>
              <StatusBadge status={product.authenticity.status} size="sm" />
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-tight text-[#191919]">
              {product.generatedTitle}
            </h1>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-baseline gap-3">
                <span className="text-2xl font-semibold text-[#191919]">
                  {formatCents(priceCents)}
                </span>
                {compareAtCents && (
                  <span className="text-sm text-[#77736D] line-through">
                    {formatCents(compareAtCents)}
                  </span>
                )}
                {discountPct && (
                  <span className="rounded-full bg-[#B83C32] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    Save {discountPct}%
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                {reviewStats.average !== null && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#191919]">
                    <Star className="h-4 w-4 fill-[#A85D35] text-[#A85D35]" />
                    {reviewStats.average} · {reviewStats.count} review
                    {reviewStats.count === 1 ? '' : 's'}
                  </span>
                )}
                <span
                  className={`text-xs font-semibold ${
                    stock > 3
                      ? 'text-[#38845A]'
                      : stock > 0
                      ? 'text-[#A85D35]'
                      : 'text-[#B83C32]'
                  }`}
                >
                  {stock > 0 ? `${stock} in stock` : 'Out of stock'}
                </span>
              </div>
            </div>
          </div>

          <p className="whitespace-pre-line text-sm leading-relaxed text-[#191919]/85">
            {product.generatedDescription}
          </p>

          {/* Attribute Variant Selectors (if present) */}
          {(colors.length > 0 || sizes.length > 0) && (
            <div className="space-y-4 rounded-xl border border-[#E4E0D8] bg-white p-4">
              {colors.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#191919]">
                    Colour / Finish: <span className="font-normal text-[#77736D]">{selectedColor}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {colors.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSelectedColor(c)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                          selectedColor === c
                            ? 'border-[#191919] bg-[#191919] text-white'
                            : 'border-[#E4E0D8] bg-[#F8F7F3] text-[#191919] hover:border-[#A85D35]'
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
                  <p className="text-xs font-semibold text-[#191919]">
                    Size / Dimensions: <span className="font-normal text-[#77736D]">{selectedSize}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {sizes.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSelectedSize(s)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                          selectedSize === s
                            ? 'border-[#191919] bg-[#191919] text-white'
                            : 'border-[#E4E0D8] bg-[#F8F7F3] text-[#191919] hover:border-[#A85D35]'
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

          {/* Quantity + Desktop Action Buttons */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center rounded-xl border border-[#E4E0D8] bg-white">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="px-3.5 py-3 text-[#191919] hover:bg-[#EEECE5]"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="px-4 text-sm font-semibold text-[#191919]">{quantity}</span>
                <button
                  type="button"
                  disabled={quantity >= Math.max(1, stock)}
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, stock), q + 1))}
                  aria-label="Increase quantity"
                  className="px-3.5 py-3 text-[#191919] hover:bg-[#EEECE5] disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => onAddToCart(product, quantity, variantLabel, false)}
                className="flex-1 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#191919] px-6 py-3 text-sm font-semibold text-white hover:bg-[#A85D35] disabled:bg-[#E4E0D8] disabled:text-[#77736D] transition"
              >
                <ShoppingBag className="h-4 w-4" />
                {stock > 0 ? 'Add to Bag' : 'Sold Out'}
              </button>

              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                className="inline-flex h-[46px] w-[46px] items-center justify-center rounded-xl border border-[#E4E0D8] bg-white text-[#191919] hover:bg-[#EEECE5] transition"
              >
                <Heart
                  className={`h-5 w-5 ${isWishlisted ? 'fill-[#B83C32] text-[#B83C32]' : ''}`}
                />
              </button>
            </div>

            {stock > 0 && (
              <button
                type="button"
                onClick={() => onAddToCart(product, quantity, variantLabel, true)}
                className="w-full rounded-xl border border-[#191919] bg-[#EEECE5] py-3 text-xs font-semibold uppercase tracking-[0.12em] text-[#191919] hover:bg-[#191919] hover:text-white transition"
              >
                Buy Now · Instant Checkout Drawer
              </button>
            )}
          </div>

          {/* Specifications & Policy Cards */}
          <div className="space-y-4 pt-2">
            {product.attributes.length > 0 && (
              <div className="rounded-xl border border-[#E4E0D8] bg-white p-4 space-y-2.5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#77736D]">
                  Specifications
                </h2>
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                  {product.attributes.map((attr) => (
                    <div
                      key={attr.id}
                      className="flex items-center justify-between border-b border-[#EEECE5] pb-1.5"
                    >
                      <dt className="text-[#77736D]">{attr.key}</dt>
                      <dd className="font-medium text-[#191919]">{attr.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-[#E4E0D8] bg-white p-3.5 flex items-start gap-2.5">
                <Truck className="h-4 w-4 text-[#A85D35] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[#191919]">Shipping &amp; Delivery</p>
                  <p className="mt-0.5 text-[11px] text-[#77736D]">
                    Complimentary courier above ₹2,999. Dispatch within 24–48 hours.
                  </p>
                </div>
              </div>
              <div className="rounded-xl border border-[#E4E0D8] bg-white p-3.5 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-[#38845A] shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-[#191919]">Returns &amp; Disclosure</p>
                  <p className="mt-0.5 text-[11px] text-[#77736D]">
                    14-day inspection returns. Click any image badge for AI origin transparency.
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E4E0D8] bg-[#EEECE5]/60 p-3 text-[11px] text-[#77736D] flex items-start gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#77736D] mt-0.5" />
              <span>
                Catalog transparency labels describe how product photos were sourced or generated.
                Click any badge to view evidence details.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Real Customer Reviews Section */}
      <section className="rounded-2xl border border-[#E4E0D8] bg-white p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EEECE5] pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A85D35]">
              Community Feedback
            </p>
            <h2 className="mt-1 font-serif text-2xl font-semibold text-[#191919]">
              Customer Reviews ({reviews.length})
            </h2>
          </div>
          {reviewStats.average !== null && (
            <div className="inline-flex items-center gap-2 rounded-full bg-[#F8F7F3] px-4 py-2 text-sm font-semibold text-[#191919] border border-[#E4E0D8]">
              <Star className="h-4 w-4 fill-[#A85D35] text-[#A85D35]" />
              {reviewStats.average} / 5 Average Rating
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <form
            onSubmit={handleSubmitReview}
            className="lg:col-span-5 rounded-xl border border-[#E4E0D8] bg-[#F8F7F3] p-5 space-y-4 h-fit"
          >
            <div>
              <p className="text-sm font-semibold text-[#191919]">Write a Review</p>
              <p className="text-xs text-[#77736D]">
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
                    className={`h-5 w-5 ${
                      star <= reviewRating
                        ? 'fill-[#A85D35] text-[#A85D35]'
                        : 'text-[#D6D2C9]'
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
              className="w-full rounded-xl border border-[#E4E0D8] bg-white p-3 text-xs text-[#191919] focus:border-[#A85D35] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!reviewComment.trim() || isSubmittingReview}
              className="w-full rounded-xl bg-[#191919] py-2.5 text-xs font-semibold text-white hover:bg-[#A85D35] disabled:opacity-45 transition"
            >
              {isSubmittingReview ? 'Publishing Review…' : 'Submit Review'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {reviewsLoading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-24 animate-pulse rounded-xl bg-[#EEECE5]" />
                ))}
              </div>
            ) : reviews.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E4E0D8] p-8 text-center text-xs text-[#77736D]">
                No verified reviews yet for this product. Be the first shopper to share a review.
              </div>
            ) : (
              reviews.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl border border-[#E4E0D8] bg-[#F8F7F3]/50 p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#191919]">
                        {rev.displayName}
                      </span>
                      {rev.verifiedPurchase && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#38845A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#38845A]">
                          <Check className="h-3 w-3" /> Verified Buyer
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[#77736D]">
                      {new Date(rev.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star
                        key={s}
                        className={`h-3.5 w-3.5 ${
                          s <= rev.rating
                            ? 'fill-[#A85D35] text-[#A85D35]'
                            : 'text-[#D6D2C9]'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs leading-relaxed text-[#191919]">{rev.comment}</p>
                  {rev.adminReply && (
                    <div className="mt-2 rounded-lg border-l-2 border-[#A85D35] bg-white px-3 py-2 text-[11px] text-[#77736D]">
                      <strong className="text-[#191919]">Merchant Response:</strong> {rev.adminReply}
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
        <section className="space-y-4">
          <h2 className="font-serif text-2xl font-semibold text-[#191919]">
            Related Pieces &amp; Frequently Paired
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
        <section className="space-y-4">
          <h2 className="font-serif text-xl font-semibold text-[#191919]">Recently Viewed</h2>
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
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E4E0D8] bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[#191919]">{product.generatedTitle}</p>
            <p className="text-sm font-bold text-[#191919]">{formatCents(priceCents)}</p>
          </div>
          <button
            type="button"
            disabled={stock <= 0}
            onClick={() => onAddToCart(product, quantity, variantLabel, true)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#191919] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#A85D35] disabled:bg-[#E4E0D8] disabled:text-[#77736D]"
          >
            <ShoppingBag className="h-4 w-4" />
            {stock > 0 ? 'Add to Bag' : 'Sold Out'}
          </button>
        </div>
      </div>
    </motion.div>
  );
};
