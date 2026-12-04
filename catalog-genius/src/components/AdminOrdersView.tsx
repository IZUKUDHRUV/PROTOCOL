import React from 'react';
import { Package, Truck } from 'lucide-react';
import { formatCents } from '../api/client';
import { Order, OrderStatus } from '../types/catalog';

interface AdminOrdersViewProps {
  orders: Order[];
  onUpdateStatus: (orderId: string, status: OrderStatus) => void;
}

const ORDER_STATUSES: OrderStatus[] = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

export const AdminOrdersView: React.FC<AdminOrdersViewProps> = ({ orders, onUpdateStatus }) => {
  const totalRevenueCents = orders.reduce((sum, o) => sum + o.totalCents, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            Customer Orders &amp; Fulfillment
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Track purchases placed by registered shoppers and update fulfillment status.
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 shadow-card">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total Orders
            </p>
            <p className="text-base font-extrabold text-slate-900">{orders.length}</p>
          </div>
          <div className="h-8 w-px bg-slate-200" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Revenue
            </p>
            <p className="text-base font-extrabold text-emerald-700">
              {formatCents(totalRevenueCents)}
            </p>
          </div>
        </div>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center">
          <Package className="mx-auto mb-2 h-8 w-8 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-800">No customer orders yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Orders placed by users in the Storefront will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div
              key={order.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-slate-900">{order.id}</span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                      @{order.username}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {new Date(order.createdAt).toLocaleString()} • Ship to{' '}
                    <span className="font-medium text-slate-700">{order.shippingName}</span> —{' '}
                    {order.shippingAddress}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <Truck className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                    <select
                      value={order.status}
                      onChange={(e) => onUpdateStatus(order.id, e.target.value as OrderStatus)}
                      aria-label={`Update status for order ${order.id}`}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                    >
                      {ORDER_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatCents(order.totalCents)}
                  </span>
                </div>
              </div>

              <ul className="divide-y divide-slate-100">
                {order.items.map((item, idx) => (
                  <li key={idx} className="flex items-center justify-between py-2 text-xs">
                    <span className="font-medium text-slate-800">
                      {item.title} <span className="text-slate-500">× {item.quantity}</span>
                    </span>
                    <span className="font-semibold text-slate-900">
                      {formatCents(item.lineTotalCents)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
