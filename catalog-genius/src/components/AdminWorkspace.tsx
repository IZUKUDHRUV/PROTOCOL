import React, { useMemo, useState } from 'react';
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
  Palette,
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
  SellerDeclarationOption,
} from '../types/catalog';
import { AdminAnalyticsGraphs } from './AdminAnalyticsGraphs';
import { AdminBrandAssetsPanel } from './AdminBrandAssetsPanel';
import { AdminBulkCreateStudio } from './AdminBulkCreateStudio';
import { AdminIntegrationsPanel, AdminSettingsPanel } from './AdminIntegrationsAndSettings';
import { AdminPricingCreditsPanel } from './AdminPricingCreditsPanel';
import { AdminReviewChatPanel } from './AdminReviewChatPanel';
import { AdminTransparencyPanel } from './AdminTransparencyPanel';
import { AdminUnifiedStudio, UnifiedStudioStep } from './AdminUnifiedStudio';
import { ShopifyExportModal } from './ShopifyExportModal';
import { ShopifyExportModule } from './ShopifyExportModule';
import { UserStorefrontView } from './UserStorefrontView';

export type AdminTab =
  | 'overview'
  | 'studio-hub'
  | 'bulk-create'
  | 'brand-assets'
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
  onAddImages: (files: FileList, sellerDeclaration: SellerDeclarationOption) => void;
  onRemoveImage: (id: string) => void;
  onSetPrimaryImage: (id: string) => void;
  onRegenerate: (marketplace?: MarketplaceStyleId, tone?: ListingTone) => void;
  onSaveBuilder: (publish: boolean) => void;
  onQuickUpdateProduct: (id: string, patch: Partial<ProductListing>, msg: string) => void;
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

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const menuItems = [
    { id: 'overview', label: 'Dashboard', Icon: LayoutGrid },
    { id: 'catalog', label: 'Product Catalog', Icon: Package },
    { id: 'studio-hub', label: 'AI Image Studio', Icon: Sparkles },
    { id: 'bulk-create', label: 'Bulk AI Studio', Icon: Layers },
    { id: 'brand-assets', label: 'Brand Assets', Icon: Palette },
    { id: 'transparency', label: 'Authenticity Lab', Icon: ShieldCheck },
    { id: 'storefront', label: 'Storefront Preview', Icon: Store },
  ] as const;

  const generalItems = [
    { id: 'shopify-export', label: 'Shopify & Woo', Icon: FileSpreadsheet },
    { id: 'integrations', label: 'MCP & Connectors', Icon: Plug },
    { id: 'pricing', label: 'Pricing & Credits', Icon: Coins },
    { id: 'settings', label: 'Workspace Settings', Icon: Settings },
  ] as const;

  const navItems = [...menuItems, ...generalItems];

  const activeNavMeta =
    navItems.find(
      (item) =>
        item.id === activeTab ||
        (item.id === 'studio-hub' && isStudioHubOpen) ||
        (item.id === 'transparency' && activeTab === 'review-chat')
    ) || navItems[0];

  const totalImagesCount = products.reduce((s, p) => s + p.images.length, 0);
  const flaggedImagesCount = products.reduce(
    (s, p) =>
      s +
      p.images.filter((img) => {
        const st = img.disclosure?.disclosureStatus;
        return st === 'AI_SUSPECTED' || st === 'ORIGIN_UNVERIFIED';
      }).length,
    0
  );
  const totalStockValueCents = products.reduce(
    (s, p) => s + getPriceNum(p) * Math.max(1, p.stockQty ?? 1),
    0
  );
  const totalOrderRevenueCents = orders.reduce((s, o) => s + Number(o.totalCents || 0), 0);
  const totalUnitsInStock = products.reduce((s, p) => s + Math.max(1, p.stockQty ?? 1), 0);
  const publishedPct =
    metrics.totalProducts > 0 ? Math.round((metrics.published / metrics.totalProducts) * 100) : 0;
  const imagesOkPct =
    totalImagesCount > 0
      ? Math.round(((totalImagesCount - flaggedImagesCount) / totalImagesCount) * 100)
      : 100;
  const realizedPct =
    totalStockValueCents > 0
      ? Math.min(100, Math.round((totalOrderRevenueCents / totalStockValueCents) * 100))
      : 0;

  return (
    <div
      className={`astryx-shell flex flex-col lg:flex-row gap-5 ${
        activeTab !== 'storefront' ? 'noire-admin-scope orbyte-admin-shell' : ''
      }`}
    >
      {/* Orbyte Glass Left SideNav (Desktop) */}
      <aside
        aria-label="Workspace navigation"
        className={`hidden lg:flex flex-col shrink-0 lg:sticky lg:top-20 lg:self-start orbyte-glass p-3.5 transition-all ${
          sidebarCollapsed ? 'w-[72px]' : 'w-60'
        }`}
      >
        <div className="flex items-center justify-between px-2 py-2 mb-3 border-b border-white/10">
          {!sidebarCollapsed && (
            <span className="text-sm font-bold tracking-tight text-[var(--cg-text)]">
              Catalog Genius
            </span>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-full text-[var(--cg-text-muted)] hover:text-[var(--cg-text)] hover:bg-white/10 transition"
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>

        <nav className="space-y-4 flex-1">
          <div className="space-y-1">
            {!sidebarCollapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--cg-text-muted)]">
                Menu
              </p>
            )}
            {menuItems.map(({ id, label, Icon }) => {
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
                  className={`flex w-full items-center gap-2.5 rounded-full px-3.5 py-2.5 text-xs font-semibold transition ${
                    active
                      ? 'orbyte-pill-active'
                      : 'text-[var(--cg-text-muted)] hover:bg-white/10 hover:text-[var(--cg-text)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span className="truncate">{label}</span>}
                </button>
              );
            })}
          </div>

          <div className="space-y-1 pt-2 border-t border-white/10">
            {!sidebarCollapsed && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-widest text-[var(--cg-text-muted)]">
                General
              </p>
            )}
            {generalItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => onChangeTab(id as AdminTab)}
                  className={`flex w-full items-center gap-2.5 rounded-full px-3.5 py-2.5 text-xs font-semibold transition ${
                    active
                      ? 'orbyte-pill-active'
                      : 'text-[var(--cg-text-muted)] hover:bg-white/10 hover:text-[var(--cg-text)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span className="truncate">{label}</span>}
                </button>
              );
            })}
          </div>
        </nav>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 space-y-5">
        {/* Mobile / Tablet Compact Navigation */}
        <div className="flex lg:hidden flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 border-b border-white/10">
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
                className={`inline-flex min-h-[38px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'orbyte-pill-active'
                    : 'text-[var(--cg-text-muted)] hover:text-[var(--cg-text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Orbyte Workspace Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 orbyte-glass px-5 py-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-[var(--cg-text)]">
              {activeNavMeta.label}
            </h2>
            <p className="text-xs text-[var(--cg-text-muted)]">
              Welcome to your AI product catalog &amp; authenticity command center
            </p>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsExportOpen(true)}
              className="cg-btn inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-full border border-[var(--cg-border)] bg-[var(--cg-surface-subtle)] px-4 py-2 text-xs font-semibold text-[var(--cg-text)] hover:border-[var(--cg-accent)]"
            >
              Export to Shopify
            </button>
            <button
              type="button"
              onClick={onCreateProduct}
              className="cg-btn orbyte-pill-active inline-flex min-h-[38px] items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold hover:opacity-95"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              New Product
            </button>
          </div>
        </div>

      <div key={activeTab} className="space-y-6">
      {/* DASHBOARD OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Orbyte Top Row: 2×2 Glass KPI Grid + Catalog Health Bar Card */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left 2×2 KPI Cards */}
            <div className="lg:col-span-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="cg-btn orbyte-gradient-card p-5 flex flex-col justify-between min-h-[146px]">
                <div className="flex items-center gap-2.5 text-xs font-semibold">
                  <span className="orbyte-icon-badge">
                    <Package className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>Canonical Products</span>
                </div>
                <p className="mt-3 font-mono text-3xl font-bold tracking-tight">
                  {metrics.totalProducts}
                </p>
                <div className="mt-2">
                  <span className="orbyte-subpill">
                    {metrics.published} published • {metrics.hidden} drafts
                  </span>
                </div>
              </div>

              <div className="cg-btn orbyte-glass p-5 flex flex-col justify-between min-h-[146px]">
                <div className="flex items-center gap-2.5 text-xs font-semibold text-[var(--cg-text-muted)]">
                  <span className="orbyte-icon-badge">
                    <AlertTriangle className="h-4 w-4 text-[var(--cg-warning)]" aria-hidden="true" />
                  </span>
                  <span>Authenticity Alerts</span>
                </div>
                <p className="mt-3 font-mono text-3xl font-bold tracking-tight text-[var(--cg-text)]">
                  {metrics.flagged}
                </p>
                <div className="mt-2">
                  <span className="orbyte-subpill">Needs review photos</span>
                </div>
              </div>

              <div className="cg-btn orbyte-glass p-5 flex flex-col justify-between min-h-[146px]">
                <div className="flex items-center gap-2.5 text-xs font-semibold text-[var(--cg-text-muted)]">
                  <span className="orbyte-icon-badge">
                    <ShieldCheck className="h-4 w-4 text-[var(--cg-success)]" aria-hidden="true" />
                  </span>
                  <span>Images Tracked</span>
                </div>
                <p className="mt-3 font-mono text-3xl font-bold tracking-tight text-[var(--cg-text)]">
                  {totalImagesCount}
                </p>
                <div className="mt-2">
                  <span className="orbyte-subpill">Individual disclosures</span>
                </div>
              </div>

              <div className="cg-btn orbyte-glass p-5 flex flex-col justify-between min-h-[146px]">
                <div className="flex items-center gap-2.5 text-xs font-semibold text-[var(--cg-text-muted)]">
                  <span className="orbyte-icon-badge">
                    <IndianRupee className="h-4 w-4 text-[var(--cg-accent)]" aria-hidden="true" />
                  </span>
                  <span>Catalog Value</span>
                </div>
                <p className="mt-3 font-mono text-2xl font-bold tracking-tight text-[var(--cg-text)]">
                  {formatCents(totalStockValueCents)}
                </p>
                <div className="mt-2">
                  <span className="orbyte-subpill">
                    {totalUnitsInStock} units • {formatCents(totalOrderRevenueCents)} rev
                  </span>
                </div>
              </div>
            </div>

            {/* Right: Catalog Health & Verification Bar Card (Orbyte Task Rate style) */}
            <section className="lg:col-span-6 orbyte-glass p-5 flex flex-col justify-between min-h-[308px]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="orbyte-icon-badge">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--cg-text)]">
                      Catalog Health &amp; Readiness
                    </h3>
                    <p className="text-[11px] text-[var(--cg-text-muted)]">
                      Live published ratio, image clearance &amp; stock realized
                    </p>
                  </div>
                </div>
                <span className="orbyte-subpill font-mono">{publishedPct}% live</span>
              </div>

              <div className="grid grid-cols-3 gap-4 items-end pt-6 pb-1 flex-1">
                {[
                  { label: 'Published', pct: publishedPct, glow: true },
                  { label: 'Images OK', pct: imagesOkPct, glow: false },
                  { label: 'Realized', pct: realizedPct, glow: false },
                ].map((bar) => (
                  <div key={bar.label} className="flex flex-col items-center gap-2.5 h-full justify-end">
                    <span className="font-mono text-xs font-semibold text-[var(--cg-text-muted)]">
                      {bar.pct}%
                    </span>
                    <div className="relative w-full h-36 rounded-2xl orbyte-hatch overflow-hidden flex items-end p-1">
                      <div
                        className={`relative w-full rounded-xl transition-all duration-500 ${
                          bar.glow ? 'orbyte-bar-glow' : 'orbyte-hatch'
                        }`}
                        style={{ height: `${Math.max(bar.pct, 12)}%` }}
                      >
                        <span
                          className={`block mx-auto mt-2 h-0.5 w-7 rounded-full ${
                            bar.glow ? 'bg-white/90' : 'bg-white/35'
                          }`}
                        />
                      </div>
                    </div>
                    <span className="text-xs font-medium text-[var(--cg-text-muted)]">
                      {bar.label}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Primary Pipeline Quick Actions */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onChangeTab('studio-hub')}
              className="cg-btn orbyte-glass flex items-center justify-between p-4 text-left hover:border-white/30"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--cg-text)]">
                  1. AI Studio — Product Creation
                </p>
                <p className="mt-0.5 text-xs text-[var(--cg-text-muted)]">
                  Input → Generate Views → Fidelity → Listing Copy
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-[var(--cg-accent)] shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('transparency')}
              className="cg-btn orbyte-glass flex items-center justify-between p-4 text-left hover:border-white/30"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--cg-text)]">
                  2. Authenticity &amp; Forensics Lab
                </p>
                <p className="mt-0.5 text-xs text-[var(--cg-text-muted)]">
                  Heatmaps, C2PA, compression &amp; Review Copilot
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-[var(--cg-accent)] shrink-0" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('shopify-export')}
              className="cg-btn orbyte-glass flex items-center justify-between p-4 text-left hover:border-white/30"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--cg-text)]">
                  3. Export to Shopify &amp; Woo
                </p>
                <p className="mt-0.5 text-xs text-[var(--cg-text-muted)]">
                  Validated 32-column CSV, Admin API &amp; ZIP bundle
                </p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-[var(--cg-accent)] shrink-0" aria-hidden="true" />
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

        </div>
      )}

      {/* AI STUDIO — UNIFIED PRODUCT CREATION */}
      {isStudioHubOpen && (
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

      {/* AUTHENTICITY & TRUST (Forensics Lab + Disclosures + Customer Review AI) */}
      {(activeTab === 'transparency' || activeTab === 'review-chat') && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 border border-[#262626] bg-[#121212] p-2">
            <button
              type="button"
              onClick={() => {
                setTrustSubView('disclosures');
                onChangeTab('transparency');
              }}
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                activeTab !== 'review-chat' && trustSubView === 'disclosures'
                  ? 'border-white bg-white text-[#0A0A0A]'
                  : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA] hover:text-white'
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
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                activeTab === 'review-chat' || trustSubView === 'review-ai'
                  ? 'border-white bg-white text-[#0A0A0A]'
                  : 'border-[#333333] bg-[#0A0A0A] text-[#A1A1AA] hover:text-white'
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

      {activeTab === 'brand-assets' && (
        <AdminBrandAssetsPanel
          activeListing={products.find((p) => p.id === activeProductId)}
          onToast={onToast}
        />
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
