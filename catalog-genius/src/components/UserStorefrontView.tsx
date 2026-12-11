import React, { useEffect, useMemo, useState } from 'react';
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
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatCents } from '../api/client';
import { AuthUser, Order, ProductImage, ProductListing, ProductReview } from '../types/catalog';
import { AssistantAction, CustomerAssistantWidget } from './CustomerAssistantWidget';
import { ImageDisclosureBadge, resolveDisclosureStatus } from './ImageDisclosureBadge';
import { ImageDisclosureModal } from './ImageDisclosureModal';
import { StatusBadge } from './StatusBadge';

interface UserStorefrontViewProps {
  user: AuthUser;
  products: ProductListing[];
  orders: Order[];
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
  const [disclosureTarget, setDisclosureTarget] = useState<{
    productId: string;
    productTitle: string;
    image: ProductImage;
  } | null>(null);
  const [productReviews, setProductReviews] = useState<ProductReview[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  useEffect(() => {
    if (!selectedProduct) {
      setProductReviews([]);
      return;
    }
    let cancelled = false;
    setReviewsLoading(true);
    api
      .listReviews(selectedProduct.id)
      .then((list) => {
        if (!cancelled) setProductReviews(list);
      })
      .catch(() => {
        if (!cancelled) setProductReviews([]);
      })
      .finally(() => {
        if (!cancelled) setReviewsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProduct]);

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct || !reviewComment.trim() || isSubmittingReview) return;
    setIsSubmittingReview(true);
    try {
      const created = await api.createReview(selectedProduct.id, {
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      setProductReviews((prev) => [created, ...prev]);
      setReviewComment('');
      setReviewRating(5);
      onToast('Thank you! Your review has been published.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setIsSubmittingReview(false);
    }
  };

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
          onToast(`Maximum available stock (${stock}) already in bag.`);
          return prev;
        }
        return prev.map((c) =>
          c.product.id === product.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    onToast(`Added "${product.generatedTitle.slice(0, 32)}…" to bag.`);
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
      onToast(`Order ${order.id} confirmed.`);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Storefront Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E2DC] pb-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#1C1917]">Storefront Catalog</h1>
          <p className="mt-0.5 text-xs text-[#57534E]">
            Browse published items, review specifications, and place an order.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 w-full sm:w-auto">
          <div className="flex rounded-lg border border-[#E5E2DC] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('shop')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                subTab === 'shop'
                  ? 'bg-[#1C1917] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              Products ({visibleProducts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                subTab === 'orders'
                  ? 'bg-[#1C1917] text-white'
                  : 'text-[#57534E] hover:text-[#1C1917]'
              }`}
            >
              <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
              My Orders ({orders.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143628]"
          >
            <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
            Bag ({cartCount})
            {cartCount > 0 && (
              <span className="font-mono text-[11px] opacity-90">
                • {formatCents(cartTotalCents)}
              </span>
            )}
          </button>
        </div>
      </div>

      {subTab === 'shop' ? (
        <>
          <div className="relative max-w-md">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A29E]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products, categories, or tags…"
              aria-label="Search storefront products"
              className="w-full rounded-lg border border-[#D6D3CD] bg-white py-2 pl-9 pr-4 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none focus:ring-1 focus:ring-[#1B4332]"
            />
          </div>

          {visibleProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D6D3CD] bg-white py-16 text-center">
              <ShoppingBag className="mx-auto mb-2 h-8 w-8 text-[#A8A29E]" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#1C1917]">No published products yet</p>
              <p className="mt-1 text-xs text-[#57534E]">
                Check back once items are published to the catalog.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleProducts.map((product) => {
                const cover = product.images.find((i) => i.isPrimary) || product.images[0];
                const stock = product.stockQty ?? 1;
                const priceCents = getPriceCents(product);
                const distinctStatuses = new Set(
                  product.images.map((img) => resolveDisclosureStatus(img))
                );
                const hasMixedOrigins = product.images.length > 1 && distinctStatuses.size > 1;

                return (
                  <article
                    key={product.id}
                    className="flex flex-col overflow-hidden rounded-xl border border-[#E5E2DC] bg-white shadow-card transition hover:border-[#C8C3BA]"
                  >
                    <div className="relative h-52 w-full bg-[#FAF9F6] border-b border-[#E5E2DC]">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProduct(product);
                          setDetailPhotoIdx(0);
                        }}
                        className="h-full w-full text-left focus:outline-none"
                      >
                        {cover ? (
                          <img
                            src={cover.url}
                            alt={product.generatedTitle}
                            className="h-full w-full object-contain p-2"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-[#A8A29E]">
                            No photo
                          </div>
                        )}
                      </button>
                      {cover && (
                        <div className="absolute bottom-2.5 left-2.5 z-10">
                          <ImageDisclosureBadge
                            image={cover}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDisclosureTarget({
                                productId: product.id,
                                productTitle: product.generatedTitle,
                                image: cover,
                              });
                            }}
                          />
                        </div>
                      )}
                      <span
                        className={`pointer-events-none absolute right-3 top-3 rounded border px-2 py-0.5 text-[11px] font-medium ${
                          stock > 0
                            ? 'bg-white text-[#44403C] border-[#E5E2DC]'
                            : 'bg-[#991B1B] text-white border-[#991B1B]'
                        }`}
                      >
                        {stock > 0 ? `${stock} in stock` : 'Sold out'}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col p-4">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <StatusBadge status={product.authenticity.status} size="sm" />
                        <span className="font-mono text-base font-semibold text-[#1C1917]">
                          {formatCents(priceCents)}
                        </span>
                      </div>

                      <h2 className="line-clamp-2 text-sm font-bold text-[#1C1917]">
                        {product.generatedTitle}
                      </h2>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-[#78716C]">
                          {product.generatedCategory}
                        </p>
                        {hasMixedOrigins && (
                          <span className="shrink-0 rounded border border-[#E5E2DC] bg-[#FAF9F6] px-1.5 py-0.5 text-[10px] font-medium text-[#57534E]">
                            {product.images.length} photos • mixed origins
                          </span>
                        )}
                      </div>

                      <div className="mt-auto flex items-center gap-2 border-t border-[#F0EDE8] pt-3 mt-4">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProduct(product);
                            setDetailPhotoIdx(0);
                          }}
                          className="flex-1 rounded-lg border border-[#D6D3CD] bg-white py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          disabled={stock <= 0}
                          onClick={() => addToCart(product)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B4332] py-2 text-xs font-semibold text-white hover:bg-[#143628] disabled:bg-[#E5E2DC] disabled:text-[#78716C]"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" />
                          {stock > 0 ? 'Add to Bag' : 'Unavailable'}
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
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D6D3CD] bg-white py-14 text-center">
              <PackageCheck className="mx-auto mb-2 h-8 w-8 text-[#A8A29E]" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#1C1917]">No purchases yet</p>
              <p className="mt-1 text-xs text-[#57534E]">
                Add any published item to your bag to place an order.
              </p>
              <button
                type="button"
                onClick={() => setSubTab('shop')}
                className="mt-4 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143628]"
              >
                Browse Products
              </button>
            </div>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EDE8] pb-3">
                  <div>
                    <p className="font-mono text-sm font-bold text-[#1C1917]">{order.id}</p>
                    <p className="text-xs text-[#57534E]">
                      {new Date(order.createdAt).toLocaleString()} • Ship to {order.shippingName} (
                      {order.shippingAddress})
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded border border-[#C2DDD0] bg-[#EFF6F2] px-2.5 py-0.5 text-xs font-semibold text-[#1B4332]">
                      {order.status}
                    </span>
                    <span className="font-mono text-base font-bold text-[#1C1917]">
                      {formatCents(order.totalCents)}
                    </span>
                  </div>
                </div>

                <ul className="divide-y divide-[#F0EDE8]">
                  {order.items.map((item, idx) => (
                    <li key={idx} className="flex items-center justify-between py-2 text-xs">
                      <div className="flex items-center gap-3">
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt=""
                            className="h-10 w-10 rounded border border-[#E5E2DC] object-contain bg-[#FAF9F6]"
                          />
                        )}
                        <div>
                          <p className="font-semibold text-[#1C1917]">{item.title}</p>
                          <p className="text-[#78716C]">
                            Qty {item.quantity} × {formatCents(item.unitPriceCents)}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono font-semibold text-[#1C1917]">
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1C1917]/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-2xl sm:rounded-xl border border-[#E5E2DC] bg-white shadow-elevated">
            <div className="flex items-center justify-between border-b border-[#E5E2DC] bg-[#FAF9F6] px-4 sm:px-5 py-3">
              <span className="text-xs font-medium text-[#57534E] truncate">
                {selectedProduct.generatedCategory}
              </span>
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                aria-label="Close product details"
                className="flex h-9 w-9 items-center justify-center rounded-md text-[#57534E] hover:bg-[#E5E2DC]/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-12">
              <div className="md:col-span-5 space-y-3">
                <div className="relative overflow-hidden rounded-lg border border-[#E5E2DC] bg-[#FAF9F6]">
                  {selectedProduct.images[detailPhotoIdx] ? (
                    <>
                      <img
                        src={selectedProduct.images[detailPhotoIdx].url}
                        alt={selectedProduct.images[detailPhotoIdx].angleLabel}
                        className="h-72 w-full object-contain p-2"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E2DC] bg-white px-3 py-2">
                        <ImageDisclosureBadge
                          image={selectedProduct.images[detailPhotoIdx]}
                          onClick={() =>
                            setDisclosureTarget({
                              productId: selectedProduct.id,
                              productTitle: selectedProduct.generatedTitle,
                              image: selectedProduct.images[detailPhotoIdx],
                            })
                          }
                        />
                        <span className="text-[11px] text-[#78716C]">
                          Photo {detailPhotoIdx + 1} of {selectedProduct.images.length}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex h-72 items-center justify-center text-xs text-[#A8A29E]">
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
                        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full border border-[#E5E2DC] bg-white p-1.5 shadow-sm"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDetailPhotoIdx((prev) => (prev + 1) % selectedProduct.images.length)
                        }
                        aria-label="Next photo"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-[#E5E2DC] bg-white p-1.5 shadow-sm"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>

                {/* Individual Image Gallery Thumbnails with per-image disclosures */}
                {selectedProduct.images.length > 1 && (
                  <div className="grid grid-cols-3 gap-2">
                    {selectedProduct.images.map((img, idx) => (
                      <div
                        key={img.id}
                        className={`overflow-hidden rounded-lg border bg-white ${
                          idx === detailPhotoIdx
                            ? 'border-[#1B4332] ring-1 ring-[#1B4332]'
                            : 'border-[#E5E2DC]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setDetailPhotoIdx(idx)}
                          className="block w-full bg-[#FAF9F6] p-1"
                        >
                          <img
                            src={img.url}
                            alt={img.angleLabel}
                            className="h-14 w-full object-contain"
                          />
                        </button>
                        <div className="border-t border-[#F0EDE8] p-1">
                          <ImageDisclosureBadge
                            image={img}
                            compact
                            onClick={() =>
                              setDisclosureTarget({
                                productId: selectedProduct.id,
                                productTitle: selectedProduct.generatedTitle,
                                image: img,
                              })
                            }
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="md:col-span-7 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge status={selectedProduct.authenticity.status} />
                  <span className="text-xs font-semibold text-[#57534E]">
                    {(selectedProduct.stockQty ?? 1) > 0
                      ? `${selectedProduct.stockQty} available`
                      : 'Out of stock'}
                  </span>
                </div>

                <h2 className="text-xl font-bold text-[#1C1917]">
                  {selectedProduct.generatedTitle}
                </h2>
                <p className="font-mono text-2xl font-bold text-[#1C1917]">
                  {formatCents(getPriceCents(selectedProduct))}
                </p>

                <div className="whitespace-pre-line rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] p-3.5 text-xs leading-relaxed text-[#44403C]">
                  {selectedProduct.generatedDescription}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {selectedProduct.attributes.map((attr) => (
                    <div
                      key={attr.id}
                      className="flex items-center justify-between rounded border border-[#E5E2DC] px-3 py-2 text-xs"
                    >
                      <span className="text-[#78716C]">{attr.key}</span>
                      <span className="font-semibold text-[#1C1917]">{attr.value}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-[#E5E2DC] bg-[#F7F6F2] p-3 text-[11px] text-[#57534E] flex items-start gap-2">
                  <Info className="h-4 w-4 shrink-0 text-[#57534E] mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>Note:</strong> Automated screening signals are informational only and do
                    not constitute a guarantee or certificate of authenticity.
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
                    className="flex-1 rounded-lg bg-[#1B4332] py-2.5 text-sm font-semibold text-white hover:bg-[#143628] disabled:bg-[#E5E2DC] disabled:text-[#78716C]"
                  >
                    {(selectedProduct.stockQty ?? 1) > 0
                      ? 'Add to Bag & Checkout'
                      : 'Currently Sold Out'}
                  </button>
                </div>

                {/* Customer Reviews Section */}
                <div className="border-t border-[#E5E2DC] pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
                      Customer Reviews ({productReviews.length})
                    </h3>
                    {productReviews.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#1C1917]">
                        <Star className="h-3.5 w-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                        {(
                          productReviews.reduce((s, r) => s + r.rating, 0) /
                          productReviews.length
                        ).toFixed(1)}{' '}
                        / 5
                      </span>
                    )}
                  </div>

                  <form
                    onSubmit={handleSubmitReview}
                    className="rounded-lg border border-[#E5E2DC] bg-[#FAF9F6] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#1C1917]">
                        Leave a review
                      </span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setReviewRating(star)}
                            aria-label={`Rate ${star} stars`}
                            className="p-0.5"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                star <= reviewRating
                                  ? 'fill-[#F59E0B] text-[#F59E0B]'
                                  : 'text-[#D6D3CD]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Share feedback about product quality, sizing, or photos..."
                        className="min-w-0 flex-1 rounded-md border border-[#D6D3CD] bg-white px-2.5 py-1.5 text-xs focus:border-[#1B4332] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={reviewComment.trim().length < 3 || isSubmittingReview}
                        className="rounded-md bg-[#1C1917] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#292524] disabled:opacity-40"
                      >
                        {isSubmittingReview ? 'Posting...' : 'Post'}
                      </button>
                    </div>
                  </form>

                  {reviewsLoading ? (
                    <p className="text-[11px] text-[#78716C]">Loading customer reviews...</p>
                  ) : productReviews.length === 0 ? (
                    <p className="text-[11px] text-[#78716C]">
                      No customer reviews yet. Be the first to review this item.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {productReviews.map((rev) => (
                        <div
                          key={rev.id}
                          className="rounded-lg border border-[#E5E2DC] bg-white p-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#1C1917]">
                              {rev.displayName}
                              {rev.verifiedPurchase && (
                                <span className="ml-1.5 rounded bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#065F46]">
                                  Verified Buyer
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#B45309]">
                              {rev.rating}★
                            </span>
                          </div>
                          <p className="text-[#44403C]">{rev.comment}</p>
                          {rev.adminReply && (
                            <p className="rounded bg-[#EFF6F2] px-2 py-1 text-[11px] text-[#1B4332]">
                              <strong>Seller Reply:</strong> {rev.adminReply}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Bag & Checkout Drawer */}
      {isCartOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#1C1917]/40"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping bag"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-white border-l border-[#E5E2DC] shadow-elevated">
            <div className="flex items-center justify-between border-b border-[#E5E2DC] px-5 py-4">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                <h2 className="text-sm font-bold text-[#1C1917]">Shopping Bag ({cartCount})</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                aria-label="Close bag"
                className="rounded p-1 text-[#57534E] hover:bg-[#F7F6F2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {cart.length === 0 ? (
                <div className="py-16 text-center text-xs text-[#78716C]">
                  Your bag is empty. Browse products to add items.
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
                          className="flex items-center gap-3 rounded-lg border border-[#E5E2DC] p-3"
                        >
                          {cover && (
                            <img
                              src={cover.url}
                              alt=""
                              className="h-14 w-14 rounded border border-[#E5E2DC] object-contain bg-[#FAF9F6] shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-bold text-[#1C1917]">
                              {product.generatedTitle}
                            </p>
                            {cover && (
                              <div className="mt-1">
                                <ImageDisclosureBadge image={cover} compact />
                              </div>
                            )}
                            <p className="font-mono text-xs font-semibold text-[#1B4332] mt-0.5">
                              {formatCents(unitCents)}
                            </p>
                            <div className="mt-2 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, -1)}
                                aria-label="Decrease quantity"
                                className="rounded border border-[#D6D3CD] p-1 hover:bg-[#F7F6F2]"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span className="font-mono text-xs font-bold">{quantity}</span>
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, 1)}
                                aria-label="Increase quantity"
                                className="rounded border border-[#D6D3CD] p-1 hover:bg-[#F7F6F2]"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateCartQty(product.id, -quantity)}
                                aria-label="Remove from bag"
                                className="ml-auto text-[#A8A29E] hover:text-[#991B1B]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <form
                    id="checkout-form"
                    onSubmit={handleCheckout}
                    className="space-y-3 border-t border-[#E5E2DC] pt-4"
                  >
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#78716C]">
                      Shipping Details
                    </h3>
                    {checkoutError && (
                      <p className="rounded bg-[#FDF2F2] border border-[#F3C5C5] px-3 py-2 text-xs text-[#991B1B]">
                        {checkoutError}
                      </p>
                    )}
                    <div>
                      <label
                        htmlFor="ship-name"
                        className="mb-1 block text-xs font-semibold text-[#44403C]"
                      >
                        Recipient Name
                      </label>
                      <input
                        id="ship-name"
                        type="text"
                        required
                        value={shippingName}
                        onChange={(e) => setShippingName(e.target.value)}
                        className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs focus:border-[#1B4332] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="ship-addr"
                        className="mb-1 block text-xs font-semibold text-[#44403C]"
                      >
                        Shipping Address
                      </label>
                      <textarea
                        id="ship-addr"
                        required
                        rows={2}
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        placeholder="Street, City, State, ZIP"
                        className="w-full rounded-lg border border-[#D6D3CD] px-3 py-2 text-xs focus:border-[#1B4332] focus:outline-none"
                      />
                    </div>
                  </form>
                </>
              )}
            </div>

            {cart.length > 0 && (
              <div className="border-t border-[#E5E2DC] bg-[#FAF9F6] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3">
                <div className="flex items-center justify-between text-sm font-bold text-[#1C1917]">
                  <span>Total</span>
                  <span className="font-mono">{formatCents(cartTotalCents)}</span>
                </div>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={isCheckingOut}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#1B4332] py-2.5 text-sm font-semibold text-white hover:bg-[#143628] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {isCheckingOut ? 'Placing Order…' : 'Complete Purchase'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <ImageDisclosureModal
        isOpen={Boolean(disclosureTarget)}
        onClose={() => setDisclosureTarget(null)}
        productId={disclosureTarget?.productId || ''}
        productTitle={disclosureTarget?.productTitle || ''}
        image={disclosureTarget?.image || null}
      />

      <CustomerAssistantWidget
        onAction={(act: AssistantAction) => {
          if (act.type === 'open_orders') {
            setSelectedProduct(null);
            setIsCartOpen(false);
            setSubTab('orders');
          } else if (act.type === 'open_cart') {
            setSelectedProduct(null);
            setIsCartOpen(true);
          } else if (act.type === 'open_product' && act.productId) {
            const found = visibleProducts.find((p) => p.id === act.productId);
            if (found) {
              setIsCartOpen(false);
              setSelectedProduct(found);
              setDetailPhotoIdx(0);
            }
          }
        }}
      />
    </div>
  );
};
