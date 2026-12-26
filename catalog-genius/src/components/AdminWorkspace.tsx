import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ArrowUpRight,
  Bell,
  Camera,
  Eye,
  EyeOff,
  FileEdit,
  FileSpreadsheet,
  IndianRupee,
  LayoutGrid,
  LogOut,
  Mail,
  Menu,
  MessageSquareText,
  Package,
  Play,
  Plus,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { api, formatCents } from '../api/client';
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
import { AdminListingBuilder } from './AdminListingBuilder';
import { AdminProductStudio } from './AdminProductStudio';
import { AdminReviewChatPanel } from './AdminReviewChatPanel';
import { AdminTransparencyPanel } from './AdminTransparencyPanel';
import { EsaleCategoryBreakdownCard, EsaleDashboardCharts } from './EsaleDashboardCharts';
import { ShopifyExportModal } from './ShopifyExportModal';
import { ShopifyExportModule } from './ShopifyExportModule';
import { ThemeToggle } from './ThemeToggle';
import { UserStorefrontView } from './UserStorefrontView';

export type AdminTab =
  | 'overview'
  | 'studio-hub'
  | 'builder'
  | 'product-studio'
  | 'image-processing'
  | 'transparency'
  | 'review-chat'
  | 'shopify-export'
  | 'orders'
  | 'customers'
  | 'storefront';

type StudioSubMode = 'builder' | 'product-studio' | 'image-processing';

interface AdminWorkspaceProps {
  currentUser: AuthUser;
  storageMode?: string;
  onLogout?: () => void;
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
  onUpdateOrderStatus: (
    orderId: string,
    status: OrderStatus,
    options?: { autoFulfill?: boolean }
  ) => void;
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
const ORDER_STATUSES: OrderStatus[] = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

const TAB_TITLES: Record<AdminTab, { title: string; subtitle: string }> = {
  overview: {
    title: 'Dashboard',
    subtitle: 'Detailed information about your store, sales & product health',
  },
  'studio-hub': {
    title: 'Product & Image Studio',
    subtitle: 'Unified Listing Builder, AI Photo Generation & Image Processing',
  },
  builder: {
    title: 'Product & Image Studio',
    subtitle: 'Author listings, screen authenticity & publish live',
  },
  'product-studio': {
    title: 'Product & Image Studio',
    subtitle: 'Reference-conditioned multi-view AI photography studio',
  },
  'image-processing': {
    title: 'Product & Image Studio',
    subtitle: 'Resize, color balance, square pad & AI readiness check',
  },
  transparency: {
    title: 'AI Transparency',
    subtitle: 'Manage individual-image origin labels, forensics & overrides',
  },
  'review-chat': {
    title: 'Customer Review AI',
    subtitle: 'Summarize feedback, draft empathetic replies & audit alerts',
  },
  'shopify-export': {
    title: 'Shopify Export',
    subtitle: 'Export validated Shopify CSVs with hosted Image Src URLs or push via API',
  },
  orders: {
    title: 'Orders & Fulfilment',
    subtitle: 'Automated order tracking, dispatch pipeline & Gmail alerts',
  },
  customers: {
    title: 'Customers & Roles',
    subtitle: 'Manage shopper & admin accounts across Catalog Genius',
  },
  storefront: {
    title: 'Storefront Preview',
    subtitle: 'Live customer view of Catalog Genius',
  },
};

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
  currentUser,
  storageMode,
  onLogout,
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
  onOrdersReplaced,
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
  const [sidebarOpen, setSidebarOpen] = useState(false);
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
  const [studioMode, setStudioMode] = useState<StudioSubMode>('builder');
  const [isRunningAutomation, setIsRunningAutomation] = useState(false);
  const [gmailStatus, setGmailStatus] = useState<{
    configured: boolean;
    user: string | null;
  } | null>(null);

  const effectiveStudioMode: StudioSubMode =
    activeTab === 'builder' || activeTab === 'product-studio' || activeTab === 'image-processing'
      ? activeTab
      : studioMode;
  const isStudioHubOpen =
    activeTab === 'studio-hub' ||
    activeTab === 'builder' ||
    activeTab === 'product-studio' ||
    activeTab === 'image-processing';

