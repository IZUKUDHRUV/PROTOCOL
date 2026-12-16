import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Heart,
  LayoutGrid,
  List,
  LogOut,
  Mail,
  Menu,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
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

  // Hero showcase transition index
  const [heroIdx, setHeroIdx] = useState(0);

  // Catalog filters, sorting & view mode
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

  // Image disclosure modal state (preserved from existing implementation)
  const [disclosureTarget, setDisclosureTarget] = useState<{
    productId: string;
    productTitle: string;
    image: ProductImage;
  } | null>(null);

  // Real persisted reviews fetched across published products for Testimonials & rating filters
  const [reviewsByProduct, setReviewsByProduct] = useState<Record<string, ProductReview[]>>({});

  const featuredCatRef = useRef<HTMLDivElement>(null);

  const publishedProducts = useMemo(
    () => products.filter((p) => p.isPublished !== false),
    [products]
  );

  // Persist wishlist, addresses, recently viewed locally per user
  useEffect(() => {
    try {
      localStorage.setItem(`cg_wishlist_${user.username}`, JSON.stringify(wishlistIds));
    } catch {
      // ignore quota issues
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

  // Load real backend reviews for top published products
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

  // Real testimonials aggregated only from persisted backend customer reviews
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

  // Order frequency per productId for realistic Popularity / Best Sellers
  const orderCountByProduct = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const o of orders) {
      for (const item of o.items) {
        counts[item.productId] = (counts[item.productId] || 0) + item.quantity;
      }
    }
    return counts;
  }, [orders]);

  // Hero slides driven by published products with images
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

  // Categories and brands derived from published catalog
  const categories = useMemo(() => {
    const map = new Map<string, { name: string; count: number; coverUrl?: string }>();
    for (const p of publishedProducts) {
      const cat = p.generatedCategory.split('>').pop()?.trim() || 'Curated';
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

  // Smart search live autocomplete suggestions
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

  // Catalog Filtering & Sorting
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
        const shortCat = p.generatedCategory.split('>').pop()?.trim() || 'Curated';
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

  // Active filter chips for Catalog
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
        'under-1500': 'Price: Under ₹1,500',
        '1500-3500': 'Price: ₹1,500 – ₹3,500',
        'over-3500': 'Price: Above ₹3,500',
      };
      chips.push({
        key: 'price',
        label: labels[priceBracket],
        clear: () => setPriceBracket('all'),
      });
    }
    if (availabilityFilter !== 'all') {
      chips.push({
        key: 'avail',
        label:
          availabilityFilter === 'in-stock'
            ? 'In Stock'
            : availabilityFilter === 'low-stock'
            ? 'Low Stock (<= 3)'
            : 'Sold Out',
        clear: () => setAvailabilityFilter('all'),
      });
    }
    if (disclosureFilter !== 'all') {
      chips.push({
        key: 'disc',
        label: `Image: ${getCustomerDisclosureLabel(disclosureFilter)}`,
        clear: () => setDisclosureFilter('all'),
      });
    }
    if (minRating > 0) {
      chips.push({
        key: 'rating',
        label: `${minRating}+ Stars`,
        clear: () => setMinRating(0),
      });
    }
    return chips;
  }, [
    search,
    categoryFilter,
    brandFilter,
    priceBracket,
    availabilityFilter,
    disclosureFilter,
    minRating,
  ]);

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

  // Cart & Wishlist Handlers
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
      return [
        ...prev,
        { product, quantity: Math.min(stock, Math.max(1, qty)), selectedVariant },
      ];
    });

    onToast(`Added "${product.generatedTitle.slice(0, 34)}" to bag.`);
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
      onToast(exists ? 'Removed from wishlist.' : 'Saved to your wishlist.');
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

  const handlePlaceOrder = async (payload: { shippingName: string; shippingAddress: string }) => {
    setCheckoutError(null);
    setIsCheckingOut(true);
    try {
      const order = await api.placeOrder({
        items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
        shippingName: payload.shippingName,
        shippingAddress: payload.shippingAddress,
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

  // Curated Homepage shelves from real catalog items
  const trendingProducts = publishedProducts.slice(0, 4);
  const newArrivals = [...publishedProducts].reverse().slice(0, 4);
  const bestSellers = [...publishedProducts]
    .sort((a, b) => (orderCountByProduct[b.id] || 0) - (orderCountByProduct[a.id] || 0))
    .slice(0, 4);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F8F7F3] text-[#191919]">
      {/* 1. Promotional Announcement Bar */}
      <div className="bg-[#191919] text-[#F8F7F3] px-4 py-2 text-center text-[11px] font-medium tracking-wide">
        Complimentary Courier Delivery over ₹2,999 · Promo Estimator:{' '}
        <span className="font-semibold text-[#E4E0D8]">WELCOME10</span> · Transparent Image Origin Labels on Every Item
      </div>

      {/* 2. Sticky Editorial Navigation Header */}
      <header className="sticky top-0 z-40 border-b border-[#E4E0D8] bg-[#F8F7F3]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Mobile Hamburger + Wordmark */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="inline-flex lg:hidden h-9 w-9 items-center justify-center rounded-lg border border-[#E4E0D8] bg-white text-[#191919]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPage('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-left focus-visible:outline-none"
            >
              <span className="font-serif text-xl sm:text-2xl font-semibold tracking-tight text-[#191919]">
                Catalog Genius
              </span>
            </button>
          </div>

          {/* Primary Center Links */}
          <nav className="hidden lg:flex items-center gap-6 text-xs font-medium text-[#191919]">
            <button
              type="button"
              onClick={() => setPage('home')}
              className={`hover:text-[#A85D35] transition ${
                page === 'home' ? 'text-[#A85D35] font-semibold' : ''
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => {
                clearAllFilters();
                setPage('shop');
              }}
              className={`hover:text-[#A85D35] transition ${
                page === 'shop' && sortBy === 'featured' ? 'text-[#A85D35] font-semibold' : ''
              }`}
            >
              Shop
            </button>
            <button
              type="button"
              onClick={() => {
                setPage('home');
                window.setTimeout(
                  () => featuredCatRef.current?.scrollIntoView({ behavior: 'smooth' }),
                  60
                );
              }}
              className="hover:text-[#A85D35] transition"
            >
              Categories
            </button>
            <button
              type="button"
              onClick={() => {
                setSortBy('newest');
                setPage('shop');
              }}
              className="hover:text-[#A85D35] transition"
            >
              New Arrivals
            </button>
            <button
              type="button"
              onClick={() => {
                setSortBy('popularity');
                setPage('shop');
              }}
              className="hover:text-[#A85D35] transition"
            >
              Best Sellers
            </button>
            <button
              type="button"
              onClick={() => setPage('about')}
              className={`hover:text-[#A85D35] transition ${
                page === 'about' ? 'text-[#A85D35] font-semibold' : ''
              }`}
            >
              About Us
            </button>
          </nav>

          {/* Right Utility Icons */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Smart Search Toggle */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setSearchOpen((o) => !o)}
                aria-label="Search catalog"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E0D8] bg-white text-[#191919] hover:border-[#A85D35] transition"
              >
                <Search className="h-4 w-4" />
              </button>

              {searchOpen && (
                <div className="absolute right-0 mt-2 w-72 sm:w-80 rounded-2xl border border-[#E4E0D8] bg-white p-3.5 shadow-elevated z-50 space-y-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      recordSearchTerm(search);
                      setSearchOpen(false);
                      setPage('shop');
                    }}
                    className="flex gap-1.5"
                  >
                    <input
                      type="search"
                      autoFocus
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search products, materials, tags…"
                      className="flex-1 rounded-lg border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-1.5 text-xs focus:border-[#A85D35] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-lg bg-[#191919] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#A85D35]"
                    >
                      Go
                    </button>
                  </form>

                  {smartSuggestions.length > 0 && (
                    <div className="space-y-1 border-t border-[#EEECE5] pt-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#77736D]">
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
                          className="flex w-full items-center justify-between gap-2 rounded-lg p-1.5 text-left text-xs hover:bg-[#F8F7F3]"
                        >
                          <span className="truncate font-medium text-[#191919]">
                            {p.generatedTitle}
                          </span>
                          <span className="text-[11px] font-semibold text-[#A85D35] shrink-0">
                            {formatCents(getPriceCents(p))}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {recentSearches.length > 0 && !search.trim() && (
                    <div className="space-y-1.5 border-t border-[#EEECE5] pt-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[#77736D]">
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
                            className="rounded-full border border-[#E4E0D8] bg-[#F8F7F3] px-2.5 py-0.5 text-[11px] text-[#191919] hover:border-[#A85D35]"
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
              aria-label={`Wishlist (${wishlistIds.length} saved)`}
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E0D8] bg-white text-[#191919] hover:border-[#A85D35] transition"
            >
              <Heart className="h-4 w-4" />
              {wishlistIds.length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#B83C32] text-[10px] font-bold text-white">
                  {wishlistIds.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setPage('account')}
              aria-label="Account and orders"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E4E0D8] bg-white px-2.5 sm:px-3 text-xs font-medium text-[#191919] hover:border-[#A85D35] transition"
            >
              <User className="h-3.5 w-3.5" />
              <span className="hidden md:inline max-w-[90px] truncate">{user.displayName}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              aria-label={`Open shopping bag (${cartCount} items)`}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#191919] px-3.5 text-xs font-medium text-white hover:bg-[#A85D35] transition"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>{cartCount}</span>
            </button>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E4E0D8] bg-white text-[#77736D] hover:text-[#B83C32] transition"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-[#191919]/50"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2 }}
              className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-[#F8F7F3] p-6 space-y-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-[#E4E0D8] pb-4">
                <span className="font-serif text-xl font-semibold">Catalog Genius</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex flex-col gap-3 text-sm font-medium text-[#191919]">
                {[
                  { label: 'Home', action: () => setPage('home') },
                  {
                    label: 'Shop All Products',
                    action: () => {
                      clearAllFilters();
                      setPage('shop');
                    },
                  },
                  {
                    label: 'New Arrivals',
                    action: () => {
                      setSortBy('newest');
                      setPage('shop');
                    },
                  },
                  {
                    label: 'Best Sellers',
                    action: () => {
                      setSortBy('popularity');
                      setPage('shop');
                    },
                  },
                  { label: `Wishlist (${wishlistIds.length})`, action: () => setPage('wishlist') },
                  { label: `My Account & Orders (${orders.length})`, action: () => setPage('account') },
                  { label: 'About Us', action: () => setPage('about') },
                ].map((nav) => (
                  <button
                    key={nav.label}
                    type="button"
                    onClick={() => {
                      nav.action();
                      setMobileMenuOpen(false);
                    }}
                    className="text-left py-2 border-b border-[#EEECE5]"
                  >
                    {nav.label}
                  </button>
                ))}
              </nav>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl border border-[#E4E0D8] bg-white py-2.5 text-xs font-semibold text-[#B83C32]"
                >
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </button>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Storefront Viewport */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-8">
        {/* ================= HOME LANDING PAGE ================= */}
        {page === 'home' && (
          <div className="space-y-16">
            {/* Editorial Hero Section */}
            <section className="overflow-hidden rounded-2xl border border-[#E4E0D8] bg-[#EEECE5] shadow-card">
              <div className="grid grid-cols-1 lg:grid-cols-12 items-center">
                <div className="lg:col-span-6 p-8 sm:p-12 lg:p-14 space-y-6">
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#E4E0D8] bg-[#F8F7F3] px-3.5 py-1 text-[11px] font-medium uppercase tracking-[0.16em] text-[#A85D35]">
                    <Sparkles className="h-3.5 w-3.5" />
                    Discover · Explore · Experience · Shop
                  </div>
                  <h1 className="font-serif text-4xl sm:text-5xl lg:text-[52px] font-semibold leading-[1.08] tracking-tight text-[#191919]">
                    Discover a world of better choices.
                  </h1>
                  <p className="max-w-md text-sm sm:text-base leading-relaxed text-[#77736D]">
                    Curated everyday objects crafted with transparent provenance — inspect every
                    product photograph, explore verified buyer reviews, and shop seamlessly.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        clearAllFilters();
                        setPage('shop');
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-[#191919] px-7 py-3.5 text-xs font-semibold uppercase tracking-[0.12em] text-white hover:bg-[#A85D35] transition"
                    >
                      Shop Now
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        featuredCatRef.current?.scrollIntoView({ behavior: 'smooth' })
                      }
                      className="inline-flex items-center gap-2 rounded-full border border-[#191919] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.12em] text-[#191919] hover:bg-white transition"
                    >
                      Explore Collection
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6 relative h-[340px] sm:h-[440px] bg-white/70 border-t lg:border-t-0 lg:border-l border-[#E4E0D8] overflow-hidden">
                  {heroSlides.length > 0 ? (
                    <AnimatePresence mode="wait">
                      {(() => {
                        const slide = heroSlides[heroIdx % heroSlides.length];
                        const img = slide.images.find((i) => i.isPrimary) || slide.images[0];
                        return (
                          <motion.div
                            key={slide.id}
                            initial={{ opacity: 0, scale: 1.03 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.45 }}
                            className="relative h-full w-full"
                          >
                            {img && (
                              <img
                                src={img.url}
                                alt={slide.generatedTitle}
                                className="h-full w-full object-contain p-8"
                              />
                            )}
                            <div className="absolute inset-x-4 bottom-4 rounded-xl border border-[#E4E0D8] bg-[#F8F7F3]/95 p-4 backdrop-blur flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A85D35]">
                                  Featured Piece
                                </p>
                                <p className="truncate font-serif text-base font-semibold text-[#191919]">
                                  {slide.generatedTitle}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => openProductDetail(slide)}
                                className="shrink-0 rounded-full bg-[#191919] px-4 py-2 text-[11px] font-medium text-white hover:bg-[#A85D35] transition"
                              >
                                View · {formatCents(getPriceCents(slide))}
                              </button>
                            </div>
                          </motion.div>
                        );
                      })()}
                    </AnimatePresence>
                  ) : (
                    <div className="flex h-full items-center justify-center p-10 text-center text-xs text-[#77736D]">
                      Published catalog imagery will showcase here automatically.
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Featured Categories */}
            {categories.length > 0 && (
              <section ref={featuredCatRef} className="space-y-6">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                      Curated Departments
                    </p>
                    <h2 className="mt-1 font-serif text-3xl font-semibold text-[#191919]">
                      Featured Categories
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPage('shop')}
                    className="text-xs font-semibold text-[#191919] hover:text-[#A85D35] inline-flex items-center gap-1"
                  >
                    View All <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {categories.slice(0, 4).map((cat) => (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() => {
                        clearAllFilters();
                        setCategoryFilter(cat.name);
                        setPage('shop');
                      }}
                      className="group relative overflow-hidden rounded-2xl border border-[#E4E0D8] bg-white text-left shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:shadow-elevated"
                    >
                      <div className="h-48 w-full bg-[#EEECE5]/65 overflow-hidden">
                        {cat.coverUrl ? (
                          <img
                            src={cat.coverUrl}
                            alt={cat.name}
                            loading="lazy"
                            className="h-full w-full object-contain p-4 transition-transform duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-xs text-[#77736D]">
                            {cat.name}
                          </div>
                        )}
                      </div>
                      <div className="p-4 flex items-center justify-between border-t border-[#EEECE5]">
                        <div>
                          <h3 className="font-serif text-lg font-semibold text-[#191919]">
                            {cat.name}
                          </h3>
                          <p className="text-[11px] text-[#77736D]">
                            {cat.count} curated item{cat.count === 1 ? '' : 's'}
                          </p>
                        </div>
                        <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E4E0D8] group-hover:bg-[#191919] group-hover:text-white transition">
                          <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Trending Products */}
            {trendingProducts.length > 0 && (
              <section className="space-y-6">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                      Editor’s Pick
                    </p>
                    <h2 className="mt-1 font-serif text-3xl font-semibold text-[#191919]">
                      Trending Now
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPage('shop')}
                    className="text-xs font-semibold text-[#191919] hover:text-[#A85D35] inline-flex items-center gap-1"
                  >
                    Shop All <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {trendingProducts.map((p) => (
                    <EditorialProductCard
                      key={p.id}
                      product={p}
                      reviews={reviewsByProduct[p.id]}
                      badgeText="Trending"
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

            {/* Promotional Editorial Banner */}
            <section className="rounded-2xl border border-[#E4E0D8] bg-[#191919] text-[#F8F7F3] p-8 sm:p-12 flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="space-y-3 max-w-xl">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                  <ShieldCheck className="h-4 w-4" />
                  Visual Transparency Standard
                </span>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold">
                  Know the origin behind every photograph before you purchase.
                </h2>
                <p className="text-xs sm:text-sm text-[#EEECE5]/80 leading-relaxed">
                  Every product angle includes an interactive disclosure badge clarifying whether photography is seller-declared, studio-edited, or AI-generated.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearAllFilters();
                  setPage('shop');
                }}
                className="shrink-0 rounded-full bg-[#A85D35] px-7 py-3.5 text-xs font-semibold uppercase tracking-[0.12em] text-white hover:bg-[#8E4D2B] transition"
              >
                Explore Verified Catalog
              </button>
            </section>

            {/* New Arrivals & Best Sellers */}
            {newArrivals.length > 0 && (
              <section className="space-y-6">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                      Latest Editions
                    </p>
                    <h2 className="mt-1 font-serif text-3xl font-semibold text-[#191919]">
                      New Arrivals
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('newest');
                      setPage('shop');
                    }}
                    className="text-xs font-semibold text-[#191919] hover:text-[#A85D35]"
                  >
                    Browse Newest →
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {newArrivals.map((p) => (
                    <EditorialProductCard
                      key={p.id}
                      product={p}
                      reviews={reviewsByProduct[p.id]}
                      badgeText="New Arrival"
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
              <section className="space-y-6">
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                      Community Favorites
                    </p>
                    <h2 className="mt-1 font-serif text-3xl font-semibold text-[#191919]">
                      Best Sellers
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('popularity');
                      setPage('shop');
                    }}
                    className="text-xs font-semibold text-[#191919] hover:text-[#A85D35]"
                  >
                    View Most Popular →
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {bestSellers.map((p) => (
                    <EditorialProductCard
                      key={p.id}
                      product={p}
                      reviews={reviewsByProduct[p.id]}
                      badgeText={(p.stockQty ?? 1) <= 3 && (p.stockQty ?? 1) > 0 ? 'Limited Edition' : 'Bestseller'}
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

            {/* Verified Customer Testimonials (Strictly persisted reviews, zero fake quotes) */}
            <section className="rounded-2xl border border-[#E4E0D8] bg-white p-6 sm:p-10 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                    Verified Feedback
                  </p>
                  <h2 className="mt-1 font-serif text-2xl sm:text-3xl font-semibold text-[#191919]">
                    Customer Perspectives
                  </h2>
                </div>
              </div>

              {realTestimonials.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E4E0D8] bg-[#F8F7F3] p-8 text-center space-y-2">
                  <p className="font-serif text-lg font-medium text-[#191919]">
                    Real customer reviews appear here as shoppers rate products.
                  </p>
                  <p className="text-xs text-[#77736D]">
                    We only surface authentic customer reviews recorded in the database—open any product to leave the first review.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  {realTestimonials.map(({ review, productTitle, product }) => (
                    <div
                      key={review.id}
                      className="rounded-xl border border-[#E4E0D8] bg-[#F8F7F3] p-5 flex flex-col justify-between space-y-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`h-3.5 w-3.5 ${
                                s <= review.rating
                                  ? 'fill-[#A85D35] text-[#A85D35]'
                                  : 'text-[#D6D2C9]'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-xs leading-relaxed text-[#191919]">“{review.comment}”</p>
                      </div>
                      <div className="border-t border-[#E4E0D8] pt-3 flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#191919]">
                          {review.displayName}
                        </span>
                        <button
                          type="button"
                          onClick={() => openProductDetail(product)}
                          className="truncate max-w-[140px] text-[#A85D35] hover:underline"
                        >
                          {productTitle}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Editorial Newsletter Section */}
            <section className="rounded-2xl border border-[#E4E0D8] bg-[#EEECE5] p-8 sm:p-12 text-center space-y-4">
              <Mail className="mx-auto h-6 w-6 text-[#A85D35]" />
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#191919]">
                Join the Private Dispatch
              </h2>
              <p className="mx-auto max-w-md text-xs sm:text-sm text-[#77736D]">
                Receive early access to small-batch drops, seasonal curation notes, and transparency updates.
              </p>
              {newsletterSubscribed ? (
                <div className="inline-flex items-center gap-2 rounded-full bg-[#38845A] px-5 py-2.5 text-xs font-semibold text-white">
                  <CheckCircle2 className="h-4 w-4" />
                  Subscribed ({newsletterEmail})
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newsletterEmail.includes('@')) return;
                    setNewsletterSubscribed(true);
                    onToast('Subscribed to Catalog Genius dispatch notes.');
                  }}
                  className="mx-auto flex max-w-md flex-col sm:flex-row gap-2 pt-2"
                >
                  <input
                    type="email"
                    required
                    value={newsletterEmail}
                    onChange={(e) => setNewsletterEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="flex-1 rounded-full border border-[#E4E0D8] bg-white px-5 py-3 text-xs focus:border-[#A85D35] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-full bg-[#191919] px-6 py-3 text-xs font-semibold uppercase tracking-wider text-white hover:bg-[#A85D35] transition"
                  >
                    Subscribe
                  </button>
                </form>
              )}
            </section>
          </div>
        )}

        {/* ================= PRODUCT CATALOG DISCOVERY PAGE ================= */}
        {page === 'shop' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E4E0D8] pb-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                  Complete Collection
                </p>
                <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-semibold text-[#191919]">
                  Product Catalog ({filteredCatalog.length})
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
                  className="rounded-xl border border-[#E4E0D8] bg-white px-3.5 py-2 text-xs font-medium text-[#191919]"
                >
                  <option value="featured">Sort: Featured</option>
                  <option value="newest">Sort: Newest</option>
                  <option value="popularity">Sort: Popularity</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                </select>

                <div className="inline-flex rounded-xl border border-[#E4E0D8] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setCatalogView('grid')}
                    aria-label="Grid view"
                    className={`rounded-lg p-1.5 transition ${
                      catalogView === 'grid'
                        ? 'bg-[#191919] text-white'
                        : 'text-[#77736D] hover:text-[#191919]'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogView('list')}
                    aria-label="List view"
                    className={`rounded-lg p-1.5 transition ${
                      catalogView === 'list'
                        ? 'bg-[#191919] text-white'
                        : 'text-[#77736D] hover:text-[#191919]'
                    }`}
                  >
                    <List className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Filters Panel */}
            <div className="rounded-2xl border border-[#E4E0D8] bg-white p-4 shadow-card space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#77736D]" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setCatalogPage(1);
                    }}
                    placeholder="Filter by keyword, tag, SKU…"
                    className="w-full rounded-xl border border-[#E4E0D8] bg-[#F8F7F3] py-2 pl-8 pr-3 text-xs focus:border-[#A85D35] focus:bg-white focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setCatalogPage(1);
                  }}
                  className="rounded-xl border border-[#E4E0D8] bg-white px-3 py-2 text-xs"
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
                  className="rounded-xl border border-[#E4E0D8] bg-white px-3 py-2 text-xs"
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
                  className="rounded-xl border border-[#E4E0D8] bg-white px-3 py-2 text-xs"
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
                  className="rounded-xl border border-[#E4E0D8] bg-white px-3 py-2 text-xs"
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
                      className="rounded-xl border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-1.5 text-xs"
                    >
                      <option value="all">All Makers / Brands</option>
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
                      className="rounded-xl border border-[#E4E0D8] bg-[#F8F7F3] px-3 py-1.5 text-xs"
                    >
                      <option value={0}>Any Rating</option>
                      <option value={4}>4+ Stars Only</option>
                      <option value={4.5}>4.5+ Stars Only</option>
                    </select>
                  )}
                </div>
              )}

              {/* Removable Filter Chips */}
              {activeFilterChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EEECE5]">
                  {activeFilterChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => {
                        chip.clear();
                        setCatalogPage(1);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E0D8] bg-[#EEECE5] px-3 py-1 text-[11px] font-medium text-[#191919] hover:border-[#A85D35]"
                    >
                      <span>{chip.label}</span>
                      <X className="h-3 w-3 text-[#77736D]" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="text-[11px] font-semibold text-[#A85D35] hover:underline ml-1"
                  >
                    Clear all
                  </button>
                </div>
              )}
            </div>

            {/* Catalog Results */}
            {pagedCatalog.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E4E0D8] bg-white py-16 text-center space-y-3">
                <ShoppingBag className="mx-auto h-8 w-8 text-[#77736D]" />
                <p className="font-serif text-xl font-medium text-[#191919]">
                  No pieces match your current selection
                </p>
                <p className="text-xs text-[#77736D]">
                  Try removing a filter chip or exploring the full collection.
                </p>
                {activeFilterChips.length > 0 && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="rounded-full bg-[#191919] px-5 py-2 text-xs font-semibold text-white hover:bg-[#A85D35]"
                  >
                    Reset Filters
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

            {/* Catalog Pagination */}
            {totalCatalogPages > 1 && (
              <div className="flex items-center justify-between rounded-xl border border-[#E4E0D8] bg-white px-4 py-3 text-xs text-[#77736D]">
                <span>
                  Page {safeCatalogPage} of {totalCatalogPages} ({filteredCatalog.length} products)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safeCatalogPage <= 1}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-[#E4E0D8] px-3 py-1 font-medium text-[#191919] disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safeCatalogPage >= totalCatalogPages}
                    onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                    className="rounded-lg border border-[#E4E0D8] px-3 py-1 font-medium text-[#191919] disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= PRODUCT DETAILS PAGE ================= */}
        {page === 'product' && selectedProduct && (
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
        )}

        {/* ================= WISHLIST & USER ACCOUNT ================= */}
        {(page === 'wishlist' || page === 'account') && (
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
        )}

        {/* ================= ABOUT US ================= */}
        {page === 'about' && (
          <div className="mx-auto max-w-3xl space-y-8 rounded-2xl border border-[#E4E0D8] bg-white p-8 sm:p-12 shadow-card">
            <div className="space-y-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#A85D35]">
                Our Philosophy
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#191919]">
                Transparent Commerce, Elevated Craft.
              </h1>
              <p className="text-sm leading-relaxed text-[#77736D]">
                Catalog Genius pairs tactile craftsmanship with verifiable digital honesty. Every listing presents clear material attributes alongside individual-image AI disclosure labels so shoppers know how every photograph was created before purchasing.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-xs">
              <div className="rounded-xl bg-[#F8F7F3] p-4 border border-[#E4E0D8] space-y-1">
                <p className="font-semibold text-[#191919]">Image Origin Clarity</p>
                <p className="text-[#77736D]">
                  Each photo displays whether it is seller-declared original, AI-modified, AI-generated, or unverified.
                </p>
              </div>
              <div className="rounded-xl bg-[#F8F7F3] p-4 border border-[#E4E0D8] space-y-1">
                <p className="font-semibold text-[#191919]">Real Buyer Perspectives</p>
                <p className="text-[#77736D]">
                  Verified purchase badges highlight genuine feedback submitted directly by past buyers.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPage('shop')}
              className="rounded-full bg-[#191919] px-6 py-3 text-xs font-semibold text-white hover:bg-[#A85D35]"
            >
              Browse the Collection
            </button>
          </div>
        )}
      </main>

      {/* Editorial Footer */}
      <footer className="border-t border-[#E4E0D8] bg-[#EEECE5] mt-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-12 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="space-y-2.5">
            <p className="font-serif text-lg font-semibold text-[#191919]">Catalog Genius</p>
            <p className="text-[#77736D] leading-relaxed">
              Editorial online flagship blending curated product storytelling with transparent AI image disclosures.
            </p>
          </div>

          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wider text-[11px] text-[#191919]">
              Customer Support
            </p>
            <ul className="space-y-1.5 text-[#77736D]">
              <li>
                <button type="button" onClick={() => setPage('account')} className="hover:text-[#191919]">
                  Track Your Order
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setPolicyModal('shipping')} className="hover:text-[#191919]">
                  Shipping &amp; Returns
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setPage('about')} className="hover:text-[#191919]">
                  About Brand &amp; Disclosure
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="font-semibold uppercase tracking-wider text-[11px] text-[#191919]">
              Policies &amp; Community
            </p>
            <ul className="space-y-1.5 text-[#77736D]">
              <li>
                <button type="button" onClick={() => setPolicyModal('privacy')} className="hover:text-[#191919]">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button type="button" onClick={() => setPolicyModal('terms')} className="hover:text-[#191919]">
                  Terms &amp; Conditions
                </button>
              </li>
              <li>Instagram · Pinterest · Editorial Journal</li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <p className="font-semibold uppercase tracking-wider text-[11px] text-[#191919]">
              Fulfillment &amp; Accepted Methods
            </p>
            <div className="flex flex-wrap gap-2 text-[11px] font-medium text-[#191919]">
              <span className="inline-flex items-center gap-1 rounded border border-[#E4E0D8] bg-white px-2.5 py-1">
                <Truck className="h-3 w-3 text-[#38845A]" /> Tracked Courier
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[#E4E0D8] bg-white px-2.5 py-1">
                <CreditCard className="h-3 w-3 text-[#A85D35]" /> Pay on Delivery / Invoice
              </span>
            </div>
          </div>
        </div>
        <div className="border-t border-[#E4E0D8] py-4 text-center text-[11px] text-[#77736D]">
          © {new Date().getFullYear()} Catalog Genius. Discover. Explore. Experience. Shop.
        </div>
      </footer>

      {/* Quick View Modal */}
      {quickViewProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#191919]/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setQuickViewProduct(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#E4E0D8] bg-[#F8F7F3] shadow-elevated grid grid-cols-1 sm:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:col-span-5 bg-[#EEECE5] p-6 flex items-center justify-center">
              {quickViewProduct.images[0] ? (
                <img
                  src={quickViewProduct.images[0].url}
                  alt={quickViewProduct.generatedTitle}
                  className="max-h-56 w-full object-contain"
                />
              ) : (
                <span className="text-xs text-[#77736D]">No photo</span>
              )}
            </div>
            <div className="sm:col-span-7 bg-white p-6 space-y-4">
              <div className="flex justify-between items-start gap-2">
                <h3 className="font-serif text-xl font-semibold text-[#191919]">
                  {quickViewProduct.generatedTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setQuickViewProduct(null)}
                  aria-label="Close quick view"
                >
                  <X className="h-4 w-4 text-[#77736D]" />
                </button>
              </div>
              <p className="text-base font-semibold text-[#191919]">
                {formatCents(getPriceCents(quickViewProduct))}
              </p>
              <p className="line-clamp-3 text-xs leading-relaxed text-[#77736D]">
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
                  className="flex-1 rounded-xl bg-[#191919] py-2.5 text-xs font-semibold text-white hover:bg-[#A85D35] disabled:bg-[#E4E0D8]"
                >
                  Add to Bag
                </button>
                <button
                  type="button"
                  onClick={() => openProductDetail(quickViewProduct)}
                  className="rounded-xl border border-[#E4E0D8] px-4 py-2.5 text-xs font-semibold text-[#191919] hover:bg-[#EEECE5]"
                >
                  Full Details
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Simple Policy Modal */}
      {policyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#191919]/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPolicyModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#E4E0D8] bg-white p-6 space-y-3 shadow-elevated"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold text-[#191919] capitalize">
                {policyModal === 'shipping'
                  ? 'Shipping & Returns'
                  : policyModal === 'privacy'
                  ? 'Privacy Policy'
                  : 'Terms & Conditions'}
              </h3>
              <button type="button" onClick={() => setPolicyModal(null)} aria-label="Close policy">
                <X className="h-4 w-4 text-[#77736D]" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#77736D]">
              {policyModal === 'shipping'
                ? 'Orders dispatch within 24–48 business hours. Complimentary standard shipping applies on orders over ₹2,999. Unused items in original packaging are eligible for a 14-day return.'
                : policyModal === 'privacy'
                ? 'Catalog Genius stores only your account username, display name, and order delivery details required to fulfill your purchases. No external ad tracking cookies are used.'
                : 'Product photography carries per-image AI transparency metadata to clearly communicate origin disclosures. Availability reflects live stored inventory.'}
            </p>
          </div>
        </div>
      )}

      {/* Interactive Cart & Multi-step Checkout Drawer */}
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

      {/* Image Disclosure Explanation Modal */}
      <ImageDisclosureModal
        isOpen={Boolean(disclosureTarget)}
        onClose={() => setDisclosureTarget(null)}
        productId={disclosureTarget?.productId || ''}
        productTitle={disclosureTarget?.productTitle || ''}
        image={disclosureTarget?.image || null}
      />

      {/* AI Shopping Assistant Chatbot */}
      <CustomerAssistantWidget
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
