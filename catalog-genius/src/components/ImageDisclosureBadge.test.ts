import { describe, expect, it } from 'vitest';
import { getCustomerDisclosureLabel, resolveDisclosureStatus } from './ImageDisclosureBadge';

describe('ImageDisclosureBadge status helpers', () => {
  it('maps all five disclosure statuses to exact customer-facing labels', () => {
    expect(getCustomerDisclosureLabel('AI_GENERATED')).toBe('AI-generated image');
    expect(getCustomerDisclosureLabel('AI_MODIFIED')).toBe('AI-modified image');
    expect(getCustomerDisclosureLabel('SELLER_DECLARED_ORIGINAL')).toBe('Seller-declared original');
    expect(getCustomerDisclosureLabel('AI_SUSPECTED')).toBe('Possible AI-generated image');
    expect(getCustomerDisclosureLabel('ORIGIN_UNVERIFIED')).toBe('Image origin unverified');
  });

  it('never assumes unannotated images are original', () => {
    expect(resolveDisclosureStatus(null, null)).toBe('ORIGIN_UNVERIFIED');
    expect(
      resolveDisclosureStatus({
        id: 'x',
        name: 'unknown.jpg',
        url: 'https://example.com/a.jpg',
        angleLabel: 'Front',
        isPrimary: true,
      })
    ).toBe('ORIGIN_UNVERIFIED');
  });
});
