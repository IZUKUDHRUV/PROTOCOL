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
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F1F1F] pb-5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8E8E93]">
            — MEMBER ARCHIVE
          </p>
          <h1 className="mt-1 font-display text-4xl uppercase tracking-wide text-white">
            {user.displayName}
          </h1>
          <p className="mt-1 text-xs text-[#8E8E93]">
            Manage saved wishlist items, track orders, and maintain delivery addresses.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 border border-[#262626] bg-[#121212] p-1">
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
              className={`inline-flex items-center gap-1.5 rounded-none px-3.5 py-2 text-[11px] font-medium uppercase tracking-[0.1em] transition ${
                section === id
                  ? 'bg-white text-[#0A0A0A] font-semibold'
                  : 'text-[#8E8E93] hover:text-white'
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
            <div className="rounded-none border border-dashed border-[#333333] bg-[#121212] py-16 text-center space-y-3">
              <Heart className="mx-auto h-7 w-7 text-white" />
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white">
                Your wishlist is empty
              </p>
              <p className="text-xs text-[#8E8E93]">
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
                    disabled={(p.stockQty ?? 1) <= 0}
                    onClick={() => {
                      onAddToBag(p);
                      onToggleWishlist(p);
                    }}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-none border border-[#333333] bg-[#121212] py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white hover:bg-white hover:text-[#0A0A0A] disabled:opacity-40 transition"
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
            <div className="rounded-none border border-dashed border-[#333333] bg-[#121212] py-16 text-center space-y-2">
              <Package className="mx-auto h-7 w-7 text-[#8E8E93]" />
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white">
                No orders placed yet
              </p>
              <p className="text-xs text-[#8E8E93]">
                Your confirmed orders and live shipment tracker will appear here.
              </p>
            </div>
          ) : (
            orders.map((order) => {
              const currentStepIdx = Math.max(0, ORDER_STEPS.indexOf(order.status));
              return (
                <div
                  key={order.id}
                  className="rounded-none border border-[#262626] bg-[#121212] p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F1F1F] pb-4">
                    <div>
                      <p className="font-mono text-sm font-semibold text-white">{order.id}</p>
                      <p className="text-xs text-[#8E8E93]">
                        {new Date(order.createdAt).toLocaleString()} · Ship to {order.shippingName} ({order.shippingAddress})
                      </p>
                      {(order.trackingNumber || order.estimatedDelivery) && (
                        <p className="mt-1 font-mono text-[11px] text-[#A1A1AA]">
                          {order.carrier ? `${order.carrier} · ` : ''}
                          {order.trackingNumber ? `Tracking: ${order.trackingNumber}` : ''}
                          {order.estimatedDelivery ? ` · Est. ${order.estimatedDelivery}` : ''}
                        </p>
                      )}
                      {order.customerEmail && (
                        <p className="mt-0.5 text-[11px] text-[#34D399]">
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
                      <span className="inline-flex items-center gap-1 border border-[#333333] bg-[#0A0A0A] px-3 py-1 text-[10px] font-semibold uppercase tracking-widest text-[#34D399]">
                        <Truck className="h-3.5 w-3.5" />
                        {order.status}
                      </span>
                      <span className="font-mono text-base font-semibold text-white">
                        {formatCents(order.totalCents)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center text-[10px] uppercase tracking-widest">
                    {ORDER_STEPS.map((st, idx) => {
                      const reached = idx <= currentStepIdx;
                      return (
                        <div key={st} className="space-y-1">
                          <div className={`h-1 ${reached ? 'bg-white' : 'bg-[#262626]'}`} />
                          <p className={reached ? 'font-semibold text-white' : 'text-[#8E8E93]'}>
                            {st}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <ul className="divide-y divide-[#1F1F1F] text-xs">
                    {order.items.map((item, i) => (
                      <li key={i} className="flex items-center justify-between py-2">
                        <span className="text-white">
                          {item.title} × {item.quantity}
                        </span>
                        <span className="font-mono font-semibold text-white">
                          {formatCents(item.lineTotalCents)}
                        </span>
                      </li>
                    ))}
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
              <div className="rounded-none border border-dashed border-[#333333] bg-[#121212] p-10 text-center text-xs text-[#8E8E93]">
                No saved addresses yet. Add one on the right for faster checkout.
              </div>
            ) : (
              savedAddresses.map((addr) => (
                <div
                  key={addr.id}
                  className="flex items-start justify-between gap-4 rounded-none border border-[#262626] bg-[#121212] p-4"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold uppercase tracking-wider text-white">
                        {addr.label}
                      </span>
                      {addr.isDefault && (
                        <span className="inline-flex items-center gap-1 border border-[#333333] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#34D399]">
                          <CheckCircle2 className="h-3 w-3" /> Default
                        </span>
                      )}
                    </div>
                    <p className="font-medium text-white">{addr.recipientName}</p>
                    <p className="text-[#8E8E93]">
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
                        className="rounded-none border border-[#333333] px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-white hover:border-white"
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
                      className="rounded-none border border-[#333333] p-1.5 text-[#8E8E93] hover:text-[#EF4444]"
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
            className="lg:col-span-5 rounded-none border border-[#262626] bg-[#121212] p-5 space-y-3 text-xs h-fit"
          >
            <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-white">
              Add New Address
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#A1A1AA]">Label</label>
                <input
                  type="text"
                  value={addrLabel}
                  onChange={(e) => setAddrLabel(e.target.value)}
                  className="w-full rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#A1A1AA]">Recipient</label>
                <input
                  type="text"
                  value={addrName}
                  onChange={(e) => setAddrName(e.target.value)}
                  className="w-full rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#A1A1AA]">Street Address</label>
              <input
                type="text"
                required
                value={addrLine}
                onChange={(e) => setAddrLine(e.target.value)}
                placeholder="42 Residency Road"
                className="w-full rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#A1A1AA]">City &amp; State</label>
                <input
                  type="text"
                  required
                  value={addrCity}
                  onChange={(e) => setAddrCity(e.target.value)}
                  placeholder="Bengaluru, KA"
                  className="w-full rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-[#A1A1AA]">PIN / Postal</label>
                <input
                  type="text"
                  required
                  value={addrPin}
                  onChange={(e) => setAddrPin(e.target.value)}
                  placeholder="560025"
                  className="w-full rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-white"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-none border border-white bg-white py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A0A0A] hover:bg-transparent hover:text-white transition"
            >
              <Plus className="h-3.5 w-3.5" />
              Save Address
            </button>
          </form>
        </div>
      )}

      {section === 'profile' && (
        <div className="max-w-lg rounded-none border border-[#262626] bg-[#121212] p-6 space-y-4 text-xs">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-white">
            Account Profile
          </h3>
          <dl className="divide-y divide-[#1F1F1F]">
            <div className="flex justify-between py-2.5">
              <dt className="text-[#8E8E93] uppercase text-[10px]">Display Name</dt>
              <dd className="font-semibold text-white">{user.displayName}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#8E8E93] uppercase text-[10px]">Username</dt>
              <dd className="font-mono text-white">@{user.username}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#8E8E93] uppercase text-[10px]">Account Role</dt>
              <dd className="uppercase tracking-widest font-semibold text-white">
                {user.role}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#8E8E93] uppercase text-[10px]">Orders</dt>
              <dd className="font-mono font-semibold text-white">{orders.length}</dd>
            </div>
          </dl>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="rounded-none border border-[#522626] bg-[#1F1212] px-4 py-2 text-[11px] font-semibold uppercase tracking-widest text-[#FCA5A5] hover:border-[#EF4444]"
            >
              Sign Out
            </button>
          )}
        </div>
      )}
    </div>
  );
};
