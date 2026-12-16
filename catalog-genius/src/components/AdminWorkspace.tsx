import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowUpRight,
  Camera,
  Eye,
  EyeOff,
  FileEdit,
  IndianRupee,
  LayoutGrid,
  MessageSquareText,
  Package,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { formatCents } from '../api/client';
import {
  AdminUserRecord,
  AuthenticityStatus,
  AuthUser,
  ListingTone,
  MarketplaceStyleId,
  Order,
  OrderStatus,
  ProductImage,
  ProductListing,
  SellerDeclarationOption,
} from '../types/catalog';
import { AdminImageProcessingPanel } from './AdminImageProcessingPanel';
import { AdminProductStudio } from './AdminProductStudio';
import { AdminReviewChatPanel } from './AdminReviewChatPanel';
import { AdminTransparencyPanel } from './AdminTransparencyPanel';
import { ShopifyExportModal } from './ShopifyExportModal';
import { AdminListingBuilder } from './AdminListingBuilder';
import { UserStorefrontView } from './UserStorefrontView';

export type AdminTab =
  | 'overview'
  | 'builder'
  | 'product-studio'
  | 'transparency'
  | 'image-processing'
  | 'review-chat'
  | 'orders'
  | 'storefront';

interface AdminWorkspaceProps {
  currentUser: AuthUser;
  activeTab: AdminTab;
  onChangeTab: (tab: AdminTab) => void;
  products: ProductListing[];
  orders: Order[];
  users: AdminUserRecord[];
  activeProductId: string;
  onSelectProduct: (id: string) => void;
  onCreateProduct: () => void;
  onChangeField: <K extends keyof ProductListing>(field: K, value: ProductListing[K]) => void;
  onAddImages: (files: FileList, sellerDeclaration: SellerDeclarationOption) => void;
  onRemoveImage: (id: string) => void;
  onSetPrimaryImage: (id: string) => void;
  onRegenerate: (marketplace?: MarketplaceStyleId, tone?: ListingTone) => void;
  onSaveBuilder: (publish: boolean) => void;
  onQuickUpdateProduct: (id: string, patch: Partial<ProductListing>, msg: string) => void;
  onDeleteProduct: (id: string) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void;
  onUpdateUserRole: (userId: number, role: 'admin' | 'user') => void;
  onDeleteUser: (userId: number) => void;
  onCreateProductWithImage: (promptText: string, image: ProductImage) => void;
  onProductUpdated: (product: ProductListing) => void;
  onRefreshDisclosures: () => void;
  onOrderPlaced: (order: Order) => void;
  onToast: (msg: string) => void;
  isGenerating: boolean;
  isSaving: boolean;
}

