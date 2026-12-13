import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileEdit,
  FileSpreadsheet,
  HelpCircle,
  IndianRupee,
  Layers,
  LogOut,
  Menu,
  MessageSquareText,
  Package,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { api, formatCents } from '../api/client';
import {
  ActivityLogRecord,
  AdminUserRecord,
  AuthUser,
  BatchJobRecord,
  ForensicsReport,
  ListingTone,
  MarketplaceStyleId,
  Order,
  OrderStatus,
  ProductImage,
  ProductListing,
  SellerDeclarationOption,
  StoreIntegrationSummary,
} from '../types/catalog';
import { AdminImageProcessingPanel } from './AdminImageProcessingPanel';
import { AdminListingBuilder } from './AdminListingBuilder';
import { AdminProductStudio } from './AdminProductStudio';
import { AdminReviewChatPanel } from './AdminReviewChatPanel';
import { AdminTransparencyPanel } from './AdminTransparencyPanel';
import { CataloguesBatchView } from './CataloguesBatchView';
import { CustomerAssistantWidget } from './CustomerAssistantWidget';
import { ExportCentreView } from './ExportCentreView';
import { ActivityHistoryView, AnalyticsView, SettingsView } from './ManagementViews';
import { ProductsManagerView } from './ProductsManagerView';
import { SalesChannelsView } from './SalesChannelsView';
import { ShopifyExportModal } from './ShopifyExportModal';
import { UserStorefrontView } from './UserStorefrontView';

export type AdminTab =
  | 'overview'
  | 'products'
  | 'builder'
  | 'product-studio'
  | 'image-processing'
  | 'transparency'
  | 'review-chat'
  | 'catalogues'
  | 'shopify'
  | 'woocommerce'
  | 'export-centre'
  | 'analytics'
  | 'orders'
  | 'activity'
  | 'storefront'
  | 'settings';

interface AdminWorkspaceProps {
  currentUser: AuthUser;
  storageMode?: string;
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
  onBulkDeleteProducts: (ids: string[]) => Promise<void>;
  onDuplicateProduct: (id: string) => Promise<void>;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => void;
  onUpdateUserRole: (userId: number, role: 'admin' | 'user') => void;
  onDeleteUser: (userId: number) => void;
  onCreateProductWithImage: (promptText: string, image: ProductImage) => void;
  onProductUpdated: (product: ProductListing) => void;
  onRefreshDisclosures: () => void;
  onOrderPlaced: (order: Order) => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
  isGenerating: boolean;
  isSaving: boolean;
}

const ORDER_STATUSES: OrderStatus[] = ['Confirmed', 'Packed', 'Shipped', 'Delivered'];

