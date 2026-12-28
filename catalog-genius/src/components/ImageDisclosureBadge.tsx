import React from 'react';
import { HelpCircle, Info, ShieldAlert, Sparkles, UserCheck, Wand2 } from 'lucide-react';
import { DisclosureStatusCode, ProductImage, PublicImageDisclosure } from '../types/catalog';
import { DisclosureBadgeStyle, useStorefrontDesign } from './storefront/storefrontDesign';

interface ImageDisclosureBadgeProps {
  image?: ProductImage | null;
  disclosure?: PublicImageDisclosure | null;
  compact?: boolean;
  /** Show the badge even when the storefront design hides seller-declared badges. */
  alwaysShow?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
}

const BADGE_META: Record<
  DisclosureStatusCode,
  { label: string; style: string; dot: string; Icon: React.FC<{ className?: string }> }
> = {
  AI_GENERATED: {
    label: 'AI-generated image',
    style: 'border-terracotta bg-surface text-terracotta-deep',
    dot: 'bg-terracotta',
    Icon: Sparkles,
  },
  AI_MODIFIED: {
    label: 'AI-modified image',
    style: 'border-terracotta bg-surface text-terracotta-deep',
    dot: 'border border-terracotta bg-gold',
    Icon: Wand2,
  },
  SELLER_DECLARED_ORIGINAL: {
    label: 'Seller-declared original',
    style: '',
    dot: 'bg-gold',
    Icon: UserCheck,
  },
  AI_SUSPECTED: {
    label: 'Possible AI-generated image',
    style: 'border-danger-line bg-danger-tint text-danger',
    dot: 'bg-danger',
    Icon: ShieldAlert,
  },
  ORIGIN_UNVERIFIED: {
    label: 'Image origin unverified',
    style: 'border-line-strong bg-surface text-muted',
    dot: 'bg-muted',
    Icon: HelpCircle,
  },
};

// Brushed gold is the border and dot. Text uses the darker gold ink, which reads at 5.7:1.
const GOLD_STYLES: Record<DisclosureBadgeStyle, string> = {
  'gold-outline': 'border-gold bg-surface text-gold-ink',
  'gold-tint': 'border-gold bg-gold-tint text-gold-ink',
  espresso: 'border-espresso bg-espresso text-canvas',
};

export function resolveDisclosureStatus(
  image?: ProductImage | null,
  disclosure?: PublicImageDisclosure | null
): DisclosureStatusCode {
  const explicit = disclosure?.disclosureStatus || image?.disclosure?.disclosureStatus;
  if (explicit && BADGE_META[explicit]) return explicit;
  return 'ORIGIN_UNVERIFIED';
}

export function getCustomerDisclosureLabel(status: DisclosureStatusCode): string {
  return BADGE_META[status]?.label || BADGE_META.ORIGIN_UNVERIFIED.label;
}

/** True only when something other than the seller's own statement supports the disclosure. */
export function isDisclosureVerified(disclosure?: PublicImageDisclosure | null): boolean {
  return Boolean(disclosure?.isIndependentlySupported || disclosure?.provenanceVerified);
}

export const ImageDisclosureBadge: React.FC<ImageDisclosureBadgeProps> = ({
  image,
  disclosure,
  compact = false,
  alwaysShow = false,
  onClick,
  className = '',
}) => {
  const design = useStorefrontDesign();
  const status = resolveDisclosureStatus(image, disclosure);
  // The design can hide the seller's own claim. AI, suspected and unverified labels always show.
  if (status === 'SELLER_DECLARED_ORIGINAL' && !design.badges.sellerDeclared && !alwaysShow) return null;

  const meta = BADGE_META[status];
  const record = disclosure || image?.disclosure;
  const label = record?.customerLabel || meta.label;
  const verified = isDisclosureVerified(record);
  const Icon = meta.Icon;
  const style = status === 'SELLER_DECLARED_ORIGINAL' ? GOLD_STYLES[design.badgeStyle] : meta.style;
  const text = verified ? `${label} • Verified` : label;

  const body = (
    <>
      {compact ? (
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} aria-hidden="true" />
      ) : (
        <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      <span className="truncate">{text}</span>
      {!compact && onClick && <Info className="h-2.5 w-2.5 shrink-0 opacity-75" aria-hidden="true" />}
    </>
  );
  const shape = `inline-flex max-w-full items-center gap-1.5 rounded-full border font-medium uppercase tracking-wide leading-tight transition ${
    compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
  } ${style} ${className}`;

  if (!onClick) {
    return (
      <span className={shape} title={text}>
        {body}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      title={text}
      aria-label={`Image transparency disclosure: ${text}. Click for details.`}
      className={`${shape} hover:brightness-95`}
    >
      {body}
    </button>
  );
};
