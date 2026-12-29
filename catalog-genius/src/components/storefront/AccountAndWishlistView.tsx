import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Heart,
  MapPin,
  Package,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  User,
} from 'lucide-react';
import { formatCents } from '../../api/client';
import { AuthUser, Order, ProductImage, ProductListing } from '../../types/catalog';
import { EditorialProductCard } from './EditorialProductCard';
import { SavedAddress } from './storefrontHelpers';

interface AccountAndWishlistViewProps {
  initialSection: 'wishlist' | 'account';
  user: AuthUser;
  products: ProductListing[];
  orders: Order[];
  wishlistIds: string[];
  savedAddresses: SavedAddress[];
  onSaveAddresses: (next: SavedAddress[]) => void;
  onToggleWishlist: (p: ProductListing) => void;
  onAddToBag: (p: ProductListing) => void;
  onOpenProduct: (p: ProductListing) => void;
  onOpenDisclosure: (p: ProductListing, img: ProductImage) => void;
  onLogout?: () => void;
  onToast: (msg: string) => void;
}

const ORDER_STEPS = ['Confirmed', 'Packed', 'Shipped', 'Delivered'] as const;

/** How the total was made up. Older orders have only a total. */
const OrderBreakdown: React.FC<{ order: Order }> = ({ order }) => {
  if (order.shippingCents === undefined) return null;
  const rows: Array<[string, number]> = [[order.shippingMethod === 'express' ? 'Express shipping' : 'Standard shipping', order.shippingCents]];
  if (order.discountCents) rows.unshift([`Discount (${order.couponCode})`, -order.discountCents]);
  if (order.taxCents) rows.push([`Tax (${order.taxPercent}%)`, order.taxCents]);
  return rows.map(([label, cents]) => (
    <li key={label} className="flex items-center justify-between py-2 text-muted">
      <span>{label}</span>
      <span className="tabular-nums">{cents === 0 ? 'Free' : `${cents < 0 ? '-' : ''}${formatCents(Math.abs(cents))}`}</span>
    </li>
  ));
};

