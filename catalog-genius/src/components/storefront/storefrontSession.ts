import { ProductListing } from '../../types/catalog';
import { CartChoice, getSellable } from './storefrontHelpers';

interface BagLine extends CartChoice {
  productId: string;
  quantity: number;
}

const bagKey = (username: string) => `cg_bag_${username}`;

/** The saved bag with today's products. Lines that can no longer be bought are left out. */
export function loadBag(username: string, products: ProductListing[]) {
  let lines: BagLine[] = [];
  try {
    const saved = JSON.parse(localStorage.getItem(bagKey(username)) || '[]');
    if (Array.isArray(saved)) lines = saved;
  } catch {
    // A bag that cannot be read starts empty.
  }
  return lines.flatMap(({ productId, variantId, option, quantity }) => {
    const product = products.find((p) => p.id === productId);
    if (!product || (product.variants?.length && !variantId)) return [];
    const count = Math.min(getSellable(product, variantId).stock, Math.floor(Number(quantity)) || 0);
    return count > 0 ? [{ product, variantId, option, quantity: count }] : [];
  });
}

export function saveBag(username: string, lines: BagLine[]) {
  try {
    localStorage.setItem(bagKey(username), JSON.stringify(lines));
  } catch {
    // Without storage the bag lasts until the page is closed.
  }
}

export const productPath = (id: string) => `/products/${encodeURIComponent(id)}`;

/** The product that an address such as /products/abc names. */
export function productIdFromPath(pathname: string): string | null {
  const match = /^\/products\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}
