import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, LogOut, Package, ShieldCheck, ShoppingBag } from 'lucide-react';
import { api } from './api/client';
import { AdminTab, AdminWorkspace } from './components/AdminWorkspace';
import { AuthScreen } from './components/AuthScreen';
import { UserStorefrontView } from './components/UserStorefrontView';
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
  SellerDeclarationOption,
} from './types/catalog';

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [storageMode, setStorageMode] = useState<string | undefined>(undefined);
  const [authLoading, setAuthLoading] = useState(true);
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
  const [products, setProducts] = useState<ProductListing[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [activeProductId, setActiveProductId] = useState('');
  const [dataLoading, setDataLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [variationSeed, setVariationSeed] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  }, []);

  const loadWorkspaceData = useCallback(
    async (role?: string) => {
      setDataLoading(true);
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
        showToast(err instanceof Error ? err.message : 'Failed to load catalog data.');
      } finally {
        setDataLoading(false);
      }
    },
    [showToast]
  );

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
      setProducts([]);
      setOrders([]);
      setAdminUsers([]);
    }
  }, [user, loadWorkspaceData]);

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setAdminTab('overview');
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F6F2] text-sm font-medium text-[#57534E]">
        Loading…
      </div>
    );
  }

  if (!user) {
    const initialPortal =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')
        ? 'admin'
        : 'user';
    return (
      <AuthScreen
        initialPortal={initialPortal}
        onAuthenticated={(authedUser) => {
          setUser(authedUser);
          setAdminTab('overview');
          if (typeof window !== 'undefined') {
            window.history.replaceState(
              null,
              '',
              authedUser.role === 'admin' ? '/admin' : '/'
            );
          }
        }}
      />
    );
  }

  // ---- SHOPPER AREA (Read-only catalog + Purchase only) ----
  if (user.role !== 'admin') {
    return (
      <div className="min-h-screen bg-[#F7F6F2] text-[#1C1917]">
        <header className="sticky top-0 z-30 border-b border-[#E5E2DC] bg-white">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1B4332] text-white">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <span className="text-base font-bold tracking-tight text-[#1C1917]">
                  Catalog Genius
                </span>
                <p className="text-[11px] text-[#78716C]">Storefront</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="rounded border border-[#E5E2DC] bg-[#FAF9F6] px-2.5 py-1 text-xs font-medium text-[#44403C]">
                {user.displayName}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign Out
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          {dataLoading ? (
            <div className="rounded-xl border border-[#E5E2DC] bg-white py-16 text-center text-sm text-[#78716C]">
              Loading products…
            </div>
          ) : (
            <UserStorefrontView
              user={user}
              products={products}
              orders={orders}
              onOrderPlaced={(newOrder) => {
                setOrders((prev) => [newOrder, ...prev]);
                loadStorefrontRefresh();
              }}
              onToast={showToast}
            />
          )}
        </main>

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg border border-[#292524] bg-[#1C1917] px-4 py-2.5 text-xs font-semibold text-white shadow-elevated"
          >
            <CheckCircle2 className="h-4 w-4 text-[#86EFAC] shrink-0" aria-hidden="true" />
            <span>{toast}</span>
          </div>
        )}
      </div>
    );
  }

  function loadStorefrontRefresh() {
    loadWorkspaceData(user?.role);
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
      askingPrice: '$49.00',
      marketplace: 'shopify',
      tone: 'balanced',
      images: [],
      variationSeed: 0,
    });
    const newProduct: ProductListing = {
      ...generated,
      id: `product-${Date.now()}`,
      stockQty: 1,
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
      showToast('Created new product.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create product.');
    }
  };

  const handleAddImages = (files: FileList, sellerDeclaration: SellerDeclarationOption) => {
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
      const uploadedImages = entries.map((e) => e.image);
      const nextImages = [...activeListing.images, ...uploadedImages];
      try {
        const persisted = await api.updateProduct(activeListing.id, {
          images: nextImages,
          updatedAt: 'Just now',
        });
        let latestProduct = persisted;
        for (const entry of entries) {
          const declRes = await api.declareImageOrigin({
            productId: activeListing.id,
            imageId: entry.image.id,
            sellerDeclaration,
            dataUrl: entry.rawUrl,
            mimeType: entry.file.type,
            fileName: entry.file.name,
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
  ) => {
    try {
      const updated = await api.updateProduct(id, patch);
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(msg);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Update failed.');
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

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    try {
      const updated = await api.updateOrderStatus(orderId, status);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      showToast(`Order ${orderId} marked ${status}.`);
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

  const handleAttachImageToProduct = async (productId: string, image: ProductImage) => {
    const target = products.find((p) => p.id === productId);
    if (!target) return;
    const isFirst = target.images.length === 0;
    const updatedImages = [...target.images, { ...image, isPrimary: isFirst }];
    await handleQuickUpdateProduct(
      productId,
      { images: updatedImages },
      'Generated image added to product gallery.'
    );
  };

  const handleCreateProductWithImage = async (promptText: string, image: ProductImage) => {
    const shortName =
      promptText.trim().split(/[.!?\n]/)[0].slice(0, 60).trim() || 'Generated Product';
    const primaryImg: ProductImage = { ...image, isPrimary: true };
    const generated = generateListingFromInput({
      productNameInput: shortName,
      sellerNotes: promptText.trim(),
      askingPrice: '$49.00',
      marketplace: 'shopify',
      tone: 'balanced',
      images: [primaryImg],
      variationSeed: 0,
    });
    const newProduct: ProductListing = {
      ...generated,
      id: `product-${Date.now()}`,
      stockQty: 1,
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
    <div className="min-h-screen bg-[#F7F6F2] text-[#1C1917]">
      <header className="sticky top-0 z-30 border-b border-[#E5E2DC] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1B4332] text-white">
              <Package className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-[#1C1917]">
                Catalog Genius
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[#C2DDD0] bg-[#EFF6F2] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1B4332]">
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                Admin
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-[#57534E]">{user.displayName}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6D3CD] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#F7F6F2]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {storageMode === 'ephemeral-tmp' && (
          <div className="mb-5 rounded-lg border border-[#F3D3A3] bg-[#FEF7EC] px-4 py-2.5 text-xs text-[#92400E]">
            <strong>Temporary Cloud Storage:</strong> Vercel `/tmp` resets on cold starts. Connect{' '}
            <strong>Upstash Redis / Vercel KV</strong> in Vercel Storage for permanent persistence.
          </div>
        )}

        {dataLoading ? (
          <div className="rounded-xl border border-[#E5E2DC] bg-white py-16 text-center text-sm text-[#78716C]">
            Loading workspace…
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
            onUpdateUserRole={handleUpdateUserRole}
            onDeleteUser={handleDeleteUser}
            onAttachImageToProduct={handleAttachImageToProduct}
            onCreateProductWithImage={handleCreateProductWithImage}
            onProductUpdated={(updated) =>
              setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
            }
            onRefreshDisclosures={() => loadWorkspaceData(user.role)}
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
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg border border-[#292524] bg-[#1C1917] px-4 py-2.5 text-xs font-semibold text-white shadow-elevated"
        >
          <CheckCircle2 className="h-4 w-4 text-[#86EFAC] shrink-0" aria-hidden="true" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

export default App;
