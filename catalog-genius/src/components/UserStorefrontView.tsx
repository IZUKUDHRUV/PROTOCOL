import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Globe,
  Heart,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  Menu,
  RotateCcw,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  User,
  X,
} from 'lucide-react';
import { api, formatCents } from '../api/client';
import {
  AuthUser,
  DisclosureStatusCode,
  Order,
  ProductImage,
  ProductListing,
  ProductReview,
} from '../types/catalog';
import { AssistantAction, CustomerAssistantWidget } from './CustomerAssistantWidget';
import { getCustomerDisclosureLabel, resolveDisclosureStatus } from './ImageDisclosureBadge';
import { ImageDisclosureModal } from './ImageDisclosureModal';
import { ThemeToggle } from './ThemeToggle';
import { AccountAndWishlistView } from './storefront/AccountAndWishlistView';
import { CartAndCheckoutDrawer, CartEntry } from './storefront/CartAndCheckoutDrawer';
import { EditorialProductCard } from './storefront/EditorialProductCard';
import { ProductDetailPage } from './storefront/ProductDetailPage';
import {
  extractAttributeValue,
  getPriceCents,
  getReviewStats,
  SavedAddress,
} from './storefront/storefrontHelpers';

interface UserStorefrontViewProps {
  user: AuthUser;
  products: ProductListing[];
  orders: Order[];
  onOrderPlaced: (order: Order) => void;
  onLogout?: () => void;
  onToast: (msg: string) => void;
}

type StorefrontPage = 'home' | 'shop' | 'product' | 'wishlist' | 'account' | 'about';
type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'popularity' | 'newest';
type AvailabilityFilter = 'all' | 'in-stock' | 'low-stock' | 'sold-out';
type PriceBracket = 'all' | 'under-1500' | '1500-3500' | 'over-3500';

const DISCLOSURE_OPTIONS: DisclosureStatusCode[] = [
  'AI_GENERATED',
  'AI_MODIFIED',
  'SELLER_DECLARED_ORIGINAL',
  'AI_SUSPECTED',
  'ORIGIN_UNVERIFIED',
];

const CATALOG_PAGE_SIZE = 8;

