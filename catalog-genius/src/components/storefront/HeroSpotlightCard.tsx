import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, ShoppingBag } from 'lucide-react';
import { formatCents } from '../../api/client';
import { ProductImage, ProductListing } from '../../types/catalog';
import { ImageDisclosureBadge } from '../ImageDisclosureBadge';
import { StatusBadge } from '../StatusBadge';
import { PillButton } from '../ui/editorial';
import { useStorefrontDesign } from './storefrontDesign';
import { getPriceCents } from './storefrontHelpers';

interface HeroSpotlightCardProps {
  slides: ProductListing[];
  activeIdx: number;
  onChangeIdx: (idx: number) => void;
  onViewProduct: (product: ProductListing) => void;
  onAddToBag: (product: ProductListing) => void;
  onOpenDisclosure: (product: ProductListing, image: ProductImage) => void;
}

const arrowClass =
  'cg-btn absolute top-1/2 z-20 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-surface text-espresso hover:border-line-strong';

export const HeroSpotlightCard: React.FC<HeroSpotlightCardProps> = ({
  slides,
  activeIdx,
  onChangeIdx,
  onViewProduct,
  onAddToBag,
  onOpenDisclosure,
}) => {
  const design = useStorefrontDesign();

  if (slides.length === 0) {
    return (
      <div className="flex h-[380px] items-center justify-center rounded-xl border border-line bg-sandstone p-6 text-center text-sm text-muted sm:h-[460px]">
        Publish products in Admin to feature them here.
      </div>
    );
  }

  const idx = activeIdx % slides.length;
  const slide = slides[idx];
  const img = slide.images.find((i) => i.isPrimary) || slide.images[0];
  const stock = slide.stockQty ?? 1;
  const category = slide.generatedCategory?.split('>').pop()?.trim() || 'Featured item';
  const needsAttention = slide.authenticity.status !== 'No obvious concerns';

  return (
    <div
      className="overflow-hidden rounded-xl border border-line bg-surface"
      style={{ boxShadow: 'var(--pedestal-shadow)' }}
    >
      <div className="pedestal relative h-[280px] overflow-hidden sm:h-[340px]">
        {slides.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous featured product"
              onClick={() => onChangeIdx((idx - 1 + slides.length) % slides.length)}
              className={`${arrowClass} left-3.5`}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next featured product"
              onClick={() => onChangeIdx((idx + 1) % slides.length)}
              className={`${arrowClass} right-3.5`}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={slide.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="flex h-full w-full items-center justify-center px-16 pb-12 pt-10"
          >
            {img && (
              <img
                src={img.url}
                alt={slide.generatedTitle}
                className="max-h-full max-w-full rounded-lg object-contain mix-blend-multiply dark:mix-blend-normal"
              />
            )}
          </motion.div>
        </AnimatePresence>

        {slides.length > 1 && (
          <div className="absolute inset-x-0 bottom-4 z-20 flex items-center justify-center gap-2">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Show featured product ${i + 1}`}
                aria-current={i === idx}
                onClick={() => onChangeIdx(i)}
                className={`h-1.5 rounded-full transition-all ${
                  i === idx ? 'w-5 bg-espresso' : 'w-1.5 bg-line-strong hover:bg-muted'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="space-y-4 border-t border-line p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {img && (
            <ImageDisclosureBadge
              image={img}
              onClick={(e) => {
                e.stopPropagation();
                onOpenDisclosure(slide, img);
              }}
            />
          )}
          {(design.badges.aiVerification || needsAttention) && (
            <StatusBadge status={slide.authenticity.status} size="sm" />
          )}
        </div>

        <div className="flex items-start justify-between gap-4">
          <h3 className="line-clamp-2 font-serif text-xl font-medium leading-snug tracking-tight sm:text-2xl">
            {slide.generatedTitle}
          </h3>
          <p className="shrink-0 pt-1 text-base font-medium tabular-nums">{formatCents(getPriceCents(slide))}</p>
        </div>

        <span className="inline-flex rounded-full border border-line px-3 py-1 text-xs text-muted">
          {category} · {stock > 0 ? `${stock} in stock` : 'Sold out'}
        </span>

        <div className="flex items-center gap-2.5">
          <PillButton
            variant="primary"
            size="md"
            className="flex-1"
            disabled={stock <= 0}
            onClick={() => onAddToBag(slide)}
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            {stock <= 0 ? 'Sold out' : 'Quick Add to Bag'}
          </PillButton>
          <PillButton size="md" onClick={() => onViewProduct(slide)}>
            View →
          </PillButton>
        </div>
      </div>
    </div>
  );
};
