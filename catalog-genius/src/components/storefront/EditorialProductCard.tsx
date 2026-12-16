import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, Heart, Plus, Star } from 'lucide-react';
import { formatCents } from '../../api/client';
import { ProductImage, ProductListing, ProductReview } from '../../types/catalog';
import { ImageDisclosureBadge } from '../ImageDisclosureBadge';
import {
  extractAttributeList,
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

const DEFAULT_NOIRE_SWATCHES = [
  { name: 'Obsidian', hex: '#141414' },
  { name: 'Ash Slate', hex: '#52525B' },
  { name: 'Chalk White', hex: '#F5F5F5' },
];

function colorNameToHex(name: string, index: number): string {
  const n = name.toLowerCase();
  if (n.includes('black') || n.includes('noir') || n.includes('ebony') || n.includes('obsidian')) return '#141414';
  if (n.includes('white') || n.includes('ivory') || n.includes('cream') || n.includes('chalk')) return '#F5F5F5';
  if (n.includes('charcoal') || n.includes('grey') || n.includes('gray') || n.includes('graphite')) return '#52525B';
  if (n.includes('brown') || n.includes('tan') || n.includes('cognac') || n.includes('brass')) return '#785A3C';
  if (n.includes('olive') || n.includes('green') || n.includes('sage')) return '#3F5E4D';
  if (n.includes('navy') || n.includes('blue') || n.includes('indigo')) return '#1E3A5F';
  if (n.includes('red') || n.includes('crimson') || n.includes('maroon')) return '#7F1D1D';
  return DEFAULT_NOIRE_SWATCHES[index % DEFAULT_NOIRE_SWATCHES.length].hex;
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
  const [selectedSwatchIdx, setSelectedSwatchIdx] = useState(0);
  const primary = product.images.find((i) => i.isPrimary) || product.images[0];
  const secondary = product.images.find((i) => i.id !== primary?.id);
  const stock = product.stockQty ?? 1;
  const priceCents = getPriceCents(product);
  const compareAtCents = getCompareAtCents(product);
  const discountPct = getDiscountPercent(product);
  const brand = extractAttributeValue(product, /brand|maker|artisan|vendor/i);
  const colorList = extractAttributeList(product, /colou?r|finish|tone/i);
  const swatches =
    colorList.length > 0
      ? colorList.slice(0, 4).map((c, idx) => ({ name: c, hex: colorNameToHex(c, idx) }))
      : DEFAULT_NOIRE_SWATCHES;
  const reviewStats = getReviewStats(reviews);
  const shortCat = product.generatedCategory.split('>').pop()?.trim() || 'Collection';

  if (layout === 'list') {
    return (
      <article className="group flex flex-col sm:flex-row gap-5 rounded-none border border-[#222222] bg-[#0E0E0E] p-4 transition-colors duration-200 hover:border-white/40">
        <div className="relative h-56 sm:h-44 sm:w-44 shrink-0 overflow-hidden rounded-none bg-[#2A2A2A]">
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
              <div className="flex h-full items-center justify-center text-[11px] uppercase tracking-widest text-[#8E8E93]">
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
              <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-[#8E8E93]">
                {brand ? `${brand} · ${shortCat}` : shortCat}
              </span>
              <div className="flex items-center gap-2">
                {(badgeText || discountPct) && (
                  <span className="bg-[#111111] border border-[#333333] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-white">
                    {discountPct ? `-${discountPct}%` : badgeText}
                  </span>
                )}
                <span
                  className={`text-[10px] font-semibold uppercase tracking-[0.14em] ${
                    stock > 0 ? 'text-[#A1A1AA]' : 'text-[#EF4444]'
                  }`}
                >
                  {stock > 0 ? `${stock} IN STOCK` : 'SOLD OUT'}
                </span>
              </div>
            </div>

            <button type="button" onClick={() => onOpenDetail(product)} className="text-left block">
              <h3 className="text-sm font-semibold uppercase tracking-[0.08em] text-white group-hover:text-[#A1A1AA] transition-colors">
                {product.generatedTitle}
              </h3>
            </button>
            <p className="line-clamp-2 text-xs leading-relaxed text-[#8E8E93]">
              {product.generatedDescription}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1F1F1F]">
            <div className="flex items-center gap-4">
              <div className="flex items-baseline gap-2.5 font-mono">
                <span className="text-sm font-semibold text-white">
                  {formatCents(priceCents)}
                </span>
                {compareAtCents && (
                  <span className="text-xs text-[#8E8E93] line-through">
                    {formatCents(compareAtCents)}
                  </span>
                )}
              </div>
              {reviewStats.average !== null && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A1A1AA]">
                  <Star className="h-3 w-3 fill-white text-white" />
                  {reviewStats.average} ({reviewStats.count})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleWishlist(product)}
                aria-label={isWishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-none border border-[#333333] bg-[#121212] text-white hover:border-white transition"
              >
                <Heart
                  className={`h-4 w-4 ${isWishlisted ? 'fill-white text-white' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={() => onQuickView(product)}
                className="rounded-none border border-[#333333] bg-[#121212] px-3.5 py-2 text-[11px] font-medium uppercase tracking-[0.12em] text-white hover:border-white transition"
              >
                Quick View
              </button>
              <button
                type="button"
                disabled={stock <= 0}
                onClick={() => onAddToBag(product)}
                className="inline-flex items-center gap-1.5 rounded-none border border-white bg-white px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A0A0A] hover:bg-transparent hover:text-white disabled:border-[#333333] disabled:bg-[#1A1A1A] disabled:text-[#8E8E93] transition"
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
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="group flex flex-col overflow-hidden rounded-none border border-[#222222] bg-[#0E0E0E] transition-colors duration-300 hover:border-[#444444]"
    >
      {/* Image Container: Tall 3:4 Dark Studio Backdrop (#2A2A2A) */}
      <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#2A2A2A] border-b border-[#222222]">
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
            <div className="flex h-full items-center justify-center text-[11px] uppercase tracking-widest text-[#8E8E93]">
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
          className="absolute left-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-none border border-[#333333] bg-[#111111]/90 text-white transition hover:border-white"
        >
          <Heart
            className={`h-3.5 w-3.5 ${isWishlisted ? 'fill-white text-white' : 'text-white'}`}
          />
        </button>

        {/* Top-Right Sharp Rectangular NEW / Sale Badge */}
        <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-end gap-1">
          <span className="rounded-none bg-[#111111] border border-[#333333] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.15em] text-white">
            {stock <= 0 ? 'SOLD OUT' : badgeText || (discountPct ? `-${discountPct}%` : 'NEW')}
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
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-none border border-[#444444] bg-[#111111]/95 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white hover:border-white transition"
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
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-none bg-white py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0A0A0A] hover:bg-[#E4E4E7] disabled:bg-[#262626] disabled:text-[#8E8E93] transition"
          >
            <Plus className="h-3 w-3" />
            Quick Add
          </button>
        </div>
      </div>

      {/* Card Footer (#0E0E0E) */}
      <div className="flex flex-1 flex-col justify-between bg-[#0E0E0E] p-4 space-y-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-[10px] font-medium uppercase tracking-[0.16em] text-[#8E8E93]">
              {brand || shortCat}
            </span>
            {reviewStats.average !== null && (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#A1A1AA]">
                <Star className="h-3 w-3 fill-white text-white" />
                {reviewStats.average}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onOpenDetail(product)}
            className="text-left block w-full"
          >
            <h3 className="line-clamp-1 text-xs font-semibold uppercase tracking-[0.1em] text-white group-hover:text-[#A1A1AA] transition-colors">
              {product.generatedTitle}
            </h3>
          </button>
          <div className="flex items-baseline gap-2 font-mono">
            <span className="text-xs font-medium text-[#E4E4E7]">
              {formatCents(priceCents)}
            </span>
            {compareAtCents && (
              <span className="text-[11px] text-[#8E8E93] line-through">
                {formatCents(compareAtCents)}
              </span>
            )}
          </div>
        </div>

        {/* Circular Color-Variant Swatch Dots + Active White Ring Indicator */}
        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2" role="group" aria-label="Color variants">
            {swatches.map((sw, idx) => {
              const active = idx === selectedSwatchIdx;
              return (
                <button
                  key={`${sw.name}-${idx}`}
                  type="button"
                  title={sw.name}
                  aria-label={`Select color ${sw.name}`}
                  aria-pressed={active}
                  onClick={() => setSelectedSwatchIdx(idx)}
                  style={{ backgroundColor: sw.hex }}
                  className={`h-3 w-3 rounded-full border border-[#444444] transition ${
                    active
                      ? 'ring-1 ring-white ring-offset-2 ring-offset-[#0E0E0E]'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                />
              );
            })}
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8E8E93]">
            {stock > 0 ? (stock <= 3 ? `LOW (${stock})` : 'IN STOCK') : 'OUT'}
          </span>
        </div>
      </div>
    </motion.article>
  );
};