export const AccountAndWishlistView: React.FC<AccountAndWishlistViewProps> = ({
  initialSection,
  user,
  products,
  orders,
  wishlistIds,
  savedAddresses,
  onSaveAddresses,
  onToggleWishlist,
  onAddToBag,
  onOpenProduct,
  onOpenDisclosure,
  onLogout,
  onToast,
}) => {
  const [section, setSection] = useState<'wishlist' | 'orders' | 'addresses' | 'profile'>(
    initialSection === 'wishlist' ? 'wishlist' : 'orders'
  );

  useEffect(() => {
    setSection(initialSection === 'wishlist' ? 'wishlist' : 'orders');
  }, [initialSection]);

  const [addrLabel, setAddrLabel] = useState('Studio');
  const [addrName, setAddrName] = useState(user.displayName);
  const [addrLine, setAddrLine] = useState('');
  const [addrCity, setAddrCity] = useState('');
  const [addrPin, setAddrPin] = useState('');

  const wishlistedProducts = products.filter(
    (p) => p.isPublished !== false && wishlistIds.includes(p.id)
  );

  const handleAddAddress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addrLine.trim() || !addrCity.trim() || !addrPin.trim()) return;
    const next: SavedAddress[] = [
      ...savedAddresses,
      {
        id: `addr-${Date.now()}`,
        label: addrLabel.trim() || 'Saved Address',
        recipientName: addrName.trim() || user.displayName,
        line1: addrLine.trim(),
        city: addrCity.trim(),
        postalCode: addrPin.trim(),
        isDefault: savedAddresses.length === 0,
      },
    ];
    onSaveAddresses(next);
    setAddrLine('');
    setAddrCity('');
    setAddrPin('');
    onToast('Delivery address saved.');
  };

  return (
    <div className="space-y-8 pb-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
            — MEMBER ARCHIVE
          </p>
          <h1 className="mt-1 font-serif text-4xl text-espresso font-medium tracking-tight">
            {user.displayName}
          </h1>
          <p className="mt-1 text-xs text-muted">
            Manage saved wishlist items, track orders, and maintain delivery addresses.
          </p>
        </div>

        <div className="rounded-xl flex flex-wrap gap-1 border border-line bg-surface p-1">
          {[
            { id: 'wishlist', label: `Wishlist (${wishlistedProducts.length})`, Icon: Heart },
            { id: 'orders', label: `Orders (${orders.length})`, Icon: Package },
            { id: 'addresses', label: `Addresses (${savedAddresses.length})`, Icon: MapPin },
            { id: 'profile', label: 'Profile', Icon: User },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id as typeof section)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition ${
                section === id
                  ? 'bg-sandstone text-espresso font-medium'
                  : 'text-muted hover:text-espresso'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {section === 'wishlist' && (
        <div className="space-y-5">
          {wishlistedProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-surface py-16 text-center space-y-3">
              <Heart className="mx-auto h-7 w-7 text-espresso" />
              <p className="text-xs font-medium uppercase tracking-widest text-espresso">
                Your wishlist is empty
              </p>
              <p className="text-xs text-muted">
                Save favourite pieces while browsing and move them to your bag anytime.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {wishlistedProducts.map((p) => (
                <div key={p.id} className="space-y-2">
                  <EditorialProductCard
                    product={p}
                    isWishlisted
                    onToggleWishlist={onToggleWishlist}
                    onQuickView={onOpenProduct}
                    onOpenDetail={onOpenProduct}
                    onAddToBag={onAddToBag}
                    onOpenDisclosure={onOpenDisclosure}
                  />
                  <button
                    type="button"
                    disabled={(p.stockQty ?? 0) <= 0}
                    onClick={() => {
                      onAddToBag(p);
                      onToggleWishlist(p);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-surface py-2.5 text-xs font-medium text-espresso hover:bg-terracotta hover:text-white disabled:opacity-40 transition"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    Move to Bag
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'orders' && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-surface py-16 text-center space-y-2">
              <Package className="mx-auto h-7 w-7 text-muted" />
              <p className="text-xs font-medium uppercase tracking-widest text-espresso">
                No orders placed yet
              </p>
              <p className="text-xs text-muted">
                Your confirmed orders and live shipment tracker will appear here.
              </p>
            </div>
          ) : (
            orders.map((order) => {
              const currentStepIdx = Math.max(0, ORDER_STEPS.indexOf(order.status));
              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-line bg-surface p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                    <div>
                      <p className="tabular-nums text-sm font-medium text-espresso">{order.id}</p>
                      <p className="text-xs text-muted">
                        {new Date(order.createdAt).toLocaleString()} · Ship to {order.shippingName} ({order.shippingAddress})
                      </p>
                      {(order.trackingNumber || order.estimatedDelivery) && (
                        <p className="mt-1 tabular-nums text-[11px] text-muted">
                          {order.carrier ? `${order.carrier} · ` : ''}
                          {order.trackingNumber ? `Tracking: ${order.trackingNumber}` : ''}
                          {order.estimatedDelivery ? ` · Est. ${order.estimatedDelivery}` : ''}
                        </p>
                      )}
                      {order.customerEmail && (
                        <p className="mt-0.5 text-[11px] text-success">
                          Gmail updates → {order.customerEmail}
                          {order.emailNotifications && order.emailNotifications.length > 0
                            ? order.emailNotifications[order.emailNotifications.length - 1].sent
                              ? ' (Delivered)'
                              : ' (Logged — awaiting Gmail SMTP credentials)'
                            : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="rounded-full inline-flex items-center gap-1 border border-line bg-canvas px-3 py-1 text-[11px] font-medium uppercase tracking-widest text-success">
                        <Truck className="h-3.5 w-3.5" />
                        {order.status}
                      </span>
                      <span className="tabular-nums text-base font-medium text-espresso">
                        {formatCents(order.totalCents)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center text-[11px] uppercase tracking-widest">
                    {ORDER_STEPS.map((st, idx) => {
                      const reached = idx <= currentStepIdx;
                      return (
                        <div key={st} className="space-y-1">
                          <div className={`h-1 ${reached ? 'bg-surface' : 'bg-sandstone'}`} />
                          <p className={reached ? 'font-medium text-espresso' : 'text-muted'}>
                            {st}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <ul className="divide-y divide-line text-xs">
                    {order.items.map((item, i) => (
                      <li key={i} className="flex items-center justify-between py-2">
                        <span className="text-espresso">
                          {item.title}
                          {item.option ? ` (${item.option})` : ''} × {item.quantity}
                        </span>
                        <span className="tabular-nums font-medium text-espresso">
                          {formatCents(item.lineTotalCents)}
                        </span>
                      </li>
                    ))}
                    <OrderBreakdown order={order} />
                  </ul>
                </div>
              );
            })
          )}
        </div>
      )}

      {section === 'addresses' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-3">
            {savedAddresses.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line bg-surface p-10 text-center text-xs text-muted">
                No saved addresses yet. Add one on the right for faster checkout.
              </div>
            ) : (
              savedAddresses.map((addr) => (
                <div
                  key={addr.id}
                  className="flex items-start justify-between gap-4 rounded-xl border border-line bg-surface p-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-medium uppercase tracking-widest text-espresso">
                        {addr.label}
                      </span>
                      {addr.isDefault && (
                        <span className="rounded-full inline-flex items-center gap-1 border border-line px-2 py-0.5 text-[11px] font-medium uppercase text-success">
                          <CheckCircle2 className="h-3 w-3" /> Default
                        </span>
                      )}
                    </div>
                    <p className="font-medium text-espresso">{addr.recipientName}</p>
                    <p className="text-muted">
                      {addr.line1}, {addr.city} {addr.postalCode}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!addr.isDefault && (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveAddresses(
                            savedAddresses.map((a) => ({ ...a, isDefault: a.id === addr.id }))
                          )
                        }
                        className="rounded-full border border-line px-2.5 py-1 text-xs font-medium text-espresso hover:border-line-strong"
                      >
                        Set Default
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onSaveAddresses(savedAddresses.filter((a) => a.id !== addr.id))
                      }
                      aria-label={`Remove ${addr.label}`}
                      className="rounded-full border border-line p-1.5 text-muted hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleAddAddress}
            className="lg:col-span-5 rounded-xl border border-line bg-surface p-5 space-y-3 text-xs h-fit"
          >
            <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
              Add New Address
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted">Label</label>
                <input
                  type="text"
                  value={addrLabel}
                  onChange={(e) => setAddrLabel(e.target.value)}
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted">Recipient</label>
                <input
                  type="text"
                  value={addrName}
                  onChange={(e) => setAddrName(e.target.value)}
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted">Street Address</label>
              <input
                type="text"
                required
                value={addrLine}
                onChange={(e) => setAddrLine(e.target.value)}
                placeholder="42 Residency Road"
                className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted">City &amp; State</label>
                <input
                  type="text"
                  required
                  value={addrCity}
                  onChange={(e) => setAddrCity(e.target.value)}
                  placeholder="Bengaluru, KA"
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-widest text-muted">PIN / Postal</label>
                <input
                  type="text"
                  required
                  value={addrPin}
                  onChange={(e) => setAddrPin(e.target.value)}
                  placeholder="560025"
                  className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-espresso"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-full border border-terracotta bg-terracotta py-2.5 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover transition"
            >
              <Plus className="h-3.5 w-3.5" />
              Save Address
            </button>
          </form>
        </div>
      )}

      {section === 'profile' && (
        <div className="max-w-lg rounded-xl border border-line bg-surface p-6 space-y-4 text-xs">
          <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
            Account Profile
          </h3>
          <dl className="divide-y divide-line">
            <div className="flex justify-between py-2.5">
              <dt className="text-muted uppercase text-[11px]">Display Name</dt>
              <dd className="font-medium text-espresso">{user.displayName}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-muted uppercase text-[11px]">Username</dt>
              <dd className="tabular-nums text-espresso">@{user.username}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-muted uppercase text-[11px]">Account Role</dt>
              <dd className="uppercase tracking-widest font-medium text-espresso">
                {user.role}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-muted uppercase text-[11px]">Orders</dt>
              <dd className="tabular-nums font-medium text-espresso">{orders.length}</dd>
            </div>
          </dl>
          <a href="/developers" className="mr-4 text-xs text-terracotta-deep underline">
            API access for developers
          </a>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="rounded-full border border-danger-line bg-danger-tint px-4 py-2 text-xs font-medium text-danger hover:border-danger-line"
            >
              Sign Out
            </button>
          )}
        </div>
      )}
    </div>
  );
};
