import { useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { AlertCircle, CheckCircle2, LogOut, Package, RefreshCw, ShieldCheck } from 'lucide-react';
import { api, SESSION_EXPIRED, setStoredToken } from './api/client';
import { productIdFromPath } from './components/storefront/storefrontSession';
import { AdminTab, AdminWorkspace } from './components/AdminWorkspace';
import { AuthScreen } from './components/AuthScreen';
import { DevelopersPage } from './components/developers/DevelopersPage';
import { ThemeToggle, useThemeMode } from './components/ThemeToggle';
import { UserStorefrontView } from './components/UserStorefrontView';
import { isStorefrontPreview, useStorefrontDesignSource } from './components/storefront/useStorefrontPreview';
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
  RightsConfirmation,
  SellerDeclarationOption,
} from './types/catalog';

export function App() {
  useThemeMode();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [storageMode, setStorageMode] = useState<string | undefined>(undefined);
  const [authLoading, setAuthLoading] = useState(true);
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [products, setProducts] = useState<ProductListing[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [activeProductId, setActiveProductId] = useState('');
  const [dataLoading, setDataLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [variationSeed, setVariationSeed] = useState(0);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const showStorefront = Boolean(user) && (user?.role !== 'admin' || isStorefrontPreview);
  const storefront = useStorefrontDesignSource(showStorefront);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  }, []);

  const loadWorkspaceData = useCallback(
    async (role?: string, quiet = false) => {
      // A quiet reload keeps the page on screen, for example the orders page after an order.
      if (!quiet) setDataLoading(true);
      setLoadError(null);
      try {
        const [productsRes, ordersRes, usersRes] = await Promise.all([
          api.listProducts(),
          api.listOrders(),
          role === 'admin' ? api.listUsers() : Promise.resolve([]),
        ]);
        setProducts(productsRes);
        setOrders(ordersRes);
        setAdminUsers(usersRes);
        if (productsRes.length > 0) {
          setActiveProductId((prev) =>
            productsRes.some((p) => p.id === prev) ? prev : productsRes[0].id
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load catalog data.';
        if (!quiet) setLoadError(message);
        showToast(message);
      } finally {
        setDataLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    let active = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.slice(1));
      const oauthToken = hash.get('oauth_token');
      if (oauthToken) {
        setStoredToken(oauthToken);
        const nextQs = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}`
        );
      }
    } catch {
      // Ignore query parse issues
    }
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
      setProducts([]);
      setOrders([]);
      setAdminUsers([]);
    }
  }, [user, loadWorkspaceData]);

  useEffect(() => {
    const onExpired = () => {
      setStoredToken(null);
      setSessionNotice('Your session has ended. Please sign in again.');
      setUser(null);
      setAdminTab('overview');
    };
    window.addEventListener(SESSION_EXPIRED, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED, onExpired);
  }, []);

  const handleLogout = async () => {
    await api.logout();
    setSessionNotice(null);
    if (window.location.pathname.startsWith('/products/')) window.history.replaceState(null, '', '/');
    setUser(null);
    setAdminTab('overview');
  };

  if (authLoading) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-canvas px-4 py-8" aria-busy="true" aria-label="Loading application">
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="h-14 animate-pulse rounded-lg border border-line bg-surface" />
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-72 animate-pulse rounded-xl border border-line bg-surface p-4 space-y-3">
                  <div className="h-40 bg-sandstone" />
                  <div className="h-4 w-2/3 bg-sandstone" />
                  <div className="h-3 w-1/3 bg-sandstone" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </MotionConfig>
    );
  }

  if (window.location.pathname.replace(/\/$/, '') === '/developers') return <DevelopersPage user={user} />;

  if (!user) {
    const initialPortal =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')
        ? 'admin'
        : 'user';
    return (
      <MotionConfig reducedMotion="user">
        <AuthScreen
          initialPortal={initialPortal}
          notice={sessionNotice}
          onAuthenticated={(authedUser) => {
            setUser(authedUser);
            setSessionNotice(null);
            setAdminTab('overview');
            if (typeof window !== 'undefined') {
              window.history.replaceState(
                null,
                '',
                authedUser.role === 'admin'
                  ? '/admin'
                  : productIdFromPath(window.location.pathname)
                    ? window.location.pathname
                    : '/'
              );
            }
          }}
        />
      </MotionConfig>
    );
  }

  // ---- STOREFRONT (shoppers, and admins in the builder preview) ----
  if (showStorefront) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-[100dvh] bg-canvas text-espresso">
          {loadError ? (
            <div className="mx-auto max-w-3xl px-4 py-16">
              <div
                role="alert"
                className="rounded-xl border border-danger-line bg-surface p-8 text-center space-y-3"
              >
                <AlertCircle className="mx-auto h-8 w-8 text-danger" aria-hidden="true" />
                <p className="text-sm font-medium uppercase tracking-widest text-espresso">
                  Unable to load catalog
                </p>
                <p className="text-xs text-muted">{loadError}</p>
                <button
                  type="button"
                  onClick={() => loadWorkspaceData(user.role)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-terracotta bg-terracotta px-5 py-2.5 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover transition"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry
                </button>
              </div>
            </div>
          ) : dataLoading ? (
            <div className="mx-auto max-w-7xl px-4 py-8 space-y-6" aria-busy="true" aria-label="Loading storefront">
              <div className="h-14 animate-pulse rounded-lg border border-line bg-surface" />
              <div className="h-80 animate-pulse rounded-xl border border-line bg-surface" />
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-80 animate-pulse rounded-xl border border-line bg-surface p-4 space-y-3"
                  >
                    <div className="h-44 bg-sandstone" />
                    <div className="h-4 w-3/4 bg-sandstone" />
                    <div className="h-3 w-1/2 bg-sandstone" />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <UserStorefrontView
              user={user}
              products={products}
              orders={orders}
              onOrderPlaced={(newOrder) => {
                setOrders((prev) => [newOrder, ...prev]);
                storefront.reportOrder(newOrder);
                loadStorefrontRefresh();
              }}
              onLogout={isStorefrontPreview ? undefined : handleLogout}
              onToast={showToast}
              design={storefront.design}
              focus={storefront.focus}
              onPreviewState={storefront.onPreviewState}
            />
          )}

          {toast && (
            <div
              role="status"
              aria-live="polite"
              className="fixed left-1/2 top-20 z-[60] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-[13px] font-medium text-espresso shadow-lift"
            >
              <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
              <span>{toast}</span>
            </div>
          )}
        </div>
      </MotionConfig>
    );
  }

  function loadStorefrontRefresh() {
    loadWorkspaceData(user?.role, true);
  }

  // ---- OWNER / ADMIN WORKSPACE ----
  const activeListing = products.find((p) => p.id === activeProductId) || products[0];

  const updateActiveLocal = (updater: (cur: ProductListing) => ProductListing) => {
    if (!activeListing) return;
    setProducts((prev) => prev.map((p) => (p.id === activeListing.id ? updater(p) : p)));
  };

  const handleChangeField = <K extends keyof ProductListing>(
    field: K,
    value: ProductListing[K]
  ) => {
    updateActiveLocal((cur) => ({
      ...cur,
      [field]: value,
      isEdited: true,
      updatedAt: 'Just now',
    }));
  };

  const handleCreateProduct = async () => {
    const generated = generateListingFromInput({
      productNameInput: 'New Product Listing',
      sellerNotes: '',
      askingPrice: '₹3,999.00',
      marketplace: 'shopify',
      tone: 'balanced',
      images: [],
      variationSeed: 0,
    });
    const newProduct: ProductListing = {
      ...generated,
      id: `product-${Date.now()}`,
      stockQty: null,
      isPublished: false,
      draftStatus: 'draft',
      isEdited: false,
      updatedAt: 'Just now',
    };
    try {
      const saved = await api.createProduct(newProduct);
      setProducts((prev) => [saved, ...prev]);
      setActiveProductId(saved.id);
      setAdminTab('studio-hub');
      showToast('Created new product.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create product.');
    }
  };

  const handleAddImages = (
    files: FileList,
    sellerDeclaration: SellerDeclarationOption,
    rights: RightsConfirmation
  ) => {
    if (!activeListing) return;
    const fileArray = Array.from(files).filter((f) =>
      ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(f.type.toLowerCase())
    );
    if (fileArray.length === 0) {
      showToast('Please select JPEG, PNG, or WEBP images.');
      return;
    }

    Promise.all(
      fileArray.map(
        (file, idx) =>
          new Promise<{ image: ProductImage; rawUrl: string; file: File }>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const rawUrl = typeof reader.result === 'string' ? reader.result : '';
              const imgId = `upload-${Date.now()}-${idx}`;
              const probe = new Image();
              probe.onload = () => {
                resolve({
                  rawUrl,
                  file,
                  image: {
                    id: imgId,
                    name: file.name,
                    url: rawUrl,
                    angleLabel:
                      activeListing.images.length === 0 && idx === 0
                        ? 'Primary Photo'
                        : `Angle ${activeListing.images.length + idx + 1}`,
                    isPrimary: activeListing.images.length === 0 && idx === 0,
                    dimensions: `${probe.width} × ${probe.height}`,
                    originType:
                      sellerDeclaration === 'ai_generated' || sellerDeclaration === 'ai_modified'
                        ? 'ai-generated'
                        : 'original',
                  },
                });
              };
              probe.onerror = () => {
                resolve({
                  rawUrl,
                  file,
                  image: {
                    id: imgId,
                    name: file.name,
                    url: rawUrl,
                    angleLabel: 'Uploaded Photo',
                    isPrimary: activeListing.images.length === 0 && idx === 0,
                    originType:
                      sellerDeclaration === 'ai_generated' || sellerDeclaration === 'ai_modified'
                        ? 'ai-generated'
                        : 'original',
                  },
                });
              };
              probe.src = rawUrl;
            };
            reader.readAsDataURL(file);
          })
      )
    ).then(async (entries) => {
      try {
        let latestProduct = activeListing;
        for (const entry of entries) {
          const declRes = await api.declareImageOrigin({
            productId: activeListing.id,
            imageId: entry.image.id,
            sellerDeclaration,
            dataUrl: entry.rawUrl,
            mimeType: entry.file.type,
            fileName: entry.file.name,
            rights,
            newImage: {
              name: entry.image.name,
              url: entry.rawUrl,
              angleLabel: entry.image.angleLabel,
              isPrimary: entry.image.isPrimary,
              dimensions: entry.image.dimensions,
            },
          });
          latestProduct = declRes.product || latestProduct;
        }
        setProducts((prev) => prev.map((p) => (p.id === latestProduct.id ? latestProduct : p)));
        showToast(
          `Uploaded ${entries.length} image(s) with recorded seller AI disclosure and provenance evaluation.`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to save uploaded images & disclosure.');
      }
    });
  };

  const handleRemoveImage = (imageId: string) => {
    updateActiveLocal((cur) => {
      const remaining = cur.images.filter((i) => i.id !== imageId);
      if (remaining.length > 0 && !remaining.some((i) => i.isPrimary)) {
        remaining[0] = { ...remaining[0], isPrimary: true };
      }
      return { ...cur, images: remaining, isEdited: true };
    });
  };

  const handleSetPrimaryImage = (imageId: string) => {
    updateActiveLocal((cur) => ({
      ...cur,
      images: cur.images.map((i) => ({ ...i, isPrimary: i.id === imageId })),
      isEdited: true,
    }));
  };

  const persistProduct = async (target: ProductListing, msg: string) => {
    setIsSaving(true);
    try {
      const updated = await api.updateProduct(target.id, target);
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(msg);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRegenerate = (mkt?: MarketplaceStyleId, tone?: ListingTone) => {
    if (!activeListing) return;
    setIsGenerating(true);
    const nextSeed = variationSeed + 1;
    setVariationSeed(nextSeed);

    window.setTimeout(async () => {
      const generated = generateListingFromInput({
        productNameInput: activeListing.productNameInput,
        sellerNotes: activeListing.sellerNotes,
        askingPrice: activeListing.askingPrice,
        marketplace: mkt ?? activeListing.marketplace,
        tone: tone ?? activeListing.tone,
        images: activeListing.images,
        variationSeed: nextSeed,
      });
      await persistProduct(
        {
          ...activeListing,
          ...generated,
          marketplace: mkt ?? activeListing.marketplace,
          tone: tone ?? activeListing.tone,
          isEdited: false,
          updatedAt: 'Just now',
        },
        'Listing copy & signals updated.'
      );
      setIsGenerating(false);
    }, 250);
  };

  const handleSaveBuilder = async (publish: boolean) => {
    if (!activeListing) return;
    await persistProduct(
      {
        ...activeListing,
        isPublished: publish,
        draftStatus: publish ? 'published' : 'draft',
        isEdited: false,
        updatedAt: 'Just now',
      },
      publish ? 'Saved and published to storefront.' : 'Saved as hidden draft.'
    );
  };

  const handleQuickUpdateProduct = async (
    id: string,
    patch: Partial<ProductListing>,
    msg: string
  ): Promise<string | null> => {
    try {
      const updated = await api.updateProduct(id, patch);
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(msg);
      return null;
    } catch (err) {
      const problem = err instanceof Error ? err.message : 'Update failed.';
      showToast(problem);
      return problem;
    }
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      await api.deleteProduct(id);
      setProducts((prev) => {
        const next = prev.filter((p) => p.id !== id);
        if (activeProductId === id && next.length > 0) setActiveProductId(next[0].id);
        return next;
      });
      showToast('Product deleted.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    options?: { autoFulfill?: boolean }
  ) => {
    try {
      const { order: updated, emailResult } = await api.updateOrderStatus(orderId, status, options);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      const sentInfo =
        emailResult && typeof emailResult === 'object' && 'sent' in emailResult && (emailResult as { sent: boolean }).sent
          ? ' · Gmail update sent'
          : '';
      showToast(`Order ${orderId} marked ${updated.status}${sentInfo}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Order update failed.');
    }
  };

  const handleUpdateUserRole = async (userId: number, role: 'admin' | 'user') => {
    try {
      const updated = await api.updateUserRole(userId, role);
      setAdminUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      showToast(`Updated @${updated.username} to ${updated.role}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleDeleteUser = async (userId: number) => {
    try {
      await api.deleteUser(userId);
      setAdminUsers((prev) => prev.filter((u) => u.id !== userId));
      showToast('User removed.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to remove user.');
    }
  };

  const handleCreateProductWithImage = async (promptText: string, image: ProductImage) => {
    const shortName =
      promptText.trim().split(/[.!?\n]/)[0].slice(0, 60).trim() || 'Generated Product';
    const primaryImg: ProductImage = { ...image, isPrimary: true };
    const generated = generateListingFromInput({
      productNameInput: shortName,
      sellerNotes: promptText.trim(),
      askingPrice: '₹3,999.00',
      marketplace: 'shopify',
      tone: 'balanced',
      images: [primaryImg],
      variationSeed: 0,
    });
    const newProduct: ProductListing = {
      ...generated,
      id: `product-${Date.now()}`,
      stockQty: null,
      isPublished: false,
      draftStatus: 'draft',
      isEdited: false,
      updatedAt: 'Just now',
    };
    try {
      const saved = await api.createProduct(newProduct);
      setProducts((prev) => [saved, ...prev]);
      setActiveProductId(saved.id);
      setAdminTab('builder');
      showToast('Created new product draft with generated image.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create product.');
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-[100dvh] bg-canvas text-espresso pb-6">
        <header className="sticky top-0 z-30 border-b border-line bg-surface">
          <div
            className={`mx-auto flex items-center justify-between gap-2 px-3 py-2.5 sm:px-6 ${
              adminTab === 'storefront' ? '' : 'max-w-7xl'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-sandstone">
                <Package className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate font-serif text-lg font-medium tracking-tight">
                  Catalog Genius
                </span>
                <span className="rounded-full inline-flex shrink-0 items-center gap-1 border border-line bg-sandstone px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-widest text-muted">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Admin
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <ThemeToggle />
              <span className="hidden sm:inline text-xs font-medium text-muted">
                {user.displayName}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-line bg-sandstone px-3 py-1.5 text-xs font-medium hover:opacity-85"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </header>

      <main
        className={`mx-auto px-3 sm:px-6 ${
          adminTab === 'storefront' ? 'py-4' : 'max-w-7xl py-4 sm:py-6'
        }`}
      >
        {storageMode === 'ephemeral-tmp' && (
          <div className="mb-5 rounded-xl border border-gold bg-gold-tint px-4 py-2.5 text-xs text-warning">
            <strong>Temporary Cloud Storage:</strong> Vercel `/tmp` resets on cold starts. Connect{' '}
            <strong>Upstash Redis / Vercel KV</strong> in Vercel Storage for permanent persistence.
          </div>
        )}

        {loadError ? (
          <div
            role="alert"
            className="rounded-xl border border-danger-line bg-surface p-10 text-center space-y-3"
          >
            <AlertCircle className="mx-auto h-8 w-8 text-danger" aria-hidden="true" />
            <p className="text-sm font-medium uppercase tracking-widest text-espresso">Failed to load workspace data</p>
            <p className="text-xs text-muted">{loadError}</p>
            <button
              type="button"
              onClick={() => loadWorkspaceData(user.role)}
              className="inline-flex items-center gap-1.5 rounded-full border border-terracotta bg-terracotta px-4 py-2 text-xs font-medium text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        ) : dataLoading ? (
          <div className="space-y-5" aria-busy="true" aria-label="Loading admin workspace">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 rounded-xl border border-line bg-surface p-4 space-y-2">
                  <div className="h-3 w-1/2 rounded-lg cg-shimmer" />
                  <div className="h-6 w-1/3 rounded-lg cg-shimmer" />
                </div>
              ))}
            </div>
            <div className="h-72 rounded-xl border border-line bg-surface p-4 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 w-full rounded-lg cg-shimmer" />
              ))}
            </div>
          </div>
        ) : (
          <AdminWorkspace
            currentUser={user}
            activeTab={adminTab}
            onChangeTab={setAdminTab}
            products={products}
            orders={orders}
            users={adminUsers}
            activeProductId={activeProductId}
            onSelectProduct={setActiveProductId}
            onCreateProduct={handleCreateProduct}
            onChangeField={handleChangeField}
            onAddImages={handleAddImages}
            onRemoveImage={handleRemoveImage}
            onSetPrimaryImage={handleSetPrimaryImage}
            onRegenerate={handleRegenerate}
            onSaveBuilder={handleSaveBuilder}
            onQuickUpdateProduct={handleQuickUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onOrdersReplaced={(nextOrders) => setOrders(nextOrders)}
            onUpdateUserRole={handleUpdateUserRole}
            onDeleteUser={handleDeleteUser}
            onCreateProductWithImage={handleCreateProductWithImage}
            onProductUpdated={(updated) =>
              setProducts((prev) =>
                prev.some((p) => p.id === updated.id)
                  ? prev.map((p) => (p.id === updated.id ? updated : p))
                  : [updated, ...prev]
              )
            }
            onOrderPlaced={(newOrder) => {
              setOrders((prev) => [newOrder, ...prev]);
              loadStorefrontRefresh();
            }}
            onToast={showToast}
            isGenerating={isGenerating}
            isSaving={isSaving}
          />
        )}
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 top-20 z-[60] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 text-[13px] font-medium text-espresso shadow-lift"
        >
          <CheckCircle2 className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
      </div>
    </MotionConfig>
  );
}

export default App;
