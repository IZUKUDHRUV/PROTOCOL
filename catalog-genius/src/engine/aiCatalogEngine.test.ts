import { describe, expect, it } from 'vitest';
import { formatCents } from '../api/client';
import { SAMPLE_PRODUCTS } from '../data/sampleProducts';
import { generateListingFromInput } from './aiCatalogEngine';

describe('Catalog Genius AI engine', () => {
  it('uses INR pricing across sample products and formats paise cleanly', () => {
    expect(SAMPLE_PRODUCTS.every((p) => p.askingPrice.startsWith('₹'))).toBe(true);
    expect(formatCents(2199900)).toBe('₹21,999.00');
  });

  it('includes realistic sample products covering all three authenticity statuses', () => {
    const statuses = new Set(SAMPLE_PRODUCTS.map((p) => p.authenticity.status));
    expect(statuses.has('No obvious concerns')).toBe(true);
    expect(statuses.has('Needs review')).toBe(true);
    expect(statuses.has('High risk')).toBe(true);
  });

  it('generates marketplace-specific title, category, tags, and attributes', () => {
    const result = generateListingFromInput({
      productNameInput: 'Sony WH-1000XM5 Wireless Headphones',
      sellerNotes: 'Includes original retail box, authorized retailer receipt, serial S01-123456.',
      askingPrice: '$260.00',
      marketplace: 'ebay',
      tone: 'balanced',
      images: [
        { id: '1', name: 'front.jpg', url: 'data:image/png;base64,a', angleLabel: 'Front', isPrimary: true },
        { id: '2', name: 'serial.jpg', url: 'data:image/png;base64,b', angleLabel: 'Serial', isPrimary: false },
      ],
    });

    expect(result.generatedTitle.length).toBeLessThanOrEqual(80);
    expect(result.generatedCategory).toContain('Headphones');
    expect(result.generatedTags.length).toBeGreaterThan(0);
    expect(result.attributes.length).toBeGreaterThan(0);
    expect(result.authenticity.status).toBe('No obvious concerns');
  });

  it('flags high risk when stock cutout image and suspiciously low luxury price are detected', () => {
    const result = generateListingFromInput({
      productNameInput: 'Gucci Dionysus Small Shoulder Bag',
      sellerNotes: 'Gift from friend, no receipt or dustbag.',
      askingPrice: '$95.00',
      marketplace: 'poshmark',
      tone: 'concise',
      images: [
        { id: '1', name: 'stock-cutout.png', url: 'data:image/png;base64,a', angleLabel: 'Front', isPrimary: true },
      ],
    });

    expect(result.authenticity.status).toBe('High risk');
    expect(result.authenticity.signals.some((s) => s.severity === 'flag')).toBe(true);
  });
});