  useEffect(() => {
    if (activeTab === 'orders') {
      api
        .getGmailNotificationStatus()
        .then((res) => setGmailStatus({ configured: res.configured, user: res.user }))
        .catch(() => setGmailStatus(null));
    }
  }, [activeTab]);

  const handleRunAutomation = async () => {
    if (isRunningAutomation) return;
    setIsRunningAutomation(true);
    try {
      const res = await api.runOrderAutomation();
      if (onOrdersReplaced) onOrdersReplaced(res.orders);
      const sentCount = res.progressed.filter((p) => p.emailSent).length;
      onToast(
        res.progressedCount === 0
          ? 'No pending auto-fulfilment orders needed advancing.'
          : `Advanced ${res.progressedCount} order(s) (${sentCount} Gmail alert(s) sent).`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Order automation failed.');
    } finally {
      setIsRunningAutomation(false);
    }
  };

  const activeListing = products.find((p) => p.id === activeProductId) || products[0];

  const metrics = useMemo(() => {
    const published = products.filter((p) => p.isPublished).length;
    const flagged = products.filter((p) => p.authenticity.status !== 'No obvious concerns').length;
    const revenueCents = orders.reduce((sum, o) => sum + o.totalCents, 0);
    const activeOrders = orders.filter((o) => o.status !== 'Delivered').length;
    const shoppers = users.filter((u) => u.role === 'user').length;
    return {
      totalProducts: products.length,
      published,
      hidden: products.length - published,
      flagged,
      totalUsers: users.length,
      shoppers,
      totalOrders: orders.length,
      activeOrders,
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

  const filteredUsers = useMemo(() => {
    if (!userQuery.trim()) return users;
    const q = userQuery.toLowerCase();
    return users.filter(
      (u) => u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q)
    );
  }, [users, userQuery]);

  // Live Storefront Preview tab bypasses Esale Admin shell chrome cleanly so the FORMA Storefront renders in full view
  if (activeTab === 'storefront') {
    return (
      <div className="min-h-[100dvh] bg-[#05080B]">
        <div className="sticky top-0 z-50 flex items-center justify-between border-b border-[#242424] bg-[#181818] px-4 sm:px-6 py-2.5">
          <div className="flex items-center gap-2 text-xs text-[#F5F5F5]">
            <Store className="h-4 w-4 text-[#E6FF4F]" />
            <span className="font-semibold">Live Storefront Preview (Customer View)</span>
          </div>
          <button
            type="button"
            onClick={() => onChangeTab('overview')}
            className="rounded-xl bg-[#E6FF4F] px-3.5 py-1.5 text-xs font-semibold text-[#0F0F0F] hover:opacity-90"
          >
            Back to Esale Admin
          </button>
        </div>
        <UserStorefrontView
          user={currentUser}
          products={products}
          orders={orders}
          onOrderPlaced={onOrderPlaced}
          onToast={onToast}
        />
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; Icon: React.FC<{ className?: string }>; badge?: number }> = [
    { id: 'overview', label: 'Dashboard', Icon: LayoutGrid },
    { id: 'studio-hub', label: 'Product Studio', Icon: Camera },
    { id: 'orders', label: 'Orders & Delivery', Icon: Package, badge: orders.length },
    { id: 'shopify-export', label: 'Shopify Export', Icon: FileSpreadsheet },
    { id: 'transparency', label: 'AI Transparency', Icon: ShieldCheck, badge: metrics.flagged || undefined },
    { id: 'review-chat', label: 'Customer Review AI', Icon: MessageSquareText },
    { id: 'customers', label: 'Customers & Roles', Icon: Users, badge: users.length },
    { id: 'storefront', label: 'Storefront View', Icon: Store },
  ];

  const headerMeta = TAB_TITLES[activeTab] || TAB_TITLES.overview;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        {/* Esale Brand Lockup */}
        <div className="flex items-center justify-between px-2 pt-1">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E6FF4F] text-[#0F0F0F] shadow-limeGlow">
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-[#F5F5F5]">Catalog Genius</p>
              <p className="text-[10px] font-medium text-[#8E8E93]">Merchant OS</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden rounded-lg p-1.5 text-[#8E8E93] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Items */}
        <nav className="space-y-1" aria-label="Admin navigation">
          {navItems.map(({ id, label, Icon, badge }) => {
            const active = activeTab === id || (id === 'studio-hub' && isStudioHubOpen);
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onChangeTab(id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition ${
                  active
                    ? 'esale-olive-active font-semibold'
                    : 'border-transparent text-[#8E8E93] hover:bg-[#202020] hover:text-[#F5F5F5]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </span>
                {typeof badge === 'number' && badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      active
                        ? 'bg-[#E6FF4F] text-[#0F0F0F]'
                        : 'bg-[#242424] text-[#8E8E93]'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Promo / Cloud Status & Log Out */}
      <div className="space-y-3 pt-4">
        <div className="rounded-2xl border border-[#2C311E] bg-gradient-to-br from-[#232717] to-[#181818] p-4 space-y-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6FF4F]/15 text-[#E6FF4F]">
            <Rocket className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-bold text-[#F5F5F5]">Catalog Studio Pro</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#8E8E93]">
              {storageMode === 'vercel-kv'
                ? 'Synced with persistent cloud KV storage.'
                : 'Generate multi-view listings & Shopify CSVs.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onCreateProduct();
              setSidebarOpen(false);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#E6FF4F] py-2 text-xs font-bold text-[#0F0F0F] hover:opacity-90 transition"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Product
          </button>
        </div>

        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center gap-3 rounded-xl border border-[#242424] bg-[#141414] px-3.5 py-2.5 text-xs font-medium text-[#8E8E93] hover:border-[#333333] hover:text-white transition"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Log Out
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-[100dvh] flex bg-[#0F0F0F] text-[#F5F5F5]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-[#242424] bg-[#181818] sticky top-0 h-[100dvh] overflow-y-auto">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/75" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 w-68 max-w-[82vw] h-full border-r border-[#242424] bg-[#181818] overflow-y-auto">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Esale Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-30 border-b border-[#242424] bg-[#0F0F0F]/95 backdrop-blur px-4 sm:px-7 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open menu"
                className="lg:hidden rounded-xl border border-[#2A2A2A] bg-[#181818] p-2 text-white"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base sm:text-lg font-bold text-[#F5F5F5]">
                  {headerMeta.title}
                </h1>
                <p className="hidden sm:block truncate text-xs text-[#8E8E93]">
                  {headerMeta.subtitle}
                </p>
              </div>
            </div>

            {/* Center Pill Search */}
            <div className="order-3 sm:order-2 w-full sm:w-72 md:w-80">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8E8E93]" />
                <input
                  type="search"
                  value={productQuery}
                  onChange={(e) => {
                    setProductQuery(e.target.value);
                    if (activeTab !== 'overview') onChangeTab('overview');
                  }}
                  placeholder="Search catalog products..."
                  className="w-full rounded-full border border-[#262626] bg-[#181818] py-2 pl-9 pr-4 text-xs text-[#F5F5F5] placeholder-[#8E8E93] focus:border-[#E6FF4F] focus:outline-none"
                />
              </div>
            </div>

            {/* Right Controls */}
            <div className="order-2 sm:order-3 flex items-center gap-2 shrink-0">
              <ThemeToggle compact />

              <button
                type="button"
                onClick={() => onChangeTab('transparency')}
                aria-label="AI Transparency Alerts"
                title="AI Transparency & Alerts"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#2A2A2A] bg-[#181818] text-[#F5F5F5] hover:border-[#E6FF4F]"
              >
                <Bell className="h-4 w-4" />
                {metrics.flagged > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#E6FF4F]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsExportOpen(true)}
                aria-label="Quick Shopify Export"
                title="Quick Shopify Export"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-[#2A2A2A] bg-[#181818] px-3 py-2 text-xs font-semibold text-[#F5F5F5] hover:border-[#E6FF4F]"
              >
                <Settings className="h-3.5 w-3.5 text-[#E6FF4F]" />
                Export
              </button>

              <div
                title={`${currentUser.displayName} (@${currentUser.username})`}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E6FF4F]/40 bg-[#232717] font-mono text-xs font-bold text-[#E6FF4F]"
              >
                {(currentUser.displayName || currentUser.username || 'A').slice(0, 1).toUpperCase()}
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace Body */}
        <main className="flex-1 px-4 sm:px-7 py-6 space-y-6">
          {storageMode === 'ephemeral-tmp' && (
            <div className="rounded-xl border border-[#4D3B1A] bg-[#1A150E] px-4 py-2.5 text-xs text-[#FBBF24]">
              <strong>Temporary Cloud Storage:</strong> Vercel `/tmp` resets on cold starts. Connect{' '}
              <strong>Upstash Redis / Vercel KV</strong> in Vercel Storage for permanent persistence.
            </div>
          )}

          {/* OVERVIEW / DASHBOARD */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Row 1: 4 Esale KPI Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#8E8E93]">
                    <span>Total Sales</span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#202020] text-[#38BDF8]">
                      <IndianRupee className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="font-mono text-2xl font-bold text-[#F5F5F5]">
                    {formatCents(metrics.revenueCents)}
                  </p>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="h-2 w-2 rounded-full bg-[#38BDF8]" />
                    <span className="font-semibold text-[#38BDF8]">
                      {metrics.totalOrders} order(s)
                    </span>
                    <span className="text-[#8E8E93]">confirmed</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#8E8E93]">
                    <span>Total Products</span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#202020] text-[#E6FF4F]">
                      <Package className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="font-mono text-2xl font-bold text-[#F5F5F5]">
                    {metrics.totalProducts}
                  </p>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                    <span className="font-semibold text-[#34D399]">
                      {metrics.published} live
                    </span>
                    <span className="text-[#8E8E93]">• {metrics.hidden} draft</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#8E8E93]">
                    <span>Total Orders</span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#202020] text-[#F59E0B]">
                      <Truck className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="font-mono text-2xl font-bold text-[#F5F5F5]">
                    {metrics.totalOrders}
                  </p>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                    <span className="font-semibold text-[#F59E0B]">
                      {metrics.activeOrders} in transit
                    </span>
                    <span className="text-[#8E8E93]">automated</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#8E8E93]">
                    <span>Total Customers</span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#202020] text-[#FB7185]">
                      <Users className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="font-mono text-2xl font-bold text-[#F5F5F5]">
                    {metrics.totalUsers}
                  </p>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="h-2 w-2 rounded-full bg-[#FB7185]" />
                    <span className="font-semibold text-[#FB7185]">
                      {metrics.shoppers} shopper(s)
                    </span>
                    <span className="text-[#8E8E93]">• {metrics.flagged} AI alerts</span>
                  </div>
                </div>
              </div>

              {/* Row 2: Dual Spline Product Chart (65%) + Weekly Bar Chart (35%) */}
              <EsaleDashboardCharts products={products} orders={orders} />

              {/* Row 3: Top Products Inventory Table (65%) + Category Share Bars (35%) */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
                <section className="lg:col-span-8 overflow-hidden rounded-2xl border border-[#242424] bg-[#181818] shadow-card">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242424] px-5 py-4">
                    <div>
                      <h2 className="text-sm font-semibold text-[#F5F5F5]">Top Products &amp; Inventory</h2>
                      <p className="text-xs text-[#8E8E93]">
                        Manage catalog visibility, price, stock, and trust screening inline.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setLowStockOnly((v) => !v)}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          lowStockOnly
                            ? 'border-[#E6FF4F] bg-[#E6FF4F] text-[#0F0F0F]'
                            : 'border-[#2A2A2A] bg-[#121212] text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        Low Stock (≤ 3)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNeedsReviewOnly((v) => !v)}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          needsReviewOnly
                            ? 'border-[#E6FF4F] bg-[#E6FF4F] text-[#0F0F0F]'
                            : 'border-[#2A2A2A] bg-[#121212] text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        Needs Review
                      </button>
                    </div>
                  </div>

                  {selectedIds.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#242424] bg-[#222616] px-5 py-2.5 text-xs">
                      <span className="font-semibold text-[#E6FF4F]">
                        {selectedIds.length} product(s) selected
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void runBulkVisibility(true)}
                          className="rounded-lg border border-[#333333] bg-[#181818] px-2.5 py-1 font-semibold text-white hover:border-[#E6FF4F] disabled:opacity-50"
                        >
                          Publish Selected
                        </button>
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void runBulkVisibility(false)}
                          className="rounded-lg border border-[#333333] bg-[#181818] px-2.5 py-1 font-semibold text-white hover:border-[#E6FF4F] disabled:opacity-50"
                        >
                          Hide Selected
                        </button>
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => setIsExportOpen(true)}
                          className="rounded-lg border border-[#333333] bg-[#181818] px-2.5 py-1 font-semibold text-white hover:border-[#E6FF4F] disabled:opacity-50"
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
                          className="rounded-lg bg-[#EF4444] px-2.5 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                        >
                          Delete Selected
                        </button>
                      </div>
                    </div>
                  )}

                  {filteredProducts.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[#8E8E93] space-y-2">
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
                          className="text-xs font-semibold text-[#E6FF4F] hover:underline"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#242424] bg-[#141414] text-[10px] font-semibold uppercase tracking-wider text-[#8E8E93]">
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
                                  const allSelected = visibleIds.every((id) =>
                                    selectedIds.includes(id)
                                  );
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
                                className="inline-flex items-center gap-1 hover:text-white"
                              >
                                Product Name <ArrowDownUp className="h-3 w-3" />
                              </button>
                            </th>
                            <th className="px-4 py-3">Visibility</th>
                            <th className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => toggleSortCol('price')}
                                className="inline-flex items-center gap-1 hover:text-white"
                              >
                                Price <ArrowDownUp className="h-3 w-3" />
                              </button>
                            </th>
                            <th className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => toggleSortCol('stock')}
                                className="inline-flex items-center gap-1 hover:text-white"
                              >
                                Stock <ArrowDownUp className="h-3 w-3" />
                              </button>
                            </th>
                            <th className="px-4 py-3">
                              <button
                                type="button"
                                onClick={() => toggleSortCol('status')}
                                className="inline-flex items-center gap-1 hover:text-white"
                              >
                                Trust <ArrowDownUp className="h-3 w-3" />
                              </button>
                            </th>
                            <th className="px-4 py-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#222222]">
                          {filteredProducts.map((p) => {
                            const cover = p.images.find((i) => i.isPrimary) || p.images[0];
                            const checked = selectedIds.includes(p.id);
                            return (
                              <tr
                                key={p.id}
                                className={checked ? 'bg-[#222616]/50' : 'hover:bg-[#1E1E1E]'}
                              >
                                <td className="px-4 py-3">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${p.generatedTitle}`}
                                    checked={checked}
                                    onChange={() =>
                                      setSelectedIds((prev) =>
                                        checked
                                          ? prev.filter((id) => id !== p.id)
                                          : [...prev, p.id]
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
                                        className="h-9 w-9 rounded-lg border border-[#2A2A2A] object-contain bg-[#121212] shrink-0"
                                      />
                                    ) : (
                                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#2A2A2A] bg-[#121212] text-[10px] text-[#8E8E93] shrink-0">
                                        Img
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <p className="truncate font-semibold text-[#F5F5F5]">
                                        {p.generatedTitle}
                                      </p>
                                      <p className="truncate text-[11px] text-[#8E8E93]">
                                        {p.updatedAt} • {p.generatedCategory.split('>').pop()?.trim()}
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
                                          ? 'Published to storefront.'
                                          : 'Hidden from storefront.'
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                      p.isPublished
                                        ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                                        : 'border-[#333333] bg-[#141414] text-[#8E8E93]'
                                    }`}
                                  >
                                    {p.isPublished ? (
                                      <>
                                        <Eye className="h-3 w-3" /> Published
                                      </>
                                    ) : (
                                      <>
                                        <EyeOff className="h-3 w-3" /> Draft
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
                                    className="w-24 rounded-lg border border-[#2A2A2A] bg-[#121212] px-2 py-1 font-mono text-xs font-medium text-[#F5F5F5]"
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
                                    className="w-16 rounded-lg border border-[#2A2A2A] bg-[#121212] px-2 py-1 font-mono text-xs font-medium text-[#F5F5F5]"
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
                                    className="rounded-lg border border-[#2A2A2A] bg-[#121212] px-2 py-1 text-[11px] font-medium text-[#F5F5F5]"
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
                                      className="inline-flex items-center gap-1 rounded-lg bg-[#E6FF4F] px-2.5 py-1 text-[11px] font-semibold text-[#0F0F0F] hover:opacity-90"
                                    >
                                      Edit <ArrowUpRight className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmAction({
                                          title: `Delete "${p.generatedTitle}"?`,
                                          message:
                                            'This product listing and its local associations will be permanently removed.',
                                          onConfirm: () => onDeleteProduct(p.id),
                                        })
                                      }
                                      aria-label={`Delete ${p.generatedTitle}`}
                                      className="rounded-lg border border-[#2A2A2A] p-1 text-[#8E8E93] hover:text-[#EF4444]"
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

                <div className="lg:col-span-4 space-y-5">
                  <EsaleCategoryBreakdownCard products={products} />
                </div>
              </div>
            </div>
          )}

          {/* CUSTOMERS & ROLES */}
          {activeTab === 'customers' && (
            <section className="overflow-hidden rounded-2xl border border-[#242424] bg-[#181818] shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242424] px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#F5F5F5]">User Accounts &amp; RBAC</h2>
                  <p className="text-xs text-[#8E8E93]">Manage shopper and admin roles.</p>
                </div>
                <input
                  type="search"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search users…"
                  className="w-full sm:w-56 rounded-xl border border-[#2A2A2A] bg-[#121212] px-3 py-1.5 text-xs text-white focus:border-[#E6FF4F] focus:outline-none"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#242424] bg-[#141414] text-[10px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                    <tr>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Created</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222222]">
                    {filteredUsers.map((u) => {
                      const isSelf = u.id === currentUser.id;
                      return (
                        <tr key={u.id} className="hover:bg-[#1E1E1E]">
                          <td className="px-4 py-3">
                            <span className="font-semibold text-[#F5F5F5]">{u.displayName}</span>{' '}
                            <span className="font-mono text-[11px] text-[#8E8E93]">@{u.username}</span>
                            {isSelf && (
                              <span className="ml-1.5 rounded-full bg-[#222616] px-2 py-0.5 text-[10px] font-semibold text-[#E6FF4F]">
                                You
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <select
                              disabled={isSelf}
                              value={u.role}
                              onChange={(e) =>
                                onUpdateUserRole(u.id, e.target.value as 'admin' | 'user')
                              }
                              className="rounded-lg border border-[#2A2A2A] bg-[#121212] px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                            >
                              <option value="user">user</option>
                              <option value="admin">admin</option>
                            </select>
                          </td>
                          <td className="px-4 py-3 text-[11px] text-[#8E8E93]">
                            {new Date(u.createdAt).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-3 text-right">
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
                              className="rounded-lg border border-[#2A2A2A] p-1 text-[#8E8E93] hover:text-[#EF4444] disabled:opacity-30"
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
          )}

          {/* UNIFIED PRODUCT & IMAGE STUDIO HUB */}
          {isStudioHubOpen && (
            <div className="esale-admin-scope space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#242424] bg-[#181818] px-4 py-3 shadow-card">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'builder' as StudioSubMode, label: '1. Listing Builder & Publish', Icon: FileEdit },
                    { id: 'product-studio' as StudioSubMode, label: '2. AI Photo Generation', Icon: Camera },
                    { id: 'image-processing' as StudioSubMode, label: '3. Image Processing & Optimize', Icon: SlidersHorizontal },
                  ].map(({ id, label, Icon }) => {
                    const selected = effectiveStudioMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setStudioMode(id);
                          onChangeTab('studio-hub');
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          selected
                            ? 'border-[#E6FF4F] bg-[#E6FF4F] text-[#0F0F0F]'
                            : 'border-[#2A2A2A] bg-[#121212] text-[#8E8E93] hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {label}
                      </button>
                    );
                  })}
                </div>

                {products.length > 0 && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[11px] font-medium text-[#8E8E93]">Active Item:</span>
                    <select
                      aria-label="Active workspace product"
                      value={activeListing?.id || ''}
                      onChange={(e) => onSelectProduct(e.target.value)}
                      className="rounded-xl border border-[#2A2A2A] bg-[#121212] px-2.5 py-1.5 text-xs font-medium text-white"
                    >
                      {products.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.generatedTitle.slice(0, 42)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {effectiveStudioMode === 'builder' && (
                <>
                  {!activeListing ? (
                    <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-[#2A2A2A] bg-[#181818] p-10 text-center">
                      <h2 className="text-base font-bold text-[#F5F5F5]">No products yet</h2>
                      <p className="mt-1 text-xs text-[#8E8E93]">
                        Create your first product to upload photos, generate listing copy, and
                        publish to the Storefront.
                      </p>
                      <button
                        type="button"
                        onClick={onCreateProduct}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#E6FF4F] px-4 py-2 text-xs font-bold text-[#0F0F0F]"
                      >
                        <Plus className="h-3.5 w-3.5" /> Create Product
                      </button>
                    </div>
                  ) : (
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
                  )}
                </>
              )}

              {effectiveStudioMode === 'product-studio' && (
                <AdminProductStudio
                  products={products}
                  activeProductId={activeProductId}
                  onProductUpdated={onProductUpdated}
                  onCreateProductWithImage={onCreateProductWithImage}
                  onToast={onToast}
                />
              )}

              {effectiveStudioMode === 'image-processing' && (
                <AdminImageProcessingPanel
                  products={products}
                  onProductUpdated={onProductUpdated}
                  onToast={onToast}
                />
              )}
            </div>
          )}

          {/* AI TRANSPARENCY & DISCLOSURES */}
          {activeTab === 'transparency' && (
            <div className="esale-admin-scope">
              <AdminTransparencyPanel
                onDisclosureUpdated={onRefreshDisclosures}
                onToast={onToast}
              />
            </div>
          )}

          {/* CUSTOMER REVIEW AI CHATBOT */}
          {activeTab === 'review-chat' && (
            <div className="esale-admin-scope">
              <AdminReviewChatPanel
                products={products}
                orders={orders}
                onToast={onToast}
              />
            </div>
          )}

          {/* SHOPIFY EXPORT MODULE */}
          {activeTab === 'shopify-export' && (
            <div className="rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card">
              <ShopifyExportModule
                products={products}
                initialSelectedIds={selectedIds}
                onToast={onToast}
              />
            </div>
          )}

          {/* ORDERS TAB */}
          {activeTab === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#242424] bg-[#181818] px-5 py-4 shadow-card">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold text-[#F5F5F5]">
                      Automated Order Fulfilment &amp; Gmail Alerts
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                        gmailStatus?.configured
                          ? 'border-[#34D399]/30 bg-[#34D399]/10 text-[#34D399]'
                          : 'border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#FBBF24]'
                      }`}
                    >
                      <Mail className="h-3 w-3" />
                      {gmailStatus?.configured
                        ? `Gmail Connected (${gmailStatus.user})`
                        : 'Set GMAIL_USER & GMAIL_APP_PASSWORD for live Gmail alerts'}
                    </span>
                  </div>
                  <p className="text-xs text-[#8E8E93]">
                    Orders auto-assign courier tracking and progress through Confirmed → Packed → Shipped → Delivered with Gmail alerts.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isRunningAutomation || orders.length === 0}
                  onClick={handleRunAutomation}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#E6FF4F] px-4 py-2 text-xs font-bold text-[#0F0F0F] hover:opacity-90 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {isRunningAutomation ? 'Processing Cycle…' : 'Run Auto-Fulfilment Cycle'}
                </button>
              </div>

              {orders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#2A2A2A] bg-[#181818] py-14 text-center text-xs text-[#8E8E93]">
                  No customer orders yet.
                </div>
              ) : (
                orders.map((order) => {
                  const lastEmail =
                    order.emailNotifications && order.emailNotifications.length > 0
                      ? order.emailNotifications[order.emailNotifications.length - 1]
                      : null;
                  return (
                    <div
                      key={order.id}
                      className="rounded-2xl border border-[#242424] bg-[#181818] p-5 shadow-card space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242424] pb-3">
                        <div className="space-y-1">
                          <p className="font-mono text-sm font-bold text-[#F5F5F5]">
                            {order.id}{' '}
                            <span className="font-sans text-xs font-normal text-[#8E8E93]">
                              • @{order.username}
                            </span>
                          </p>
                          <p className="text-xs text-[#8E8E93]">
                            {order.shippingName} — {order.shippingAddress}
                          </p>
                          {(order.trackingNumber || order.customerEmail) && (
                            <p className="font-mono text-[11px] text-[#A1A1AA]">
                              {order.trackingNumber
                                ? `${order.carrier || 'Express'} • ${order.trackingNumber}`
                                : ''}
                              {order.customerEmail ? ` • Gmail: ${order.customerEmail}` : ''}
                            </p>
                          )}
                          {lastEmail && (
                            <p className="text-[11px] text-[#8E8E93]">
                              Email Alert ({lastEmail.status}):{' '}
                              <span className="font-semibold text-[#F5F5F5]">
                                {lastEmail.sent
                                  ? `Sent to ${lastEmail.recipient}`
                                  : lastEmail.reason || 'Not sent'}
                              </span>
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#8E8E93] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={order.autoFulfill !== false}
                              onChange={(e) =>
                                onUpdateOrderStatus(order.id, order.status, {
                                  autoFulfill: e.target.checked,
                                })
                              }
                            />
                            Auto-Fulfill
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-xs">
                            <Truck className="h-3.5 w-3.5 text-[#E6FF4F]" />
                            <select
                              value={order.status}
                              onChange={(e) =>
                                onUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                              }
                              className="rounded-xl border border-[#2A2A2A] bg-[#121212] px-2.5 py-1 text-xs font-semibold text-white"
                            >
                              {ORDER_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                          </label>
                          <span className="font-mono text-sm font-bold text-[#E6FF4F]">
                            {formatCents(order.totalCents)}
                          </span>
                        </div>
                      </div>
                      <ul className="divide-y divide-[#222222] text-xs">
                        {order.items.map((item, idx) => (
                          <li key={idx} className="flex justify-between py-1.5 text-[#F5F5F5]">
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
                  );
                })
              )}
            </div>
          )}
        </main>
      </div>

      {/* Confirmation Modal */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#2A2A2A] bg-[#181818] p-5 shadow-elevated space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold text-[#F5F5F5]">{confirmAction.title}</h3>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                aria-label="Close confirmation"
              >
                <X className="h-4 w-4 text-[#8E8E93]" />
              </button>
            </div>
            <p className="text-xs text-[#8E8E93]">{confirmAction.message}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-[#2A2A2A] bg-[#121212] px-3 py-1.5 text-xs font-semibold text-white"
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
                className="rounded-xl bg-[#EF4444] px-3.5 py-1.5 text-xs font-semibold text-white"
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
        products={products}
        initialSelectedIds={selectedIds}
        onToast={onToast}
      />
    </div>
  );
};
