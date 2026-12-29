import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductListing } from '../../types/catalog';
import { getCompareAtCents, getDiscountPercent } from './storefrontHelpers';
import { loadBag, productIdFromPath, productPath, saveBag } from './storefrontSession';

const product = (id: string, more = {}) => ({ id, askingPrice: '₹100', priceCents: 10000, stockQty: 3, ...more }) as ProductListing;

describe('the bag after a refresh', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  });

  it('comes back for the same shopper only, with the stock of today', () => {
    saveBag('asha', [{ productId: 'a', quantity: 5 }, { productId: 'gone', quantity: 1 }, { productId: 'sold', quantity: 1 }]);
    const products = [product('a'), product('sold', { stockQty: 0 })];
    expect(loadBag('asha', products).map((l) => [l.product.id, l.quantity])).toEqual([['a', 3]]);
    expect(loadBag('ravi', products)).toEqual([]);
  });

  it('starts empty when the saved bag is damaged', () => {
    store.set('cg_bag_asha', '{oops');
    expect(loadBag('asha', [product('a')])).toEqual([]);
  });
});

it('gives every product its own address', () => {
  expect(productIdFromPath(productPath('a/b ü'))).toBe('a/b ü');
  expect([productIdFromPath('/'), productIdFromPath('/products/'), productIdFromPath('/products/%')]).toEqual([null, null, null]);
});

it('crosses out only a price that the seller entered', () => {
  expect(getCompareAtCents(product('a', { suggestedPriceRange: '₹150 - ₹200' }))).toBeNull();
  expect(getCompareAtCents(product('a', { compareAtPriceCents: 9000 }))).toBeNull();
  expect(getDiscountPercent(product('a', { compareAtPriceCents: 20000 }))).toBe(50);
});
