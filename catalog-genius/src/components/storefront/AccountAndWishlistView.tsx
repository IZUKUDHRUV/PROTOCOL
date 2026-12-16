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
  const [addrLabel, setAddrLabel] = useState('Home');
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
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E0D8] pb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
            Member Space
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-[#191919]">
            Welcome back, {user.displayName}
          </h1>
          <p className="mt-1 text-xs text-[#77736D]">
            Manage saved wishlist items, track orders, and maintain delivery addresses.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E4E0D8] bg-white p-1">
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
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                section === id
                  ? 'bg-[#191919] text-white'
                  : 'text-[#77736D] hover:text-[#191919]'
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
            <div className="rounded-2xl border border-dashed border-[#E4E0D8] bg-white py-16 text-center space-y-3">
              <Heart className="mx-auto h-8 w-8 text-[#A85D35]" />
              <p className="font-serif text-lg font-medium text-[#191919]">
                Your wishlist is empty
              </p>
              <p className="text-xs text-[#77736D]">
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
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E0D8] bg-white py-2 text-xs font-medium text-[#191919] hover:bg-[#191919] hover:text-white disabled:opacity-40 transition"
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
            <div className="rounded-2xl border border-dashed border-[#E4E0D8] bg-white py-16 text-center space-y-2">
              <Package className="mx-auto h-8 w-8 text-[#77736D]" />
              <p className="font-serif text-lg font-medium text-[#191919]">No orders placed yet</p>
              <p className="text-xs text-[#77736D]">
                Your confirmed orders and live shipment tracker will appear here.
              </p>
            </div>
          ) : (
            orders.map((order) => {
              const currentStepIdx = Math.max(0, ORDER_STEPS.indexOf(order.status));
              return (
                <div
                  key={order.id}
                  className="rounded-2xl border border-[#E4E0D8] bg-white p-5 sm:p-6 shadow-card space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEECE5] pb-4">
                    <div>
                      <p className="font-mono text-sm font-semibold text-[#191919]">{order.id}</p>
                      <p className="text-xs text-[#77736D]">
                        {new Date(order.createdAt).toLocaleString()} · Ship to {order.shippingName} ({order.shippingAddress})
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#38845A]/15 px-3 py-1 text-xs font-semibold text-[#38845A]">
                        <Truck className="h-3.5 w-3.5" />
                        {order.status}
                      </span>
                      <span className="text-base font-semibold text-[#191919]">
                        {formatCents(order.totalCents)}
                      </span>
                    </div>
                  </div>

                  {/* Visual Tracking Stepper */}
                  <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
                    {ORDER_STEPS.map((st, idx) => {
                      const reached = idx <= currentStepIdx;
                      return (
                        <div key={st} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full ${
                              reached ? 'bg-[#38845A]' : 'bg-[#EEECE5]'
                            }`}
                          />
                          <p
                            className={
                              reached ? 'font-semibold text-[#191919]' : 'text-[#77736D]'
                            }
                          >
                            {st}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <ul className="divide-y divide-[#EEECE5] text-xs">
                    {order.items.map((item, i) => (
                      <li key={i} className="flex items-center justify-between py-2">
                        <span className="text-[#191919]">
                          {item.title} × {item.quantity}
                        </span>
                        <span className="font-semibold text-[#191919]">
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
              <div className="rounded-2xl border border-dashed border-[#E4E0D8] bg-white p-10 text-center text-xs text-[#77736D]">
                No saved addresses yet. Add one on the right for faster checkout.
              </div>
            ) : (
              savedAddresses.map((addr) => (
                <div
                  key={addr.id}
                  className="flex items-start justify-between gap-4 rounded-xl border border-[#E4E0D8] bg-white p-4 shadow-card"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#191919]">{addr.label}</span>
                      {addr.isDefault && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#38845A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#38845A]">
                          <CheckCircle2 className="h-3 w-3" /> Default
                        </span>
                      )}
                    </div>
                    <p className="font-medium text-[#191919]">{addr.recipientName}</p>
                    <p className="text-[#77736D]">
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
                        className="rounded-lg border border-[#E4E0D8] px-2.5 py-1 text-[11px] font-medium hover:bg-[#EEECE5]"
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
                      className="rounded-lg border border-[#E4E0D8] p-1.5 text-[#77736D] hover:text-[#B83C32]"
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
            className="lg:col-span-5 rounded-2xl border border-[#E4E0D8] bg-white p-5 shadow-card space-y-3 text-xs h-fit"
          >
            <h3 className="font-serif text-lg font-semibold text-[#191919]">Add New Address</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium">Label</label>
                <input
                  type="text"
                  value={addrLabel}
                  onChange={(e) => setAddrLabel(e.target.value)}
                  className="w-full rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Recipient</label>
                <input
                  type="text"
                  value={addrName}
                  onChange={(e) => setAddrName(e.target.value)}
                  className="w-full rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-2"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-medium">Street Address</label>
              <input
                type="text"
                required
                value={addrLine}
                onChange={(e) => setAddrLine(e.target.value)}
                placeholder="42 Residency Road"
                className="w-full rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block font-medium">City &amp; State</label>
                <input
                  type="text"
                  required
                  value={addrCity}
                  onChange={(e) => setAddrCity(e.target.value)}
                  placeholder="Bengaluru, KA"
                  className="w-full rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">PIN / Postal</label>
                <input
                  type="text"
                  required
                  value={addrPin}
                  onChange={(e) => setAddrPin(e.target.value)}
                  placeholder="560025"
                  className="w-full rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-2"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#191919] py-2.5 text-xs font-semibold text-white hover:bg-[#A85D35] transition"
            >
              <Plus className="h-3.5 w-3.5" />
              Save Address
            </button>
          </form>
        </div>
      )}

      {section === 'profile' && (
        <div className="max-w-lg rounded-2xl border border-[#E4E0D8] bg-white p-6 shadow-card space-y-4 text-xs">
          <h3 className="font-serif text-xl font-semibold text-[#191919]">Account Profile</h3>
          <dl className="divide-y divide-[#EEECE5]">
            <div className="flex justify-between py-2.5">
              <dt className="text-[#77736D]">Display Name</dt>
              <dd className="font-semibold text-[#191919]">{user.displayName}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#77736D]">Username</dt>
              <dd className="font-mono text-[#191919]">@{user.username}</dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#77736D]">Account Tier</dt>
              <dd className="uppercase tracking-wider font-semibold text-[#A85D35]">
                {user.role}
              </dd>
            </div>
            <div className="flex justify-between py-2.5">
              <dt className="text-[#77736D]">Total Orders</dt>
              <dd className="font-semibold text-[#191919]">{orders.length}</dd>
            </div>
          </dl>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="rounded-xl border border-[#E4E0D8] px-4 py-2 text-xs font-semibold text-[#B83C32] hover:bg-[#EEECE5]"
            >
              Sign Out
            </button>
          )}
        </div>
      )}
    </div>
  );
};
