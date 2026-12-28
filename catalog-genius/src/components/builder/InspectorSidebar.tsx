import React from 'react';
import { formatCents } from '../../api/client';
import { ProductListing } from '../../types/catalog';
import {
  getCustomerDisclosureLabel,
  isDisclosureVerified,
  resolveDisclosureStatus,
} from '../ImageDisclosureBadge';
import {
  DisclosureBadgeStyle,
  PedestalElevation,
  StorefrontDesign,
  StorefrontSection,
} from '../storefront/storefrontDesign';
import { getPriceCents } from '../storefront/storefrontHelpers';
import { PanelSection, PillButton, SelectField, ToggleSwitch } from '../ui/editorial';
import { SECTION_LABELS } from './DesignSidebar';

interface InspectorSidebarProps {
  section: StorefrontSection;
  design: StorefrontDesign;
  onChange: (patch: Partial<StorefrontDesign>) => void;
  product: ProductListing | null;
  onEditProduct: (product: ProductListing) => void;
  onOpenLedgerAdmin: () => void;
}

export const InspectorSidebar: React.FC<InspectorSidebarProps> = ({
  section,
  design,
  onChange,
  product,
  onEditProduct,
  onOpenLedgerAdmin,
}) => {
  const image = product?.images.find((i) => i.isPrimary) || product?.images[0];
  const disclosure = image
    ? `${image.disclosure?.customerLabel || getCustomerDisclosureLabel(resolveDisclosureStatus(image))}${
        isDisclosureVerified(image.disclosure) ? ', verified' : ''
      }`
    : 'No photo';
  const showsPedestal = section === 'hero' || section === 'product';

  return (
    <aside aria-label="Component inspector" className="bg-surface xl:overflow-y-auto xl:border-l xl:border-line">
      <PanelSection title="Component inspector">
        <p className="font-serif text-lg font-medium tracking-tight">{SECTION_LABELS[section]}</p>

        {(section === 'header' || section === 'footer') && (
          <label className="block space-y-1.5">
            <span className="text-xs text-muted">Store name</span>
            <input
              type="text"
              maxLength={40}
              value={design.wordmark}
              onChange={(e) => onChange({ wordmark: e.target.value })}
              className="w-full rounded-lg border border-line px-3 py-2 text-[13px] hover:border-line-strong"
            />
          </label>
        )}

        {showsPedestal && (
          <>
            <SelectField<PedestalElevation>
              label="Pedestal elevation"
              value={design.pedestal}
              onChange={(pedestal) => onChange({ pedestal })}
              options={[
                { value: 'flat', label: 'Flat' },
                { value: 'raised', label: 'Raised' },
                { value: 'floating', label: 'Floating' },
              ]}
            />
            <label className="block space-y-1.5">
              <span className="flex justify-between text-xs text-muted">
                Shadow softness
                <span className="tabular-nums">{design.shadowSoftness}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                value={design.shadowSoftness}
                disabled={design.pedestal === 'flat'}
                onChange={(e) => onChange({ shadowSoftness: Number(e.target.value) })}
                className="cg-range disabled:opacity-40"
              />
            </label>
          </>
        )}

        {section === 'ledger' && (
          <>
            <ToggleSwitch
              label="Show in storefront"
              checked={design.badges.ledgerSeal}
              onChange={(ledgerSeal) => onChange({ badges: { ...design.badges, ledgerSeal } })}
            />
            <PillButton onClick={onOpenLedgerAdmin}>Manage records</PillButton>
          </>
        )}

        {(showsPedestal || section === 'ledger') && (
          <SelectField<DisclosureBadgeStyle>
            label="AI badge style"
            value={design.badgeStyle}
            onChange={(badgeStyle) => onChange({ badgeStyle })}
            options={[
              { value: 'gold-outline', label: 'Brushed Gold Outline' },
              { value: 'gold-tint', label: 'Gold Tint' },
              { value: 'espresso', label: 'Espresso' },
            ]}
          />
        )}
      </PanelSection>

      <PanelSection title="Metadata">
        {product ? (
          <>
            <dl className="divide-y divide-line text-[13px]">
              {[
                ['Product', product.generatedTitle],
                ['Price', formatCents(getPriceCents(product))],
                ['Disclosure status', disclosure],
              ].map(([term, value]) => (
                <div key={term} className="space-y-0.5 py-2.5 first:pt-0">
                  <dt className="text-xs text-muted">{term}</dt>
                  <dd className="leading-snug">{value}</dd>
                </div>
              ))}
            </dl>
            <PillButton onClick={() => onEditProduct(product)}>Edit product</PillButton>
          </>
        ) : (
          <p className="text-[13px] text-muted">Publish a product with a photo to feature it.</p>
        )}
      </PanelSection>
    </aside>
  );
};
