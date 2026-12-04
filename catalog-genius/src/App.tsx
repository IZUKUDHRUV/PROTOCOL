import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, LogOut, ShoppingBag } from 'lucide-react';
import { api } from './api/client';
import { AuthScreen } from './components/AuthScreen';
import { UserStorefrontView } from './components/UserStorefrontView';
import { AuthUser, Order, ProductListing } from './types/catalog';

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [storageMode, setStorageMode] = useState<string | undefined>(undefined);
  const [authLoading, setAuthLoading] = useState(true);
  const [products, setProducts] = useState<ProductListing[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  }, []);

  const loadStorefrontData = useCallback(async () => {
    setDataLoading(true);
    try {
      const [productsRes, ordersRes] = await Promise.all([api.listProducts(), api.listOrders()]);
      setProducts(productsRes);
      setOrders(ordersRes);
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
      loadStorefrontData();
    } else {
      setProducts([]);
      setOrders([]);
    }
  }, [user, loadStorefrontData]);

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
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
        }}
      />
    );
  }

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
              <p className="text-[11px] font-medium text-slate-500">Shopper Storefront</p>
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
        {storageMode === 'ephemeral-tmp' && (
          <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            <strong>Temporary Cloud Storage:</strong> Data resets on serverless cold starts unless
            Vercel KV / Upstash Redis is connected.
          </div>
        )}

        {dataLoading ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-sm text-slate-500">
            Loading marketplace catalog…
          </div>
        ) : (
          <UserStorefrontView
            user={user}
            products={products}
            orders={orders}
            onOrderPlaced={(newOrder) => {
              setOrders((prev) => [newOrder, ...prev]);
              loadStorefrontData();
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

export default App;
