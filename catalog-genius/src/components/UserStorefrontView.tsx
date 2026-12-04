import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Minus,
  PackageCheck,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatCents } from '../api/client';
import { AuthUser, Order, ProductListing } from '../types/catalog';
import { StatusBadge } from './StatusBadge';

interface UserStorefrontViewProps {
  user: AuthUser;
  products: ProductListing[];
  orders: Order[];
  isAdminPreview?: boolean;
  onOrderPlaced: (order: Order) => void;
  onToast: (msg: string) => void;
}

interface CartEntry {
  product: ProductListing;
  quantity: number;
}

export const UserStorefrontView: React.FC<UserStorefrontViewProps> = ({
  user,
  products,
  orders,
  isAdminPreview = false,
  onOrderPlaced,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'shop' | 'orders'>('shop');
  const [search, setSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<ProductListing | null>(null);
  const [detailPhotoIdx, setDetailPhotoIdx] = useState(0);
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [shippingName, setShippingName] = useState(user.displayName);
  const [shippingAddress, setShippingAddress] = useState('');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const visibleProducts = useMemo(() => {
    return products.filter((p) => {
      if (p.isPublished === false) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        p.generatedTitle.toLowerCase().includes(q) ||
        p.generatedCategory.toLowerCase().includes(q) ||
        p.generatedTags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [products, search]);

  const getPriceCents = (p: ProductListing) => {
    if (typeof p.priceCents === 'number' && p.priceCents > 0) return p.priceCents;
    const num = Number(String(p.askingPrice || '').replace(/[^0-9.]/g, ''));
    return Number.isFinite(num) ? Math.round(num * 100) : 0;
  };

  const addToCart = (product: ProductListing) => {
    const stock = product.stockQty ?? 1;
    if (stock <= 0) return;

    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        if (existing.quantity >= stock) {
          onToast(`Maximum available stock (${stock}) already in cart.`);
          return prev;
        }
        return prev.map((c) =>
          c.product.id === product.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    onToast(`Added "${product.generatedTitle.slice(0, 32)}…" to cart.`);
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.product.id !== productId) return c;
          const maxStock = c.product.stockQty ?? 1;
          const nextQty = Math.min(maxStock, c.quantity + delta);
          return { ...c, quantity: nextQty };
        })
        .filter((c) => c.quantity > 0)
    );
  };

  const cartCount = cart.reduce((sum, c) => sum + c.quantity, 0);
  const cartTotalCents = cart.reduce(
    (sum, c) => sum + getPriceCents(c.product) * c.quantity,
    0
  );

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);
    setIsCheckingOut(true);

    try {
      const order = await api.placeOrder({
        items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        shippingName: shippingName.trim(),
        shippingAddress: shippingAddress.trim(),
      });
      setCart([]);
      setShippingAddress('');
      setIsCartOpen(false);
      setSubTab('orders');
      onOrderPlaced(order);
      onToast(`Order ${order.id} confirmed!`);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Storefront Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-card">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              {isAdminPreview ? 'Storefront Buyer View (Preview)' : 'Curated Marketplace'}
            </h1>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 border border-indigo-200">
              Read-Only Catalog &amp; Checkout
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600">
            Browse verified published listings, inspect item details, and purchase directly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setSubTab('shop')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === 'shop' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              Products ({visibleProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                subTab === 'orders' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
              My Orders ({orders.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
            Cart ({cartCount})
            {cartCount > 0 && (
              <span className="rounded-md bg-indigo-500 px-1.5 py-0.5 text-[11px]">
                {formatCents(cartTotalCents)}
              </span>
            )}
          </button>
        </div>
      </div>

      {subTab === 'shop' ? (
        <>
          {/* Search */}
          <div className="relative max-w-md">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products, categories, or tags…"
              aria-label="Search storefront products"
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-800 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
            />
          </div>

          {/* Product Grid */}
          {visibleProducts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
              <ShoppingBag className="mx-auto mb-2 h-8 w-8 text-slate-400" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">No published products match</p>
              <p className="mt-1 text-xs text-slate-500">
                Try clearing your search or check back soon.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleProducts.map((product) => {
                const cover = product.images.find((i) => i.isPrimary) || product.images[0];
                const stock = product.stockQty ?? 1;
                const priceCents = getPriceCents(product);

                return (
                  <article
                    key={product.id}
                    className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card transition hover:shadow-elevated"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct(product);
                        setDetailPhotoIdx(0);
                      }}
                      className="relative h-52 w-full bg-slate-50 text-left focus:outline-none"
                    >
                      {cover ? (
                        <img
                          src={cover.url}
                          alt={product.generatedTitle}
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-slate-400">
                          No photo
                        </div>
                      )}
                      <span
                        className={`absolute right-3 top-3 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-sm ${
                          stock > 0
                            ? 'bg-white/95 text-slate-800 border border-slate-200'
                            : 'bg-rose-600 text-white'
                        }`}
                      >
                        {stock > 0 ? `${stock} in stock` : 'Sold out'}
                      </span>
                    </button>

                    <div className="flex flex-1 flex-col p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <StatusBadge status={product.authenticity.status} size="sm" />
                        <span className="text-base font-extrabold text-slate-900">
                          {formatCents(priceCents)}
                        </span>
                      </div>

                      <h2 className="line-clamp-2 text-sm font-bold text-slate-900">
                        {product.generatedTitle}
                      </h2>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {product.generatedCategory}
                      </p>

                      <div className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-3 mt-4">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProduct(product);
                            setDetailPhotoIdx(0);
                          }}
                          className="flex-1 rounded-xl border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          disabled={stock <= 0}
                          onClick={() => addToCart(product)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                          {stock > 0 ? 'Add to Cart' : 'Unavailable'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* My Orders Tab */
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
              <PackageCheck className="mx-auto mb-2 h-8 w-8 text-slate-400" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">No purchases yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Add any published item to your cart to place an order.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('shop')}
                className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Browse Products
              </button>
            </div>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">Order {order.id}</p>
                    <p className="text-xs text-slate-500">
                      Placed {new Date(order.createdAt).toLocaleString()} • Ship to{' '}
                      {order.shippingName} ({order.shippingAddress})
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-bold text-emerald-800">
                      {order.status}
                    </span>
                    <span className="text-base font-extrabold text-slate-900">
                      {formatCents(order.totalCents)}
                    </span>
                  </div>
                </div>

                <ul className="divide-y divide-slate-100">
                  {order.items.map((item, idx) => (
                    <li key={idx} className="flex items-center justify-between py-2 text-xs">
                      <div className="flex items-center gap-3">
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt=""
                            className="h-10 w-10 rounded-lg border border-slate-200 object-contain bg-slate-50"
                          />
                        )}
                        <div>
                          <p className="font-semibold text-slate-900">{item.title}</p>
                          <p className="text-slate-500">
                            Qty {item.quantity} × {formatCents(item.unitPriceCents)}
                          </p>
                        </div>
                      </div>
                      <span className="font-bold text-slate-800">
                        {formatCents(item.lineTotalCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </div>
      )}

      {/* Read-Only Product Detail Modal */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <span className="text-xs font-semibold text-slate-500 truncate">
                {selectedProduct.generatedCategory}
              </span>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                aria-label="Close product details"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 grid grid-cols-1 gap-6 md:grid-cols-12">
              <div className="md:col-span-5 space-y-3">
                <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  {selectedProduct.images[detailPhotoIdx] ? (
                    <img
                      src={selectedProduct.images[detailPhotoIdx].url}
                      alt={selectedProduct.images[detailPhotoIdx].angleLabel}
                      className="h-72 w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-72 items-center justify-center text-xs text-slate-400">
                      No photo
                    </div>
                  )}
                  {selectedProduct.images.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setDetailPhotoIdx(
                            (prev) =>
                              (prev - 1 + selectedProduct.images.length) %
                              selectedProduct.images.length
                          )
                        }
                        aria-label="Previous photo"
                        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 shadow"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDetailPhotoIdx((prev) => (prev + 1) % selectedProduct.images.length)
                        }
                        aria-label="Next photo"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-1.5 shadow"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="md:col-span-7 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge status={selectedProduct.authenticity.status} />
                  <span className="text-xs font-semibold text-slate-600">
                    {(selectedProduct.stockQty ?? 1) > 0
                      ? `${selectedProduct.stockQty} available`
                      : 'Out of stock'}
                  </span>
                </div>

                <h2 className="text-xl font-bold text-slate-900">
                  {selectedProduct.generatedTitle}
                </h2>
                <p className="text-2xl font-extrabold text-slate-900">
                  {formatCents(getPriceCents(selectedProduct))}
                </p>

                <div className="whitespace-pre-line rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                  {selectedProduct.generatedDescription}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {selectedProduct.attributes.map((attr) => (
                    <div
                      key={attr.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                    >
                      <span className="text-slate-500">{attr.key}</span>
                      <span className="font-semibold text-slate-900">{attr.value}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-100/80 p-3 text-[11px] text-slate-700 flex items-start gap-2">
                  <Info className="h-4 w-4 shrink-0 text-slate-600 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Screening note:</strong> Automated AI screening is not a guarantee or
                    certificate of authenticity.
                  </span>
                </div>

                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={(selectedProduct.stockQty ?? 1) <= 0}
                    onClick={() => {
                      addToCart(selectedProduct);
                      setSelectedProduct(null);
                      setIsCartOpen(true);
                    }}
                    className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500"
                  >
                    {(selectedProduct.stockQty ?? 1) > 0
                      ? 'Add to Cart & Checkout'
                      : 'Currently Sold Out'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Cart & Checkout Drawer */}
      {isCartOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping cart"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-elevated">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">Your Cart ({cartCount})</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                aria-label="Close cart"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {cart.length === 0 ? (
                <div className="py-16 text-center text-xs text-slate-500">
                  Your cart is empty. Browse products to add items.
                </div>
              ) : (
                <>
                  <ul className="space-y-3">
                    {cart.map(({ product, quantity }) => {
                      const cover =
                        product.images.find((i) => i.isPrimary) || product.images[0];
                      const unitCents = getPriceCents(product);
                      return (
                        <li
                          key={product.id}
                          className="flex items-center gap-3 rounded-xl border border-slate-200 p-3"
                        >
                          {cover && (
                            <img
                              src={cover.url}
                              alt=""
                              className="h-14 w-14 rounded-lg border border-slate-100 object-contain bg-slate-50 shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {product.generatedTitle}
                            </p>
                            <p className="text-xs font-semibold text-indigo-700 mt-0.5">
                              {formatCents(unitCents)}
                            </p>
                            <div className="mt-2 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, -1)}
                                aria-label="Decrease quantity"
                                className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="text-xs font-bold">{quantity}</span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, 1)}
                                aria-label="Increase quantity"
                                className="rounded border border-slate-200 p-1 hover:bg-slate-100"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, -quantity)}
                                aria-label="Remove from cart"
                                className="ml-auto text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <form id="checkout-form" onSubmit={handleCheckout} className="space-y-3 border-t border-slate-200 pt-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Shipping Details
                    </h3>
                    {checkoutError && (
                      <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                        {checkoutError}
                      </p>
                    )}
                    <div>
                      <label htmlFor="ship-name" className="mb-1 block text-xs font-semibold text-slate-700">
                        Recipient Name
                      </label>
                      <input
                        id="ship-name"
                        type="text"
                        required
                        value={shippingName}
                        onChange={(e) => setShippingName(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="ship-addr" className="mb-1 block text-xs font-semibold text-slate-700">
                        Shipping Address
                      </label>
                      <textarea
                        id="ship-addr"
                        required
                        rows={2}
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        placeholder="Street, City, State, ZIP"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </form>
                </>
              )}
            </div>

            {cart.length > 0 && (
              <div className="border-t border-slate-200 bg-slate-50 p-5 space-y-3">
                <div className="flex items-center justify-between text-sm font-extrabold text-slate-900">
                  <span>Order Total</span>
                  <span>{formatCents(cartTotalCents)}</span>
                </div>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={isCheckingOut}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {isCheckingOut ? 'Placing Order…' : 'Complete Purchase'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
