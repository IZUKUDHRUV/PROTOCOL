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
  onPlaceOrder: (payload: { shippingName: string; shippingAddress: string }) => Promise<void>;
  onOpenDisclosure: (product: ProductListing, image: ProductImage) => void;
}

const FREE_SHIPPING_THRESHOLD_CENTS = 299900; // ₹2,999
const STANDARD_SHIPPING_CENTS = 14900; // ₹149
const EXPRESS_SHIPPING_CENTS = 29900; // ₹299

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
      setCouponMessage('Estimator code WELCOME10 applied (-10% preview). Note: backend order total reflects catalog pricing.');
    } else {
      setAppliedCoupon(null);
      setCouponMessage('Unrecognized promo code. Try WELCOME10.');
    }
  };

  const handleConfirmOrder = async () => {
    if (!shippingName.trim() || !shippingAddress.trim() || isCheckingOut) return;
    await onPlaceOrder({
      shippingName: shippingName.trim(),
      shippingAddress: `${shippingAddress.trim()} (${shippingMethod === 'express' ? 'Express Shipping' : 'Standard Shipping'} · ${paymentChoice === 'cod' ? 'Pay on Delivery' : 'Order Invoice'})`,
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
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#191919]/45 backdrop-blur-xs"
          />

          {/* Slide-over Panel */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[#E4E0D8] bg-[#F8F7F3] shadow-elevated"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#E4E0D8] bg-white px-5 py-4">
              <div className="flex items-center gap-2.5">
                {step !== 'cart' && (
                  <button
                    type="button"
                    onClick={() =>
                      setStep(step === 'review' ? 'delivery' : step === 'delivery' ? 'shipping' : 'cart')
                    }
                    aria-label="Back to previous checkout step"
                    className="rounded-lg p-1 text-[#191919] hover:bg-[#EEECE5]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                )}
                <ShoppingBag className="h-4 w-4 text-[#A85D35]" />
                <h2 className="font-serif text-lg font-semibold text-[#191919]">
                  {step === 'cart'
                    ? `Shopping Bag (${itemCount})`
                    : step === 'shipping'
                    ? 'Checkout · Address'
                    : step === 'delivery'
                    ? 'Checkout · Delivery'
                    : 'Checkout · Review'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close shopping bag"
                className="rounded-lg p-1.5 text-[#77736D] hover:bg-[#EEECE5] hover:text-[#191919]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Free Shipping / Checkout Progress Bar */}
            {cart.length > 0 && step === 'cart' && (
              <div className="border-b border-[#E4E0D8] bg-[#EEECE5]/65 px-5 py-2.5 text-xs">
                <p className="font-medium text-[#191919]">
                  {subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
                    ? 'Complimentary standard delivery unlocked.'
                    : `Add ${formatCents(FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents)} more for complimentary delivery.`}
                </p>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E4E0D8]">
                  <div
                    className="h-full rounded-full bg-[#38845A] transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {step !== 'cart' && (
              <div className="grid grid-cols-3 border-b border-[#E4E0D8] bg-white px-5 py-2.5 text-[11px] font-medium">
                {[
                  { id: 'shipping', label: '1. Address' },
                  { id: 'delivery', label: '2. Delivery' },
                  { id: 'review', label: '3. Confirm' },
                ].map((s, idx) => {
                  const currentIdx = ['shipping', 'delivery', 'review'].indexOf(step);
                  const done = idx < currentIdx;
                  const active = idx === currentIdx;
                  return (
                    <div
                      key={s.id}
                      className={`flex items-center justify-center gap-1 ${
                        active
                          ? 'font-semibold text-[#A85D35]'
                          : done
                          ? 'text-[#38845A]'
                          : 'text-[#77736D]'
                      }`}
                    >
                      {done && <Check className="h-3 w-3" />}
                      <span>{s.label}</span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Main Scrollable Area */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {cart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-12 text-center space-y-3">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#EEECE5] text-[#A85D35]">
                    <ShoppingBag className="h-6 w-6" />
                  </div>
                  <p className="font-serif text-lg font-medium text-[#191919]">
                    Your bag is currently empty
                  </p>
                  <p className="max-w-xs text-xs text-[#77736D]">
                    Explore our curated catalog to add pieces to your shopping bag.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg bg-[#191919] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#A85D35] transition"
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
                      const maxStock = product.stockQty ?? 1;
                      return (
                        <li
                          key={product.id}
                          className="flex gap-3.5 rounded-xl border border-[#E4E0D8] bg-white p-3.5 shadow-card"
                        >
                          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-[#E4E0D8] bg-[#EEECE5]/50">
                            {cover ? (
                              <img
                                src={cover.url}
                                alt={product.generatedTitle}
                                className="h-full w-full object-contain p-1.5"
                              />
                            ) : (
                              <div className="flex h-full items-center justify-center text-[10px] text-[#77736D]">
                                No photo
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 flex flex-col justify-between">
                            <div>
                              <p className="truncate font-serif text-sm font-semibold text-[#191919]">
                                {product.generatedTitle}
                              </p>
                              {selectedVariant && (
                                <p className="text-[11px] text-[#77736D]">
                                  Selection: {selectedVariant}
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
                              <div className="inline-flex items-center rounded-lg border border-[#E4E0D8] bg-[#F8F7F3]">
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(product.id, -1)}
                                  aria-label="Decrease quantity"
                                  className="px-2 py-1 text-[#191919] hover:bg-[#EEECE5]"
                                >
                                  <Minus className="h-3 w-3" />
                                </button>
                                <span className="px-2.5 text-xs font-semibold text-[#191919]">
                                  {quantity}
                                </span>
                                <button
                                  type="button"
                                  disabled={quantity >= maxStock}
                                  onClick={() => onUpdateQty(product.id, 1)}
                                  aria-label="Increase quantity"
                                  className="px-2 py-1 text-[#191919] hover:bg-[#EEECE5] disabled:opacity-40"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              </div>

                              <div className="flex items-center gap-2.5">
                                <span className="text-xs font-semibold text-[#191919]">
                                  {formatCents(unitCents * quantity)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateQty(product.id, -quantity)}
                                  aria-label="Remove item"
                                  className="text-[#77736D] hover:text-[#B83C32]"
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

                  {/* Promo Code Estimator */}
                  <form
                    onSubmit={handleApplyCoupon}
                    className="rounded-xl border border-[#E4E0D8] bg-white p-3.5 space-y-2"
                  >
                    <label
                      htmlFor="cart-coupon"
                      className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#77736D]"
                    >
                      <Tag className="h-3 w-3 text-[#A85D35]" />
                      Promo Code (Try WELCOME10)
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="cart-coupon"
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="Enter code"
                        className="flex-1 rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-1.5 text-xs focus:border-[#A85D35] focus:bg-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-lg border border-[#E4E0D8] bg-white px-3 py-1.5 text-xs font-medium text-[#191919] hover:bg-[#EEECE5]"
                      >
                        Apply
                      </button>
                    </div>
                    {couponMessage && (
                      <p className="text-[11px] text-[#77736D]">{couponMessage}</p>
                    )}
                  </form>
                </>
              ) : step === 'shipping' ? (
                <div className="space-y-4 rounded-xl border border-[#E4E0D8] bg-white p-4">
                  <h3 className="font-serif text-base font-semibold text-[#191919]">
                    Recipient &amp; Address
                  </h3>

                  {savedAddresses.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium text-[#77736D]">Saved addresses</p>
                      <div className="grid grid-cols-1 gap-2">
                        {savedAddresses.map((addr) => (
                          <button
                            key={addr.id}
                            type="button"
                            onClick={() => {
                              setShippingName(addr.recipientName);
                              setShippingAddress(
                                `${addr.line1}, ${addr.city} ${addr.postalCode}`
                              );
                            }}
                            className="rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] p-2.5 text-left text-xs hover:border-[#A85D35]"
                          >
                            <p className="font-semibold text-[#191919]">
                              {addr.label} · {addr.recipientName}
                            </p>
                            <p className="text-[11px] text-[#77736D]">
                              {addr.line1}, {addr.city} {addr.postalCode}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-3 text-xs">
                    <div>
                      <label htmlFor="checkout-name" className="mb-1 block font-medium text-[#191919]">
                        Full Name
                      </label>
                      <input
                        id="checkout-name"
                        type="text"
                        required
                        value={shippingName}
                        onChange={(e) => setShippingName(e.target.value)}
                        className="w-full rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-2 focus:border-[#A85D35] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="checkout-address" className="mb-1 block font-medium text-[#191919]">
                        Delivery Address
                      </label>
                      <textarea
                        id="checkout-address"
                        rows={3}
                        required
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        placeholder="House/Flat No, Street, City, State, PIN Code"
                        className="w-full rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-2 focus:border-[#A85D35] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : step === 'delivery' ? (
                <div className="space-y-4 rounded-xl border border-[#E4E0D8] bg-white p-4">
                  <h3 className="font-serif text-base font-semibold text-[#191919]">
                    Shipping &amp; Settlement Method
                  </h3>
                  <div className="space-y-2.5 text-xs">
                    <label
                      className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${
                        shippingMethod === 'standard'
                          ? 'border-[#A85D35] bg-[#F8F7F3]'
                          : 'border-[#E4E0D8]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="shippingMethod"
                          checked={shippingMethod === 'standard'}
                          onChange={() => setShippingMethod('standard')}
                          className="accent-[#A85D35]"
                        />
                        <div>
                          <p className="font-semibold text-[#191919]">Standard Courier (3–5 days)</p>
                          <p className="text-[11px] text-[#77736D]">
                            Free above {formatCents(FREE_SHIPPING_THRESHOLD_CENTS)}
                          </p>
                        </div>
                      </div>
                      <span className="font-semibold text-[#38845A]">
                        {subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
                          ? 'Free'
                          : formatCents(STANDARD_SHIPPING_CENTS)}
                      </span>
                    </label>

                    <label
                      className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${
                        shippingMethod === 'express'
                          ? 'border-[#A85D35] bg-[#F8F7F3]'
                          : 'border-[#E4E0D8]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="shippingMethod"
                          checked={shippingMethod === 'express'}
                          onChange={() => setShippingMethod('express')}
                          className="accent-[#A85D35]"
                        />
                        <div>
                          <p className="font-semibold text-[#191919]">Priority Air Express (1–2 days)</p>
                          <p className="text-[11px] text-[#77736D]">Insured tracked dispatch</p>
                        </div>
                      </div>
                      <span className="font-semibold text-[#191919]">
                        {formatCents(EXPRESS_SHIPPING_CENTS)}
                      </span>
                    </label>
                  </div>

                  <div className="border-t border-[#EEECE5] pt-3 space-y-2 text-xs">
                    <p className="font-semibold text-[#191919]">Order Settlement</p>
                    <label className="flex items-center gap-2 rounded-lg border border-[#E4E0D8] p-2.5 cursor-pointer">
                      <input
                        type="radio"
                        name="payMethod"
                        checked={paymentChoice === 'cod'}
                        onChange={() => setPaymentChoice('cod')}
                        className="accent-[#A85D35]"
                      />
                      <span>Pay on Delivery (Instant Order Confirmation)</span>
                    </label>
                    <label className="flex items-center gap-2 rounded-lg border border-[#E4E0D8] p-2.5 cursor-pointer">
                      <input
                        type="radio"
                        name="payMethod"
                        checked={paymentChoice === 'upi-invoice'}
                        onChange={() => setPaymentChoice('upi-invoice')}
                        className="accent-[#A85D35]"
                      />
                      <span>Direct Merchant Invoice (No card gateway required here)</span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-[#E4E0D8] bg-white p-4 text-xs">
                  <h3 className="font-serif text-base font-semibold text-[#191919]">
                    Confirm Your Order
                  </h3>
                  <div className="rounded-lg bg-[#F8F7F3] p-3 space-y-1">
                    <p className="font-semibold text-[#191919]">{shippingName}</p>
                    <p className="text-[#77736D]">{shippingAddress}</p>
                    <p className="inline-flex items-center gap-1 text-[11px] text-[#38845A] pt-1">
                      <Truck className="h-3.5 w-3.5" />
                      {shippingMethod === 'express' ? 'Priority Air Express' : 'Standard Courier'}
                    </p>
                  </div>

                  <ul className="divide-y divide-[#EEECE5]">
                    {cart.map(({ product, quantity }) => (
                      <li key={product.id} className="flex justify-between py-2">
                        <span className="truncate pr-2 text-[#191919]">
                          {product.generatedTitle} × {quantity}
                        </span>
                        <span className="font-semibold text-[#191919]">
                          {formatCents(getPriceCents(product) * quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="rounded-lg border border-[#E4E0D8] bg-[#EEECE5]/60 p-3 flex items-start gap-2 text-[11px] text-[#77736D]">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#38845A]" />
                    <span>
                      Placing an order records your verified inventory purchase in the backend without simulated card charging.
                    </span>
                  </div>
                </div>
              )}

              {checkoutError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#B83C32]/30 bg-[#B83C32]/10 p-3 text-xs text-[#B83C32]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{checkoutError}</span>
                </div>
              )}
            </div>

            {/* Footer Totals & Navigation */}
            {cart.length > 0 && (
              <div className="border-t border-[#E4E0D8] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#77736D]">
                    <span>Subtotal ({itemCount} item{itemCount === 1 ? '' : 's'})</span>
                    <span className="font-medium text-[#191919]">{formatCents(subtotalCents)}</span>
                  </div>
                  <div className="flex justify-between text-[#77736D]">
                    <span>Estimated Shipping</span>
                    <span className="font-medium text-[#191919]">
                      {shippingCents === 0 ? 'Free' : formatCents(shippingCents)}
                    </span>
                  </div>
                  {estimatedPromoDiscountCents > 0 && (
                    <div className="flex justify-between text-[#38845A]">
                      <span>Promo Preview ({appliedCoupon})</span>
                      <span>-{formatCents(estimatedPromoDiscountCents)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-[#EEECE5] pt-2 text-sm font-semibold text-[#191919]">
                    <span>Total</span>
                    <span>{formatCents(estimatedTotalCents)}</span>
                  </div>
                </div>

                {step === 'cart' ? (
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg border border-[#E4E0D8] bg-white px-4 py-3 text-xs font-medium text-[#191919] hover:bg-[#EEECE5]"
                    >
                      Continue Shopping
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('shipping')}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#191919] py-3 text-xs font-semibold text-white hover:bg-[#A85D35] transition"
                    >
                      Proceed to Checkout <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : step === 'shipping' ? (
                  <button
                    type="button"
                    disabled={!shippingName.trim() || !shippingAddress.trim()}
                    onClick={() => setStep('delivery')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#191919] py-3 text-xs font-semibold text-white hover:bg-[#A85D35] disabled:bg-[#E4E0D8] disabled:text-[#77736D] transition"
                  >
                    Continue to Delivery <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : step === 'delivery' ? (
                  <button
                    type="button"
                    onClick={() => setStep('review')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#191919] py-3 text-xs font-semibold text-white hover:bg-[#A85D35] transition"
                  >
                    Review Order <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isCheckingOut}
                    onClick={() => void handleConfirmOrder()}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#38845A] py-3 text-xs font-semibold text-white hover:bg-[#2E6F4B] disabled:opacity-60 transition"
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
