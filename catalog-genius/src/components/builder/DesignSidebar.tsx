import React from 'react';
import {
  SANS_FONTS,
  SERIF_FONTS,
  StorefrontBadgeSettings,
  StorefrontDesign,
  StorefrontPalette,
  StorefrontSection,
} from '../storefront/storefrontDesign';
import { PanelSection, SelectField, ToggleSwitch } from '../ui/editorial';

const PALETTE_LABELS: Record<StorefrontPalette, string> = {
  'warm-editorial': 'Warm Editorial',
  'warm-evening': 'Warm Evening',
};

const SWATCHES: Record<StorefrontPalette, Array<{ name: string; hex: string }>> = {
  'warm-editorial': [
    { name: 'Cream', hex: '#F7F3EC' },
    { name: 'Sandstone', hex: '#EFE8DC' },
    { name: 'Espresso', hex: '#2A211B' },
    { name: 'Burnt Terracotta', hex: '#B85332' },
    { name: 'Brushed Gold', hex: '#B89352' },
  ],
  'warm-evening': [
    { name: 'Espresso', hex: '#1E1814' },
    { name: 'Walnut', hex: '#342B24' },
    { name: 'Cream', hex: '#F7F3EC' },
    { name: 'Burnt Terracotta', hex: '#B85332' },
    { name: 'Brushed Gold', hex: '#C8A464' },
  ],
};

const BADGE_TOGGLES: Array<{ key: keyof StorefrontBadgeSettings; label: string; hint: string }> = [
  {
    key: 'sellerDeclared',
    label: 'Seller-Declared Original',
    hint: 'Gold badge on photos the seller declared as original.',
  },
  {
    key: 'aiVerification',
    label: 'AI Verification Badge',
    hint: 'The screening result on the hero and product pages. Results that need review always show.',
  },
  {
    key: 'contentVerified',
    label: 'Content-Verified Studio',
    hint: 'The strip under the hero.',
  },
  {
    key: 'ledgerSeal',
    label: 'Provenance Ledger Seal',
    hint: 'The seal on product pages and the Ledger link in the header.',
  },
];

export const SECTION_LABELS: Record<StorefrontSection, string> = {
  header: 'Header',
  hero: 'Hero Showcase',
  product: 'Product Detail',
  ledger: 'Provenance Ledger',
  footer: 'Footer',
};

interface DesignSidebarProps {
  design: StorefrontDesign;
  onChange: (patch: Partial<StorefrontDesign>) => void;
  activeSection: StorefrontSection;
  onSelectSection: (section: StorefrontSection) => void;
}

export const DesignSidebar: React.FC<DesignSidebarProps> = ({
  design,
  onChange,
  activeSection,
  onSelectSection,
}) => (
  <aside aria-label="Design and theme editor" className="bg-surface xl:overflow-y-auto xl:border-r xl:border-line">
    <PanelSection title="Theme & palette">
      <SelectField<StorefrontPalette>
        label="Theme"
        value={design.palette}
        onChange={(palette) => onChange({ palette })}
        options={(Object.keys(PALETTE_LABELS) as StorefrontPalette[]).map((value) => ({
          value,
          label: `${PALETTE_LABELS[value]}${value === design.palette ? ' (Active)' : ''}`,
        }))}
      />
      <ul className="space-y-2">
        {SWATCHES[design.palette].map((swatch) => (
          <li key={swatch.name} className="flex items-center gap-2.5 text-[13px]">
            <span
              className="h-5 w-5 shrink-0 rounded-full border border-line-strong"
              style={{ backgroundColor: swatch.hex }}
              aria-hidden="true"
            />
            <span className="flex-1">{swatch.name}</span>
            <span className="font-mono text-[11px] text-muted">{swatch.hex}</span>
          </li>
        ))}
      </ul>
    </PanelSection>

    <PanelSection title="Typography">
      <SelectField
        label="Primary serif"
        value={design.serif}
        onChange={(serif) => onChange({ serif })}
        options={SERIF_FONTS.map((f) => ({ value: f, label: f }))}
      />
      <SelectField
        label="Body sans-serif"
        value={design.sans}
        onChange={(sans) => onChange({ sans })}
        options={SANS_FONTS.map((f) => ({ value: f, label: f }))}
      />
    </PanelSection>

    <PanelSection title="AI provenance badges">
      <div>
        {BADGE_TOGGLES.map(({ key, label, hint }) => (
          <ToggleSwitch
            key={key}
            label={label}
            hint={hint}
            checked={design.badges[key]}
            onChange={(on) => onChange({ badges: { ...design.badges, [key]: on } })}
          />
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted">
        AI-generated, AI-modified and unverified labels always show to shoppers.
      </p>
    </PanelSection>

    <PanelSection title="Section tree">
      <ul className="-mx-2 space-y-0.5">
        {(Object.keys(SECTION_LABELS) as StorefrontSection[]).map((section) => {
          const active = section === activeSection;
          return (
            <li key={section}>
              <button
                type="button"
                aria-current={active}
                onClick={() => onSelectSection(section)}
                className={`w-full rounded-full px-3 py-1.5 text-left text-[13px] transition ${
                  active ? 'bg-sandstone font-medium text-espresso' : 'text-muted hover:text-espresso'
                }`}
              >
                {SECTION_LABELS[section]}
                {active && ' (Active)'}
              </button>
            </li>
          );
        })}
      </ul>
    </PanelSection>
  </aside>
);
