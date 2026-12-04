import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Eye,
  FolderKanban,
  Globe,
  LayoutDashboard,
  Layers,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Wand2,
} from 'lucide-react';
import { api } from './api/client';
import { AdminOrdersView } from './components/AdminOrdersView';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthenticityPanel } from './components/AuthenticityPanel';
import { AuthScreen } from './components/AuthScreen';
import { DraftsLibraryView } from './components/DraftsLibraryView';
import { GuidelinesView } from './components/GuidelinesView';
import { ImageUploaderPanel } from './components/ImageUploaderPanel';
import { ListingEditorPanel } from './components/ListingEditorPanel';
import { ListingPreviewModal } from './components/ListingPreviewModal';
import { StatusBadge } from './components/StatusBadge';
import { UserStorefrontView } from './components/UserStorefrontView';
import { MARKETPLACE_PRESETS } from './data/sampleProducts';
import { generateListingFromInput } from './engine/aiCatalogEngine';
import {
  AdminUserRecord,
  AuthUser,
  ListingTone,
  MarketplaceStyleId,
  Order,
  OrderStatus,
  ProductImage,
  ProductListing,
} from './types/catalog';

type AdminTab = 'panel' | 'studio' | 'drafts' | 'orders' | 'storefront' | 'guide';

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [storageMode, setStorageMode] = useState<string | undefined>(undefined);
  const [authLoading, setAuthLoading] = useState(true);
  const [adminTab, setAdminTab] = useState<AdminTab>('panel');
  const [listings, setListings] = useState<ProductListing[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [activeId, setActiveId] = useState<string>('');
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [variationSeed, setVariationSeed] = useState(0);

  const photoSectionRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  }, []);

  const loadWorkspaceData = useCallback(async (role?: string) => {
    setDataLoading(true);
    try {
      const [productsRes, ordersRes, usersRes] = await Promise.all([
        api.listProducts(),
        api.listOrders(),
        role === 'admin' ? api.listUsers() : Promise.resolve([]),
      ]);
      setListings(productsRes);
      setOrders(ordersRes);
      setAdminUsers(usersRes);
      if (productsRes.length > 0) {
        setActiveId((prev) =>
          productsRes.some((p) => p.id === prev) ? prev : productsRes[0].id
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load catalog data.');
    } finally {
      setDataLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    api
      .session()
      .then((res) => {
        if (!active) return;
        setUser(res.user);
        setStorageMode(res.storageMode);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (user) {
      loadWorkspaceData(user.role);
    } else {
      setListings([]);
      setOrders([]);
      setAdminUsers([]);
    }
  }, [user, loadWorkspaceData]);

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setAdminTab('panel');
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-semibold text-slate-600">
        Checking session…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(authedUser) => {
          setUser(authedUser);
          setAdminTab('panel');
        }}
      />
    );
  }

  // ---- REGULAR USER / SHOPPER AREA (Read-only catalog + Purchase only) ----
  if (user.role !== 'admin') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <span className="text-base font-extrabold tracking-tight text-slate-900">
                  Catalog Genius
                </span>
                <p className="text-[11px] font-medium text-slate-500">
                  Shopper Storefront
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                <span className="font-semibold text-slate-800">{user.displayName}</span>
                <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-indigo-800">
                  Shopper
                </span>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Out
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          {dataLoading ? (
            <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-sm text-slate-500">
              Loading marketplace catalog…
            </div>
          ) : (
            <UserStorefrontView
              user={user}
              products={listings}
              orders={orders}
              onOrderPlaced={(newOrder) => {
                setOrders((prev) => [newOrder, ...prev]);
                loadWorkspaceData(user.role);
              }}
              onToast={showToast}
            />
          )}
        </main>

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-elevated"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{toast}</span>
          </div>
        )}
      </div>
    );
  }

  // ---- ADMIN AREA (Full Control: Edit Everything, Generate, Publish, Orders) ----
  const activeListing = listings.find((l) => l.id === activeId) || listings[0];

  const updateActiveListingLocal = (updater: (current: ProductListing) => ProductListing) => {
    if (!activeListing) return;
    setListings((prev) =>
      prev.map((item) => (item.id === activeListing.id ? updater(item) : item))
    );
  };

  const handleFieldChange = <K extends keyof ProductListing>(
    field: K,
    value: ProductListing[K]
  ) => {
    updateActiveListingLocal((current) => ({
      ...current,
      [field]: value,
      isEdited: true,
      updatedAt: 'Just now',
    }));
  };

  const handleSelectProduct = (id: string) => {
    setActiveId(id);
    setActiveImageIndex(0);
    setAdminTab('studio');
  };

  const handleCreateNewProduct = async () => {
    const newId = `product-${Date.now()}`;
    const generated = generateListingFromInput({
      productNameInput: 'New Product Listing',
      sellerNotes: '',
      askingPrice: '$49.00',
      marketplace: 'shopify',
      tone: 'balanced',
      images: [],
      variationSeed: 0,
    });
    const newProduct: ProductListing = {
      ...generated,
      id: newId,
      stockQty: 1,
      isPublished: false,
      draftStatus: 'draft',
      isEdited: false,
      updatedAt: 'Just now',
    };

    try {
      const saved = await api.createProduct(newProduct);
      setListings((prev) => [saved, ...prev]);
      setActiveId(saved.id);
      setActiveImageIndex(0);
      setAdminTab('studio');
      showToast('Created new product in database. Upload photos and edit details.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create product.');
    }
  };

  const handleDeleteListing = async (id: string) => {
    try {
      await api.deleteProduct(id);
      setListings((prev) => {
        const next = prev.filter((item) => item.id !== id);
        if (activeId === id && next.length > 0) {
          setActiveId(next[0].id);
        }
        return next;
      });
      showToast('Product deleted from database.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete product.');
    }
  };

  const handleAddImages = (files: FileList) => {
    if (!activeListing) return;
    const fileArray = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArray.length === 0) return;

    Promise.all(
      fileArray.map(
        (file, idx) =>
          new Promise<ProductImage>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const url = typeof reader.result === 'string' ? reader.result : '';
              const imgObj = new Image();
              imgObj.onload = () => {
                resolve({
                  id: `upload-${Date.now()}-${idx}`,
                  name: file.name,
                  url,
                  angleLabel:
                    activeListing.images.length === 0 && idx === 0
                      ? 'Uploaded Primary Photo'
                      : `Uploaded Angle ${activeListing.images.length + idx + 1}`,
                  isPrimary: activeListing.images.length === 0 && idx === 0,
                  dimensions: `${imgObj.width} × ${imgObj.height}`,
                  fileSizeLabel: `${Math.max(1, Math.round(file.size / 1024))} KB`,
                });
              };
              imgObj.onerror = () => {
                resolve({
                  id: `upload-${Date.now()}-${idx}`,
                  name: file.name,
                  url,
                  angleLabel: 'Uploaded Photo',
                  isPrimary: activeListing.images.length === 0 && idx === 0,
                });
              };
              imgObj.src = url;
            };
            reader.readAsDataURL(file);
          })
      )
    ).then((newImages) => {
      updateActiveListingLocal((current) => ({
        ...current,
        images: [...current.images, ...newImages],
        isEdited: true,
        updatedAt: 'Just now',
      }));
      setActiveImageIndex(activeListing.images.length);
      showToast(`Added ${newImages.length} photo${newImages.length > 1 ? 's' : ''}.`);
    });
  };

  const handleRemoveImage = (imageId: string) => {
    updateActiveListingLocal((current) => {
      const remaining = current.images.filter((img) => img.id !== imageId);
      if (remaining.length > 0 && !remaining.some((i) => i.isPrimary)) {
        remaining[0] = { ...remaining[0], isPrimary: true };
      }
      return {
        ...current,
        images: remaining,
        isEdited: true,
        updatedAt: 'Just now',
      };
    });
    setActiveImageIndex(0);
  };

  const handleSetPrimaryImage = (imageId: string) => {
    updateActiveListingLocal((current) => ({
      ...current,
      images: current.images.map((img) => ({
        ...img,
        isPrimary: img.id === imageId,
      })),
      isEdited: true,
    }));
  };

  const persistListing = async (target: ProductListing, successMessage: string) => {
    setIsSaving(true);
    try {
      const updated = await api.updateProduct(target.id, target);
      setListings((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(successMessage);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRegenerate = (customMarketplace?: MarketplaceStyleId, customTone?: ListingTone) => {
    if (!activeListing) return;
    setIsGenerating(true);
    const nextSeed = variationSeed + 1;
    setVariationSeed(nextSeed);

    window.setTimeout(async () => {
      const targetMarketplace = customMarketplace ?? activeListing.marketplace;
      const targetTone = customTone ?? activeListing.tone;
      const generated = generateListingFromInput({
        productNameInput: activeListing.productNameInput,
        sellerNotes: activeListing.sellerNotes,
        askingPrice: activeListing.askingPrice,
        marketplace: targetMarketplace,
        tone: targetTone,
        images: activeListing.images,
        variationSeed: nextSeed,
      });
      const updatedPayload: ProductListing = {
        ...activeListing,
        ...generated,
        marketplace: targetMarketplace,
        tone: targetTone,
        isEdited: false,
        updatedAt: 'Just now',
      };
      await persistListing(updatedPayload, 'AI listing regenerated & saved to database.');
      setIsGenerating(false);
    }, 300);
  };

  const handleSaveDraft = async (publishOverride?: boolean) => {
    if (!activeListing) return;
    const isPub = publishOverride !== undefined ? publishOverride : Boolean(activeListing.isPublished);
    const payload: ProductListing = {
      ...activeListing,
      isPublished: isPub,
      draftStatus: isPub ? 'published' : 'draft',
      isEdited: false,
      updatedAt: 'Just now',
    };
    await persistListing(
      payload,
      isPub ? 'Saved & published to User Storefront.' : 'Saved as hidden draft in database.'
    );
  };

  const handleInspectPhoto = (photoIndex: number) => {
    if (activeListing && photoIndex >= 0 && photoIndex < activeListing.images.length) {
      setActiveImageIndex(photoIndex);
      photoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    try {
      const updated = await api.updateOrderStatus(orderId, status);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showToast(`Order ${orderId} marked ${status}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update order status.');
    }
  };

  const handleQuickUpdateProduct = async (
    id: string,
    patch: Partial<ProductListing>,
    message: string
  ) => {
    try {
      const updated = await api.updateProduct(id, patch);
      setListings((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(message);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update product.');
    }
  };

  const handleUpdateUserRole = async (userId: number, role: 'admin' | 'user') => {
    try {
      const updated = await api.updateUserRole(userId, role);
      setAdminUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      showToast(`Updated @${updated.username} role to ${updated.role}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update user role.');
    }
  };

  const handleDeleteUser = async (userId: number) => {
    try {
      await api.deleteUser(userId);
      setAdminUsers((prev) => prev.filter((u) => u.id !== userId));
      showToast('User account deleted from database.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete user.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Admin Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-slate-900">
                  Catalog Genius
                </span>
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Admin
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500">
                Full Catalog Control, AI Studio &amp; Order Management
              </p>
            </div>
          </div>

          <nav aria-label="Admin navigation" className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setAdminTab('panel')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                adminTab === 'panel'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Panel
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('studio')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                adminTab === 'studio'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              Listing Studio
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('drafts')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                adminTab === 'drafts'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
              Catalog ({listings.length})
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('orders')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                adminTab === 'orders'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              Orders ({orders.length})
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('storefront')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                adminTab === 'storefront'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Store className="h-3.5 w-3.5" aria-hidden="true" />
              User View
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('guide')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                adminTab === 'guide'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              Trust Guide
            </button>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCreateNewProduct}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              New Product
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              title={`Signed in as ${user.username}`}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {storageMode === 'ephemeral-tmp' && (
          <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <strong>Vercel Temporary Storage Mode:</strong> Data is currently stored in serverless{' '}
            <code>/tmp</code> (resets on cold starts). Connect{' '}
            <strong>Upstash Redis / Vercel KV</strong> in your Vercel project Storage tab for
            permanent cloud persistence.
          </div>
        )}
        {dataLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-sm text-slate-500">
            Loading catalog database…
          </div>
        ) : (
          <>
            {adminTab === 'panel' && (
              <AdminPanelView
                currentUser={user}
                products={listings}
                orders={orders}
                users={adminUsers}
                onCreateProduct={handleCreateNewProduct}
                onOpenInStudio={handleSelectProduct}
                onQuickUpdateProduct={handleQuickUpdateProduct}
                onDeleteProduct={handleDeleteListing}
                onUpdateOrderStatus={handleUpdateOrderStatus}
                onUpdateUserRole={handleUpdateUserRole}
                onDeleteUser={handleDeleteUser}
              />
            )}

            {adminTab === 'drafts' && (
              <DraftsLibraryView
                listings={listings}
                activeListingId={activeListing?.id || ''}
                onOpenInStudio={handleSelectProduct}
                onCreateNew={handleCreateNewProduct}
                onDeleteListing={handleDeleteListing}
              />
            )}

            {adminTab === 'orders' && (
              <AdminOrdersView orders={orders} onUpdateStatus={handleUpdateOrderStatus} />
            )}

            {adminTab === 'storefront' && (
              <UserStorefrontView
                user={user}
                products={listings}
                orders={orders}
                isAdminPreview
                onOrderPlaced={(newOrder) => {
                  setOrders((prev) => [newOrder, ...prev]);
                  loadWorkspaceData(user.role);
                }}
                onToast={showToast}
              />
            )}

            {adminTab === 'guide' && <GuidelinesView />}

            {adminTab === 'studio' && !activeListing && (
              <div className="mx-auto max-w-xl rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-card">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <Sparkles className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Your catalog database is empty
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  Create your first product listing to upload photos, generate AI copy, run
                  authenticity screening, and publish items to the Shopper Storefront.
                </p>
                <button
                  type="button"
                  onClick={handleCreateNewProduct}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create First Product
                </button>
              </div>
            )}

            {adminTab === 'studio' && activeListing && (
              <div className="space-y-5">
                {/* Product Switcher Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-card">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
                      <Layers className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                      Products:
                    </span>
                    {listings.map((item) => {
                      const selected = item.id === activeListing.id;
                      const shortLabel =
                        item.productNameInput.length > 24
                          ? `${item.productNameInput.slice(0, 24)}…`
                          : item.productNameInput || 'Untitled Product';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectProduct(item.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                            selected
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                              : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              item.authenticity.status === 'No obvious concerns'
                                ? 'bg-emerald-500'
                                : item.authenticity.status === 'Needs review'
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{shortLabel}</span>
                          {!item.isPublished && (
                            <span className="text-[10px] text-slate-400">(Hidden)</span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={handleCreateNewProduct}
                    className="inline-flex sm:hidden items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    New
                  </button>
                </div>

                {/* Admin Action Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-card">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusBadge status={activeListing.authenticity.status} size="md" />
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
                        activeListing.isPublished
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200'
                      }`}
                    >
                      <Globe className="h-3 w-3" aria-hidden="true" />
                      {activeListing.isPublished ? 'Published to Users' : 'Hidden Draft'}
                    </span>
                    <span className="text-xs text-slate-500">
                      {activeListing.isEdited ? 'Unsaved edits' : `Updated ${activeListing.updatedAt}`}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRegenerate()}
                      disabled={isGenerating}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isGenerating ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      Regenerate
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsPreviewOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                      Preview
                    </button>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleSaveDraft(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      Save as Draft
                    </button>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleSaveDraft(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
                    >
                      <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                      {activeListing.isPublished ? 'Save & Update Storefront' : 'Save & Publish'}
                    </button>
                  </div>
                </div>

                {/* 2-Column Admin Studio */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
                  {/* Left Column */}
                  <div className="space-y-5 lg:col-span-5">
                    <section
                      ref={photoSectionRef}
                      aria-label="Product inputs and photos"
                      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card space-y-5"
                    >
                      <ImageUploaderPanel
                        images={activeListing.images}
                        activeImageIndex={activeImageIndex}
                        onSelectImage={setActiveImageIndex}
                        onAddImages={handleAddImages}
                        onRemoveImage={handleRemoveImage}
                        onSetPrimary={handleSetPrimaryImage}
                      />

                      <hr className="border-slate-100" />

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-6">
                          <label
                            htmlFor="product-name-input"
                            className="mb-1.5 block text-xs font-bold text-slate-700"
                          >
                            Product Name / Model
                          </label>
                          <input
                            id="product-name-input"
                            type="text"
                            value={activeListing.productNameInput}
                            onChange={(e) => handleFieldChange('productNameInput', e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label
                            htmlFor="asking-price-input"
                            className="mb-1.5 block text-xs font-bold text-slate-700"
                          >
                            Price
                          </label>
                          <input
                            id="asking-price-input"
                            type="text"
                            value={activeListing.askingPrice}
                            onChange={(e) => handleFieldChange('askingPrice', e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label
                            htmlFor="stock-qty-input"
                            className="mb-1.5 block text-xs font-bold text-slate-700"
                          >
                            Stock Qty
                          </label>
                          <input
                            id="stock-qty-input"
                            type="number"
                            min={0}
                            value={activeListing.stockQty ?? 1}
                            onChange={(e) =>
                              handleFieldChange(
                                'stockQty',
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="seller-notes-input"
                          className="mb-1.5 block text-xs font-bold text-slate-700"
                        >
                          Seller Notes, Condition &amp; Provenance
                        </label>
                        <textarea
                          id="seller-notes-input"
                          rows={3}
                          value={activeListing.sellerNotes}
                          onChange={(e) => handleFieldChange('sellerNotes', e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                        />
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-bold text-slate-700">
                          Target Marketplace
                        </label>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {MARKETPLACE_PRESETS.map((preset) => {
                            const selected = activeListing.marketplace === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => handleRegenerate(preset.id, activeListing.tone)}
                                className={`rounded-xl border px-3 py-2 text-left transition ${
                                  selected
                                    ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600/20'
                                    : 'border-slate-200 bg-white hover:bg-slate-50'
                                }`}
                              >
                                <p className="text-xs font-bold text-slate-900">
                                  {preset.shortName}
                                </p>
                                <p className="mt-0.5 text-[10px] text-slate-500">
                                  {preset.styleBadge}
                                </p>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="listing-tone-select"
                          className="mb-1.5 block text-xs font-bold text-slate-700"
                        >
                          Listing Style / Tone
                        </label>
                        <select
                          id="listing-tone-select"
                          value={activeListing.tone}
                          onChange={(e) =>
                            handleRegenerate(
                              activeListing.marketplace,
                              e.target.value as ListingTone
                            )
                          }
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                        >
                          <option value="balanced">Balanced &amp; Trustworthy (Recommended)</option>
                          <option value="storytelling">Storytelling &amp; Lifestyle SEO</option>
                          <option value="concise">Concise &amp; Fast-Scan</option>
                          <option value="technical">Technical Specs &amp; Bullets</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRegenerate()}
                        disabled={isGenerating}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
                      >
                        <Sparkles className="h-4 w-4 text-indigo-300" aria-hidden="true" />
                        {isGenerating
                          ? 'Analyzing Photos & Generating…'
                          : 'Generate Listing & Screen Authenticity'}
                      </button>
                    </section>
                  </div>

                  {/* Right Column */}
                  <div className="space-y-6 lg:col-span-7">
                    <ListingEditorPanel
                      listing={activeListing}
                      isGenerating={isGenerating}
                      onUpdateField={handleFieldChange}
                      onRegenerate={() => handleRegenerate()}
                    />

                    <AuthenticityPanel
                      assessment={activeListing.authenticity}
                      onInspectPhoto={handleInspectPhoto}
                      onReRunCheck={() => handleRegenerate()}
                    />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {activeListing && (
        <ListingPreviewModal
          listing={activeListing}
          isOpen={isPreviewOpen}
          onClose={() => setIsPreviewOpen(false)}
          onSaveDraft={() => handleSaveDraft(false)}
        />
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-elevated"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
