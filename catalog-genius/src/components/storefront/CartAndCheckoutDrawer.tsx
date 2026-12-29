import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { formatCents } from '../../api/client';
import { ProductImage, ProductListing } from '../../types/catalog';
import { ImageDisclosureBadge } from '../ImageDisclosureBadge';
import { getPriceCents, SavedAddress } from './storefrontHelpers';

export interface CartEntry {
  product: ProductListing;
  quantity: number;
  selectedVariant?: string;
}

interface CartAndCheckoutDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartEntry[];
  savedAddresses: SavedAddress[];
  defaultName: string;
  isCheckingOut: boolean;
  checkoutError: string | null;
  onUpdateQty: (productId: string, delta: number) => void;
  onPlaceOrder: (payload: {
    shippingName: string;
    shippingAddress: string;
    customerEmail?: string;
  }) => Promise<void>;
  onOpenDisclosure: (product: ProductListing, image: ProductImage) => void;
}

const FREE_SHIPPING_THRESHOLD_CENTS = 299900;
const STANDARD_SHIPPING_CENTS = 14900;
const EXPRESS_SHIPPING_CENTS = 29900;

export const CartAndCheckoutDrawer: React.FC<CartAndCheckoutDrawerProps> = ({
  isOpen,
  onClose,
  cart,
  savedAddresses,
  defaultName,
  isCheckingOut,
  checkoutError,
  onUpdateQty,
  onPlaceOrder,
  onOpenDisclosure,
}) => {
  const [step, setStep] = useState<'cart' | 'shipping' | 'delivery' | 'review'>('cart');
  const [shippingName, setShippingName] = useState(defaultName);
  const [shippingAddress, setShippingAddress] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [shippingMethod, setShippingMethod] = useState<'standard' | 'express'>('standard');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [paymentChoice, setPaymentChoice] = useState<'cod' | 'upi-invoice'>('cod');

  useEffect(() => {
    if (!isOpen) {
      setStep('cart');
      return;
    }
    setShippingName((prev) => prev || defaultName);
    const defaultAddr = savedAddresses.find((a) => a.isDefault) || savedAddresses[0];
    setShippingAddress((prev) => {
      if (prev.trim() || !defaultAddr) return prev;
      return `${defaultAddr.line1}, ${defaultAddr.city} ${defaultAddr.postalCode}`;
    });
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, defaultName, savedAddresses, onClose]);

  const itemCount = cart.reduce((sum, entry) => sum + entry.quantity, 0);
  const subtotalCents = cart.reduce(
    (sum, entry) => sum + getPriceCents(entry.product) * entry.quantity,
    0
  );

  const shippingCents =
    cart.length === 0
      ? 0
      : shippingMethod === 'express'
      ? EXPRESS_SHIPPING_CENTS
      : subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
      ? 0
      : STANDARD_SHIPPING_CENTS;

  const estimatedPromoDiscountCents =
    appliedCoupon === 'WELCOME10' ? Math.round(subtotalCents * 0.1) : 0;
  const estimatedTotalCents = Math.max(0, subtotalCents + shippingCents - estimatedPromoDiscountCents);

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    if (code === 'WELCOME10') {
      setAppliedCoupon(code);
      setCouponMessage('Estimator WELCOME10 applied (-10% preview). Backend confirms catalog totals.');
    } else {
      setAppliedCoupon(null);
      setCouponMessage('Unrecognized code. Try WELCOME10.');
    }
  };

  const handleConfirmOrder = async () => {
    if (!shippingName.trim() || !shippingAddress.trim() || isCheckingOut) return;
    await onPlaceOrder({
      shippingName: shippingName.trim(),
      shippingAddress: `${shippingAddress.trim()} (${shippingMethod === 'express' ? 'Express Shipping' : 'Standard Shipping'} · ${paymentChoice === 'cod' ? 'Pay on Delivery' : 'Order Invoice'})`,
      customerEmail: customerEmail.trim() || undefined,
    });
    setStep('cart');
  };

  const progressPct =
    subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
      ? 100
      : Math.min(100, Math.round((subtotalCents / FREE_SHIPPING_THRESHOLD_CENTS) * 100));

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Shopping Bag & Checkout"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
          />

          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-line bg-canvas text-espresso shadow-lift"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-line bg-surface px-5 py-4">
              <div className="flex items-center gap-2.5">
                {step !== 'cart' && (
                  <button
                    type="button"
                    onClick={() =>
                      setStep(step === 'review' ? 'delivery' : step === 'delivery' ? 'shipping' : 'cart')
                    }
                    aria-label="Back"
                    className="rounded-full p-1 text-espresso hover:bg-sandstone"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <ShoppingBag className="h-4 w-4 text-espresso" />
                <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                  {step === 'cart'
                    ? `Shopping bag (${itemCount})`
                    : step === 'shipping'
                    ? 'Checkout: address'
                    : step === 'delivery'
                    ? 'Checkout: delivery'
                    : 'Checkout: confirm'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close shopping bag"
                className="rounded-full p-1.5 text-muted hover:bg-sandstone hover:text-espresso"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {cart.length > 0 && step === 'cart' && (
              <div className="border-b border-line bg-surface px-5 py-2.5 text-[11px]">
                <p className="text-muted">
                  {subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
                    ? 'Complimentary standard delivery unlocked.'
                    : `Add ${formatCents(FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents)} more for free delivery.`}
                </p>
                <div className="mt-1.5 h-1 w-full overflow-hidden bg-sandstone">
                  <div
                    className="h-full bg-surface transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {step !== 'cart' && (
              <div className="grid grid-cols-3 border-b border-line bg-surface px-5 py-2.5 text-[11px] uppercase tracking-widest">
                {[
                  { id: 'shipping', label: '1. ADDRESS' },
                  { id: 'delivery', label: '2. DELIVERY' },
                  { id: 'review', label: '3. CONFIRM' },
                ].map((s, idx) => {
                  const currentIdx = ['shipping', 'delivery', 'review'].indexOf(step);
                  const done = idx < currentIdx;
                  const active = idx === currentIdx;
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center justify-center gap-1 ${
                        active ? 'font-medium text-espresso' : done ? 'text-success' : 'text-muted'
                      }`}
                    >
                      {done && <Check className="h-3 w-3" />}
                      <span>{s.label}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Main Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {cart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-12 text-center space-y-3">
                  <div className="rounded-lg flex h-12 w-12 items-center justify-center border border-line bg-surface text-espresso">
                    <ShoppingBag className="h-5 w-5" />
                  </div>
                  <p className="text-xs font-medium uppercase tracking-widest text-espresso">
                    Your bag is empty
                  </p>
                  <p className="max-w-xs text-xs text-muted">
                    Browse the collection to add pieces to your bag.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-full border border-terracotta bg-terracotta px-5 py-2.5 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover transition"
                  >
                    Continue Shopping
                  </button>
                </div>
              ) : step === 'cart' ? (
                <>
                  <ul className="space-y-3">
                    {cart.map(({ product, quantity, selectedVariant }) => {
                      const cover = product.images.find((i) => i.isPrimary) || product.images[0];
                      const unitCents = getPriceCents(product);
                      const maxStock = product.stockQty ?? 0;
                      return (
                        <li
                          key={product.id}
                          className="flex gap-3.5 rounded-xl border border-line bg-surface p-3.5"
                        >
                          <div className="rounded-lg h-20 w-20 shrink-0 overflow-hidden border border-line bg-sandstone">
                            {cover ? (
                              <img
                                src={cover.url}
                                alt={product.generatedTitle}
                                className="h-full w-full object-contain p-1.5"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center text-[10px] text-muted">
                                N/A
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 flex flex-col justify-between">
                            <div>
                              <p className="truncate text-[13px] font-medium text-espresso">
                                {product.generatedTitle}
                              </p>
                              {selectedVariant && (
                                <p className="text-[11px] text-muted">
                                  Option: {selectedVariant}
                                </p>
                              )}
                              {cover && (
                                <div className="mt-1">
                                  <ImageDisclosureBadge
                                    image={cover}
                                    compact
                                    onClick={() => onOpenDisclosure(product, cover)}
                                  />
                                </div>
                              )}
                            </div>

                            <div className="mt-2 flex items-center justify-between">
                              <div className="rounded-xl inline-flex items-center border border-line bg-canvas">
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(product.id, -1)}
                                  aria-label="Decrease quantity"
                                  className="px-2 py-1 text-espresso hover:bg-sandstone"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="px-2.5 tabular-nums text-xs font-medium text-espresso">
                                  {quantity}
                                </span>
                                <button
                                  type="button"
                                  disabled={quantity >= maxStock}
                                  onClick={() => onUpdateQty(product.id, 1)}
                                  aria-label="Increase quantity"
                                  className="px-2 py-1 text-espresso hover:bg-sandstone disabled:opacity-40"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>

                              <div className="flex items-center gap-2.5">
                                <span className="tabular-nums text-xs font-medium text-espresso">
                                  {formatCents(unitCents * quantity)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(product.id, -quantity)}
                                  aria-label="Remove item"
                                  className="text-muted hover:text-danger"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <form
                    onSubmit={handleApplyCoupon}
                    className="rounded-xl border border-line bg-surface p-3.5 space-y-2"
                  >
                    <label
                      htmlFor="cart-coupon"
                      className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-widest text-muted"
                    >
                      <Tag className="h-3 w-3 text-espresso" />
                      Promo Code (WELCOME10)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="cart-coupon"
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="Enter code"
                        className="min-w-0 flex-1 rounded-full border border-line bg-paper px-3 py-1.5 text-xs text-espresso placeholder:text-muted focus:border-espresso focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-full border border-line bg-sandstone px-3.5 py-1.5 text-xs font-medium text-espresso hover:bg-terracotta hover:text-white transition"
                      >
                        Apply
                      </button>
                    </div>
                    {couponMessage && <p className="text-[11px] text-muted">{couponMessage}</p>}
                  </form>
                </>
              ) : step === 'shipping' ? (
                <div className="space-y-4 rounded-xl border border-line bg-surface p-4">
                  <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
                    Recipient &amp; Address
                  </h3>

                  {savedAddresses.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
                        Saved Addresses
                      </p>
                      <div className="grid grid-cols-1 gap-2">
                        {savedAddresses.map((addr) => (
                          <button
                            key={addr.id}
                            type="button"
                            onClick={() => {
                              setShippingName(addr.recipientName);
                              setShippingAddress(`${addr.line1}, ${addr.city} ${addr.postalCode}`);
                            }}
                            className="rounded-xl border border-line bg-canvas p-2.5 text-left text-xs hover:border-line-strong"
                          >
                            <p className="font-medium text-espresso">
                              {addr.label} · {addr.recipientName}
                            </p>
                            <p className="text-[11px] text-muted">
                              {addr.line1}, {addr.city} {addr.postalCode}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-3 text-xs">
                    <div>
                      <label htmlFor="checkout-name" className="mb-1 block text-[11px] uppercase tracking-widest text-muted">
                        Full Name
                      </label>
                      <input
                        id="checkout-name"
                        type="text"
                        required
                        value={shippingName}
                        onChange={(e) => setShippingName(e.target.value)}
                        className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso focus:border-espresso focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-email" className="mb-1 block text-[11px] uppercase tracking-widest text-muted">
                        Gmail / Email for Delivery Alerts
                      </label>
                      <input
                        id="checkout-email"
                        type="email"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="you@gmail.com (for live order & delivery updates)"
                        className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso focus:border-espresso focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-address" className="mb-1 block text-[11px] uppercase tracking-widest text-muted">
                        Delivery Address
                      </label>
                      <textarea
                        id="checkout-address"
                        rows={3}
                        required
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        placeholder="House/Flat No, Street, City, State, PIN Code"
                        className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso focus:border-espresso focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : step === 'delivery' ? (
                <div className="space-y-4 rounded-xl border border-line bg-surface p-4">
                  <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
                    Shipping &amp; Settlement Method
                  </h3>
                  <div className="space-y-2.5 text-xs">
                    <label
                      className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 ${
                        shippingMethod === 'standard' ? 'border-espresso bg-sandstone' : 'border-line'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="shippingMethod"
                          checked={shippingMethod === 'standard'}
                          onChange={() => setShippingMethod('standard')}
                          className="accent-espresso"
                        />
                        <div>
                          <p className="font-medium text-espresso">Standard Courier (3–5d)</p>
                          <p className="text-[11px] text-muted">
                            Free over {formatCents(FREE_SHIPPING_THRESHOLD_CENTS)}
                          </p>
                        </div>
                      </div>
                      <span className="tabular-nums font-medium text-espresso">
                        {subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
                          ? 'FREE'
                          : formatCents(STANDARD_SHIPPING_CENTS)}
                      </span>
                    </label>

                    <label
                      className={`flex cursor-pointer items-center justify-between rounded-lg border p-3 ${
                        shippingMethod === 'express' ? 'border-espresso bg-sandstone' : 'border-line'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="shippingMethod"
                          checked={shippingMethod === 'express'}
                          onChange={() => setShippingMethod('express')}
                          className="accent-espresso"
                        />
                        <div>
                          <p className="font-medium text-espresso">Express Air (1–2d)</p>
                          <p className="text-[11px] text-muted">Priority tracked dispatch</p>
                        </div>
                      </div>
                      <span className="tabular-nums font-medium text-espresso">
                        {formatCents(EXPRESS_SHIPPING_CENTS)}
                      </span>
                    </label>
                  </div>

                  <div className="border-t border-line pt-3 space-y-2 text-xs">
                    <p className="font-medium uppercase tracking-widest text-espresso text-[11px]">
                      Order Settlement
                    </p>
                    <label className="flex items-center gap-2 rounded-lg border border-line p-2.5 cursor-pointer">
                      <input
                        type="radio"
                        name="payMethod"
                        checked={paymentChoice === 'cod'}
                        onChange={() => setPaymentChoice('cod')}
                        className="accent-espresso"
                      />
                      <span>Pay on Delivery (Instant Order Confirmation)</span>
                    </label>
                    <label className="flex items-center gap-2 rounded-lg border border-line p-2.5 cursor-pointer">
                      <input
                        type="radio"
                        name="payMethod"
                        checked={paymentChoice === 'upi-invoice'}
                        onChange={() => setPaymentChoice('upi-invoice')}
                        className="accent-espresso"
                      />
                      <span>Direct Merchant Invoice</span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-line bg-surface p-4 text-xs">
                  <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
                    Confirm Order
                  </h3>
                  <div className="rounded-xl border border-line bg-canvas p-3 space-y-1">
                    <p className="font-medium text-espresso">{shippingName}</p>
                    <p className="text-muted">{shippingAddress}</p>
                    <p className="inline-flex items-center gap-1 text-[11px] text-success pt-1">
                      <Truck className="h-3.5 w-3.5" />
                      {shippingMethod === 'express' ? 'Express Air' : 'Standard Courier'}
                    </p>
                  </div>

                  <ul className="divide-y divide-line">
                    {cart.map(({ product, quantity }) => (
                      <li key={product.id} className="flex justify-between py-2">
                        <span className="truncate pr-2 text-espresso">
                          {product.generatedTitle} × {quantity}
                        </span>
                        <span className="tabular-nums font-medium text-espresso">
                          {formatCents(getPriceCents(product) * quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="rounded-xl border border-line bg-canvas p-3 flex items-start gap-2 text-[11px] text-muted">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-success" />
                    <span>
                      Records your verified inventory order cleanly in the database without simulated card charges.
                    </span>
                  </div>
                </div>
              )}

              {checkoutError && (
                <div
                  role="alert"
                  className="rounded-xl flex items-start gap-2 border border-danger-line/40 bg-danger-tint p-3 text-xs text-danger"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{checkoutError}</span>
                </div>
              )}
            </div>

            {cart.length > 0 && (
              <div className="border-t border-line bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-muted">
                    <span>SUBTOTAL ({itemCount})</span>
                    <span className="tabular-nums text-espresso">{formatCents(subtotalCents)}</span>
                  </div>
                  <div className="flex justify-between text-muted">
                    <span>Shipping</span>
                    <span className="tabular-nums text-espresso">
                      {shippingCents === 0 ? 'FREE' : formatCents(shippingCents)}
                    </span>
                  </div>
                  {estimatedPromoDiscountCents > 0 && (
                    <div className="flex justify-between text-success">
                      <span>PROMO ({appliedCoupon})</span>
                      <span className="tabular-nums">-{formatCents(estimatedPromoDiscountCents)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-line pt-2 text-sm font-medium text-espresso">
                    <span>Total</span>
                    <span className="tabular-nums">{formatCents(estimatedTotalCents)}</span>
                  </div>
                </div>

                {step === 'cart' ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-full border border-line bg-canvas px-4 py-3 text-xs font-medium text-espresso hover:border-line-strong"
                    >
                      Continue
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('shipping')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-terracotta bg-terracotta py-3 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover transition"
                    >
                      Checkout <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : step === 'shipping' ? (
                  <button
                    type="button"
                    disabled={!shippingName.trim() || !shippingAddress.trim()}
                    onClick={() => setStep('delivery')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-terracotta bg-terracotta py-3 text-xs font-medium text-white disabled:border-line disabled:bg-sandstone disabled:text-muted transition"
                  >
                    Delivery Method <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : step === 'delivery' ? (
                  <button
                    type="button"
                    onClick={() => setStep('review')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-terracotta bg-terracotta py-3 text-xs font-medium text-white transition"
                  >
                    Review Order <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isCheckingOut}
                    onClick={() => void handleConfirmOrder()}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-terracotta bg-terracotta py-3 text-xs font-medium text-white disabled:opacity-60 transition"
                  >
                    {isCheckingOut ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Placing Order…
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Place Order
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
