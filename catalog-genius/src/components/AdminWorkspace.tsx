import { resolvePriceCents } from '../../shared/price.mjs';
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowUpRight,
  Coins,
  Eye,
  EyeOff,
  FileSpreadsheet,
  IndianRupee,
  Layers,
  LayoutGrid,
  Menu,
  MessageSquareText,
  Package,
  Plug,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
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
  RightsConfirmation,
  SellerDeclarationOption,
} from '../types/catalog';
import { AdminAnalyticsGraphs } from './AdminAnalyticsGraphs';
import { ActivityHistoryCard } from './ActivityHistoryCard';
import { AdminBulkCreateStudio } from './AdminBulkCreateStudio';
import { AdminIntegrationsPanel, AdminSettingsPanel } from './AdminIntegrationsAndSettings';
import { AdminPricingCreditsPanel } from './AdminPricingCreditsPanel';
import { AdminReviewChatPanel } from './AdminReviewChatPanel';
import { AdminTransparencyPanel } from './AdminTransparencyPanel';
import { AdminUnifiedStudio, UnifiedStudioStep } from './AdminUnifiedStudio';
import { ShopifyExportModal } from './ShopifyExportModal';
import { isUnconfirmed } from '../utils/imageRights';
import { ShopifyExportModule } from './ShopifyExportModule';
import { StorefrontBuilder } from './builder/StorefrontBuilder';
import { StudioWorkflowView } from './studio/StudioWorkflowView';