const TAB_META: Record<AdminTab, { title: string; group: string }> = {
  overview: { title: 'Merchant Overview', group: 'Main' },
  products: { title: 'Products Catalogue', group: 'Main' },
  builder: { title: 'Create & Edit Listing', group: 'Main' },
  'product-studio': { title: 'AI Image Studio', group: 'Main' },
  'image-processing': { title: 'Image Enhancement Lab', group: 'Main' },
  transparency: { title: 'Authenticity & Trust', group: 'Main' },
  'review-chat': { title: 'Customer Review AI', group: 'Main' },
  catalogues: { title: 'Catalogues & Batch Jobs', group: 'Main' },
  shopify: { title: 'Shopify Channel', group: 'Sales Channels' },
  woocommerce: { title: 'WooCommerce Channel', group: 'Sales Channels' },
  'export-centre': { title: 'Export Centre & Validator', group: 'Sales Channels' },
  analytics: { title: 'Analytics & Performance', group: 'Management' },
  orders: { title: 'Customer Orders', group: 'Management' },
  activity: { title: 'Activity History', group: 'Management' },
  storefront: { title: 'Live Storefront Preview', group: 'Management' },
  settings: { title: 'Workspace Settings & Access', group: 'Management' },
};

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
  currentUser,
  storageMode,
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
  onDeleteProduct,
  onBulkDeleteProducts,
  onDuplicateProduct,
  onUpdateOrderStatus,
  onUpdateUserRole,
  onDeleteUser,
  onCreateProductWithImage,
  onProductUpdated,
  onRefreshDisclosures,
  onOrderPlaced,
  onLogout,
  onToast,
  isGenerating,
  isSaving,
}) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [chatOpenSignal, setChatOpenSignal] = useState(0);
  const [userQuery, setUserQuery] = useState('');

  // Live overview telemetry from real backend endpoints
  const [forensicReports, setForensicReports] = useState<ForensicsReport[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogRecord[]>([]);
  const [batches, setBatches] = useState<BatchJobRecord[]>([]);
  const [integrations, setIntegrations] = useState<{
    shopify: StoreIntegrationSummary | null;
    woocommerce: StoreIntegrationSummary | null;
  }>({ shopify: null, woocommerce: null });

  const loadTelemetry = useCallback(async () => {
    try {
      const [reportsRes, activityRes, batchesRes, integrationsRes] = await Promise.all([
        api.listForensicsReports().catch(() => []),
        api.listActivity().catch(() => []),
        api.listBatches().catch(() => []),
        api.listIntegrations().catch(() => ({ shopify: null, woocommerce: null })),
      ]);
      setForensicReports(reportsRes);
      setActivityLogs(activityRes);
      setBatches(batchesRes);
      setIntegrations(integrationsRes);
    } catch {
      // Handled per-call gracefully
    }
  }, []);

  useEffect(() => {
    loadTelemetry();
  }, [loadTelemetry, activeTab, products.length]);

  const activeListing = products.find((p) => p.id === activeProductId) || products[0];

  const metrics = useMemo(() => {
    const published = products.filter((p) => p.isPublished).length;
    const totalImages = products.reduce((sum, p) => sum + p.images.length, 0);
    const flaggedProducts = products.filter(
      (p) => p.authenticity.status !== 'No obvious concerns'
    );
    const aiDetectedCount = forensicReports.filter((r) =>
      r.overallStatus.toLowerCase().includes('ai')
    ).length;
    const reviewNeededCount =
      flaggedProducts.length +
      forensicReports.filter(
        (r) =>
          r.originAssessment.manipulationRisk !== 'Low' ||
          r.overallStatus === 'Possible manipulation'
      ).length;
    const revenueCents = orders.reduce((sum, o) => sum + o.totalCents, 0);
    const connectedChannelsCount =
      (integrations.shopify?.connected ? 1 : 0) + (integrations.woocommerce?.connected ? 1 : 0);

    return {
      totalProducts: products.length,
      published,
      drafts: products.length - published,
      totalImages,
      imagesAnalysed: forensicReports.length,
      aiDetectedCount,
      reviewNeededCount,
      flaggedProducts,
      revenueCents,
      totalOrders: orders.length,
      connectedChannelsCount,
      totalUsers: users.length,
    };
  }, [products, orders, users, forensicReports, integrations]);

  const notifications = useMemo(() => {
    const items: Array<{ id: string; title: string; sub: string; tab: AdminTab }> = [];
    for (const p of metrics.flaggedProducts.slice(0, 3)) {
      items.push({
        id: `flag-${p.id}`,
        title: `Review needed: ${p.generatedTitle || p.productNameInput}`,
        sub: p.authenticity.status,
        tab: 'transparency',
      });
    }
    const pendingOrders = orders.filter((o) => o.status === 'Confirmed').slice(0, 2);
    for (const o of pendingOrders) {
      items.push({
        id: `ord-${o.id}`,
        title: `New order ${o.id}`,
        sub: `${formatCents(o.totalCents)} • @${o.username}`,
        tab: 'orders',
      });
    }
    return items;
  }, [metrics.flaggedProducts, orders]);

  const filteredUsers = useMemo(() => {
    if (!userQuery.trim()) return users;
    const q = userQuery.toLowerCase();
    return users.filter(
      (u) => u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q)
    );
  }, [users, userQuery]);

  const navSections: Array<{
    group: string;
    items: Array<{
      id: AdminTab;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      badge?: string;
      statusDot?: 'connected' | 'disconnected';
    }>;
  }> = [
    {
      group: 'Main',
      items: [
        { id: 'overview', label: 'Overview', icon: Layers },
        { id: 'products', label: 'Products', icon: Package, badge: String(products.length) },
        { id: 'builder', label: 'Create Listing', icon: FileEdit },
        { id: 'product-studio', label: 'Image Studio', icon: Sparkles },
        { id: 'image-processing', label: 'Enhancement Lab', icon: SlidersHorizontal },
        {
          id: 'transparency',
          label: 'Authenticity & Trust',
          icon: ShieldCheck,
          badge: metrics.reviewNeededCount > 0 ? String(metrics.reviewNeededCount) : undefined,
        },
        { id: 'review-chat', label: 'Review AI', icon: MessageSquareText },
        { id: 'catalogues', label: 'Catalogues & Batch', icon: FileSpreadsheet },
      ],
    },
    {
      group: 'Sales Channels',
      items: [
        {
          id: 'shopify',
          label: 'Shopify',
          icon: ShoppingBag,
          statusDot: integrations.shopify?.connected ? 'connected' : 'disconnected',
        },
        {
          id: 'woocommerce',
          label: 'WooCommerce',
          icon: Store,
          statusDot: integrations.woocommerce?.connected ? 'connected' : 'disconnected',
        },
        { id: 'export-centre', label: 'Export Centre', icon: Download },
      ],
    },
    {
      group: 'Management',
      items: [
        { id: 'analytics', label: 'Analytics', icon: BarChart3 },
        {
          id: 'orders',
          label: 'Orders',
          icon: Truck,
          badge: orders.length > 0 ? String(orders.length) : undefined,
        },
        { id: 'activity', label: 'Activity History', icon: Activity },
        { id: 'storefront', label: 'Storefront View', icon: ExternalLink },
        { id: 'settings', label: 'Settings', icon: Settings },
      ],
    },
  ];

  const handleNavClick = (tab: AdminTab) => {
    onChangeTab(tab);
    setMobileMenuOpen(false);
    setNotificationsOpen(false);
    setProfileMenuOpen(false);
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onChangeTab('products');
  };

  const currentMeta = TAB_META[activeTab];

  const renderSidebarBody = (collapsed: boolean) => (
    <div className="flex h-full flex-col bg-[#111827] text-[#E5E7EB]">
      {/* Brand Lockup */}
      <div className="flex h-14 items-center justify-between border-b border-white/10 px-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DC2626] text-white shadow-sm">
            <Package className="h-4 w-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight text-white">
                Catalog Genius
              </span>
              <span className="block text-[10px] font-medium uppercase tracking-wider text-[#9CA3AF]">
                Merchant 2.0
              </span>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => setSidebarCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden lg:inline-flex h-7 w-7 items-center justify-center rounded-md text-[#9CA3AF] hover:bg-white/10 hover:text-white"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-5" aria-label="Primary Sidebar">
        {navSections.map((section) => (
          <div key={section.group} className="space-y-1">
            {!collapsed && (
              <p className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                {section.group}
              </p>
            )}
            {section.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={collapsed ? item.label : undefined}
                  onClick={() => handleNavClick(item.id)}
                  className={`group relative flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                    isActive
                      ? 'bg-white/10 text-white font-semibold'
                      : 'text-[#D1D5DB] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {isActive && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-[#DC2626]" />
                  )}
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-[#FCA5A5]' : 'text-[#9CA3AF] group-hover:text-white'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!collapsed && (
                    <span className="flex items-center gap-1.5 shrink-0">
                      {item.statusDot && (
                        <span
                          className={`h-2 w-2 rounded-full ${
                            item.statusDot === 'connected' ? 'bg-[#10B981]' : 'bg-[#6B7280]'
                          }`}
                          title={
                            item.statusDot === 'connected' ? 'Connected' : 'Not connected'
                          }
                        />
                      )}
                      {item.badge && (
                        <span className="rounded-full bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-[#E5E7EB]">
                          {item.badge}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Profile & Logout */}
      <div className="border-t border-white/10 p-3 space-y-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-bold text-white uppercase">
            {currentUser.displayName.slice(0, 2)}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-white">{currentUser.displayName}</p>
              <p className="truncate font-mono text-[10px] text-[#9CA3AF]">
                @{currentUser.username} • Admin
              </p>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onLogout}
          title={collapsed ? 'Sign Out' : undefined}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-[#E5E7EB] hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[100dvh] bg-[#F8F7F4] text-[#111827]">
      {/* Desktop Fixed Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-[#E5E7EB] transition-all duration-200 ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-[100dvh]">{renderSidebarBody(sidebarCollapsed)}</div>
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute right-2.5 top-3.5 rounded-md p-1 text-[#9CA3AF] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            {renderSidebarBody(false)}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="inline-flex lg:hidden h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] text-[#111827] hover:bg-[#F9FAFB]"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Catalog Genius / {currentMeta.group}
                </p>
                <h1 className="truncate font-display text-base sm:text-lg font-semibold text-[#111827]">
                  {currentMeta.title}
                </h1>
              </div>
            </div>

            {/* Global Search + Actions */}
            <div className="flex items-center gap-2">
              <form onSubmit={handleGlobalSearchSubmit} className="hidden md:block relative w-60">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                <input
                  type="search"
                  value={globalSearch}
                  onChange={(e) => setGlobalSearch(e.target.value)}
                  placeholder="Search products or SKUs…"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F7F4] py-1.5 pl-8 pr-3 text-xs text-[#111827] placeholder-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                />
              </form>

              <button
                type="button"
                onClick={() => {
                  onCreateProduct();
                  onChangeTab('builder');
                }}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1F2937]"
              >
                <Plus className="h-3.5 w-3.5" />
                Create Listing
              </button>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen((o) => !o);
                    setProfileMenuOpen(false);
                  }}
                  aria-label="Notifications"
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F9FAFB]"
                >
                  <Bell className="h-4 w-4" />
                  {notifications.length > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#DC2626]" />
                  )}
                </button>
                {notificationsOpen && (
                  <div className="absolute right-0 mt-2 w-72 rounded-xl border border-[#E5E7EB] bg-white p-3 shadow-elevated z-40 space-y-2">
                    <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-2">
                      <span className="text-xs font-bold text-[#111827]">
                        Notifications ({notifications.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setNotificationsOpen(false)}
                        className="text-[11px] text-[#6B7280]"
                      >
                        Close
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-3 text-center text-xs text-[#6B7280]">
                        All checks &amp; orders clear.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleNavClick(n.tab)}
                          className="w-full rounded-lg p-2 text-left hover:bg-[#F9FAFB]"
                        >
                          <p className="text-xs font-semibold text-[#111827] truncate">{n.title}</p>
                          <p className="text-[11px] text-[#6B7280]">{n.sub}</p>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Help / Support Chatbot Trigger */}
              <button
                type="button"
                onClick={() => setChatOpenSignal((s) => s + 1)}
                title="Open AI Support Copilot"
                aria-label="Help & Support"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F9FAFB]"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              {/* Profile Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((p) => !p);
                    setNotificationsOpen(false);
                  }}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                >
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#111827] text-[10px] font-bold text-white uppercase">
                    {currentUser.displayName.slice(0, 1)}
                  </span>
                  <span className="hidden sm:inline max-w-[100px] truncate">
                    {currentUser.displayName}
                  </span>
                </button>
                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-48 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-elevated z-40 text-xs">
                    <button
                      type="button"
                      onClick={() => handleNavClick('settings')}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[#111827] hover:bg-[#F9FAFB]"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      Workspace Settings
                    </button>
                    <button
                      type="button"
                      onClick={onLogout}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[#DC2626] hover:bg-[#FEF2F2]"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace Body */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 sm:px-6 py-6 pb-24">
          {storageMode === 'ephemeral-tmp' && (
            <div className="mb-5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E]">
              <strong>Temporary Cloud Storage Notice:</strong> Ephemeral `/tmp` resets on serverless cold starts. Connect{' '}
              <strong>Upstash Redis / Vercel KV</strong> in Vercel Storage for permanent persistence.
            </div>
          )}

          {/* OVERVIEW DASHBOARD */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Quick Actions Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
                <div>
                  <p className="text-xs font-bold text-[#111827]">Merchant Quick Actions</p>
                  <p className="text-[11px] text-[#6B7280]">
                    Create a new SKU, run AI Studio photography, verify image forensics, or export CSVs.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onCreateProduct();
                      onChangeTab('builder');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1F2937]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Listing
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab('product-studio')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#DC2626]" />
                    Image Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab('transparency')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Analyse Authenticity
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab('catalogues')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Batch CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab('export-centre')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-xs font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export Centre
                  </button>
                </div>
              </div>

              {/* Real Data Metrics Grid */}
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B7280]">
                    <span>Total Products</span>
                    <Package className="h-4 w-4 text-[#111827]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111827]">
                    {metrics.totalProducts}
                  </p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">
                    {metrics.published} published • {metrics.drafts} drafts
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B7280]">
                    <span>Catalog Media</span>
                    <Camera className="h-4 w-4 text-[#111827]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111827]">
                    {metrics.totalImages}
                  </p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">Stored product photos</p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B7280]">
                    <span>Images Analysed</span>
                    <ShieldCheck className="h-4 w-4 text-[#111827]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111827]">
                    {metrics.imagesAnalysed}
                  </p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">
                    {metrics.aiDetectedCount} AI-classified
                  </p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B7280]">
                    <span>Needs Review</span>
                    <AlertTriangle className="h-4 w-4 text-[#DC2626]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#DC2626]">
                    {metrics.reviewNeededCount}
                  </p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">Flagged / manipulated alerts</p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B7280]">
                    <span>Sales Channels</span>
                    <Store className="h-4 w-4 text-[#111827]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111827]">
                    {metrics.connectedChannelsCount}/2
                  </p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">Shopify &amp; WooCommerce</p>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-card">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-[#6B7280]">
                    <span>Revenue</span>
                    <IndianRupee className="h-4 w-4 text-[#059669]" />
                  </div>
                  <p className="mt-2 font-mono text-2xl font-bold text-[#111827]">
                    {formatCents(metrics.revenueCents)}
                  </p>
                  <p className="mt-1 text-[11px] text-[#6B7280]">{metrics.totalOrders} orders</p>
                </div>
              </div>

              {/* Dashboard Operational Cards */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                {/* Recent Activity */}
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
                      Recent Merchant Activity
                    </h2>
                    <button
                      type="button"
                      onClick={() => onChangeTab('activity')}
                      className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {activityLogs.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#6B7280]">
                      Activity logs appear here as products, analyses, batches, and exports run.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F3F4F6] text-xs">
                      {activityLogs.slice(0, 5).map((log) => (
                        <li key={log.id} className="py-2">
                          <p className="font-medium text-[#111827] truncate">{log.summary}</p>
                          <p className="font-mono text-[10px] text-[#6B7280]">
                            @{log.actorUsername} • {new Date(log.createdAt).toLocaleString()}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Authenticity Alerts */}
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
                      Authenticity Alerts
                    </h2>
                    <button
                      type="button"
                      onClick={() => onChangeTab('transparency')}
                      className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                    >
                      Open Engine
                    </button>
                  </div>
                  {metrics.flaggedProducts.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#6B7280]">
                      No flagged authenticity issues on active catalog items.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#F3F4F6] text-xs">
                      {metrics.flaggedProducts.slice(0, 5).map((p) => (
                        <li key={p.id} className="flex items-center justify-between py-2 gap-2">
                          <span className="truncate font-medium text-[#111827]">
                            {p.generatedTitle || p.productNameInput}
                          </span>
                          <span className="shrink-0 rounded-full bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#991B1B]">
                            {p.authenticity.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Recent Batch & Channel Status */}
                <div className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
                      Recent Catalogues &amp; Channels
                    </h2>
                    <button
                      type="button"
                      onClick={() => onChangeTab('catalogues')}
                      className="text-[11px] font-semibold text-[#DC2626] hover:underline"
                    >
                      Batches
                    </button>
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between rounded-lg bg-[#F9FAFB] px-3 py-2">
                      <span className="font-medium text-[#111827]">Shopify Store</span>
                      <button
                        type="button"
                        onClick={() => onChangeTab('shopify')}
                        className="font-mono text-[11px] font-semibold text-[#4B5563] hover:text-[#111827]"
                      >
                        {integrations.shopify?.connected
                          ? `Connected (${integrations.shopify.storeName || integrations.shopify.storeUrl})`
                          : 'Configure →'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-[#F9FAFB] px-3 py-2">
                      <span className="font-medium text-[#111827]">WooCommerce</span>
                      <button
                        type="button"
                        onClick={() => onChangeTab('woocommerce')}
                        className="font-mono text-[11px] font-semibold text-[#4B5563] hover:text-[#111827]"
                      >
                        {integrations.woocommerce?.connected ? 'Connected' : 'Configure →'}
                      </button>
                    </div>
                  </div>
                  {batches.slice(0, 2).map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between border-t border-[#F3F4F6] pt-2 text-xs"
                    >
                      <span className="truncate font-medium text-[#111827]">{b.fileName}</span>
                      <span className="font-mono text-[11px] text-[#059669]">
                        {b.successCount}/{b.totalCount} ok
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Compact Recent Products Table */}
              <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#F3F4F6] px-5 py-3.5">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
                    Recent Catalog Products
                  </h2>
                  <button
                    type="button"
                    onClick={() => onChangeTab('products')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#111827] hover:underline"
                  >
                    Manage All ({products.length}) <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F9FAFB] text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-2.5">Product</th>
                        <th className="px-4 py-2.5">Category</th>
                        <th className="px-4 py-2.5">Price</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5 text-right">Edit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3F4F6]">
                      {products.slice(0, 6).map((p) => (
                        <tr key={p.id} className="hover:bg-[#F9FAFB]">
                          <td className="px-4 py-2.5 font-semibold text-[#111827]">
                            {p.generatedTitle || p.productNameInput}
                          </td>
                          <td className="px-4 py-2.5 text-[#6B7280]">{p.generatedCategory}</td>
                          <td className="px-4 py-2.5 font-mono">{p.askingPrice}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                p.isPublished
                                  ? 'bg-[#ECFDF5] text-[#065F46]'
                                  : 'bg-[#F3F4F6] text-[#4B5563]'
                              }`}
                            >
                              {p.isPublished ? 'Published' : 'Draft'}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectProduct(p.id);
                                onChangeTab('builder');
                              }}
                              className="rounded border border-[#D1D5DB] px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-white"
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* PRODUCTS CATALOGUE */}
          {activeTab === 'products' && (
            <ProductsManagerView
              products={products}
              initialQuery={globalSearch}
              onCreateProduct={() => {
                onCreateProduct();
                onChangeTab('builder');
              }}
              onEditProduct={(id) => {
                onSelectProduct(id);
                onChangeTab('builder');
              }}
              onDuplicateProduct={onDuplicateProduct}
              onDeleteProduct={onDeleteProduct}
              onBulkDeleteProducts={onBulkDeleteProducts}
              onToast={onToast}
            />
          )}

          {/* CREATE / EDIT LISTING */}
          {activeTab === 'builder' && (
            <>
              {!activeListing ? (
                <div className="mx-auto max-w-lg rounded-xl border border-dashed border-[#D1D5DB] bg-white p-10 text-center">
                  <h2 className="text-base font-bold text-[#111827]">No products yet</h2>
                  <p className="mt-1 text-xs text-[#6B7280]">
                    Create your first product to upload photos, generate AI listings, and publish.
                  </p>
                  <button
                    type="button"
                    onClick={onCreateProduct}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" /> Create Product
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {products.length > 1 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2.5">
                      <span className="text-xs font-semibold text-[#6B7280]">Active SKU:</span>
                      {products.slice(0, 12).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onSelectProduct(item.id)}
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                            item.id === activeListing.id
                              ? 'border-[#111827] bg-[#111827] text-white'
                              : 'border-[#E5E7EB] bg-[#F8F7F4] text-[#4B5563]'
                          }`}
                        >
                          {item.productNameInput.slice(0, 26)}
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

          {/* AI IMAGE STUDIO */}
          {activeTab === 'product-studio' && (
            <AdminProductStudio
              products={products}
              activeProductId={activeProductId}
              onProductUpdated={onProductUpdated}
              onCreateProductWithImage={onCreateProductWithImage}
              onToast={onToast}
            />
          )}

          {/* IMAGE ENHANCEMENT LAB */}
          {activeTab === 'image-processing' && (
            <AdminImageProcessingPanel
              products={products}
              onProductUpdated={onProductUpdated}
              onToast={onToast}
            />
          )}

          {/* AUTHENTICITY & TRUST ENGINE */}
          {activeTab === 'transparency' && (
            <AdminTransparencyPanel
              products={products}
              onDisclosureUpdated={() => {
                onRefreshDisclosures();
                loadTelemetry();
              }}
              onToast={onToast}
            />
          )}

          {/* CUSTOMER REVIEW AI */}
          {activeTab === 'review-chat' && (
            <AdminReviewChatPanel products={products} orders={orders} onToast={onToast} />
          )}

          {/* CATALOGUES & BATCH GENERATION */}
          {activeTab === 'catalogues' && (
            <CataloguesBatchView
              products={products}
              onProductsCreated={() => {
                onRefreshDisclosures();
                loadTelemetry();
              }}
              onToast={onToast}
            />
          )}

          {/* SHOPIFY & WOOCOMMERCE CHANNELS */}
          {(activeTab === 'shopify' || activeTab === 'woocommerce') && (
            <SalesChannelsView
              channel={activeTab}
              products={products}
              onProductsChanged={() => {
                onRefreshDisclosures();
                loadTelemetry();
              }}
              onGoToExportCentre={() => onChangeTab('export-centre')}
              onToast={onToast}
            />
          )}

          {/* EXPORT CENTRE */}
          {activeTab === 'export-centre' && (
            <ExportCentreView products={products} onToast={onToast} />
          )}

          {/* ANALYTICS */}
          {activeTab === 'analytics' && (
            <AnalyticsView
              products={products}
              orders={orders}
              forensicReports={forensicReports}
            />
          )}

          {/* ORDERS */}
          {activeTab === 'orders' && (
            <div className="space-y-4">
              {orders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-white py-14 text-center text-xs text-[#6B7280]">
                  No customer orders yet.
                </div>
              ) : (
                orders.map((order) => (
                  <div
                    key={order.id}
                    className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-card space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F3F4F6] pb-3">
                      <div>
                        <p className="font-mono text-sm font-bold text-[#111827]">
                          {order.id}{' '}
                          <span className="font-sans text-xs font-normal text-[#6B7280]">
                            • @{order.username}
                          </span>
                        </p>
                        <p className="text-xs text-[#4B5563]">
                          {order.shippingName} — {order.shippingAddress}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-xs">
                          <Truck className="h-3.5 w-3.5 text-[#111827]" />
                          <select
                            value={order.status}
                            onChange={(e) =>
                              onUpdateOrderStatus(order.id, e.target.value as OrderStatus)
                            }
                            className="rounded border border-[#D1D5DB] bg-white px-2.5 py-1 text-xs font-semibold"
                          >
                            {ORDER_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </label>
                        <span className="font-mono text-sm font-bold text-[#111827]">
                          {formatCents(order.totalCents)}
                        </span>
                      </div>
                    </div>
                    <ul className="divide-y divide-[#F3F4F6] text-xs">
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

          {/* ACTIVITY HISTORY */}
          {activeTab === 'activity' && <ActivityHistoryView />}

          {/* STOREFRONT PREVIEW */}
          {activeTab === 'storefront' && (
            <UserStorefrontView
              user={currentUser}
              products={products}
              orders={orders}
              onOrderPlaced={onOrderPlaced}
              onToast={onToast}
            />
          )}

          {/* SETTINGS & USER ACCESS */}
          {activeTab === 'settings' && (
            <div className="space-y-6">
              <SettingsView currentUser={currentUser} onToast={onToast} />

              <section className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F3F4F6] px-5 py-4">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#111827]" />
                    <div>
                      <h2 className="text-sm font-bold text-[#111827]">User Accounts &amp; Roles</h2>
                      <p className="text-xs text-[#6B7280]">Manage shopper and admin roles.</p>
                    </div>
                  </div>
                  <input
                    type="search"
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Search users…"
                    className="w-full sm:w-52 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                      <tr>
                        <th className="px-4 py-2.5">User</th>
                        <th className="px-4 py-2.5">Role</th>
                        <th className="px-4 py-2.5">Created</th>
                        <th className="px-4 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3F4F6]">
                      {filteredUsers.map((u) => {
                        const isSelf = u.id === currentUser.id;
                        return (
                          <tr key={u.id}>
                            <td className="px-4 py-2.5">
                              <span className="font-semibold text-[#111827]">{u.displayName}</span>{' '}
                              <span className="font-mono text-[11px] text-[#6B7280]">
                                @{u.username}
                              </span>
                              {isSelf && (
                                <span className="ml-1.5 rounded bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-semibold text-[#065F46]">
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
                                className="rounded border border-[#D1D5DB] bg-white px-2 py-1 text-[11px] font-semibold disabled:opacity-60"
                              >
                                <option value="user">user</option>
                                <option value="admin">admin</option>
                              </select>
                            </td>
                            <td className="px-4 py-2.5 text-[11px] text-[#6B7280]">
                              {new Date(u.createdAt).toLocaleDateString()}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                disabled={isSelf}
                                onClick={() => onDeleteUser(u.id)}
                                aria-label={`Delete ${u.username}`}
                                className="rounded border border-[#D1D5DB] p-1 text-[#6B7280] hover:text-[#DC2626] disabled:opacity-30"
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
        </main>
      </div>

      {/* Fixed Bottom-Right Merchant Copilot */}
      <CustomerAssistantWidget
        mode="merchant"
        externalOpenSignal={chatOpenSignal}
        pageContext={{
          area: currentMeta.title,
          productTitle: activeListing?.generatedTitle || activeListing?.productNameInput,
          role: 'admin',
        }}
      />

      <ShopifyExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        products={products}
        onToast={onToast}
      />
    </div>
  );
};
