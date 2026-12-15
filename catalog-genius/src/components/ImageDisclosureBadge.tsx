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
    style: 'border-[#E7C68E] bg-[#FEF7EC]/95 text-[#92400E] hover:bg-[#FDEFD9]',
    dot: 'bg-[#D97706]',
    Icon: Sparkles,
  },
  AI_MODIFIED: {
    label: 'AI-modified image',
    style: 'border-[#E6C9B0] bg-[#FDF4EC]/95 text-[#7C2D12] hover:bg-[#FAE7D6]',
    dot: 'bg-[#C2410C]',
    Icon: Wand2,
  },
  SELLER_DECLARED_ORIGINAL: {
    label: 'Seller-declared original',
    style: 'border-[#D6D3CD] bg-white/95 text-[#44403C] hover:bg-[#FAF9F6]',
    dot: 'bg-[#57534E]',
    Icon: UserCheck,
  },
  AI_SUSPECTED: {
    label: 'Possible AI-generated image',
    style: 'border-[#F3B7A2] bg-[#FEF2EE]/95 text-[#9A3412] hover:bg-[#FDE2D9]',
    dot: 'bg-[#EA580C]',
    Icon: ShieldAlert,
  },
  ORIGIN_UNVERIFIED: {
    label: 'Image origin unverified',
    style: 'border-[#D6D3CD] bg-[#F7F6F2]/95 text-[#57534E] hover:bg-[#ECEAE3]',
    dot: 'bg-[#78716C]',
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
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-tight shadow-sm ${meta.style} ${className}`}
        title={label}
      >
        <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden="true" />
        <span className="truncate max-w-[120px]">{label}</span>
      </span>
    );
    if (!onClick) return content;
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`Image transparency disclosure: ${label}. Click for details.`}
        className="rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
      >
        {content}
      </button>
    );
  }

  if (!onClick) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold shadow-sm ${meta.style} ${className}`}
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
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] ${meta.style} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
      <Info className="h-2.5 w-2.5 opacity-75 shrink-0" aria-hidden="true" />
    </button>
  );
};