export const UserStorefrontView: React.FC<UserStorefrontViewProps> = ({
  user,
  products,
  orders,
  onOrderPlaced,
  onLogout,
  onToast,
}) => {
  const [page, setPage] = useState<StorefrontPage>('home');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [quickViewProduct, setQuickViewProduct] = useState<ProductListing | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [heroIdx, setHeroIdx] = useState(0);

  // Catalog filters & sorting
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('cg_recent_searches');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [brandFilter, setBrandFilter] = useState('all');
  const [priceBracket, setPriceBracket] = useState<PriceBracket>('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all');
  const [disclosureFilter, setDisclosureFilter] = useState<'all' | DisclosureStatusCode>('all');
  const [minRating, setMinRating] = useState<number>(0);
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [catalogView, setCatalogView] = useState<'grid' | 'list'>('grid');
  const [catalogPage, setCatalogPage] = useState(1);

  // Bag, Wishlist, Addresses, Recently Viewed, Newsletter
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`cg_wishlist_${user.username}`);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>(() => {
    try {
      const raw = localStorage.getItem(`cg_addresses_${user.username}`);
      return raw ? (JSON.parse(raw) as SavedAddress[]) : [];
    } catch {
      return [];
    }
  });

  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(`cg_recent_products_${user.username}`);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubscribed, setNewsletterSubscribed] = useState(false);
  const [policyModal, setPolicyModal] = useState<'shipping' | 'privacy' | 'terms' | null>(null);

  const [disclosureTarget, setDisclosureTarget] = useState<{
    productId: string;
    productTitle: string;
    image: ProductImage;
  } | null>(null);

  const [reviewsByProduct, setReviewsByProduct] = useState<Record<string, ProductReview[]>>({});
  const collectionRef = useRef<HTMLDivElement>(null);

  const publishedProducts = useMemo(
    () => products.filter((p) => p.isPublished !== false),
    [products]
  );

  useEffect(() => {
    try {
      localStorage.setItem(`cg_wishlist_${user.username}`, JSON.stringify(wishlistIds));
    } catch {
      // ignore
    }
  }, [wishlistIds, user.username]);

  const handleSaveAddresses = (next: SavedAddress[]) => {
    setSavedAddresses(next);
    try {
      localStorage.setItem(`cg_addresses_${user.username}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    let active = true;
    const targets = publishedProducts.slice(0, 12);
    if (targets.length === 0) return;

    Promise.all(
      targets.map((p) =>
        api
          .listReviews(p.id)
          .then((list): [string, ProductReview[]] => [p.id, list])
          .catch((): [string, ProductReview[]] => [p.id, []])
      )
    ).then((entries) => {
      if (!active) return;
      const map: Record<string, ProductReview[]> = {};
      for (const [id, list] of entries) {
        if (list.length > 0) map[id] = list;
      }
      setReviewsByProduct(map);
    });

    return () => {
      active = false;
    };
  }, [publishedProducts]);

  const realTestimonials = useMemo(() => {
    const items: Array<{ review: ProductReview; productTitle: string; product: ProductListing }> = [];
    for (const p of publishedProducts) {
      const list = reviewsByProduct[p.id] || [];
      for (const review of list) {
        if (review.rating >= 4) {
          items.push({ review, productTitle: p.generatedTitle, product: p });
        }
      }
    }
    return items.slice(0, 3);
  }, [publishedProducts, reviewsByProduct]);

  const orderCountByProduct = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const o of orders) {
      for (const item of o.items) {
        counts[item.productId] = (counts[item.productId] || 0) + item.quantity;
      }
    }
    return counts;
  }, [orders]);

  const heroSlides = useMemo(
    () => publishedProducts.filter((p) => p.images.length > 0).slice(0, 5),
    [publishedProducts]
  );

  useEffect(() => {
    if (heroSlides.length <= 1) return;
    const id = window.setInterval(() => {
      setHeroIdx((i) => (i + 1) % heroSlides.length);
    }, 5000);
    return () => window.clearInterval(id);
  }, [heroSlides.length]);

  const categories = useMemo(() => {
    const map = new Map<string, { name: string; count: number; coverUrl?: string }>();
    for (const p of publishedProducts) {
      const cat = p.generatedCategory.split('>').pop()?.trim() || 'Archive';
      const cover = p.images.find((i) => i.isPrimary)?.url || p.images[0]?.url;
      const cur = map.get(cat);
      if (cur) {
        cur.count += 1;
        if (!cur.coverUrl && cover) cur.coverUrl = cover;
      } else {
        map.set(cat, { name: cat, count: 1, coverUrl: cover });
      }
    }
    return Array.from(map.values());
  }, [publishedProducts]);

  const brands = useMemo(() => {
    const set = new Set<string>();
    for (const p of publishedProducts) {
      const b = extractAttributeValue(p, /brand|maker|artisan|vendor/i);
      if (b) set.add(b);
    }
    return Array.from(set).sort();
  }, [publishedProducts]);

  const smartSuggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return publishedProducts
      .filter(
        (p) =>
          p.generatedTitle.toLowerCase().includes(q) ||
          p.generatedCategory.toLowerCase().includes(q) ||
          p.generatedTags.some((t) => t.toLowerCase().includes(q))
      )
      .slice(0, 5);
  }, [publishedProducts, search]);

  const recordSearchTerm = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
      try {
        localStorage.setItem('cg_recent_searches', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = publishedProducts.filter((p) => {
      if (q) {
        const match =
          p.generatedTitle.toLowerCase().includes(q) ||
          p.generatedCategory.toLowerCase().includes(q) ||
          p.generatedTags.some((t) => t.toLowerCase().includes(q));
        if (!match) return false;
      }
      if (categoryFilter !== 'all') {
        const shortCat = p.generatedCategory.split('>').pop()?.trim() || 'Archive';
        if (shortCat !== categoryFilter) return false;
      }
      if (brandFilter !== 'all') {
        const b = extractAttributeValue(p, /brand|maker|artisan|vendor/i);
        if (b !== brandFilter) return false;
      }
      const priceCents = getPriceCents(p);
      if (priceBracket === 'under-1500' && priceCents >= 150000) return false;
      if (priceBracket === '1500-3500' && (priceCents < 150000 || priceCents > 350000)) return false;
      if (priceBracket === 'over-3500' && priceCents <= 350000) return false;

      const stock = p.stockQty ?? 1;
      if (availabilityFilter === 'in-stock' && stock <= 0) return false;
      if (availabilityFilter === 'low-stock' && (stock <= 0 || stock > 3)) return false;
      if (availabilityFilter === 'sold-out' && stock > 0) return false;

      if (disclosureFilter !== 'all') {
        const hasMatch = p.images.some((img) => resolveDisclosureStatus(img) === disclosureFilter);
        if (!hasMatch) return false;
      }

      if (minRating > 0) {
        const stats = getReviewStats(reviewsByProduct[p.id]);
        if (stats.average === null || stats.average < minRating) return false;
      }

      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'price-asc') return getPriceCents(a) - getPriceCents(b);
      if (sortBy === 'price-desc') return getPriceCents(b) - getPriceCents(a);
      if (sortBy === 'popularity') {
        return (orderCountByProduct[b.id] || 0) - (orderCountByProduct[a.id] || 0);
      }
      if (sortBy === 'newest') return b.id.localeCompare(a.id);
      return 0;
    });
    return sorted;
  }, [
    publishedProducts,
    search,
    categoryFilter,
    brandFilter,
    priceBracket,
    availabilityFilter,
    disclosureFilter,
    minRating,
    sortBy,
    reviewsByProduct,
    orderCountByProduct,
  ]);

  const totalCatalogPages = Math.max(1, Math.ceil(filteredCatalog.length / CATALOG_PAGE_SIZE));
  const safeCatalogPage = Math.min(catalogPage, totalCatalogPages);
  const pagedCatalog = filteredCatalog.slice(
    (safeCatalogPage - 1) * CATALOG_PAGE_SIZE,
    safeCatalogPage * CATALOG_PAGE_SIZE
  );

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (search.trim()) {
      chips.push({ key: 'search', label: `Search: "${search.trim()}"`, clear: () => setSearch('') });
    }
    if (categoryFilter !== 'all') {
      chips.push({
        key: 'cat',
        label: `Category: ${categoryFilter}`,
        clear: () => setCategoryFilter('all'),
      });
    }
    if (brandFilter !== 'all') {
      chips.push({ key: 'brand', label: `Brand: ${brandFilter}`, clear: () => setBrandFilter('all') });
    }
    if (priceBracket !== 'all') {
      const labels: Record<PriceBracket, string> = {
        all: '',
        'under-1500': 'Under ₹1,500',
        '1500-3500': '₹1,500 – ₹3,500',
        'over-3500': 'Above ₹3,500',
      };
      chips.push({ key: 'price', label: labels[priceBracket], clear: () => setPriceBracket('all') });
    }
    if (availabilityFilter !== 'all') {
      chips.push({
        key: 'avail',
        label:
          availabilityFilter === 'in-stock'
            ? 'In Stock'
            : availabilityFilter === 'low-stock'
            ? 'Low Stock'
            : 'Sold Out',
        clear: () => setAvailabilityFilter('all'),
      });
    }
    if (disclosureFilter !== 'all') {
      chips.push({
        key: 'disc',
        label: getCustomerDisclosureLabel(disclosureFilter),
        clear: () => setDisclosureFilter('all'),
      });
    }
    if (minRating > 0) {
      chips.push({ key: 'rating', label: `${minRating}+ Stars`, clear: () => setMinRating(0) });
    }
    return chips;
  }, [search, categoryFilter, brandFilter, priceBracket, availabilityFilter, disclosureFilter, minRating]);

  const clearAllFilters = () => {
    setSearch('');
    setCategoryFilter('all');
    setBrandFilter('all');
    setPriceBracket('all');
    setAvailabilityFilter('all');
    setDisclosureFilter('all');
    setMinRating(0);
    setSortBy('featured');
    setCatalogPage(1);
  };

  const addToCart = (
    product: ProductListing,
    qty = 1,
    selectedVariant?: string,
    openDrawer = false
  ) => {
    const stock = product.stockQty ?? 1;
    if (stock <= 0) {
      onToast('This item is currently sold out.');
      return;
    }

    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        const nextQty = Math.min(stock, existing.quantity + qty);
        if (existing.quantity >= stock) {
          onToast(`Maximum available stock (${stock}) already in bag.`);
          return prev;
        }
        return prev.map((c) =>
          c.product.id === product.id
            ? { ...c, quantity: nextQty, selectedVariant: selectedVariant || c.selectedVariant }
            : c
        );
      }
      return [...prev, { product, quantity: Math.min(stock, Math.max(1, qty)), selectedVariant }];
    });

    onToast(`Added "${product.generatedTitle.slice(0, 32)}" to bag.`);
    if (openDrawer) setIsCartOpen(true);
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.product.id !== productId) return c;
          const maxStock = c.product.stockQty ?? 1;
          const nextQty = Math.min(maxStock, c.quantity + delta);
          return { ...c, quantity: nextQty };
        })
        .filter((c) => c.quantity > 0)
    );
  };

  const toggleWishlist = (product: ProductListing) => {
    setWishlistIds((prev) => {
      const exists = prev.includes(product.id);
      onToast(exists ? 'Removed from wishlist.' : 'Saved to wishlist.');
      return exists ? prev.filter((id) => id !== product.id) : [product.id, ...prev];
    });
  };

  const openProductDetail = (product: ProductListing) => {
    setSelectedProductId(product.id);
    setQuickViewProduct(null);
    setPage('product');
    setRecentlyViewedIds((prev) => {
      const next = [product.id, ...prev.filter((id) => id !== product.id)].slice(0, 8);
      try {
        localStorage.setItem(`cg_recent_products_${user.username}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePlaceOrder = async (payload: {
    shippingName: string;
    shippingAddress: string;
    customerEmail?: string;
  }) => {
    setCheckoutError(null);
    setIsCheckingOut(true);
    try {
      const order = await api.placeOrder({
        items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        shippingName: payload.shippingName,
        shippingAddress: payload.shippingAddress,
        customerEmail: payload.customerEmail,
        autoFulfill: true,
      });
      setCart([]);
      setIsCartOpen(false);
      setPage('account');
      onOrderPlaced(order);
      onToast(`Order ${order.id} confirmed.`);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setIsCheckingOut(false);
    }
  };

  const cartCount = cart.reduce((sum, c) => sum + c.quantity, 0);
  const selectedProduct = useMemo(
    () => (selectedProductId ? publishedProducts.find((p) => p.id === selectedProductId) || null : null),
    [publishedProducts, selectedProductId]
  );

  const featuredCollection = publishedProducts.slice(0, 4);
  const newArrivals = [...publishedProducts].reverse().slice(0, 4);
  const bestSellers = [...publishedProducts]
    .sort((a, b) => (orderCountByProduct[b.id] || 0) - (orderCountByProduct[a.id] || 0))
    .slice(0, 4);

  return (
    <div className="min-h-[100dvh] flex flex-col astryx-shell">
      {/* Astryx Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[var(--astryx-border)] bg-[var(--astryx-surface)]">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-8">
          {/* Left Navigation Links + Mobile Menu */}
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex md:hidden h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--astryx-border)] hover:opacity-80"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={() => {
                setPage('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-base font-bold tracking-tight focus-visible:outline-none"
            >
              Catalog Genius
            </button>

            <nav className="hidden md:flex items-center gap-7 ml-4 text-[11px] font-medium uppercase tracking-[0.18em]">
              <button
                type="button"
                onClick={() => setPage('home')}
                className={`py-5 border-b-2 transition ${
                  page === 'home'
                    ? 'border-white text-white'
                    : 'border-transparent text-[#8E8E93] hover:text-white'
                }`}
              >
                HOME
              </button>
              <button
                type="button"
                onClick={() => {
                  clearAllFilters();
                  setPage('shop');
                }}
                className={`py-5 border-b-2 transition ${
                  page === 'shop'
                    ? 'border-white text-white'
                    : 'border-transparent text-[#8E8E93] hover:text-white'
                }`}
              >
                SHOP
              </button>
              <button
                type="button"
                onClick={() => {
                  setPage('home');
                  window.setTimeout(
                    () => collectionRef.current?.scrollIntoView({ behavior: 'smooth' }),
                    50
                  );
                }}
                className="py-5 border-b-2 border-transparent text-[#8E8E93] hover:text-white transition"
              >
                COLLECTION
              </button>
              <button
                type="button"
                onClick={() => setPage('about')}
                className={`py-5 border-b-2 transition ${
                  page === 'about'
                    ? 'border-white text-white'
                    : 'border-transparent text-[#8E8E93] hover:text-white'
                }`}
              >
                ABOUT
              </button>
            </nav>
          </div>

          {/* Right Minimalist 1.5px Stroke Icons */}
          <div className="flex items-center gap-3 sm:gap-4">
            {/* Search Toggle */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setSearchOpen((o) => !o)}
                aria-label="Search catalog"
                className="inline-flex h-9 w-9 items-center justify-center text-white hover:text-[#A1A1AA] transition"
              >
                <Search className="h-[18px] w-[18px]" strokeWidth={1.5} />
              </button>

              {searchOpen && (
                <div className="absolute right-0 mt-2 w-72 sm:w-80 rounded-none border border-[#333333] bg-[#121212] p-3.5 shadow-elevated z-50 space-y-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      recordSearchTerm(search);
                      setSearchOpen(false);
                      setPage('shop');
                    }}
                    className="flex"
                  >
                    <input
                      type="search"
                      autoFocus
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="SEARCH ARCHIVE…"
                      className="flex-1 rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white placeholder-[#8E8E93] focus:border-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-none border border-l-0 border-white bg-white px-3 py-2 text-[10px] font-semibold uppercase tracking-widest text-[#0A0A0A]"
                    >
                      GO
                    </button>
                  </form>

                  {smartSuggestions.length > 0 && (
                    <div className="space-y-1 border-t border-[#262626] pt-2">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                        Instant Matches
                      </p>
                      {smartSuggestions.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            recordSearchTerm(p.generatedTitle);
                            setSearchOpen(false);
                            openProductDetail(p);
                          }}
                          className="flex w-full items-center justify-between gap-2 p-1.5 text-left text-xs hover:bg-[#1A1A1A]"
                        >
                          <span className="truncate font-medium uppercase tracking-wider text-white">
                            {p.generatedTitle}
                          </span>
                          <span className="font-mono text-[11px] text-[#A1A1AA] shrink-0">
                            {formatCents(getPriceCents(p))}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {recentSearches.length > 0 && !search.trim() && (
                    <div className="space-y-1.5 border-t border-[#262626] pt-2">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8E8E93]">
                        Recent Searches
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {recentSearches.map((term) => (
                          <button
                            key={term}
                            type="button"
                            onClick={() => {
                              setSearch(term);
                              setSearchOpen(false);
                              setPage('shop');
                            }}
                            className="border border-[#333333] bg-[#0A0A0A] px-2.5 py-1 text-[10px] uppercase tracking-wider text-white hover:border-white"
                          >
                            {term}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPage('wishlist')}
              aria-label={`Wishlist (${wishlistIds.length})`}
              className="relative hidden sm:inline-flex h-9 w-9 items-center justify-center text-white hover:text-[#A1A1AA] transition"
            >
              <Heart className="h-[18px] w-[18px]" strokeWidth={1.5} />
              {wishlistIds.length > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-white text-[9px] font-bold text-[#0A0A0A]">
                  {wishlistIds.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setPage('account')}
              aria-label="Account & Orders"
              className="inline-flex h-9 w-9 items-center justify-center text-white hover:text-[#A1A1AA] transition"
            >
              <User className="h-[18px] w-[18px]" strokeWidth={1.5} />
            </button>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              aria-label={`Shopping bag (${cartCount} items)`}
              className="relative inline-flex h-9 w-9 items-center justify-center text-white hover:text-[#A1A1AA] transition"
            >
              <ShoppingBag className="h-[18px] w-[18px]" strokeWidth={1.5} />
              <span className="absolute right-0 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-white font-mono text-[9px] font-bold text-[#0A0A0A]">
                {cartCount}
              </span>
            </button>

            <ThemeToggle compact />

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center text-[#8E8E93] hover:text-white transition"
              >
                <LogOut className="h-[17px] w-[17px]" strokeWidth={1.5} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div className="fixed inset-0 bg-black/80" onClick={() => setMobileMenuOpen(false)} />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2 }}
              className="relative z-10 flex w-72 max-w-[82vw] flex-col border-r border-[#262626] bg-[#0A0A0A] p-6 space-y-6"
            >
              <div className="flex items-center justify-between border-b border-[#1F1F1F] pb-4">
                <span className="font-display text-2xl tracking-[0.14em] uppercase">
                  CATALOG GENIUS
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5 text-white" />
                </button>
              </div>
              <nav className="flex flex-col gap-2 text-xs font-medium uppercase tracking-[0.16em]">
                {[
                  { label: 'HOME', action: () => setPage('home') },
                  {
                    label: 'SHOP ALL',
                    action: () => {
                      clearAllFilters();
                      setPage('shop');
                    },
                  },
                  {
                    label: 'NEW ARRIVALS',
                    action: () => {
                      setSortBy('newest');
                      setPage('shop');
                    },
                  },
                  {
                    label: 'BEST SELLERS',
                    action: () => {
                      setSortBy('popularity');
                      setPage('shop');
                    },
                  },
                  { label: `WISHLIST (${wishlistIds.length})`, action: () => setPage('wishlist') },
                  { label: `ACCOUNT & ORDERS (${orders.length})`, action: () => setPage('account') },
                  { label: 'ABOUT', action: () => setPage('about') },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      item.action();
                      setMobileMenuOpen(false);
                    }}
                    className="py-3 text-left border-b border-[#1F1F1F] text-white"
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
              <div className="flex items-center justify-between border-b border-[#1F1F1F] pb-3">
                <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#8E8E93]">
                  Appearance
                </span>
                <ThemeToggle />
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="mt-auto inline-flex items-center justify-center gap-2 border border-[#333333] py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A1A1AA]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${page}-${selectedProductId || ''}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
        {page === 'home' && (
          <div>
            {/* 2. Full-Bleed Split Hero Section */}
            <section className="noire-hero-texture border-b border-[#1F1F1F] overflow-hidden">
              <div className="mx-auto max-w-7xl px-4 sm:px-8 py-14 sm:py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
                {/* Left Column (Staggered Kinetic Entrance) */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                  className="lg:col-span-6 space-y-6"
                >
                  <motion.div
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.45, delay: 0.08 }}
                    className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.22em] text-[#8E8E93]"
                  >
                    <span className="inline-block h-px w-8 bg-[#8E8E93]" />
                    <span>
                      {heroSlides[heroIdx % Math.max(1, heroSlides.length)]
                        ?.generatedCategory.split('>')[0]
                        ?.trim() || 'FW26 COLLECTION'}
                    </span>
                  </motion.div>

                  <motion.h1
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
                    className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.08] text-[var(--astryx-text)]"
                  >
                    Curated Products,
                    <br />
                    Verified by AI.
                  </motion.h1>

                  <motion.p
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.45, delay: 0.2 }}
                    className="text-sm text-[var(--astryx-muted)] max-w-md leading-relaxed"
                  >
                    Studio-grade product photography with transparent per-image AI disclosure and verified catalog provenance.
                  </motion.p>

                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, delay: 0.28 }}
                    className="pt-2 flex flex-wrap items-center gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        clearAllFilters();
                        setPage('shop');
                      }}
                      className="inline-flex items-center gap-2.5 rounded-[10px] bg-[var(--astryx-accent)] px-6 py-3 text-xs font-semibold text-[var(--astryx-accent-fg)] transition hover:opacity-90"
                    >
                      Shop Collection
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        collectionRef.current?.scrollIntoView({ behavior: 'smooth' })
                      }
                      className="rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] px-5 py-3 text-xs font-semibold text-[var(--astryx-text)] transition hover:opacity-85"
                    >
                      Explore Featured →
                    </button>
                  </motion.div>
                </motion.div>

                {/* Right Column: Astryx Studio Spotlight Showcase */}
                <div className="lg:col-span-6 relative h-[360px] sm:h-[460px] rounded-xl bg-[var(--astryx-surface)] border border-[var(--astryx-border)] overflow-hidden group">
                  {/* Subtle Animated Radial Glow Backdrop */}
                  <motion.div
                    aria-hidden="true"
                    animate={{
                      opacity: [0.35, 0.65, 0.35],
                      scale: [0.96, 1.06, 0.96],
                    }}
                    transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.11)_0%,transparent_64%)]"
                  />

                  {heroSlides.length > 0 ? (
                    <>
                      <AnimatePresence mode="wait">
                        {(() => {
                          const slide = heroSlides[heroIdx % heroSlides.length];
                          const img = slide.images.find((i) => i.isPrimary) || slide.images[0];
                          return (
                            <motion.div
                              key={slide.id}
                              initial={{ opacity: 0, scale: 1.04, x: 14 }}
                              animate={{ opacity: 1, scale: 1, x: 0 }}
                              exit={{ opacity: 0, scale: 0.98, x: -14 }}
                              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                              className="relative h-full w-full"
                            >
                              {img && (
                                <motion.img
                                  src={img.url}
                                  alt={slide.generatedTitle}
                                  animate={{ y: [0, -7, 0] }}
                                  transition={{
                                    duration: 4.8,
                                    repeat: Infinity,
                                    ease: 'easeInOut',
                                  }}
                                  className="h-full w-full object-contain p-8 pb-24"
                                />
                              )}
                              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0A0A0A] via-transparent to-transparent" />
                              <div className="keep-dark-pill absolute inset-x-4 bottom-4 border border-[#333333] bg-[#0E0E0E] p-4 flex items-center justify-between gap-3 text-white">
                                <div className="min-w-0">
                                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8E8E93]">
                                    FEATURED DROP · {formatCents(getPriceCents(slide))}
                                  </p>
                                  <p className="truncate text-xs font-semibold uppercase tracking-[0.1em] text-white">
                                    {slide.generatedTitle}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openProductDetail(slide)}
                                  className="shrink-0 border border-[#444444] px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-white hover:border-white hover:bg-white hover:text-[#0A0A0A] transition"
                                >
                                  VIEW →
                                </button>
                              </div>
                            </motion.div>
                          );
                        })()}
                      </AnimatePresence>

                      {/* Slide Controls */}
                      {heroSlides.length > 1 && (
                        <>
                          <div className="absolute top-3 left-3 z-20 flex items-center gap-1.5">
                            {heroSlides.map((s, idx) => (
                              <button
                                key={s.id}
                                type="button"
                                aria-label={`Show hero product ${idx + 1}`}
                                onClick={() => setHeroIdx(idx)}
                                className={`h-1.5 transition-all duration-300 ${
                                  idx === heroIdx % heroSlides.length
                                    ? 'w-7 bg-white'
                                    : 'w-2 bg-[#444444] hover:bg-[#8E8E93]'
                                }`}
                              />
                            ))}
                          </div>
                          <div className="absolute top-3 right-3 z-20 flex items-center gap-1">
                            <button
                              type="button"
                              aria-label="Previous hero slide"
                              onClick={() =>
                                setHeroIdx(
                                  (i) => (i - 1 + heroSlides.length) % heroSlides.length
                                )
                              }
                              className="inline-flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#0A0A0A]/80 text-white hover:border-white transition"
                            >
                              <ChevronLeft className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Next hero slide"
                              onClick={() => setHeroIdx((i) => (i + 1) % heroSlides.length)}
                              className="inline-flex h-7 w-7 items-center justify-center border border-[#333333] bg-[#0A0A0A]/80 text-white hover:border-white transition"
                            >
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs uppercase tracking-widest text-[#8E8E93]">
                      Publish products in Admin to showcase hero imagery
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Editorial Showcase Ticker Feature */}
            <div className="group border-b border-[#1F1F1F] bg-[#0E0E0E] py-2.5 overflow-hidden select-none">
              <div className="cg-marquee-track text-[10px] font-semibold uppercase tracking-[0.24em] text-[#8E8E93]">
                {[0, 1].map((dup) => (
                  <div key={dup} className="flex items-center gap-10 pr-10">
                    <span>CANONICAL LIVE PREVIEW</span>
                    <span>•</span>
                    <span>CONTENT-VERIFIED IMAGERY</span>
                    <span>•</span>
                    <span>360° MULTI-ANGLE TURNTABLE</span>
                    <span>•</span>
                    <span>SHOPIFY &amp; WOOCOMMERCE READY</span>
                    <span>•</span>
                    <span>AI PRODUCT FIDELITY ASSURED</span>
                    <span>•</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. Trust & Value Proposition Strip */}
            <section className="border-b border-[#1F1F1F] bg-[#0A0A0A]">
              <div className="mx-auto max-w-7xl px-4 sm:px-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#1F1F1F]">
                {[
                  {
                    Icon: Sparkles,
                    title: 'PREMIUM QUALITY',
                    sub: 'Top-tier materials',
                  },
                  {
                    Icon: Globe,
                    title: 'WORLDWIDE SHIPPING',
                    sub: 'Fast & secure delivery',
                  },
                  {
                    Icon: Lock,
                    title: 'SECURE PAYMENT',
                    sub: '100% protected',
                  },
                  {
                    Icon: RotateCcw,
                    title: 'EASY RETURNS',
                    sub: '14-day returns',
                  },
                ].map(({ Icon, title, sub }) => (
                  <div key={title} className="flex items-center gap-4 py-7 sm:px-6 first:pl-0">
                    <Icon className="h-5 w-5 text-white shrink-0" strokeWidth={1.5} />
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white">
                        {title}
                      </p>
                      <p className="mt-0.5 text-xs text-[#8E8E93]">{sub}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 4. FEATURED COLLECTION (4-Column Grid) */}
            <section ref={collectionRef} className="mx-auto max-w-7xl px-4 sm:px-8 py-14 space-y-8">
              <div className="flex items-center justify-between border-b border-[#1F1F1F] pb-4">
                <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] text-white">
                  FEATURED COLLECTION
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    clearAllFilters();
                    setPage('shop');
                  }}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8E8E93] hover:text-white transition"
                >
                  VIEW ALL <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {featuredCollection.length === 0 ? (
                <div className="border border-dashed border-[#333333] bg-[#121212] py-16 text-center text-xs uppercase tracking-widest text-[#8E8E93]">
                  No published products available yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {featuredCollection.map((p) => (
                    <EditorialProductCard
                      key={p.id}
                      product={p}
                      reviews={reviewsByProduct[p.id]}
                      badgeText="NEW"
                      isWishlisted={wishlistIds.includes(p.id)}
                      onToggleWishlist={toggleWishlist}
                      onQuickView={setQuickViewProduct}
                      onOpenDetail={openProductDetail}
                      onAddToBag={(item) => addToCart(item, 1, undefined, false)}
                      onOpenDisclosure={(prod, img) =>
                        setDisclosureTarget({
                          productId: prod.id,
                          productTitle: prod.generatedTitle,
                          image: img,
                        })
                      }
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Additional Existing Discovery Shelves: New Arrivals, Best Sellers, Verified Reviews */}
            {newArrivals.length > 0 && (
              <section className="mx-auto max-w-7xl px-4 sm:px-8 pb-14 space-y-8">
                <div className="flex items-center justify-between border-b border-[#1F1F1F] pb-4">
                  <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] text-white">
                    NEW ARRIVALS
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('newest');
                      setPage('shop');
                    }}
                    className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8E8E93] hover:text-white transition"
                  >
                    BROWSE NEWEST →
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {newArrivals.map((p) => (
                    <EditorialProductCard
                      key={`new-${p.id}`}
                      product={p}
                      reviews={reviewsByProduct[p.id]}
                      badgeText="NEW"
                      isWishlisted={wishlistIds.includes(p.id)}
                      onToggleWishlist={toggleWishlist}
                      onQuickView={setQuickViewProduct}
                      onOpenDetail={openProductDetail}
                      onAddToBag={(item) => addToCart(item, 1, undefined, false)}
                      onOpenDisclosure={(prod, img) =>
                        setDisclosureTarget({
                          productId: prod.id,
                          productTitle: prod.generatedTitle,
                          image: img,
                        })
                      }
                    />
                  ))}
                </div>
              </section>
            )}

            {bestSellers.length > 0 && (
              <section className="mx-auto max-w-7xl px-4 sm:px-8 pb-14 space-y-8">
                <div className="flex items-center justify-between border-b border-[#1F1F1F] pb-4">
                  <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] text-white">
                    BEST SELLERS
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('popularity');
                      setPage('shop');
                    }}
                    className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8E8E93] hover:text-white transition"
                  >
                    MOST POPULAR →
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {bestSellers.map((p) => (
                    <EditorialProductCard
                      key={`best-${p.id}`}
                      product={p}
                      reviews={reviewsByProduct[p.id]}
                      badgeText={(p.stockQty ?? 1) <= 3 && (p.stockQty ?? 1) > 0 ? 'LIMITED' : 'BEST'}
                      isWishlisted={wishlistIds.includes(p.id)}
                      onToggleWishlist={toggleWishlist}
                      onQuickView={setQuickViewProduct}
                      onOpenDetail={openProductDetail}
                      onAddToBag={(item) => addToCart(item, 1, undefined, false)}
                      onOpenDisclosure={(prod, img) =>
                        setDisclosureTarget({
                          productId: prod.id,
                          productTitle: prod.generatedTitle,
                          image: img,
                        })
                      }
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Verified Customer Reviews (only real persisted reviews) */}
            {realTestimonials.length > 0 && (
              <section className="mx-auto max-w-7xl px-4 sm:px-8 pb-14 space-y-6">
                <div className="border-b border-[#1F1F1F] pb-4">
                  <h2 className="text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] text-white">
                    VERIFIED BUYER PERSPECTIVES
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  {realTestimonials.map(({ review, productTitle, product }) => (
                    <div
                      key={review.id}
                      className="border border-[#222222] bg-[#121212] p-5 flex flex-col justify-between space-y-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`h-3 w-3 ${
                                s <= review.rating ? 'fill-white text-white' : 'text-[#333333]'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-xs leading-relaxed text-[#E4E4E7]">“{review.comment}”</p>
                      </div>
                      <div className="border-t border-[#1F1F1F] pt-3 flex items-center justify-between text-[10px] uppercase tracking-wider">
                        <span className="font-semibold text-white">{review.displayName}</span>
                        <button
                          type="button"
                          onClick={() => openProductDetail(product)}
                          className="truncate max-w-[140px] text-[#8E8E93] hover:text-white"
                        >
                          {productTitle}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 5. Newsletter / Callout Strip (JOIN THE INNER CIRCLE) */}
            <section className="border-t border-[#1F1F1F] bg-[#0A0A0A]">
              <div className="mx-auto max-w-7xl px-4 sm:px-8 py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div>
                  <h2 className="text-sm sm:text-base font-bold uppercase tracking-[0.18em] text-white">
                    JOIN THE INNER CIRCLE
                  </h2>
                  <p className="mt-1 text-xs text-[#8E8E93]">
                    Exclusive drops, early access, and more.
                  </p>
                </div>

                {newsletterSubscribed ? (
                  <div className="inline-flex items-center gap-2 border border-[#333333] bg-[#121212] px-5 py-3 text-xs font-semibold uppercase tracking-widest text-[#34D399]">
                    <CheckCircle2 className="h-4 w-4" />
                    SUBSCRIBED ({newsletterEmail})
                  </div>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newsletterEmail.includes('@')) return;
                      setNewsletterSubscribed(true);
                      onToast('Subscribed to Catalog Genius dispatch.');
                    }}
                    className="flex w-full md:w-auto max-w-md"
                  >
                    <input
                      type="email"
                      required
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      placeholder="Enter your email"
                      className="flex-1 min-w-0 rounded-none border border-[#333333] bg-[#121212] px-4 py-3 text-xs text-white placeholder-[#8E8E93] focus:border-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="shrink-0 rounded-none border border-l-0 border-[#444444] bg-[#1A1A1A] px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white hover:bg-white hover:text-[#0A0A0A] transition"
                    >
                      SUBSCRIBE →
                    </button>
                  </form>
                )}
              </div>
            </section>
          </div>
        )}

        {/* ================= SHOP / FULL CATALOG PAGE ================= */}
        {page === 'shop' && (
          <div className="mx-auto max-w-7xl px-4 sm:px-8 py-10 space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1F1F1F] pb-5">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8E8E93]">
                  — COMPLETE ARCHIVE
                </p>
                <h1 className="mt-1 font-display text-4xl sm:text-5xl uppercase tracking-wide text-white">
                  PRODUCT CATALOG ({filteredCatalog.length})
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Sort products"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as SortOption);
                    setCatalogPage(1);
                  }}
                  className="rounded-none border border-[#333333] bg-[#121212] px-3.5 py-2 text-[11px] font-medium uppercase tracking-wider text-white"
                >
                  <option value="featured">Sort: Featured</option>
                  <option value="newest">Sort: Newest</option>
                  <option value="popularity">Sort: Popularity</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                </select>

                <div className="inline-flex rounded-none border border-[#333333] bg-[#121212] p-1">
                  <button
                    type="button"
                    onClick={() => setCatalogView('grid')}
                    aria-label="Grid view"
                    className={`rounded-none p-1.5 transition ${
                      catalogView === 'grid'
                        ? 'bg-white text-[#0A0A0A]'
                        : 'text-[#8E8E93] hover:text-white'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogView('list')}
                    aria-label="List view"
                    className={`rounded-none p-1.5 transition ${
                      catalogView === 'list'
                        ? 'bg-white text-[#0A0A0A]'
                        : 'text-[#8E8E93] hover:text-white'
                    }`}
                  >
                    <List className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Filters Panel */}
            <div className="rounded-none border border-[#262626] bg-[#121212] p-4 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8E8E93]" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setCatalogPage(1);
                    }}
                    placeholder="FILTER KEYWORD, TAG, SKU…"
                    className="w-full rounded-none border border-[#333333] bg-[#0A0A0A] py-2 pl-8 pr-3 text-xs text-white placeholder-[#77736D] focus:border-white focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setCatalogPage(1);
                  }}
                  className="rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white"
                >
                  <option value="all">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.count})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter price range"
                  value={priceBracket}
                  onChange={(e) => {
                    setPriceBracket(e.target.value as PriceBracket);
                    setCatalogPage(1);
                  }}
                  className="rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white"
                >
                  <option value="all">All Prices</option>
                  <option value="under-1500">Under ₹1,500</option>
                  <option value="1500-3500">₹1,500 – ₹3,500</option>
                  <option value="over-3500">Above ₹3,500</option>
                </select>

                <select
                  aria-label="Filter availability"
                  value={availabilityFilter}
                  onChange={(e) => {
                    setAvailabilityFilter(e.target.value as AvailabilityFilter);
                    setCatalogPage(1);
                  }}
                  className="rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white"
                >
                  <option value="all">All Availability</option>
                  <option value="in-stock">In Stock</option>
                  <option value="low-stock">Low Stock (&lt;= 3)</option>
                  <option value="sold-out">Sold Out</option>
                </select>

                <select
                  aria-label="Filter image disclosure"
                  value={disclosureFilter}
                  onChange={(e) => {
                    setDisclosureFilter(e.target.value as 'all' | DisclosureStatusCode);
                    setCatalogPage(1);
                  }}
                  className="rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-2 text-xs text-white"
                >
                  <option value="all">All Image Origins</option>
                  {DISCLOSURE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {getCustomerDisclosureLabel(opt)}
                    </option>
                  ))}
                </select>
              </div>

              {(brands.length > 0 || Object.keys(reviewsByProduct).length > 0) && (
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                  {brands.length > 0 && (
                    <select
                      aria-label="Filter brand"
                      value={brandFilter}
                      onChange={(e) => {
                        setBrandFilter(e.target.value);
                        setCatalogPage(1);
                      }}
                      className="rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-1.5 text-xs text-white"
                    >
                      <option value="all">All Brands / Makers</option>
                      {brands.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  )}

                  {Object.keys(reviewsByProduct).length > 0 && (
                    <select
                      aria-label="Minimum rating"
                      value={minRating}
                      onChange={(e) => {
                        setMinRating(Number(e.target.value));
                        setCatalogPage(1);
                      }}
                      className="rounded-none border border-[#333333] bg-[#0A0A0A] px-3 py-1.5 text-xs text-white"
                    >
                      <option value={0}>Any Rating</option>
                      <option value={4}>4+ Stars</option>
                      <option value={4.5}>4.5+ Stars</option>
                    </select>
                  )}
                </div>
              )}

              {activeFilterChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1F1F1F]">
                  {activeFilterChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => {
                        chip.clear();
                        setCatalogPage(1);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-none border border-[#333333] bg-[#1A1A1A] px-3 py-1 text-[10px] font-medium uppercase tracking-wider text-white hover:border-white"
                    >
                      <span>{chip.label}</span>
                      <X className="h-3 w-3 text-[#8E8E93]" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="text-[10px] font-semibold uppercase tracking-widest text-white hover:underline ml-1"
                  >
                    CLEAR ALL
                  </button>
                </div>
              )}
            </div>

            {pagedCatalog.length === 0 ? (
              <div className="rounded-none border border-dashed border-[#333333] bg-[#121212] py-16 text-center space-y-3">
                <ShoppingBag className="mx-auto h-7 w-7 text-[#8E8E93]" />
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white">
                  No pieces match your current filters
                </p>
                {activeFilterChips.length > 0 && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="rounded-none border border-white bg-white px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A0A0A]"
                  >
                    RESET FILTERS
                  </button>
                )}
              </div>
            ) : catalogView === 'grid' ? (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {pagedCatalog.map((p) => (
                  <EditorialProductCard
                    key={p.id}
                    product={p}
                    reviews={reviewsByProduct[p.id]}
                    isWishlisted={wishlistIds.includes(p.id)}
                    onToggleWishlist={toggleWishlist}
                    onQuickView={setQuickViewProduct}
                    onOpenDetail={openProductDetail}
                    onAddToBag={(item) => addToCart(item, 1, undefined, false)}
                    onOpenDisclosure={(prod, img) =>
                      setDisclosureTarget({
                        productId: prod.id,
                        productTitle: prod.generatedTitle,
                        image: img,
                      })
                    }
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {pagedCatalog.map((p) => (
                  <EditorialProductCard
                    key={p.id}
                    product={p}
                    reviews={reviewsByProduct[p.id]}
                    layout="list"
                    isWishlisted={wishlistIds.includes(p.id)}
                    onToggleWishlist={toggleWishlist}
                    onQuickView={setQuickViewProduct}
                    onOpenDetail={openProductDetail}
                    onAddToBag={(item) => addToCart(item, 1, undefined, false)}
                    onOpenDisclosure={(prod, img) =>
                      setDisclosureTarget({
                        productId: prod.id,
                        productTitle: prod.generatedTitle,
                        image: img,
                      })
                    }
                  />
                ))}
              </div>
            )}

            {totalCatalogPages > 1 && (
              <div className="flex items-center justify-between border border-[#262626] bg-[#121212] px-4 py-3 text-xs text-[#8E8E93]">
                <span className="font-mono text-[11px]">
                  PAGE {safeCatalogPage} / {totalCatalogPages} ({filteredCatalog.length} ITEMS)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safeCatalogPage <= 1}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    className="rounded-none border border-[#333333] px-3 py-1 text-[11px] uppercase tracking-wider text-white disabled:opacity-40"
                  >
                    PREV
                  </button>
                  <button
                    type="button"
                    disabled={safeCatalogPage >= totalCatalogPages}
                    onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                    className="rounded-none border border-[#333333] px-3 py-1 text-[11px] uppercase tracking-wider text-white disabled:opacity-40"
                  >
                    NEXT
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= PRODUCT DETAILS PAGE ================= */}
        {page === 'product' && selectedProduct && (
          <div className="mx-auto max-w-7xl px-4 sm:px-8 py-10">
            <ProductDetailPage
              user={user}
              product={selectedProduct}
              allProducts={publishedProducts}
              recentlyViewedIds={recentlyViewedIds}
              wishlistIds={wishlistIds}
              onBack={() => setPage('shop')}
              onSelectProduct={openProductDetail}
              onAddToCart={addToCart}
              onToggleWishlist={toggleWishlist}
              onOpenDisclosure={(prod, img) =>
                setDisclosureTarget({
                  productId: prod.id,
                  productTitle: prod.generatedTitle,
                  image: img,
                })
              }
              onToast={onToast}
            />
          </div>
        )}

        {/* ================= WISHLIST & ACCOUNT ================= */}
        {(page === 'wishlist' || page === 'account') && (
          <div className="mx-auto max-w-7xl px-4 sm:px-8 py-10">
            <AccountAndWishlistView
              initialSection={page === 'wishlist' ? 'wishlist' : 'account'}
              user={user}
              products={publishedProducts}
              orders={orders}
              wishlistIds={wishlistIds}
              savedAddresses={savedAddresses}
              onSaveAddresses={handleSaveAddresses}
              onToggleWishlist={toggleWishlist}
              onAddToBag={(item) => addToCart(item, 1, undefined, false)}
              onOpenProduct={openProductDetail}
              onOpenDisclosure={(prod, img) =>
                setDisclosureTarget({
                  productId: prod.id,
                  productTitle: prod.generatedTitle,
                  image: img,
                })
              }
              onLogout={onLogout}
              onToast={onToast}
            />
          </div>
        )}

        {/* ================= ABOUT ================= */}
        {page === 'about' && (
          <div className="mx-auto max-w-3xl px-4 sm:px-8 py-12">
            <div className="border border-[#262626] bg-[#121212] p-8 sm:p-12 space-y-6">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#8E8E93]">
                — PHILOSOPHY
              </p>
              <h1 className="font-display text-4xl sm:text-5xl uppercase tracking-wide text-white">
                RADICAL TRANSPARENCY IN EVERY FRAME
              </h1>
              <p className="text-sm leading-relaxed text-[#A1A1AA]">
                Catalog Genius pairs stark monochrome brutalist presentation with per-image AI transparency disclosures. Inspect the exact origin of every studio photograph before purchasing.
              </p>
              <button
                type="button"
                onClick={() => setPage('shop')}
                className="rounded-none border border-white bg-white px-6 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#0A0A0A] hover:bg-transparent hover:text-white transition"
              >
                SHOP ARCHIVE →
              </button>
            </div>
          </div>
        )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Dark Brutalist Footer Links */}
      <footer className="border-t border-[#1F1F1F] bg-[#0A0A0A] text-[#8E8E93]">
        <div className="mx-auto max-w-7xl px-4 sm:px-8 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-[11px] uppercase tracking-[0.14em]">
          <div className="flex flex-wrap items-center gap-6">
            <span className="font-display text-lg text-white tracking-[0.14em]">CATALOG GENIUS</span>
            <button type="button" onClick={() => setPage('account')} className="hover:text-white">
              Track Order
            </button>
            <button type="button" onClick={() => setPolicyModal('shipping')} className="hover:text-white">
              Shipping &amp; Returns
            </button>
            <button type="button" onClick={() => setPolicyModal('privacy')} className="hover:text-white">
              Privacy
            </button>
            <button type="button" onClick={() => setPolicyModal('terms')} className="hover:text-white">
              Terms
            </button>
          </div>
          <p className="font-mono text-[10px]">
            © {new Date().getFullYear()} CATALOG GENIUS · NOIRÉ EDITION
          </p>
        </div>
      </footer>

      {/* Quick View Modal */}
      {quickViewProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setQuickViewProduct(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-none border border-[#333333] bg-[#0A0A0A] shadow-elevated grid grid-cols-1 sm:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:col-span-5 bg-[#2A2A2A] p-6 flex items-center justify-center">
              {quickViewProduct.images[0] ? (
                <img
                  src={quickViewProduct.images[0].url}
                  alt={quickViewProduct.generatedTitle}
                  className="max-h-56 w-full object-contain"
                />
              ) : (
                <span className="text-xs text-[#8E8E93]">NO PHOTO</span>
              )}
            </div>
            <div className="sm:col-span-7 bg-[#0E0E0E] p-6 space-y-4">
              <div className="flex justify-between items-start gap-2">
                <h3 className="font-display text-2xl uppercase tracking-wide text-white">
                  {quickViewProduct.generatedTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setQuickViewProduct(null)}
                  aria-label="Close quick view"
                >
                  <X className="h-4 w-4 text-[#8E8E93] hover:text-white" />
                </button>
              </div>
              <p className="font-mono text-base font-semibold text-white">
                {formatCents(getPriceCents(quickViewProduct))}
              </p>
              <p className="line-clamp-3 text-xs leading-relaxed text-[#8E8E93]">
                {quickViewProduct.generatedDescription}
              </p>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={(quickViewProduct.stockQty ?? 1) <= 0}
                  onClick={() => {
                    addToCart(quickViewProduct, 1, undefined, true);
                    setQuickViewProduct(null);
                  }}
                  className="flex-1 rounded-none border border-white bg-white py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0A0A0A] disabled:opacity-40"
                >
                  ADD TO BAG
                </button>
                <button
                  type="button"
                  onClick={() => openProductDetail(quickViewProduct)}
                  className="rounded-none border border-[#444444] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-white hover:border-white"
                >
                  DETAILS
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Policy Modal */}
      {policyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPolicyModal(null)}
        >
          <div
            className="w-full max-w-md rounded-none border border-[#333333] bg-[#121212] p-6 space-y-3 shadow-elevated"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#262626] pb-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-white">
                {policyModal === 'shipping'
                  ? 'Shipping & Returns'
                  : policyModal === 'privacy'
                  ? 'Privacy Policy'
                  : 'Terms & Conditions'}
              </h3>
              <button type="button" onClick={() => setPolicyModal(null)} aria-label="Close policy">
                <X className="h-4 w-4 text-[#8E8E93]" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#A1A1AA]">
              {policyModal === 'shipping'
                ? 'Orders dispatch within 24–48 business hours. Complimentary standard shipping applies on orders over ₹2,999. Unused items in original packaging are eligible for 14-day returns.'
                : policyModal === 'privacy'
                ? 'Catalog Genius stores only account credentials and order delivery details necessary to fulfill your purchases.'
                : 'Product photography carries per-image AI transparency metadata reflecting image provenance and real stored stock.'}
            </p>
          </div>
        </div>
      )}

      <CartAndCheckoutDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cart={cart}
        savedAddresses={savedAddresses}
        defaultName={user.displayName}
        isCheckingOut={isCheckingOut}
        checkoutError={checkoutError}
        onUpdateQty={updateCartQty}
        onPlaceOrder={handlePlaceOrder}
        onOpenDisclosure={(prod, img) =>
          setDisclosureTarget({
            productId: prod.id,
            productTitle: prod.generatedTitle,
            image: img,
          })
        }
      />

      <ImageDisclosureModal
        isOpen={Boolean(disclosureTarget)}
        onClose={() => setDisclosureTarget(null)}
        productId={disclosureTarget?.productId || ''}
        productTitle={disclosureTarget?.productTitle || ''}
        image={disclosureTarget?.image || null}
      />

      <CustomerAssistantWidget
        currentProductId={selectedProductId}
        elevateMobile={page === 'product'}
        onAction={(act: AssistantAction) => {
          if (act.type === 'open_orders') {
            setIsCartOpen(false);
            setPage('account');
          } else if (act.type === 'open_cart') {
            setIsCartOpen(true);
          } else if (act.type === 'open_product' && act.productId) {
            const found = publishedProducts.find((p) => p.id === act.productId);
            if (found) {
              setIsCartOpen(false);
              openProductDetail(found);
            }
          }
        }}
      />
    </div>
  );
};
