import React, { useState } from 'react';
import { formatCents } from '../api/client';
import { Order, OrderStatus } from '../types/catalog';

const STATUSES: OrderStatus[] = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

interface AdminOrdersPanelProps {
  orders: Order[];
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void | Promise<void>;
}

export const AdminOrdersPanel: React.FC<AdminOrdersPanelProps> = ({ orders, onUpdateOrderStatus }) => {
  const [filter, setFilter] = useState<OrderStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const shown = orders.filter(
    (o) =>
      (filter === 'all' || o.status === filter) &&
      [o.id, o.username, o.shippingName, o.customerEmail].some((text) => (text || '').toLowerCase().includes(q))
  );

  const changeStatus = async (order: Order, status: OrderStatus) => {
    setBusyId(order.id);
    try {
      await onUpdateOrderStatus(order.id, status);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">Orders</h2>
          <p className="text-xs text-muted">Every order from the storefront, newest first.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Order, name or email"
            aria-label="Search orders"
            className="rounded-full border border-line bg-canvas px-3 py-1.5 text-xs text-espresso"
          />
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as OrderStatus | 'all')}
            aria-label="Filter by status"
            className="rounded-full border border-line bg-canvas px-3 py-1.5 text-xs text-espresso"
          >
            <option value="all">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="px-5 py-10 text-center text-xs text-muted">
          {orders.length === 0 ? 'No orders yet.' : 'No orders match this search.'}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((order) => (
            <li key={order.id} className="flex flex-wrap items-start justify-between gap-4 px-5 py-4 text-xs text-muted">
              <div className="min-w-0 flex-1 basis-64 space-y-1">
                <p className="text-sm font-medium text-espresso break-words">{order.id}</p>
                <p>{new Date(order.createdAt).toLocaleString()}</p>
                <ul>
                  {order.items.map((item) => (
                    <li key={[item.productId, item.variantId, item.option].join('::')} className="break-words text-espresso">
                      {item.quantity} × {item.title}
                      {item.option && ` (${item.option})`}
                      {item.sku && <span className="text-muted"> • {item.sku}</span>}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="min-w-0 flex-1 basis-52 space-y-1 break-words">
                <p className="text-espresso">{order.shippingName}</p>
                <p>{order.shippingAddress}</p>
                {order.customerEmail && <p>{order.customerEmail}</p>}
                {order.trackingNumber && (
                  <p>
                    {order.carrier} {order.trackingNumber}
                  </p>
                )}
              </div>
              <div className="space-y-2 text-right">
                <p className="text-sm font-medium text-espresso">{formatCents(order.totalCents)}</p>
                {order.couponCode && <p>Coupon {order.couponCode}</p>}
                <select
                  value={order.status}
                  disabled={busyId !== null}
                  onChange={(e) => void changeStatus(order, e.target.value as OrderStatus)}
                  aria-label={`Status of order ${order.id}`}
                  className="rounded-full border border-line bg-canvas px-3 py-1.5 text-xs text-espresso disabled:opacity-50"
                >
                  {STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