export type AdminTab =
  | 'overview'
  | 'studio-hub'
  | 'bulk-create'
  | 'builder'
  | 'product-studio'
  | 'image-processing'
  | 'catalog'
  | 'transparency'
  | 'review-chat'
  | 'storefront'
  | 'shopify-export'
  | 'integrations'
  | 'pricing'
  | 'settings';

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
  onAddImages: (files: FileList, sellerDeclaration: SellerDeclarationOption, rights: RightsConfirmation) => void;
  onRemoveImage: (id: string) => void;
  onSetPrimaryImage: (id: string) => void;
  onRegenerate: (marketplace?: MarketplaceStyleId, tone?: ListingTone) => void;
  onSaveBuilder: (publish: boolean) => void;
  /** Resolves with the reason when the change was refused. */
  onQuickUpdateProduct: (id: string, patch: Partial<ProductListing>, msg: string) => Promise<string | null>;
  onDeleteProduct: (id: string) => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus, options?: { autoFulfill?: boolean }) => void;
  onOrdersReplaced?: (orders: Order[]) => void;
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
  onUpdateOrderStatus: _onUpdateOrderStatus,
  onOrdersReplaced: _onOrdersReplaced,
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
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [trustSubView, setTrustSubView] = useState<'disclosures' | 'review-ai'>('disclosures');

  const isStudioHubOpen =
    activeTab === 'studio-hub' ||
    activeTab === 'builder' ||
    activeTab === 'product-studio' ||
    activeTab === 'image-processing';
  const studioInitialStep: UnifiedStudioStep =
    activeTab === 'product-studio' || activeTab === 'image-processing' ? 2 : 1;

  const [studioMode, setStudioMode] = useState<'automatic' | 'manual'>('automatic');
  useEffect(() => {
    // Links to one manual tool open the manual view.
    if (['builder', 'product-studio', 'image-processing'].includes(activeTab)) setStudioMode('manual');
    if (activeTab === 'studio-hub') setStudioMode('automatic');
  }, [activeTab]);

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

  const getPriceNum = (p: ProductListing) => resolvePriceCents(p);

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

  const runBulkVisibility = async (publish: boolean) => {
    if (selectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    try {
      const refused: Array<{ id: string; reason: string }> = [];
      for (const id of selectedIds) {
        const reason = await onQuickUpdateProduct(
          id,
          { isPublished: publish, draftStatus: publish ? 'published' : 'draft' },
          publish ? 'Published selected items.' : 'Hidden selected items.'
        );
        if (reason) refused.push({ id, reason });
      }
      // The refused products stay selected, so they are easy to find.
      setSelectedIds(refused.map((r) => r.id));
      const done = `${publish ? 'Published' : 'Hidden'} ${selectedIds.length - refused.length} product(s).`;
      onToast(refused.length ? `${done} ${refused.length} not changed: ${refused[0].reason}` : done);
    } finally {
      setBulkBusy(false);
    }
  };

  const [sidebarPinned, setSidebarPinned] = useState<boolean | null>(null);
  // The storefront builder needs the width, so the navigation starts as icons there.
  const sidebarCollapsed = sidebarPinned ?? activeTab === 'storefront';

  const navItems = [
    { id: 'overview', label: 'Dashboard', Icon: LayoutGrid },
    { id: 'studio-hub', label: 'AI Image Studio', Icon: Sparkles },
    { id: 'bulk-create', label: 'Bulk AI Studio', Icon: Layers },
    { id: 'catalog', label: 'Product Catalog', Icon: Package },
    { id: 'transparency', label: 'Authenticity Lab', Icon: ShieldCheck },
    { id: 'storefront', label: 'Storefront Preview', Icon: Store },
    { id: 'shopify-export', label: 'Shopify & Woo', Icon: FileSpreadsheet },
    { id: 'integrations', label: 'MCP & Connectors', Icon: Plug },
    { id: 'pricing', label: 'Pricing & Credits', Icon: Coins },
    { id: 'settings', label: 'Workspace Settings', Icon: Settings },
  ] as const;

  const activeNavMeta =
    navItems.find(
      (item) =>
        item.id === activeTab ||
        (item.id === 'studio-hub' && isStudioHubOpen) ||
        (item.id === 'transparency' && activeTab === 'review-chat')
    ) || navItems[0];

  return (
    <div
      className={`flex flex-col lg:flex-row ${activeTab === 'storefront' ? 'gap-4' : 'gap-6'}`}
    >
      {/* Desktop navigation */}
      <aside
        aria-label="Workspace navigation"
        className={`hidden lg:flex flex-col shrink-0 lg:sticky lg:top-20 lg:self-start rounded-xl border border-line bg-surface p-3 shadow-soft transition-all ${
          sidebarCollapsed ? 'w-[68px]' : 'w-60'
        }`}
      >
        <div className="flex items-center justify-between px-2 py-1.5 mb-3 border-b border-line">
          {!sidebarCollapsed && (
            <span className="text-xs font-medium uppercase tracking-widest text-muted">
              Workspace
            </span>
          )}
          <button
            type="button"
            onClick={() => setSidebarPinned(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-full text-muted hover:text-espresso"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>
        <nav className="space-y-1 flex-1">
          {navItems.map(({ id, label, Icon }) => {
            const active =
              activeTab === id ||
              (id === 'studio-hub' && isStudioHubOpen) ||
              (id === 'transparency' && activeTab === 'review-chat');
            return (
              <button
                key={id}
                type="button"
                title={label}
                onClick={() => onChangeTab(id as AdminTab)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-medium transition ${
                  active
                    ? 'bg-sandstone text-espresso'
                    : 'text-muted hover:bg-canvas hover:text-espresso'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed && <span className="truncate">{label}</span>}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        {/* Mobile / Tablet Compact Navigation */}
        <div className="flex lg:hidden flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 border-b border-line">
          {navItems.map(({ id, label, Icon }) => {
            const active =
              activeTab === id ||
              (id === 'studio-hub' && isStudioHubOpen) ||
              (id === 'transparency' && activeTab === 'review-chat');
            return (
              <button
                key={id}
                type="button"
                onClick={() => onChangeTab(id as AdminTab)}
                className={`inline-flex min-h-[38px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-sandstone text-espresso'
                    : 'text-muted hover:text-espresso'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Workspace header. The storefront builder has its own toolbar. */}
        <div className={`${activeTab === 'storefront' ? 'hidden' : 'flex'} flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-3.5`}>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
              Catalog Genius workspace
            </p>
            <h2 className="font-serif text-2xl font-medium tracking-tight">{activeNavMeta.label}</h2>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsExportOpen(true)}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full border border-line bg-sandstone px-3.5 py-2 text-xs font-medium hover:opacity-90"
            >
              Export to Shopify
            </button>
            <button
              type="button"
              onClick={onCreateProduct}
              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full bg-terracotta px-3.5 py-2 text-xs font-medium text-white hover:bg-terracotta-hover"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              New Product
            </button>
          </div>
        </div>

      <div key={activeTab} className="space-y-6">
      {/* DASHBOARD OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="cg-btn rounded-xl border border-line bg-surface p-4 hover:border-terracotta">
              <div className="flex items-center justify-between text-xs font-medium text-muted">
                <span>Canonical Products</span>
                <Package className="h-4 w-4 text-terracotta-deep" aria-hidden="true" />
              </div>
              <p className="mt-2 font-serif text-3xl text-espresso font-medium lining-nums">
                {metrics.totalProducts}
              </p>
              <p className="mt-1 text-xs text-muted">
                {metrics.published} published • {metrics.hidden} drafts
              </p>
            </div>

            <div className="cg-btn rounded-xl border border-line bg-surface p-4 hover:border-terracotta">
              <div className="flex items-center justify-between text-xs font-medium text-muted">
                <span>Authenticity Alerts</span>
                <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
              </div>
              <p className="mt-2 font-serif text-3xl text-espresso font-medium lining-nums">{metrics.flagged}</p>
              <p className="mt-1 text-xs text-muted">Needs review or flagged photos</p>
            </div>

            <div className="cg-btn rounded-xl border border-line bg-surface p-4 hover:border-terracotta">
              <div className="flex items-center justify-between text-xs font-medium text-muted">
                <span>Images Tracked</span>
                <ShieldCheck className="h-4 w-4 text-success" aria-hidden="true" />
              </div>
              <p className="mt-2 font-serif text-3xl text-espresso font-medium lining-nums">
                {products.reduce((s, p) => s + p.images.length, 0)}
              </p>
              <p className="mt-1 text-xs text-muted">Individual image disclosures</p>
            </div>

            <div className="cg-btn rounded-xl border border-line bg-surface p-4 hover:border-terracotta">
              <div className="flex items-center justify-between text-xs font-medium text-muted">
                <span>Catalog Value</span>
                <IndianRupee className="h-4 w-4 text-terracotta-deep" aria-hidden="true" />
              </div>
              <p className="mt-2 font-serif text-3xl text-espresso font-medium lining-nums">
                {formatCents(
                  products.reduce((s, p) => s + getPriceNum(p) * Math.max(1, p.stockQty ?? 1), 0)
                )}
              </p>
              <p className="mt-1 text-xs text-muted">
                {products.reduce((s, p) => s + Math.max(1, p.stockQty ?? 1), 0)} units in stock •{' '}
                {formatCents(orders.reduce((s, o) => s + Number(o.totalCents || 0), 0))} revenue
              </p>
            </div>
          </div>

          {/* Primary Pipeline Quick Actions */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onChangeTab('studio-hub')}
              className="cg-btn flex items-center justify-between rounded-xl border border-line bg-surface p-4 text-left hover:border-terracotta"
            >
              <div>
                <p className="font-serif text-base font-medium tracking-tight text-espresso">
                  1. AI Studio — Product Creation
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Input → Generate Views → Fidelity → Listing Copy
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-terracotta-deep shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('transparency')}
              className="cg-btn flex items-center justify-between rounded-xl border border-line bg-surface p-4 text-left hover:border-terracotta"
            >
              <div>
                <p className="font-serif text-base font-medium tracking-tight text-espresso">
                  2. Authenticity &amp; Forensics Lab
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Heatmaps, C2PA, compression &amp; Review Copilot
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-terracotta-deep shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('shopify-export')}
              className="cg-btn flex items-center justify-between rounded-xl border border-line bg-surface p-4 text-left hover:border-terracotta"
            >
              <div>
                <p className="font-serif text-base font-medium tracking-tight text-espresso">
                  3. Export to Shopify &amp; Woo
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  Validated 32-column CSV, Admin API &amp; ZIP bundle
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-terracotta-deep shrink-0" aria-hidden="true" />
            </button>
          </div>

          {/* Monthly Revenue, Product Views & Value, Weekly View & Category Breakdown Graphs */}
          <AdminAnalyticsGraphs products={products} orders={orders} />
        </div>
      )}

      {/* PRODUCT CATALOG PAGE */}
      {activeTab === 'catalog' && (
        <div className="space-y-4">

          {/* Product Inventory Table */}
          <section className="overflow-hidden rounded-xl border border-line bg-surface shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">Products &amp; Inventory</h2>
                <p className="text-xs text-muted">
                  Edit price, stock, storefront visibility, or screening status inline.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLowStockOnly((v) => !v)}
                  className={`rounded-full border px-2.5 py-1.5 text-xs font-medium transition ${
                    lowStockOnly
                      ? 'border-line-strong bg-sandstone text-espresso'
                      : 'border-line bg-canvas text-muted hover:text-espresso'
                  }`}
                >
                  Low Stock (≤ 3)
                </button>
                <button
                  type="button"
                  onClick={() => setNeedsReviewOnly((v) => !v)}
                  className={`rounded-full border px-2.5 py-1.5 text-xs font-medium transition ${
                    needsReviewOnly
                      ? 'border-line-strong bg-sandstone text-espresso'
                      : 'border-line bg-canvas text-muted hover:text-espresso'
                  }`}
                >
                  Needs Review
                </button>
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                  <input
                    type="search"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Filter products…"
                    className="w-full rounded-lg border border-line bg-paper py-1.5 pl-8 pr-3 text-xs focus:border-terracotta focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas px-5 py-2.5 text-xs">
                <span className="font-medium text-espresso">
                  {selectedIds.length} product(s) selected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkVisibility(true)}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium text-espresso hover:bg-sandstone disabled:opacity-50"
                  >
                    Publish Selected
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void runBulkVisibility(false)}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium text-espresso hover:bg-sandstone disabled:opacity-50"
                  >
                    Hide Selected
                  </button>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => setIsExportOpen(true)}
                    className="rounded-full border border-line bg-surface px-2.5 py-1 font-medium text-espresso hover:bg-sandstone disabled:opacity-50"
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
                    className="rounded-full bg-danger px-2.5 py-1 font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    Delete Selected
                  </button>
                </div>
              </div>
            )}

            {filteredProducts.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted space-y-2">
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
                    className="text-xs font-medium text-terracotta-deep hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-canvas text-[11px] font-medium uppercase tracking-widest text-muted">
                    <tr>
                      <th className="w-9 px-3 py-3">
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
                      <th className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('title')}
                          className="inline-flex items-center gap-1 uppercase tracking-widest hover:text-espresso"
                        >
                          Product <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-3">Visibility</th>
                      <th className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('price')}
                          className="inline-flex items-center gap-1 uppercase tracking-widest hover:text-espresso"
                        >
                          Price <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('stock')}
                          className="inline-flex items-center gap-1 uppercase tracking-widest hover:text-espresso"
                        >
                          Stock <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSortCol('status')}
                          className="inline-flex items-center gap-1 uppercase tracking-widest hover:text-espresso"
                        >
                          Status <ArrowDownUp className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredProducts.map((p) => {
                      const cover = p.images.find((i) => i.isPrimary) || p.images[0];
                      const checked = selectedIds.includes(p.id);
                      return (
                        <tr key={p.id} className={checked ? 'bg-sandstone/60' : 'hover:bg-sandstone/60'}>
                          <td className="px-3 py-3">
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
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-3 max-w-[15rem]">
                              {cover ? (
                                <img
                                  src={cover.url}
                                  alt=""
                                  className="h-9 w-9 rounded-lg border border-line object-contain bg-canvas shrink-0"
                                />
                              ) : (
                                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-canvas text-[10px] text-muted shrink-0">
                                  Img
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="truncate font-medium text-espresso">
                                  {p.generatedTitle}
                                </p>
                                <p className="truncate text-[11px] text-muted">
                                  {p.generatedCategory}
                                </p>
                                {p.images.some(isUnconfirmed) ? (
                                  <p className="truncate text-[11px] text-warning">Photo rights not confirmed</p>
                                ) : (
                                  p.images.some((img) => !img.rights) && (
                                    <p className="truncate text-[11px] text-muted">Rights not recorded</p>
                                  )
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3">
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
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                                p.isPublished
                                  ? 'border-success-line bg-success-tint text-success'
                                  : 'border-line bg-canvas text-muted'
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

                          <td className="px-3 py-3">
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
                              className="w-24 rounded-lg border border-line px-2 py-1 font-mono text-xs font-medium"
                            />
                          </td>

                          <td className="px-3 py-3">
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
                              className="w-14 rounded-lg border border-line px-2 py-1 font-mono text-xs font-medium"
                            />
                          </td>

                          <td className="px-3 py-3">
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
                              className="rounded-lg border border-line bg-paper px-2 py-1 text-[11px] font-medium"
                            >
                              {AUTH_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="px-3 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectProduct(p.id);
                                  onChangeTab('builder');
                                }}
                                className="inline-flex items-center gap-1 rounded-full border border-line-strong px-2.5 py-1 text-[11px] font-medium text-espresso hover:bg-sandstone"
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
                                className="rounded-full border border-line p-1 text-muted hover:text-danger"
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

        </div>
      )}

      {/* AI STUDIO — UNIFIED PRODUCT CREATION */}
      {isStudioHubOpen && (
        <div className="space-y-4">
          <div role="group" aria-label="AI Studio view" className="flex flex-wrap gap-2">
            {(
              [
                ['automatic', 'Automatic'],
                ['manual', 'Manual tools'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={studioMode === mode}
                onClick={() => setStudioMode(mode)}
                className={`rounded-full border px-4 py-1.5 text-xs font-medium ${
                  studioMode === mode
                    ? 'border-line-strong bg-sandstone text-espresso'
                    : 'border-line text-muted hover:text-espresso'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {studioMode === 'automatic' ? (
            <StudioWorkflowView products={products} onProductUpdated={onProductUpdated} onToast={onToast} />
          ) : (
            <AdminUnifiedStudio
              products={products}
              activeListing={activeListing}
              activeProductId={activeProductId}
              initialSubStep={studioInitialStep}
              isGenerating={isGenerating}
              isSaving={isSaving}
              onSelectProduct={onSelectProduct}
              onCreateProduct={onCreateProduct}
              onChangeField={onChangeField}
              onAddImages={onAddImages}
              onRemoveImage={onRemoveImage}
              onSetPrimaryImage={onSetPrimaryImage}
              onRegenerate={onRegenerate}
              onSaveBuilder={onSaveBuilder}
              onProductUpdated={onProductUpdated}
              onCreateProductWithImage={onCreateProductWithImage}
              onOpenStorefrontPreview={() => onChangeTab('storefront')}
              onOpenShopifyExport={() => onChangeTab('shopify-export')}
              onToast={onToast}
            />
          )}
        </div>
      )}

      {/* AUTHENTICITY & TRUST (Forensics Lab + Disclosures + Customer Review AI) */}
      {(activeTab === 'transparency' || activeTab === 'review-chat') && (
        <div className="space-y-4">
          <div className="rounded-xl flex flex-wrap items-center gap-2 border border-line bg-surface p-2">
            <button
              type="button"
              onClick={() => {
                setTrustSubView('disclosures');
                onChangeTab('transparency');
              }}
              className={`rounded-full inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium ${
                activeTab !== 'review-chat' && trustSubView === 'disclosures'
                  ? 'border-line-strong bg-sandstone text-espresso'
                  : 'border-line bg-canvas text-muted hover:text-espresso'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Forensics Lab &amp; Image Disclosures
            </button>
            <button
              type="button"
              onClick={() => {
                setTrustSubView('review-ai');
                onChangeTab('review-chat');
              }}
              className={`rounded-full inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium ${
                activeTab === 'review-chat' || trustSubView === 'review-ai'
                  ? 'border-line-strong bg-sandstone text-espresso'
                  : 'border-line bg-canvas text-muted hover:text-espresso'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Customer Review AI Copilot
            </button>
          </div>

          {activeTab === 'review-chat' || trustSubView === 'review-ai' ? (
            <AdminReviewChatPanel
              products={products}
              orders={orders}
              onToast={onToast}
            />
          ) : (
            <AdminTransparencyPanel
              products={products}
              onProductUpdated={onProductUpdated}
              onDisclosureUpdated={onRefreshDisclosures}
              onToast={onToast}
            />
          )}
        </div>
      )}

      {/* SHOPIFY & WOOCOMMERCE EXPORT MODULE */}
      {activeTab === 'shopify-export' && (
        <ShopifyExportModule
          products={products}
          initialSelectedIds={selectedIds}
          onToast={onToast}
        />
      )}

      {activeTab === 'bulk-create' && (
        <AdminBulkCreateStudio products={products} onToast={onToast} />
      )}

      {activeTab === 'pricing' && (
        <AdminPricingCreditsPanel onToast={onToast} />
      )}

      {/* INTEGRATIONS (Shopify Webhooks + WooCommerce + Gmail OAuth Alerts) */}
      {activeTab === 'integrations' && (
        <AdminIntegrationsPanel
          onOpenShopifyExport={() => onChangeTab('shopify-export')}
          onSelectProduct={(id) => {
            onSelectProduct(id);
            onChangeTab('studio-hub');
          }}
          onToast={onToast}
        />
      )}

      {/* SETTINGS (Light/Dark/System Theme, Environment Readiness & User Roles) */}
      {activeTab === 'settings' && (
        <div className="space-y-5">
          <AdminSettingsPanel
            currentUser={currentUser}
            users={users}
            onUpdateUserRole={onUpdateUserRole}
            onDeleteUser={onDeleteUser}
            onRequestDeleteUserConfirm={(u) =>
              setConfirmAction({
                title: `Remove user @${u.username}?`,
                message: 'This permanently deletes the account.',
                onConfirm: () => onDeleteUser(u.id),
              })
            }
          />
          <ActivityHistoryCard onToast={onToast} />
        </div>
      )}

      {/* STOREFRONT PREVIEW TAB */}
      {activeTab === 'storefront' && (
        <StorefrontBuilder
          products={products}
          onOrderPlaced={onOrderPlaced}
          onEditProduct={(p) => {
            onSelectProduct(p.id);
            onChangeTab('builder');
          }}
          onOpenLedgerAdmin={() => onChangeTab('transparency')}
          onToast={onToast}
        />
      )}

      {/* Confirmation Modal for Destructive Actions */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-5 shadow-lift space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">{confirmAction.title}</h3>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                aria-label="Close confirmation"
              >
                <X className="h-4 w-4 text-muted" />
              </button>
            </div>
            <p className="text-xs text-muted">{confirmAction.message}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-full border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-espresso"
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
                className="rounded-full bg-danger px-3.5 py-1.5 text-xs font-medium text-white"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      <ShopifyExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        products={products}
        initialSelectedIds={selectedIds}
        onToast={onToast}
      />
      </div>
    </div>
  );
};
