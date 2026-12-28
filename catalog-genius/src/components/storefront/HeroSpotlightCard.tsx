import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { formatCents } from '../../api/client';
import { ProductImage, ProductListing } from '../../types/catalog';
import { ImageDisclosureBadge } from '../ImageDisclosureBadge';
import { getPriceCents } from './storefrontHelpers';

interface HeroSpotlightCardProps {
  slides: ProductListing[];
  activeIdx: number;
  onChangeIdx: (idx: number) => void;
  onViewProduct: (product: ProductListing) => void;
  onAddToBag: (product: ProductListing) => void;
  onOpenDisclosure: (product: ProductListing, image: ProductImage) => void;
}

function getGroundedAiHighlight(product: ProductListing): string {
  const firstHighlight = product.highlights?.[0]?.trim();
  if (firstHighlight) return firstHighlight.slice(0, 96);
  const shortDesc = product.shortDescription?.trim();
  if (shortDesc) return shortDesc.slice(0, 96);
  const cat = product.generatedCategory?.split('>').pop()?.trim() || 'Featured item';
  const stock = product.stockQty ?? 1;
  return `${cat} · ${stock > 0 ? `${stock} in stock` : 'Currently sold out'}`;
}

export const HeroSpotlightCard: React.FC<HeroSpotlightCardProps> = ({
  slides,
  activeIdx,
  onChangeIdx,
  onViewProduct,
  onAddToBag,
  onOpenDisclosure,
}) => {
  const [tilt, setTilt] = useState({ rotateX: 0, rotateY: 0 });

  if (slides.length === 0) {
    return (
      <div className="flex h-[380px] sm:h-[460px] items-center justify-center rounded-2xl border border-[var(--cg-border)] bg-[var(--cg-surface)] p-6 text-center text-sm text-[var(--cg-text-muted)]">
        Publish products in Admin to showcase featured spotlight items.
      </div>
    );
  }

  const safeIdx = activeIdx % slides.length;
  const slide = slides[safeIdx];
  const img = slide.images.find((i) => i.isPrimary) || slide.images[0];
  const stock = slide.stockQty ?? 1;
  const aiHighlight = getGroundedAiHighlight(slide);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rotateX: -(py * 7), rotateY: px * 7 });
  };

  const handleMouseLeave = () => {
    setTilt({ rotateX: 0, rotateY: 0 });
  };

  return (
    <motion.div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      animate={{ rotateX: tilt.rotateX, rotateY: tilt.rotateY }}
      transition={{ type: 'spring', stiffness: 220, damping: 22 }}
      style={{ perspective: 1000, transformStyle: 'preserve-3d' }}
      className="flex flex-col overflow-hidden rounded-2xl border border-[var(--cg-border)] bg-[var(--cg-surface)] shadow-sm"
    >
      {/* Top Studio Stage (Clean Light/Dark Canvas — No Muddy Black Fade) */}
      <div className="relative h-[260px] sm:h-[310px] w-full overflow-hidden bg-[var(--cg-surface-subtle)] border-b border-[var(--cg-border)]">
        {/* Top-Left Animated Progress Slide Pills */}
        {slides.length > 1 && (
          <div className="absolute left-3.5 top-3.5 z-20 flex items-center gap-1.5">
            {slides.map((s, idx) => {
              const active = idx === safeIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Show spotlight product ${idx + 1}`}
                  onClick={() => onChangeIdx(idx)}
                  className={`relative h-1.5 overflow-hidden rounded-full transition-all duration-300 ${
                    active ? 'w-9 bg-[var(--cg-border-strong)]' : 'w-2 bg-[var(--cg-border)] hover:bg-[var(--cg-border-strong)]'
                  }`}
                >
                  {active && (
                    <motion.span
                      key={`progress-${slide.id}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 5.5, ease: 'linear' }}
                      style={{ transformOrigin: '0% 50%', backgroundColor: 'var(--cg-accent)' }}
                      className="block h-full w-full rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Top-Right Crisp Theme-Aware Prev/Next Controls */}
        {slides.length > 1 && (
          <div className="absolute right-3.5 top-3.5 z-20 flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous spotlight slide"
              onClick={() => onChangeIdx((safeIdx - 1 + slides.length) % slides.length)}
              className="cg-btn inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cg-border-strong)] bg-[var(--cg-surface)] text-[var(--cg-text)] hover:border-[var(--cg-accent)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next spotlight slide"
              onClick={() => onChangeIdx((safeIdx + 1) % slides.length)}
              className="cg-btn inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--cg-border-strong)] bg-[var(--cg-surface)] text-[var(--cg-text)] hover:border-[var(--cg-accent)]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Smooth Spring-Floating Product Photography */}
        <AnimatePresence mode="wait">
          <motion.div
            key={slide.id}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 1.03, y: -10 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            className="flex h-full w-full items-center justify-center p-6 pt-12 pb-12"
          >
            {img && (
              <motion.img
                src={img.url}
                alt={slide.generatedTitle}
                animate={{ y: [0, -5, 0] }}
                transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
                className="h-full max-h-[220px] w-full object-contain drop-shadow-md"
              />
            )}
          </motion.div>
        </AnimatePresence>

        {/* Feature 1: Live Per-Image AI Disclosure Pill */}
        {img && (
          <div className="absolute bottom-3 left-3.5 z-20">
            <ImageDisclosureBadge
              image={img}
              compact
              onClick={(e) => {
                e.stopPropagation();
                onOpenDisclosure(slide, img);
              }}
            />
          </div>
        )}
      </div>

      {/* Bottom Clean Elevated Dock (No Truncated Text Over Image) */}
      <div className="p-4 sm:p-5 space-y-3 bg-[var(--cg-surface)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold text-[var(--cg-accent)]">
              FEATURED · {formatCents(getPriceCents(slide))}
            </p>
            <h3 className="mt-0.5 text-sm sm:text-base font-bold text-[var(--cg-text)] line-clamp-2 leading-snug">
              {slide.generatedTitle}
            </h3>
          </div>
        </div>

        {/* Feature 2: Grounded AI Quick Insight Strip */}
        <div className="flex items-center gap-2 rounded-lg border border-[var(--cg-border)] bg-[var(--cg-surface-subtle)] px-3 py-2 text-xs text-[var(--cg-text-muted)]">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--cg-accent)]" aria-hidden="true" />
          <span className="truncate font-medium text-[var(--cg-text)]">{aiHighlight}</span>
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            disabled={stock <= 0}
            onClick={() => onAddToBag(slide)}
            className="cg-btn flex-1 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-[10px] bg-[var(--cg-accent)] px-4 py-2 text-xs font-semibold text-[var(--cg-text-on-accent)] hover:opacity-90 disabled:opacity-50"
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            {stock <= 0 ? 'Sold Out' : 'Quick Add to Bag'}
          </button>
          <button
            type="button"
            onClick={() => onViewProduct(slide)}
            className="cg-btn inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[10px] border border-[var(--cg-border-strong)] bg-[var(--cg-surface)] px-4 py-2 text-xs font-semibold text-[var(--cg-text)] hover:border-[var(--cg-accent)]"
          >
            View
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </motion.div>
  );
};
