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
      <article className="group flex flex-col sm:flex-row gap-5 rounded-xl border border-[#E4E0D8] bg-white p-4 shadow-card transition-all duration-300 hover:shadow-elevated">
        <div className="relative h-56 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-lg bg-[#EEECE5]/60">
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
              <div className="flex h-full items-center justify-center text-xs text-[#77736D]">
                No photography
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
              <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#A85D35]">
                {brand ? `${brand} · ${shortCat}` : shortCat}
              </span>
              <div className="flex items-center gap-2">
                {discountPct && (
                  <span className="rounded bg-[#B83C32] px-2 py-0.5 text-[10px] font-semibold text-white">
                    -{discountPct}%
                  </span>
                )}
                <span
                  className={`text-[11px] font-medium ${
                    stock > 0 ? 'text-[#38845A]' : 'text-[#B83C32]'
                  }`}
                >
                  {stock > 0 ? `${stock} in stock` : 'Sold out'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenDetail(product)}
              className="text-left block"
            >
              <h3 className="font-serif text-lg font-semibold text-[#191919] group-hover:text-[#A85D35] transition-colors">
                {product.generatedTitle}
              </h3>
            </button>
            <p className="line-clamp-2 text-xs leading-relaxed text-[#77736D]">
              {product.generatedDescription}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EEECE5]">
            <div className="flex items-baseline gap-2.5">
              <span className="text-base font-semibold text-[#191919]">
                {formatCents(priceCents)}
              </span>
              {compareAtCents && (
                <span className="text-xs text-[#77736D] line-through">
                  {formatCents(compareAtCents)}
                </span>
              )}
              {reviewStats.average !== null && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#191919] ml-2">
                  <Star className="h-3.5 w-3.5 fill-[#A85D35] text-[#A85D35]" />
                  {reviewStats.average} ({reviewStats.count})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E4E0D8] bg-white text-[#191919] hover:bg-[#EEECE5] transition"
              >
                <Heart
                  className={`h-4 w-4 ${isWishlisted ? 'fill-[#B83C32] text-[#B83C32]' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => onQuickView(product)}
                className="rounded-lg border border-[#E4E0D8] bg-white px-3 py-2 text-xs font-medium text-[#191919] hover:bg-[#EEECE5] transition"
              >
                Quick View
              </button>
              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => onAddToBag(product)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#191919] px-4 py-2 text-xs font-medium text-white hover:bg-[#A85D35] disabled:bg-[#E4E0D8] disabled:text-[#77736D] transition"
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
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="group flex flex-col overflow-hidden rounded-xl border border-[#E4E0D8] bg-white shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:shadow-elevated"
    >
      {/* Product Photography Frame */}
      <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#EEECE5]/65 border-b border-[#E4E0D8]">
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
            <div className="flex h-full items-center justify-center text-xs text-[#77736D]">
              No photo
            </div>
          )}
        </button>

        {/* Top-Left Editorial & Sale Badges */}
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
          {badgeText && (
            <span className="rounded-full bg-[#191919]/90 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[#F8F7F3] backdrop-blur-xs">
              {badgeText}
            </span>
          )}
          {discountPct && (
            <span className="rounded-full bg-[#B83C32] px-2.5 py-0.5 text-[10px] font-semibold text-white">
              -{discountPct}%
            </span>
          )}
          {stock <= 0 && (
            <span className="rounded-full bg-[#B83C32] px-2.5 py-0.5 text-[10px] font-semibold text-white">
              Sold out
            </span>
          )}
        </div>

        {/* Top-Right Wishlist Button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWishlist(product);
          }}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          className="absolute right-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E4E0D8] bg-white/95 text-[#191919] shadow-sm backdrop-blur transition hover:scale-105"
        >
          <Heart
            className={`h-3.5 w-3.5 transition-colors ${
              isWishlisted ? 'fill-[#B83C32] text-[#B83C32]' : 'text-[#191919]'
            }`}
          />
        </button>

        {/* Bottom-Left Individual-Image Disclosure Badge */}
        {primary && (
          <div className="absolute bottom-3 left-3 z-10 max-w-[75%]">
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

        {/* Hover Quick Actions Bar */}
        <div className="absolute inset-x-3 bottom-12 z-10 flex items-center gap-2 opacity-0 translate-y-2 transition-all duration-300 group-hover:opacity-100 group-hover:translate-y-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickView(product);
            }}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-[#E4E0D8] bg-white/95 py-2 text-[11px] font-medium text-[#191919] shadow-sm backdrop-blur hover:bg-white"
          >
            <Eye className="h-3.5 w-3.5" />
            Quick View
          </button>
          <button
            type="button"
            disabled={stock <= 0}
            onClick={(e) => {
              e.stopPropagation();
              onAddToBag(product);
            }}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#191919] py-2 text-[11px] font-medium text-white shadow-sm hover:bg-[#A85D35] disabled:bg-[#E4E0D8] disabled:text-[#77736D] transition"
          >
            <Plus className="h-3.5 w-3.5" />
            Quick Add
          </button>
        </div>
      </div>

      {/* Card Typography & Pricing */}
      <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10px] font-medium uppercase tracking-[0.14em] text-[#A85D35]">
              {brand || shortCat}
            </span>
            {reviewStats.average !== null && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#191919]">
                <Star className="h-3 w-3 fill-[#A85D35] text-[#A85D35]" />
                {reviewStats.average}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onOpenDetail(product)}
            className="text-left block w-full"
          >
            <h3 className="line-clamp-2 font-serif text-base font-medium leading-snug text-[#191919] group-hover:text-[#A85D35] transition-colors">
              {product.generatedTitle}
            </h3>
          </button>
        </div>

        <div className="flex items-center justify-between border-t border-[#EEECE5] pt-2.5">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-[#191919]">
              {formatCents(priceCents)}
            </span>
            {compareAtCents && (
              <span className="text-[11px] text-[#77736D] line-through">
                {formatCents(compareAtCents)}
              </span>
            )}
          </div>
          <span
            className={`text-[11px] font-medium ${
              stock > 3
                ? 'text-[#38845A]'
                : stock > 0
                ? 'text-[#A85D35]'
                : 'text-[#B83C32]'
            }`}
          >
            {stock > 0 ? (stock <= 3 ? `Only ${stock} left` : 'In stock') : 'Sold out'}
          </span>
        </div>
      </div>
    </motion.article>
  );
};
