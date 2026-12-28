import React from 'react';
import { motion } from 'framer-motion';
import { Eye, Heart, Plus, Star } from 'lucide-react';
import { formatCents } from '../../api/client';
import { ProductImage, ProductListing, ProductReview } from '../../types/catalog';
import { ImageDisclosureBadge } from '../ImageDisclosureBadge';
import {
  extractAttributeValue,
  getCompareAtCents,
  getDiscountPercent,
  getPriceCents,
  getReviewStats,
} from './storefrontHelpers';

interface EditorialProductCardProps {
  product: ProductListing;
  reviews?: ProductReview[];
  badgeText?: string;
  isWishlisted: boolean;
  layout?: 'grid' | 'list';
  onToggleWishlist: (product: ProductListing) => void;
  onQuickView: (product: ProductListing) => void;
  onOpenDetail: (product: ProductListing) => void;
  onAddToBag: (product: ProductListing) => void;
  onOpenDisclosure: (product: ProductListing, image: ProductImage) => void;
}

export const EditorialProductCard: React.FC<EditorialProductCardProps> = ({
  product,
  reviews,
  badgeText,
  isWishlisted,
  layout = 'grid',
  onToggleWishlist,
  onQuickView,
  onOpenDetail,
  onAddToBag,
  onOpenDisclosure,
}) => {
  const primary = product.images.find((i) => i.isPrimary) || product.images[0];
  const secondary = product.images.find((i) => i.id !== primary?.id);
  const stock = product.stockQty ?? 1;
  const priceCents = getPriceCents(product);
  const compareAtCents = getCompareAtCents(product);
  const discountPct = getDiscountPercent(product);
  const brand = extractAttributeValue(product, /brand|maker|artisan|vendor/i);
  const reviewStats = getReviewStats(reviews);
  const shortCat = product.generatedCategory.split('>').pop()?.trim() || 'Collection';

  if (layout === 'list') {
    return (
      <article className="group flex flex-col sm:flex-row gap-5 rounded-xl border border-line bg-surface p-4 transition-colors duration-200 hover:border-line-strong">
        <div className="relative h-56 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-xl bg-sandstone">
          <button
            type="button"
            onClick={() => onOpenDetail(product)}
            className="h-full w-full block focus-visible:outline-none"
          >
            {primary ? (
              <img
                src={primary.url}
                alt={product.generatedTitle}
                loading="lazy"
                className="h-full w-full object-contain p-3 transition-transform duration-500 group-hover:scale-105"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-[11px] uppercase tracking-widest text-muted">
                No Image
              </div>
            )}
          </button>
          {primary && (
            <div className="absolute bottom-2 left-2 z-10">
              <ImageDisclosureBadge
                image={primary}
                compact
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDisclosure(product, primary);
                }}
              />
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                {brand ? `${brand} · ${shortCat}` : shortCat}
              </span>
              <div className="flex items-center gap-2">
                {(badgeText || discountPct) && (
                  <span className="rounded-full bg-surface border border-line px-2 py-0.5 text-[11px] font-medium uppercase tracking-widest text-espresso">
                    {discountPct ? `-${discountPct}%` : badgeText}
                  </span>
                )}
                <span
                  className={`text-[11px] font-medium uppercase tracking-widest ${
                    stock > 0 ? 'text-muted' : 'text-danger'
                  }`}
                >
                  {stock > 0 ? `${stock} in stock` : 'Sold out'}
                </span>
              </div>
            </div>

            <button type="button" onClick={() => onOpenDetail(product)} className="text-left block">
              <h3 className="font-serif text-lg text-espresso group-hover:text-muted transition-colors font-medium tracking-tight">
                {product.generatedTitle}
              </h3>
            </button>
            <p className="line-clamp-2 text-xs leading-relaxed text-muted">
              {product.generatedDescription}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-line">
            <div className="flex items-center gap-4">
              <div className="flex items-baseline gap-2.5 tabular-nums">
                <span className="text-sm font-medium text-espresso">
                  {formatCents(priceCents)}
                </span>
                {compareAtCents && (
                  <span className="text-xs text-muted line-through">
                    {formatCents(compareAtCents)}
                  </span>
                )}
              </div>
              {reviewStats.average !== null && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
                  <Star className="h-3 w-3 fill-gold text-gold" />
                  {reviewStats.average} ({reviewStats.count})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-espresso hover:border-line-strong transition"
              >
                <Heart
                  className={`h-4 w-4 ${isWishlisted ? 'fill-gold text-gold' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => onQuickView(product)}
                className="rounded-full border border-line bg-surface px-3.5 py-2 text-xs font-medium text-espresso hover:border-line-strong transition"
              >
                Quick View
              </button>
              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => onAddToBag(product)}
                className="inline-flex items-center gap-1.5 rounded-full border border-terracotta bg-terracotta px-4 py-2 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover disabled:border-line disabled:bg-sandstone disabled:text-muted transition"
              >
                <Plus className="h-3.5 w-3.5" />
                {stock > 0 ? 'Add to Bag' : 'Sold Out'}
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      whileHover={{ y: -3 }}
      transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
      className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface transition-all duration-200 hover:border-terracotta/50"
    >
      {/* Image Container: Clean 1:1 Astryx Product Backdrop */}
      <div className="relative aspect-square w-full overflow-hidden bg-sandstone border-b border-line">
        <button
          type="button"
          onClick={() => onOpenDetail(product)}
          aria-label={`Inspect ${product.generatedTitle}`}
          className="block h-full w-full focus-visible:outline-none"
        >
          {primary ? (
            <>
              <img
                src={primary.url}
                alt={product.generatedTitle}
                loading="lazy"
                className={`h-full w-full object-contain p-4 transition-all duration-500 ${
                  secondary
                    ? 'group-hover:opacity-0 group-hover:scale-105'
                    : 'group-hover:scale-105'
                }`}
              />
              {secondary && (
                <img
                  src={secondary.url}
                  alt={`${product.generatedTitle} — alternate view`}
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-contain p-4 opacity-0 scale-95 transition-all duration-500 group-hover:opacity-100 group-hover:scale-105"
                />
              )}
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-[11px] uppercase tracking-widest text-muted">
              No Photo
            </div>
          )}
        </button>

        {/* Top-Left Wishlist Icon */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(product);
          }}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          className="absolute left-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface text-espresso transition hover:border-line-strong"
        >
          <Heart
            className={`h-3.5 w-3.5 ${isWishlisted ? 'fill-gold text-gold' : 'text-espresso'}`}
          />
        </button>

        {/* Top-Right Astryx Semantic Pill Badge */}
        <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-1">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-widest ${
              stock <= 0
                ? 'bg-gold-tint text-warning'
                : discountPct
                ? 'bg-success-tint text-success'
                : 'bg-sandstone text-espresso'
            }`}
          >
            {stock <= 0 ? 'Sold out' : badgeText || (discountPct ? `-${discountPct}%` : 'New')}
          </span>
        </div>

        {/* Bottom-Left Per-Image Disclosure Badge */}
        {primary && (
          <div className="absolute bottom-3 left-3 z-10 max-w-[78%]">
            <ImageDisclosureBadge
              image={primary}
              compact
              onClick={(e) => {
                e.stopPropagation();
                onOpenDisclosure(product, primary);
              }}
            />
          </div>
        )}

        {/* Sharp Hover Quick Bar */}
        <div className="absolute inset-x-3 bottom-12 z-10 flex items-center gap-1.5 opacity-0 translate-y-2 transition-all duration-300 group-hover:opacity-100 group-hover:translate-y-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickView(product);
            }}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-full border border-line bg-surface py-2 text-xs font-medium text-espresso hover:border-line-strong transition"
          >
            <Eye className="h-3 w-3" />
            Quick View
          </button>
          <button
            type="button"
            disabled={stock <= 0}
            onClick={(e) => {
              e.stopPropagation();
              onAddToBag(product);
            }}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-full bg-sandstone py-2 text-xs font-medium text-espresso hover:bg-terracotta-hover hover:text-white disabled:bg-sandstone disabled:text-muted transition"
          >
            <Plus className="h-3 w-3" />
            Quick Add
          </button>
        </div>
      </div>

      {/* Card Footer (#0E0E0E) */}
      <div className="flex flex-1 flex-col justify-between bg-surface p-4 space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium uppercase tracking-widest text-muted">
              {brand || shortCat}
            </span>
            {reviewStats.average !== null && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted">
                <Star className="h-3 w-3 fill-gold text-gold" />
                {reviewStats.average}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onOpenDetail(product)}
            className="text-left block w-full"
          >
            <h3 className="font-serif line-clamp-1 text-lg text-espresso group-hover:text-muted transition-colors font-medium tracking-tight">
              {product.generatedTitle}
            </h3>
          </button>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-xs font-medium text-espresso">
              {formatCents(priceCents)}
            </span>
            {compareAtCents && (
              <span className="text-[11px] text-muted line-through">
                {formatCents(compareAtCents)}
              </span>
            )}
          </div>
        </div>

        {/* Stock Availability Row */}
        <div className="flex items-center justify-between pt-1 border-t border-line">
          <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
            {shortCat}
          </span>
          <span className="tabular-nums text-[11px] uppercase tracking-widest text-muted">
            {stock > 0 ? (stock <= 3 ? `Low (${stock})` : 'In stock') : 'Out'}
          </span>
        </div>
      </div>
    </motion.article>
  );
};