const AUTH_STATUSES: AuthenticityStatus[] = ['No obvious concerns', 'Needs review', 'High risk'];
const ORDER_STATUSES: OrderStatus[] = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
  currentUser,
  activeTab,
  onChangeTab,
  products,
  orders,
  users,
  activeProductId,
  onSelectProduct,
  onCreateProduct,
  onChangeField,
  onAddImages,
  onRemoveImage,
  onSetPrimaryImage,
  onRegenerate,
  onSaveBuilder,
  onQuickUpdateProduct,
  onDeleteProduct,
  onUpdateOrderStatus,
  onUpdateUserRole,
  onDeleteUser,
  onCreateProductWithImage,
  onProductUpdated,
  onRefreshDisclosures,
  onOrderPlaced,
  onToast,
  isGenerating,
  isSaving,
}) => {
  const [productQuery, setProductQuery] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [needsReviewOnly, setNeedsReviewOnly] = useState(false);
  const [sortCol, setSortCol] = useState<'title' | 'price' | 'stock' | 'status' | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [isExportOpen, setIsExportOpen] = useState(false);

  const activeListing = products.find((p) => p.id === activeProductId) || products[0];

  const metrics = useMemo(() => {
    const published = products.filter((p) => p.isPublished).length;
    const flagged = products.filter((p) => p.authenticity.status !== 'No obvious concerns').length;
    const revenueCents = orders.reduce((sum, o) => sum + o.totalCents, 0);
    return {
      totalProducts: products.length,
      published,
      hidden: products.length - published,
      flagged,
      totalUsers: users.length,
      totalOrders: orders.length,
      revenueCents,
    };
  }, [products, orders, users]);

  const getPriceNum = (p: ProductListing) => {
    if (typeof p.priceCents === 'number' && p.priceCents > 0) return p.priceCents;
    return Math.round(Number(String(p.askingPrice || '').replace(/[^0-9.]/g, '') || 0) * 100);
  };

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (lowStockOnly && (p.stockQty ?? 1) > 3) return false;
      if (needsReviewOnly && p.authenticity.status === 'No obvious concerns') return false;
      if (!q) return true;
      return (
        p.generatedTitle.toLowerCase().includes(q) ||
        p.productNameInput.toLowerCase().includes(q) ||
        p.generatedCategory.toLowerCase().includes(q)
      );
    });
    if (!sortCol) return list;
    const sorted = [...list];
    sorted.sort((a, b) => {
      let cmp = 0;
      if (sortCol === 'title') cmp = a.generatedTitle.localeCompare(b.generatedTitle);
      else if (sortCol === 'price') cmp = getPriceNum(a) - getPriceNum(b);
      else if (sortCol === 'stock') cmp = (a.stockQty ?? 1) - (b.stockQty ?? 1);
      else cmp = a.authenticity.status.localeCompare(b.authenticity.status);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return sorted;
  }, [products, productQuery, lowStockOnly, needsReviewOnly, sortCol, sortDir]);

  const toggleSortCol = (col: 'title' | 'price' | 'stock' | 'status') => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };

  const selectedProducts = useMemo(
    () => products.filter((p) => selectedIds.includes(p.id)),
    [products, selectedIds]
  );

  const runBulkVisibility = async (publish: boolean) => {
    if (selectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      for (const id of selectedIds) {
        await onQuickUpdateProduct(
          id,
          { isPublished: publish, draftStatus: publish ? 'published' : 'draft' },
          publish ? 'Published selected items.' : 'Hidden selected items.'
        );
      }
      setSelectedIds([]);
      onToast(`${publish ? 'Published' : 'Hidden'} ${selectedIds.length} product(s).`);
    } finally {
      setBulkBusy(false);
    }
  };

  const filteredUsers = useMemo(() => {
    if (!userQuery.trim()) return users;
    const q = userQuery.toLowerCase();
    return users.filter(
      (u) => u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q)
    );
  }, [users, userQuery]);

  return (
    <div className={`space-y-6 ${activeTab !== 'storefront' ? 'noire-admin-scope' : ''}`}>
      {/* Sub-navigation Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b border-[#1F1F1F] pb-3">
        <div className="flex flex-nowrap lg:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
          {[
            { id: 'overview', label: 'Admin Panel', Icon: LayoutGrid },
            { id: 'builder', label: 'Listing Builder', Icon: FileEdit },
            { id: 'product-studio', label: 'AI Product Studio', Icon: Camera },
            { id: 'transparency', label: 'AI Transparency', Icon: ShieldCheck },
            { id: 'image-processing', label: 'Image Processing', Icon: SlidersHorizontal },
            { id: 'review-chat', label: 'Customer Review AI', Icon: MessageSquareText },
            { id: 'orders', label: `Orders (${orders.length})`, Icon: Package },
            { id: 'storefront', label: 'Storefront View', Icon: Store },
          ].map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeTab(id as AdminTab)}
                className={`inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-none px-3.5 py-2 text-[11px] font-semibold uppercase tracking-[0.1em] transition ${
                  active
                    ? 'border border-white bg-white text-[#0A0A0A]'
                    : 'border border-transparent text-[#8E8E93] hover:border-[#333333] hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-none border border-[#333333] bg-[#121212] px-3.5 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-white hover:border-white"
          >
            Export to Shopify
          </button>
          <button
            type="button"
            onClick={onCreateProduct}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-none border border-white bg-white px-3.5 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#0A0A0A] hover:bg-transparent hover:text-white"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            New Product
          </button>
        </div>
      </div>

      {/* OVERVIEW / ADMIN PANEL */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-[#78716C]">
                <span>Catalog Items</span>
                <Package className="h-4 w-4 text-[#1B4332]" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-[#1C1917]">
                {metrics.totalProducts}
              </p>
              <p className="mt-1 text-[11px] text-[#78716C]">
                {metrics.published} published • {metrics.hidden} hidden
              </p>
            </div>

            <div className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-[#78716C]">
                <span>Review Alerts</span>
                <AlertTriangle className="h-4 w-4 text-[#B45309]" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-[#1C1917]">{metrics.flagged}</p>
              <p className="mt-1 text-[11px] text-[#78716C]">Needs review or High risk</p>
            </div>

            <div className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-[#78716C]">
                <span>Accounts</span>
                <Users className="h-4 w-4 text-[#57534E]" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-[#1C1917]">
                {metrics.totalUsers}
              </p>
              <p className="mt-1 text-[11px] text-[#78716C]">Registered users</p>
            </div>

            <div className="rounded-xl border border-[#E5E2DC] bg-white p-4 shadow-card">
              <div className="flex items-center justify-between text-xs font-medium text-[#78716C]">
                <span>Revenue</span>
                <IndianRupee className="h-4 w-4 text-[#1B4332]" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold text-[#1C1917]">
                {formatCents(metrics.revenueCents)}
              </p>
              <p className="mt-1 text-[11px] text-[#78716C]">{metrics.totalOrders} orders</p>
            </div>
          </div>

          {/* Product Inventory Table */}
          <section className="overflow-hidden rounded-xl border border-[#E5E2DC] bg-white shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DC] px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-[#1C1917]">Products &amp; Inventory</h2>
                <p className="text-xs text-[#78716C]">
                  Edit price, stock, storefront visibility, or screening status inline.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLowStockOnly((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    lowStockOnly
                      ? 'border-[#A85D35] bg-[#A85D35] text-white'
                      : 'border-[#D6D3CD] bg-[#FAF9F6] text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  Low Stock (≤ 3)
                </button>
                <button
                  type="button"
                  onClick={() => setNeedsReviewOnly((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    needsReviewOnly
                      ? 'border-[#A85D35] bg-[#A85D35] text-white'
                      : 'border-[#D6D3CD] bg-[#FAF9F6] text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  Needs Review
                </button>
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A8A29E]" />
                  <input
                    type="search"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Filter products…"
                    className="w-full rounded-lg border border-[#D6D3CD] bg-[#FAF9F6] py-1.5 pl-8 pr-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E2DC] bg-[#F8F7F3] px-5 py-2.5 text-xs">
                <span className="font-semibold text-[#191919]">
                  {selectedIds.length} product(s) selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkVisibility(true)}
                    className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 font-semibold text-[#191919] hover:bg-[#EEECE5] disabled:opacity-50"
                  >
                    Publish Selected
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkVisibility(false)}
                    className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 font-semibold text-[#191919] hover:bg-[#EEECE5] disabled:opacity-50"
                  >
                    Hide Selected
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setIsExportOpen(true)}
                    className="rounded-lg border border-[#D6D3CD] bg-white px-2.5 py-1 font-semibold text-[#191919] hover:bg-[#EEECE5] disabled:opacity-50"
                  >
                    Export Shopify CSV
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() =>
                      setConfirmAction({
                        title: `Delete ${selectedIds.length} product(s)?`,
                        message:
                          'This removes all selected listings from the database permanently.',
                        onConfirm: async () => {
                          setBulkBusy(true);
                          try {
                            for (const id of selectedIds) {
                              await onDeleteProduct(id);
                            }
                            setSelectedIds([]);
                          } finally {
                            setBulkBusy(false);
                          }
                        },
                      })
                    }
                    className="rounded-lg bg-[#B83C32] px-2.5 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    Delete Selected
                  </button>
                </div>
              </div>
            )}

            {filteredProducts.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#78716C] space-y-2">
                <p>
                  {products.length === 0
                    ? 'No products yet. Click "New Product" to add your first listing.'
                    : 'No products match the active filters.'}
                </p>
                {(lowStockOnly || needsReviewOnly || productQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setLowStockOnly(false);
                      setNeedsReviewOnly(false);
                      setProductQuery('');
                    }}
                    className="text-xs font-semibold text-[#A85D35] hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E5E2DC] bg-[#FAF9F6] text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                    <tr>
                      <th className="w-9 px-4 py-3">
                        <input
                          type="checkbox"
                          aria-label="Select all visible products"
                          checked={
                            filteredProducts.length > 0 &&
                            filteredProducts.every((p) => selectedIds.includes(p.id))
                          }
                          onChange={() => {
                            const visibleIds = filteredProducts.map((p) => p.id);
                            const allSelected = visibleIds.every((id) => selectedIds.includes(id));
                            setSelectedIds(
                              allSelected
                                ? selectedIds.filter((id) => !visibleIds.includes(id))
                                : Array.from(new Set([...selectedIds, ...visibleIds]))
                            );
                          }}
                        />
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('title')}
                          className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                        >
                          Product <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3">Visibility</th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('price')}
                          className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                        >
                          Price <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('stock')}
                          className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                        >
                          Stock <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('status')}
                          className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                        >
                          Status <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0EDE8]">
                    {filteredProducts.map((p) => {
                      const cover = p.images.find((i) => i.isPrimary) || p.images[0];
                      const checked = selectedIds.includes(p.id);
                      return (
                        <tr key={p.id} className={checked ? 'bg-[#EEECE5]/60' : 'hover:bg-[#FAF9F6]'}>
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              aria-label={`Select ${p.generatedTitle}`}
                              checked={checked}
                              onChange={() =>
                                setSelectedIds((prev) =>
                                  checked ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                                )
                              }
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3 max-w-xs">
                              {cover ? (
                                <img
                                  src={cover.url}
                                  alt=""
                                  className="h-9 w-9 rounded border border-[#E5E2DC] object-contain bg-[#FAF9F6] shrink-0"
                                />
                              ) : (
                                <div className="flex h-9 w-9 items-center justify-center rounded border border-[#E5E2DC] bg-[#F7F6F2] text-[10px] text-[#A8A29E] shrink-0">
                                  Img
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[#1C1917]">
                                  {p.generatedTitle}
                                </p>
                                <p className="truncate text-[11px] text-[#78716C]">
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
                                  !p.isPublished ? 'Published to storefront.' : 'Hidden from storefront.'
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                                p.isPublished
                                  ? 'border-[#C2DDD0] bg-[#EFF6F2] text-[#1B4332]'
                                  : 'border-[#E5E2DC] bg-[#F7F6F2] text-[#57534E]'
                              }`}
                            >
                              {p.isPublished ? (
                                <>
                                  <Eye className="h-3 w-3" /> Published
                                </>
                              ) : (
                                <>
                                  <EyeOff className="h-3 w-3" /> Hidden
                                </>
                              )}
                            </button>
                          </td>

                          <td className="px-4 py-3">
                            <input
                              type="text"
                              defaultValue={p.askingPrice}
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
                              className="w-24 rounded border border-[#D6D3CD] px-2 py-1 font-mono text-xs font-medium"
                            />
                          </td>

                          <td className="px-4 py-3">
                            <input
                              type="number"
                              min={0}
                              defaultValue={p.stockQty ?? 1}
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
                              className="w-16 rounded border border-[#D6D3CD] px-2 py-1 font-mono text-xs font-medium"
                            />
                          </td>

                          <td className="px-4 py-3">
                            <select
                              value={p.authenticity.status}
                              onChange={(e) =>
                                onQuickUpdateProduct(
                                  p.id,
                                  {
                                    authenticity: {
                                      ...p.authenticity,
                                      status: e.target.value as AuthenticityStatus,
                                    },
                                  },
                                  `Updated status to ${e.target.value}.`
                                )
                              }
                              className="rounded border border-[#D6D3CD] bg-white px-2 py-1 text-[11px] font-medium"
                            >
                              {AUTH_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectProduct(p.id);
                                  onChangeTab('builder');
                                }}
                                className="inline-flex items-center gap-1 rounded bg-[#1C1917] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#292524]"
                              >
                                Edit <ArrowUpRight className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({
                                    title: `Delete "${p.generatedTitle}"?`,
                                    message: 'This product listing and its local associations will be permanently removed.',
                                    onConfirm: () => onDeleteProduct(p.id),
                                  })
                                }
                                aria-label={`Delete ${p.generatedTitle}`}
                                className="rounded border border-[#D6D3CD] p-1 text-[#78716C] hover:text-[#991B1B]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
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

          {/* Users & Roles */}
          <section className="overflow-hidden rounded-xl border border-[#E5E2DC] bg-white shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DC] px-5 py-4">
              <div>
                <h2 className="text-sm font-bold text-[#1C1917]">User Accounts</h2>
                <p className="text-xs text-[#78716C]">Manage shopper and admin roles.</p>
              </div>
              <input
                type="search"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Search users…"
                className="w-full sm:w-52 rounded-lg border border-[#D6D3CD] bg-[#FAF9F6] px-3 py-1.5 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DC] bg-[#FAF9F6] text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                  <tr>
                    <th className="px-4 py-2.5">User</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Created</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EDE8]">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr key={u.id}>
                        <td className="px-4 py-2.5">
                          <span className="font-semibold text-[#1C1917]">{u.displayName}</span>{' '}
                          <span className="font-mono text-[11px] text-[#78716C]">@{u.username}</span>
                          {isSelf && (
                            <span className="ml-1.5 rounded bg-[#EFF6F2] px-1.5 py-0.5 text-[10px] font-semibold text-[#1B4332]">
                              You
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            disabled={isSelf}
                            value={u.role}
                            onChange={(e) =>
                              onUpdateUserRole(u.id, e.target.value as 'admin' | 'user')
                            }
                            className="rounded border border-[#D6D3CD] bg-white px-2 py-1 text-[11px] font-semibold disabled:opacity-60"
                          >
                            <option value="user">user</option>
                            <option value="admin">admin</option>
                          </select>
                        </td>
                        <td className="px-4 py-2.5 text-[11px] text-[#78716C]">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isSelf}
                            onClick={() =>
                              setConfirmAction({
                                title: `Remove user @${u.username}?`,
                                message: 'This permanently deletes the account.',
                                onConfirm: () => onDeleteUser(u.id),
                              })
                            }
                            aria-label={`Delete ${u.username}`}
                            className="rounded border border-[#D6D3CD] p-1 text-[#78716C] hover:text-[#991B1B] disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* LISTING BUILDER */}
      {activeTab === 'builder' && (
        <>
          {!activeListing ? (
            <div className="mx-auto max-w-lg rounded-xl border border-dashed border-[#D6D3CD] bg-white p-10 text-center">
              <h2 className="text-base font-bold text-[#1C1917]">No products yet</h2>
              <p className="mt-1 text-xs text-[#78716C]">
                Create your first product to upload photos, generate listing copy, and publish to
                the Storefront.
              </p>
              <button
                type="button"
                onClick={onCreateProduct}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Create Product
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {products.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E2DC] bg-white px-4 py-2.5">
                  <span className="text-xs font-semibold text-[#78716C]">Editing:</span>
                  {products.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectProduct(item.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                        item.id === activeListing.id
                          ? 'border-[#1B4332] bg-[#EFF6F2] text-[#1B4332]'
                          : 'border-[#E5E2DC] bg-[#FAF9F6] text-[#57534E]'
                      }`}
                    >
                      {item.productNameInput.slice(0, 24)}
                    </button>
                  ))}
                </div>
              )}

              <AdminListingBuilder
                listing={activeListing}
                isGenerating={isGenerating}
                isSaving={isSaving}
                onChangeField={onChangeField}
                onAddImages={onAddImages}
                onRemoveImage={onRemoveImage}
                onSetPrimaryImage={onSetPrimaryImage}
                onRegenerate={onRegenerate}
                onSave={onSaveBuilder}
              />
            </div>
          )}
        </>
      )}

      {/* AI PRODUCT STUDIO (Unified studio + conversational image generator) */}
      {activeTab === 'product-studio' && (
        <AdminProductStudio
          products={products}
          activeProductId={activeProductId}
          onProductUpdated={onProductUpdated}
          onCreateProductWithImage={onCreateProductWithImage}
          onToast={onToast}
        />
      )}

      {/* AI TRANSPARENCY & DISCLOSURES */}
      {activeTab === 'transparency' && (
        <AdminTransparencyPanel
          onDisclosureUpdated={onRefreshDisclosures}
          onToast={onToast}
        />
      )}

      {/* GEMINI IMAGE PROCESSING PANEL */}
      {activeTab === 'image-processing' && (
        <AdminImageProcessingPanel
          products={products}
          onProductUpdated={onProductUpdated}
          onToast={onToast}
        />
      )}

      {/* CUSTOMER REVIEW AI CHATBOT */}
      {activeTab === 'review-chat' && (
        <AdminReviewChatPanel
          products={products}
          orders={orders}
          onToast={onToast}
        />
      )}

      {/* ORDERS TAB */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          {orders.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D6D3CD] bg-white py-14 text-center text-xs text-[#78716C]">
              No customer orders yet.
            </div>
          ) : (
            orders.map((order) => (
              <div
                key={order.id}
                className="rounded-xl border border-[#E5E2DC] bg-white p-5 shadow-card space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EDE8] pb-3">
                  <div>
                    <p className="font-mono text-sm font-bold text-[#1C1917]">
                      {order.id} <span className="font-sans text-xs font-normal text-[#78716C]">• @{order.username}</span>
                    </p>
                    <p className="text-xs text-[#57534E]">
                      {order.shippingName} — {order.shippingAddress}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <Truck className="h-3.5 w-3.5 text-[#1B4332]" />
                      <select
                        value={order.status}
                        onChange={(e) =>
                          onUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                        }
                        className="rounded border border-[#D6D3CD] bg-white px-2.5 py-1 text-xs font-semibold"
                      >
                        {ORDER_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </label>
                    <span className="font-mono text-sm font-bold text-[#1C1917]">
                      {formatCents(order.totalCents)}
                    </span>
                  </div>
                </div>
                <ul className="divide-y divide-[#F0EDE8] text-xs">
                  {order.items.map((item, idx) => (
                    <li key={idx} className="flex justify-between py-1.5">
                      <span>
                        {item.title} × {item.quantity}
                      </span>
                      <span className="font-mono font-semibold">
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

      {/* STOREFRONT PREVIEW TAB */}
      {activeTab === 'storefront' && (
        <UserStorefrontView
          user={currentUser}
          products={products}
          orders={orders}
          onOrderPlaced={onOrderPlaced}
          onToast={onToast}
        />
      )}

      {/* Confirmation Modal for Destructive Actions */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-none border border-[#333333] bg-[#121212] p-5 shadow-elevated space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-white">{confirmAction.title}</h3>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                aria-label="Close confirmation"
              >
                <X className="h-4 w-4 text-[#8E8E93]" />
              </button>
            </div>
            <p className="text-xs text-[#A1A1AA]">{confirmAction.message}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmAction.onConfirm;
                  setConfirmAction(null);
                  await fn();
                }}
                className="rounded-none bg-[#EF4444] px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-white"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <ShopifyExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        products={selectedProducts.length > 0 ? selectedProducts : products}
        onToast={onToast}
      />
    </div>
  );
};
