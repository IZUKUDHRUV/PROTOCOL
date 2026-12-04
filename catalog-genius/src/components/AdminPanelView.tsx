import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  DollarSign,
  Eye,
  EyeOff,
  Package,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { formatCents } from '../api/client';
import {
  AdminUserRecord,
  AuthenticityStatus,
  AuthUser,
  Order,
  OrderStatus,
  ProductListing,
} from '../types/catalog';
import { StatusBadge } from './StatusBadge';

interface AdminPanelViewProps {
  currentUser: AuthUser;
  products: ProductListing[];
  orders: Order[];
  users: AdminUserRecord[];
  onCreateProduct: () => void;
  onOpenInStudio: (id: string) => void;
  onQuickUpdateProduct: (id: string, patch: Partial<ProductListing>, message: string) => void;
  onDeleteProduct: (id: string) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void;
  onUpdateUserRole: (userId: number, role: 'admin' | 'user') => void;
  onDeleteUser: (userId: number) => void;
}

const AUTH_STATUSES: AuthenticityStatus[] = ['No obvious concerns', 'Needs review', 'High risk'];
const ORDER_STATUSES: OrderStatus[] = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  products,
  orders,
  users,
  onCreateProduct,
  onOpenInStudio,
  onQuickUpdateProduct,
  onDeleteProduct,
  onUpdateOrderStatus,
  onUpdateUserRole,
  onDeleteUser,
}) => {
  const [productQuery, setProductQuery] = useState('');
  const [userQuery, setUserQuery] = useState('');

  const metrics = useMemo(() => {
    const published = products.filter((p) => p.isPublished).length;
    const flagged = products.filter((p) => p.authenticity.status !== 'No obvious concerns').length;
    const revenueCents = orders.reduce((sum, o) => sum + o.totalCents, 0);
    const admins = users.filter((u) => u.role === 'admin').length;
    return {
      totalProducts: products.length,
      published,
      hidden: products.length - published,
      flagged,
      totalUsers: users.length,
      admins,
      totalOrders: orders.length,
      revenueCents,
    };
  }, [products, orders, users]);

  const filteredProducts = useMemo(() => {
    if (!productQuery.trim()) return products;
    const q = productQuery.toLowerCase();
    return products.filter(
      (p) =>
        p.generatedTitle.toLowerCase().includes(q) ||
        p.productNameInput.toLowerCase().includes(q) ||
        p.generatedCategory.toLowerCase().includes(q)
    );
  }, [products, productQuery]);

  const filteredUsers = useMemo(() => {
    if (!userQuery.trim()) return users;
    const q = userQuery.toLowerCase();
    return users.filter(
      (u) => u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q)
    );
  }, [users, userQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">Admin Panel</h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Full System Control
            </span>
          </div>
          <p className="mt-0.5 text-sm text-slate-600">
            Manage all catalog listings, pricing, stock, authenticity overrides, user roles, and
            customer orders from one console.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateProduct}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Product
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Catalog Products</span>
            <Package className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{metrics.totalProducts}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {metrics.published} published • {metrics.hidden} hidden drafts
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Authenticity Alerts</span>
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{metrics.flagged}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            Needs review or High risk items
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Registered Accounts</span>
            <Users className="h-4 w-4 text-sky-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">{metrics.totalUsers}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {metrics.admins} admin{metrics.admins === 1 ? '' : 's'} •{' '}
            {metrics.totalUsers - metrics.admins} shopper
            {metrics.totalUsers - metrics.admins === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            <span>Orders &amp; Revenue</span>
            <DollarSign className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-slate-900">
            {formatCents(metrics.revenueCents)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Across {metrics.totalOrders} database order{metrics.totalOrders === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Section 1: Product Inventory & Quick Controls */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Product Catalog Controls</h2>
            <p className="text-xs text-slate-500">
              Publish/unpublish listings, update prices &amp; stock, override screening status, or
              open in Listing Studio.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Filter products…"
              aria-label="Filter catalog products"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {products.length === 0
              ? 'No products in database yet. Click "New Product" to create your first listing.'
              : 'No products match your filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Visibility</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3">Authenticity Override</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProducts.map((p) => {
                  const cover = p.images.find((i) => i.isPrimary) || p.images[0];
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3 max-w-xs">
                          {cover ? (
                            <img
                              src={cover.url}
                              alt=""
                              className="h-10 w-10 rounded-lg border border-slate-200 object-contain bg-slate-50 shrink-0"
                            />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-[10px] text-slate-400 shrink-0">
                              Img
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-bold text-slate-900">{p.generatedTitle}</p>
                            <p className="truncate text-[11px] text-slate-500">
                              {p.generatedCategory}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() =>
                            onQuickUpdateProduct(
                              p.id,
                              {
                                isPublished: !p.isPublished,
                                draftStatus: !p.isPublished ? 'published' : 'draft',
                              },
                              !p.isPublished
                                ? 'Product published to User Storefront.'
                                : 'Product hidden from User Storefront.'
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                            p.isPublished
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {p.isPublished ? (
                            <>
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              Published
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3 w-3" aria-hidden="true" />
                              Hidden
                            </>
                          )}
                        </button>
                      </td>

                      <td className="px-4 py-3">
                        <input
                          type="text"
                          defaultValue={p.askingPrice}
                          aria-label={`Price for ${p.generatedTitle}`}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            if (val && val !== p.askingPrice) {
                              onQuickUpdateProduct(
                                p.id,
                                { askingPrice: val },
                                `Updated price to ${val}.`
                              );
                            }
                          }}
                          className="w-24 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </td>

                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={0}
                          defaultValue={p.stockQty ?? 1}
                          aria-label={`Stock quantity for ${p.generatedTitle}`}
                          onBlur={(e) => {
                            const qty = Math.max(0, Number(e.target.value) || 0);
                            if (qty !== (p.stockQty ?? 1)) {
                              onQuickUpdateProduct(
                                p.id,
                                { stockQty: qty },
                                `Updated stock to ${qty}.`
                              );
                            }
                          }}
                          className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none"
                        />
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <select
                            value={p.authenticity.status}
                            aria-label={`Authenticity status for ${p.generatedTitle}`}
                            onChange={(e) => {
                              const nextStatus = e.target.value as AuthenticityStatus;
                              onQuickUpdateProduct(
                                p.id,
                                {
                                  authenticity: {
                                    ...p.authenticity,
                                    status: nextStatus,
                                  },
                                },
                                `Set authenticity status to "${nextStatus}".`
                              );
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                          >
                            {AUTH_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                          <StatusBadge status={p.authenticity.status} size="sm" />
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenInStudio(p.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            Studio
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(p.id)}
                            aria-label={`Delete ${p.generatedTitle}`}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bottom Grid: User Role Management & Orders Quick Feed */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* User Accounts & Roles */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white shadow-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">User Accounts &amp; Roles</h2>
              <p className="text-xs text-slate-500">
                Promote shoppers to Admin, demote roles, or remove user accounts from SQLite.
              </p>
            </div>
            <div className="relative w-full sm:w-48">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search users…"
                aria-label="Search registered users"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Joined</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5">
                        <p className="font-bold text-slate-900">
                          {u.displayName}{' '}
                          {isSelf && (
                            <span className="ml-1 rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              You
                            </span>
                          )}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">@{u.username}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <select
                          disabled={isSelf}
                          value={u.role}
                          aria-label={`Role for ${u.username}`}
                          onChange={(e) =>
                            onUpdateUserRole(u.id, e.target.value as 'admin' | 'user')
                          }
                          className={`rounded-lg border px-2 py-1 text-[11px] font-bold focus:outline-none ${
                            u.role === 'admin'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-slate-50 text-slate-800'
                          } disabled:opacity-70`}
                        >
                          <option value="user">user (Shopper)</option>
                          <option value="admin">admin (Full Access)</option>
                        </select>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-500">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={isSelf}
                          onClick={() => onDeleteUser(u.id)}
                          aria-label={`Delete user ${u.username}`}
                          title={isSelf ? 'Cannot delete current admin' : 'Delete user'}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 disabled:pointer-events-none"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recent Orders */}
        <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white shadow-card overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4">
            <h2 className="text-sm font-bold text-slate-900">Recent Customer Orders</h2>
            <p className="text-xs text-slate-500">Quick fulfillment status updates</p>
          </div>

          {orders.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No orders placed yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {orders.slice(0, 6).map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900">
                      {o.id} <span className="font-normal text-slate-500">• @{o.username}</span>
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {o.items.length} item{o.items.length === 1 ? '' : 's'} •{' '}
                      {formatCents(o.totalCents)}
                    </p>
                  </div>
                  <select
                    value={o.status}
                    aria-label={`Order status for ${o.id}`}
                    onChange={(e) => onUpdateOrderStatus(o.id, e.target.value as OrderStatus)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-800"
                  >
                    {ORDER_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
