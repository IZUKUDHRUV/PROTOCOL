import React from 'react';
import { HelpCircle, Info, ShieldAlert, Sparkles, UserCheck, Wand2 } from 'lucide-react';
import { DisclosureStatusCode, ProductImage, PublicImageDisclosure } from '../types/catalog';

interface ImageDisclosureBadgeProps {
  image?: ProductImage | null;
  disclosure?: PublicImageDisclosure | null;
  compact?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
}

const BADGE_STYLES: Record<
  DisclosureStatusCode,
  { label: string; style: string; dot: string; Icon: React.FC<{ className?: string }> }
> = {
  AI_GENERATED: {
    label: 'AI-generated image',
    style: 'keep-dark-pill border-[#444444] bg-[#111111]/95 text-[#FDE68A] hover:border-white',
    dot: 'bg-[#F59E0B]',
    Icon: Sparkles,
  },
  AI_MODIFIED: {
    label: 'AI-modified image',
    style: 'keep-dark-pill border-[#444444] bg-[#111111]/95 text-[#FDBA74] hover:border-white',
    dot: 'bg-[#EA580C]',
    Icon: Wand2,
  },
  SELLER_DECLARED_ORIGINAL: {
    label: 'Seller-declared original',
    style: 'keep-dark-pill border-[#333333] bg-[#111111]/95 text-[#F4F4F5] hover:border-white',
    dot: 'bg-[#10B981]',
    Icon: UserCheck,
  },
  AI_SUSPECTED: {
    label: 'Possible AI-generated image',
    style: 'keep-dark-pill border-[#52302B] bg-[#1A100E]/95 text-[#FCA5A5] hover:border-white',
    dot: 'bg-[#EF4444]',
    Icon: ShieldAlert,
  },
  ORIGIN_UNVERIFIED: {
    label: 'Image origin unverified',
    style: 'keep-dark-pill border-[#333333] bg-[#111111]/95 text-[#D4D4D8] hover:border-white',
    dot: 'bg-[#8E8E93]',
    Icon: HelpCircle,
  },
};

export function resolveDisclosureStatus(
  image?: ProductImage | null,
  disclosure?: PublicImageDisclosure | null
): DisclosureStatusCode {
  const explicit = disclosure?.disclosureStatus || image?.disclosure?.disclosureStatus;
  if (explicit && BADGE_STYLES[explicit]) return explicit;
  return 'ORIGIN_UNVERIFIED';
}

export function getCustomerDisclosureLabel(status: DisclosureStatusCode): string {
  return BADGE_STYLES[status]?.label || BADGE_STYLES.ORIGIN_UNVERIFIED.label;
}

export const ImageDisclosureBadge: React.FC<ImageDisclosureBadgeProps> = ({
  image,
  disclosure,
  compact = false,
  onClick,
  className = '',
}) => {
  const status = resolveDisclosureStatus(image, disclosure);
  const meta = BADGE_STYLES[status];
  const label = disclosure?.customerLabel || image?.disclosure?.customerLabel || meta.label;
  const Icon = meta.Icon;

  if (compact) {
    const content = (
      <span
        className={`inline-flex items-center gap-1.5 rounded-none border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] leading-tight transition ${meta.style} ${className}`}
        title={label}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
        <span className="truncate max-w-[125px]">{label}</span>
      </span>
    );
    if (!onClick) return content;
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`Image transparency disclosure: ${label}. Click for details.`}
        className="rounded-none text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        {content}
      </button>
    );
  }

  if (!onClick) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-none border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.06em] ${meta.style} ${className}`}
      >
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Image transparency disclosure: ${label}. Click for details.`}
      className={`inline-flex items-center gap-1.5 rounded-none border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.06em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${meta.style} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
      <Info className="h-2.5 w-2.5 opacity-75 shrink-0" aria-hidden="true" />
    </button>
  );
};
