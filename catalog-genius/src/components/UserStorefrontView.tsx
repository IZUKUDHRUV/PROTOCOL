import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  CheckCircle2,
  Globe,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  RotateCcw,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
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
import { Eyebrow, PillButton } from './ui/editorial';
import { AccountAndWishlistView } from './storefront/AccountAndWishlistView';
import { CartAndCheckoutDrawer, CartEntry, cartKey, CheckoutPayload, toOrderItems } from './storefront/CartAndCheckoutDrawer';
import { EditorialProductCard } from './storefront/EditorialProductCard';
import { HeroSpotlightCard } from './storefront/HeroSpotlightCard';
import { ProductDetailPage } from './storefront/ProductDetailPage';
import { ProvenanceLedgerView } from './storefront/ProvenanceLedgerView';
import { StorefrontHeader, StorefrontNavLink } from './storefront/StorefrontHeader';
import {
  DEFAULT_STOREFRONT_DESIGN,
  StorefrontDesign,
  StorefrontDesignProvider,
  StorefrontPreviewState,
  StorefrontSection,
  storefrontStyle,
} from './storefront/storefrontDesign';
import {
  CartChoice,
  extractAttributeValue,
  getPriceCents,
  getReviewStats,
  getSellable,
  SavedAddress,
} from './storefront/storefrontHelpers';

import { loadBag, productIdFromPath, productPath, saveBag } from './storefront/storefrontSession';
import { isStorefrontPreview } from './storefront/useStorefrontPreview';

interface UserStorefrontViewProps {
  user: AuthUser;
  products: ProductListing[];
  orders: Order[];
  onOrderPlaced: (order: Order) => void;
  onLogout?: () => void;
  onToast: (msg: string) => void;
  design?: StorefrontDesign;
  /** Set by the storefront builder to open a section. A new object opens it again. */
  focus?: { section: StorefrontSection } | null;
  onPreviewState?: (state: StorefrontPreviewState) => void;
}

type StorefrontPage = 'home' | 'shop' | 'product' | 'wishlist' | 'account' | 'ledger' | 'about';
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

const linkedProductId = () => (isStorefrontPreview ? null : productIdFromPath(window.location.pathname));

export const UserStorefrontView: React.FC<UserStorefrontViewProps> = ({
  user,
  products,
  orders,
  onOrderPlaced,
  onLogout,
  onToast,
  design = DEFAULT_STOREFRONT_DESIGN,
  focus = null,
  onPreviewState,
}) => {
  const [page, setPage] = useState<StorefrontPage>(() => (linkedProductId() ? 'product' : 'home'));
  const [selectedProductId, setSelectedProductId] = useState<string | null>(linkedProductId);
  const [quickViewProduct, setQuickViewProduct] = useState<ProductListing | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [heroIdx, setHeroIdx] = useState(0);

  // Catalog filters & sorting
  const [search, setSearch] = useState('');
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
  const [cart, setCart] = useState<CartEntry[]>(() => (isStorefrontPreview ? [] : loadBag(user.username, products)));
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
  const footerRef = useRef<HTMLElement>(null);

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

  useEffect(() => {
    // Without products there is nothing to match the saved bag with, so it is left as it is.
    if (isStorefrontPreview || products.length === 0) return;
    saveBag(user.username, cart.map(({ product, ...line }) => ({ ...line, productId: product.id })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, user.username]);

  // The address follows the page, so that a product can be shared and Back works.
  useEffect(() => {
    if (isStorefrontPreview) return;
    const path = page === 'product' && selectedProductId ? productPath(selectedProductId) : '/';
    const { state } = window.history;
    if (window.location.pathname === path && state?.page === page) return;
    const method = state?.page ? 'pushState' : 'replaceState';
    window.history[method]({ page }, '', path);
  }, [page, selectedProductId]);

  useEffect(() => {
    if (isStorefrontPreview) return;
    const follow = (event: PopStateEvent) => {
      const id = linkedProductId();
      setSelectedProductId(id);
      setPage(id ? 'product' : event.state?.page || 'home');
    };
    window.addEventListener('popstate', follow);
    return () => window.removeEventListener('popstate', follow);
  }, []);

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

      const stock = p.stockQty ?? 0;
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
      if (sortBy === 'newest') return 0; // The list already comes newest first.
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

  const addToCart = (product: ProductListing, qty = 1, choice: CartChoice = {}, openDrawer = false) => {
    if (product.variants?.length && !choice.variantId) {
      openProductDetail(product);
      onToast('Choose an option first.');
      return;
    }
    const { stock } = getSellable(product, choice.variantId);
    if (stock <= 0) {
      onToast('This item is currently sold out.');
      return;
    }

    const key = cartKey({ product, ...choice });
    const inBag = cart.find((c) => cartKey(c) === key)?.quantity || 0;
    if (inBag >= stock) {
      onToast(`Maximum available stock (${stock}) already in bag.`);
      return;
    }
    setCart((prev) =>
      prev.some((c) => cartKey(c) === key)
        ? prev.map((c) => (cartKey(c) === key ? { ...c, product, quantity: Math.min(stock, c.quantity + qty) } : c))
        : [...prev, { product, quantity: Math.min(stock, Math.max(1, qty)), ...choice }]
    );

    onToast(`Added "${product.generatedTitle.slice(0, 32)}" to bag.`);
    if (openDrawer) setIsCartOpen(true);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) =>
          cartKey(c) === key ? { ...c, quantity: Math.min(getSellable(c.product, c.variantId).stock, c.quantity + delta) } : c
        )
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

  const handlePlaceOrder = async (payload: CheckoutPayload): Promise<boolean> => {
    setCheckoutError(null);
    setIsCheckingOut(true);
    try {
      const order = await api.placeOrder({
        ...payload,
        items: toOrderItems(cart),
        autoFulfill: true,
      });
      setCart([]);
      setIsCartOpen(false);
      setPage('account');
      onOrderPlaced(order);
      onToast(`Order ${order.id} confirmed.`);
      return true;
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout failed.');
      return false;
    } finally {
      setIsCheckingOut(false);
    }
  };

  const cartCount = cart.reduce((sum, c) => sum + c.quantity, 0);
  const selectedProduct = useMemo(
    () => (selectedProductId ? publishedProducts.find((p) => p.id === selectedProductId) || null : null),
    [publishedProducts, selectedProductId]
  );

  const heroProduct = heroSlides.length > 0 ? heroSlides[heroIdx % heroSlides.length] : null;
  const shownProductId = (page === 'product' ? selectedProduct?.id : heroProduct?.id) || null;

  useEffect(() => {
    onPreviewState?.({ page, productId: shownProductId });
  }, [onPreviewState, page, shownProductId]);

  const goHome = () => {
    setPage('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!focus) return;
    if (focus.section === 'header' || focus.section === 'hero') goHome();
    else if (focus.section === 'product' && heroProduct) openProductDetail(heroProduct);
    else if (focus.section === 'ledger') {
      setPage('ledger');
      window.scrollTo({ top: 0 });
    } else if (focus.section === 'footer') footerRef.current?.scrollIntoView({ behavior: 'smooth' });
    // Runs only when the builder asks for a section.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  // "Audio" when the catalog has an audio category, otherwise the largest category.
  const hasAudio = publishedProducts.some((p) => /\baudio\b/i.test(p.generatedCategory));
  const topCategory = [...categories].sort((a, b) => b.count - a.count)[0]?.name;
  const navLinks: StorefrontNavLink[] = [
    {
      label: 'All Collections',
      active: page === 'shop' && !search && categoryFilter === 'all',
      onClick: () => {
        clearAllFilters();
        setPage('shop');
      },
    },
  ];
  if (hasAudio || topCategory) {
    navLinks.push({
      label: hasAudio ? 'Audio' : topCategory,
      active: page === 'shop' && (hasAudio ? /^audio$/i.test(search) : categoryFilter === topCategory),
      onClick: () => {
        clearAllFilters();
        if (hasAudio) setSearch('Audio');
        else setCategoryFilter(topCategory);
        setPage('shop');
      },
    });
  }
  if (design.badges.ledgerSeal) {
    navLinks.push({ label: 'Ledger', active: page === 'ledger', onClick: () => setPage('ledger') });
  }

  const featuredCollection = publishedProducts.slice(0, 4);
  const newArrivals = publishedProducts.slice(0, 4); // The list comes newest first.
  const bestSellers = [...publishedProducts]
    .sort((a, b) => (orderCountByProduct[b.id] || 0) - (orderCountByProduct[a.id] || 0))
    .slice(0, 4);

  return (
    <StorefrontDesignProvider value={design}>
    <div
      className={`flex min-h-[100dvh] flex-col bg-canvas font-sans text-espresso ${
        design.palette === 'warm-evening' ? 'dark' : ''
      }`}
      style={storefrontStyle(design)}
    >
      <StorefrontHeader
        links={navLinks}
        cartCount={cartCount}
        wishlistCount={wishlistIds.length}
        search={search}
        suggestions={smartSuggestions}
        recentSearches={recentSearches}
        onSearchChange={setSearch}
        onSearchSubmit={(term) => {
          setSearch(term);
          recordSearchTerm(term);
          setCatalogPage(1);
          setPage('shop');
        }}
        onSelectProduct={(p) => {
          recordSearchTerm(p.generatedTitle);
          openProductDetail(p);
        }}
        onHome={goHome}
        onOpenMenu={() => setMobileMenuOpen(true)}
        onOpenBag={() => setIsCartOpen(true)}
        onOpenWishlist={() => setPage('wishlist')}
        onOpenAccount={() => setPage('account')}
        onLogout={onLogout}
      />

      {/* Mobile Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-overlay/50" onClick={() => setMobileMenuOpen(false)} />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2 }}
              className="relative z-10 flex w-72 max-w-[82vw] flex-col border-r border-line bg-canvas p-6 space-y-6"
            >
              <div className="flex items-center justify-between border-b border-line pb-4">
                <span className="font-serif text-2xl font-medium tracking-tight">
                  {design.wordmark}</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5 text-espresso" />
                </button>
              </div>
              <nav className="flex flex-col text-sm">
                {[
                  { label: 'Home', action: () => setPage('home') },
                  {
                    label: 'Shop all',
                    action: () => {
                      clearAllFilters();
                      setPage('shop');
                    },
                  },
                  {
                    label: 'New arrivals',
                    action: () => {
                      setSortBy('newest');
                      setPage('shop');
                    },
                  },
                  {
                    label: 'Best sellers',
                    action: () => {
                      setSortBy('popularity');
                      setPage('shop');
                    },
                  },
                  { label: `Wishlist (${wishlistIds.length})`, action: () => setPage('wishlist') },
                  { label: `Account & orders (${orders.length})`, action: () => setPage('account') },
                  ...(design.badges.ledgerSeal
                    ? [{ label: 'Ledger', action: () => setPage('ledger') }]
                    : []),
                  { label: 'About', action: () => setPage('about') },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      item.action();
                      setMobileMenuOpen(false);
                    }}
                    className="py-3 text-left border-b border-line text-espresso"
                  >
                    {item.label}
                  </button>
                ))}
              </nav>
              <div className="flex items-center justify-between border-b border-line pb-3">
                <span className="text-[11px] font-medium uppercase tracking-widest text-muted">
                  Appearance
                </span>
                <ThemeToggle />
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="mt-auto inline-flex items-center justify-center gap-2 rounded-full border border-line py-2.5 text-xs font-medium text-muted"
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
            <section className="border-b border-line">
              <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-10 px-4 py-14 sm:px-8 sm:py-16 lg:grid-cols-12 lg:gap-14 lg:py-20">
                <motion.div
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-6 lg:col-span-6"
                >
                  <Eyebrow rule>
                    {heroProduct?.generatedCategory.split('>')[0]?.trim() || 'The collection'} — Curated &amp;
                    Certified
                  </Eyebrow>
                  <h1 className="text-5xl font-normal leading-[1.05] sm:text-6xl lg:text-7xl">
                    Curated Products, Verified by AI.
                  </h1>
                  <p className="max-w-md text-base leading-relaxed text-muted">
                    Studio-grade product photography, with the origin of every image on record.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <PillButton
                      variant="primary"
                      size="lg"
                      onClick={() => {
                        clearAllFilters();
                        setPage('shop');
                      }}
                    >
                      Shop Collection →
                    </PillButton>
                    <PillButton
                      size="lg"
                      onClick={() => collectionRef.current?.scrollIntoView({ behavior: 'smooth' })}
                    >
                      Explore Featured →
                    </PillButton>
                  </div>
                </motion.div>

                <div className="lg:col-span-6">
                  <HeroSpotlightCard
                    slides={heroSlides}
                    activeIdx={heroIdx}
                    onChangeIdx={setHeroIdx}
                    onViewProduct={openProductDetail}
                    onAddToBag={(item) => addToCart(item, 1, undefined, false)}
                    onOpenDisclosure={(prod, img) =>
                      setDisclosureTarget({
                        productId: prod.id,
                        productTitle: prod.generatedTitle,
                        image: img,
                      })
                    }
                  />
                </div>
              </div>
            </section>

            {design.badges.contentVerified && (
              <div className="border-b border-line bg-surface px-4 py-3.5">
                <p className="eyebrow flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-center">
                  <span>Content-verified imagery</span>
                  <span className="text-gold" aria-hidden="true">•</span>
                  <span>360° multi-angle turntable</span>
                  <span className="text-gold" aria-hidden="true">•</span>
                  <span>Shopify &amp; WooCommerce ready</span>
                </p>
              </div>
            )}

            {/* 3. Trust & Value Proposition Strip */}
            <section className="border-b border-line bg-canvas">
              <div className="mx-auto max-w-7xl px-4 sm:px-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-line">
                {[
                  {
                    Icon: Sparkles,
                    title: 'Premium quality',
                    sub: 'Top-tier materials',
                  },
                  {
                    Icon: Globe,
                    title: 'Worldwide shipping',
                    sub: 'Fast & secure delivery',
                  },
                  {
                    Icon: Lock,
                    title: 'Secure payment',
                    sub: '100% protected',
                  },
                  {
                    Icon: RotateCcw,
                    title: 'Easy returns',
                    sub: '14-day returns',
                  },
                ].map(({ Icon, title, sub }) => (
                  <div key={title} className="flex items-center gap-4 py-7 sm:px-6 first:pl-0">
                    <Icon className="h-5 w-5 text-espresso shrink-0" strokeWidth={1.5} />
                    <div>
                      <p className="text-sm font-medium text-espresso">
                        {title}
                      </p>
                      <p className="mt-0.5 text-xs text-muted">{sub}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* 4. FEATURED COLLECTION (4-Column Grid) */}
            <section ref={collectionRef} className="mx-auto max-w-7xl px-4 sm:px-8 py-14 space-y-8">
              <div className="flex items-center justify-between border-b border-line pb-4">
                <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                  Featured collection
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    clearAllFilters();
                    setPage('shop');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-espresso transition"
                >
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {featuredCollection.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line bg-surface py-16 text-center text-xs uppercase tracking-widest text-muted">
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
                <div className="flex items-center justify-between border-b border-line pb-4">
                  <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                    New arrivals
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('newest');
                      setPage('shop');
                    }}
                    className="text-xs font-medium text-muted hover:text-espresso transition"
                  >
                    Browse newest →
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
                <div className="flex items-center justify-between border-b border-line pb-4">
                  <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                    Best sellers
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSortBy('popularity');
                      setPage('shop');
                    }}
                    className="text-xs font-medium text-muted hover:text-espresso transition"
                  >
                    Most popular →
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                  {bestSellers.map((p) => (
                    <EditorialProductCard
                      key={`best-${p.id}`}
                      product={p}
                      reviews={reviewsByProduct[p.id]}
                      badgeText={(p.stockQty ?? 0) <= 3 && (p.stockQty ?? 0) > 0 ? 'Limited' : 'Best'}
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
                <div className="border-b border-line pb-4">
                  <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                    What buyers say
                  </h2>
                </div>
                <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                  {realTestimonials.map(({ review, productTitle, product }) => (
                    <div
                      key={review.id}
                      className="rounded-xl border border-line bg-surface p-5 flex flex-col justify-between space-y-3"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star
                              key={s}
                              className={`h-3 w-3 ${
                                s <= review.rating ? 'fill-gold text-gold' : 'text-line-strong'
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-xs leading-relaxed text-espresso">“{review.comment}”</p>
                      </div>
                      <div className="border-t border-line pt-3 flex items-center justify-between text-[11px] uppercase tracking-widest">
                        <span className="font-medium text-espresso">{review.displayName}</span>
                        <button
                          type="button"
                          onClick={() => openProductDetail(product)}
                          className="truncate max-w-[140px] text-muted hover:text-espresso"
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
            <section className="border-t border-line bg-canvas">
              <div className="mx-auto max-w-7xl px-4 sm:px-8 py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div>
                  <h2 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                    Join the inner circle
                  </h2>
                  <p className="mt-1 text-xs text-muted">
                    Exclusive drops, early access, and more.
                  </p>
                </div>

                {newsletterSubscribed ? (
                  <div className="rounded-xl inline-flex items-center gap-2 border border-line bg-surface px-5 py-3 text-xs font-medium uppercase tracking-widest text-success">
                    <CheckCircle2 className="h-4 w-4" />
                    Subscribed ({newsletterEmail})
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
                      className="flex-1 min-w-0 rounded-lg border border-line bg-paper px-4 py-3 text-xs text-espresso placeholder:text-muted focus:border-espresso focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="shrink-0 rounded-full border border-l-0 border-line bg-sandstone px-5 py-3 text-xs font-medium text-espresso hover:bg-terracotta hover:text-white transition"
                    >
                      Subscribe →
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
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
                  The complete collection
                </p>
                <h1 className="mt-1 font-serif text-4xl sm:text-5xl text-espresso font-medium tracking-tight">
                  All products ({filteredCatalog.length})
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
                  className="rounded-lg border border-line bg-paper px-3.5 py-2 text-xs font-medium text-espresso"
                >
                  <option value="featured">Sort: Featured</option>
                  <option value="newest">Sort: Newest</option>
                  <option value="popularity">Sort: Popularity</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                </select>

                <div className="inline-flex rounded-xl border border-line bg-surface p-1">
                  <button
                    type="button"
                    onClick={() => setCatalogView('grid')}
                    aria-label="Grid view"
                    className={`rounded-full p-1.5 transition ${
                      catalogView === 'grid'
                        ? 'bg-sandstone text-espresso'
                        : 'text-muted hover:text-espresso'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogView('list')}
                    aria-label="List view"
                    className={`rounded-full p-1.5 transition ${
                      catalogView === 'list'
                        ? 'bg-sandstone text-espresso'
                        : 'text-muted hover:text-espresso'
                    }`}
                  >
                    <List className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Filters Panel */}
            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setCatalogPage(1);
                    }}
                    placeholder="Keyword, tag or category"
                    className="w-full rounded-lg border border-line bg-paper py-2 pl-8 pr-3 text-xs text-espresso placeholder:text-muted focus:border-espresso focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setCatalogPage(1);
                  }}
                  className="rounded-lg border border-line bg-paper px-3 py-2 text-xs text-espresso"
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
                  className="rounded-lg border border-line bg-paper px-3 py-2 text-xs text-espresso"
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
                  className="rounded-lg border border-line bg-paper px-3 py-2 text-xs text-espresso"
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
                  className="rounded-lg border border-line bg-paper px-3 py-2 text-xs text-espresso"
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
                      className="rounded-lg border border-line bg-paper px-3 py-1.5 text-xs text-espresso"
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
                      className="rounded-lg border border-line bg-paper px-3 py-1.5 text-xs text-espresso"
                    >
                      <option value={0}>Any Rating</option>
                      <option value={4}>4+ Stars</option>
                      <option value={4.5}>4.5+ Stars</option>
                    </select>
                  )}
                </div>
              )}

              {activeFilterChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line">
                  {activeFilterChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => {
                        chip.clear();
                        setCatalogPage(1);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sandstone px-3 py-1 text-xs font-medium text-espresso hover:border-line-strong"
                    >
                      <span>{chip.label}</span>
                      <X className="h-3 w-3 text-muted" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="text-xs font-medium text-espresso hover:underline ml-1"
                  >
                    Clear all
                  </button>
                </div>
              )}
            </div>

            {pagedCatalog.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line bg-surface py-16 text-center space-y-3">
                <ShoppingBag className="mx-auto h-7 w-7 text-muted" />
                <p className="text-xs font-medium uppercase tracking-widest text-espresso">
                  No products match these filters
                </p>
                {activeFilterChips.length > 0 && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="rounded-full border border-terracotta bg-terracotta px-5 py-2 text-xs font-medium text-white"
                  >
                    Reset filters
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
              <div className="rounded-xl flex items-center justify-between border border-line bg-surface px-4 py-3 text-xs text-muted">
                <span className="tabular-nums text-[11px]">
                  Page {safeCatalogPage} / {totalCatalogPages} ({filteredCatalog.length} items)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={safeCatalogPage <= 1}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    className="rounded-full border border-line px-3 py-1 text-xs text-espresso disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={safeCatalogPage >= totalCatalogPages}
                    onClick={() => setCatalogPage((p) => Math.min(totalCatalogPages, p + 1))}
                    className="rounded-full border border-line px-3 py-1 text-xs text-espresso disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= PRODUCT DETAILS PAGE ================= */}
        {page === 'product' && !selectedProduct && (
          <div className="mx-auto max-w-7xl space-y-4 px-4 py-24 text-center sm:px-8">
            <p className="font-serif text-2xl text-espresso">This product is no longer available.</p>
            <button type="button" onClick={() => setPage('shop')} className="text-sm font-medium text-terracotta hover:underline">
              Browse all products
            </button>
          </div>
        )}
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

        {page === 'ledger' && (
          <ProvenanceLedgerView
            products={publishedProducts}
            onOpenProduct={openProductDetail}
            onOpenDisclosure={(prod, img) =>
              setDisclosureTarget({
                productId: prod.id,
                productTitle: prod.generatedTitle,
                image: img,
              })
            }
          />
        )}

        {/* ================= ABOUT ================= */}
        {page === 'about' && (
          <div className="mx-auto max-w-3xl px-4 sm:px-8 py-12">
            <div className="rounded-xl border border-line bg-surface p-8 sm:p-12 space-y-6">
              <p className="text-[11px] font-medium uppercase tracking-widest text-muted">
                Our philosophy
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl text-espresso font-medium tracking-tight">
                Radical transparency in every frame
              </h1>
              <p className="text-sm leading-relaxed text-muted">
                Every photograph in this store carries its own disclosure. Check where an image came from before you buy.
              </p>
              <button
                type="button"
                onClick={() => setPage('shop')}
                className="rounded-full border border-terracotta bg-terracotta px-6 py-3 text-xs font-medium text-white hover:bg-terracotta-hover hover:border-terracotta-hover transition"
              >
                Shop collection →
              </button>
            </div>
          </div>
        )}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer ref={footerRef} className="border-t border-line bg-canvas text-muted">
        <div className="mx-auto max-w-7xl px-4 sm:px-8 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 text-[13px]">
          <div className="flex flex-wrap items-center gap-6">
            <span className="font-serif text-lg text-espresso font-medium tracking-tight">{design.wordmark}</span>
            <button type="button" onClick={() => setPage('about')} className="hover:text-espresso">
              About
            </button>
            <button type="button" onClick={() => setPage('account')} className="hover:text-espresso">
              Track Order
            </button>
            <button type="button" onClick={() => setPolicyModal('shipping')} className="hover:text-espresso">
              Shipping &amp; Returns
            </button>
            <button type="button" onClick={() => setPolicyModal('privacy')} className="hover:text-espresso">
              Privacy
            </button>
            <button type="button" onClick={() => setPolicyModal('terms')} className="hover:text-espresso">
              Terms
            </button>
          </div>
          <p className="tabular-nums text-[10px]">
            © {new Date().getFullYear()} {design.wordmark}
          </p>
        </div>
      </footer>

      {/* Quick View Modal */}
      {quickViewProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setQuickViewProduct(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-line bg-canvas shadow-lift grid grid-cols-1 sm:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:col-span-5 bg-sandstone p-6 flex items-center justify-center">
              {quickViewProduct.images[0] ? (
                <img
                  src={quickViewProduct.images[0].url}
                  alt={quickViewProduct.generatedTitle}
                  className="max-h-56 w-full object-contain"
                />
              ) : (
                <span className="text-xs text-muted">No photo</span>
              )}
            </div>
            <div className="sm:col-span-7 bg-surface p-6 space-y-4">
              <div className="flex justify-between items-start gap-2">
                <h3 className="font-serif text-2xl text-espresso font-medium tracking-tight">
                  {quickViewProduct.generatedTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setQuickViewProduct(null)}
                  aria-label="Close quick view"
                >
                  <X className="h-4 w-4 text-muted hover:text-espresso" />
                </button>
              </div>
              <p className="tabular-nums text-base font-medium text-espresso">
                {formatCents(getPriceCents(quickViewProduct))}
              </p>
              <p className="line-clamp-3 text-xs leading-relaxed text-muted">
                {quickViewProduct.generatedDescription}
              </p>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={(quickViewProduct.stockQty ?? 0) <= 0}
                  onClick={() => {
                    addToCart(quickViewProduct, 1, undefined, true);
                    setQuickViewProduct(null);
                  }}
                  className="flex-1 rounded-full border border-line-strong bg-sandstone py-2.5 text-xs font-medium text-espresso disabled:opacity-40"
                >
                  Add to bag
                </button>
                <button
                  type="button"
                  onClick={() => openProductDetail(quickViewProduct)}
                  className="rounded-full border border-line px-4 py-2.5 text-xs font-medium text-espresso hover:border-line-strong"
                >
                  Details
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Policy Modal */}
      {policyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/50 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPolicyModal(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-line bg-surface p-6 space-y-3 shadow-lift"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="font-serif text-lg text-espresso font-medium tracking-tight">
                {policyModal === 'shipping'
                  ? 'Shipping & Returns'
                  : policyModal === 'privacy'
                  ? 'Privacy Policy'
                  : 'Terms & Conditions'}
              </h3>
              <button type="button" onClick={() => setPolicyModal(null)} aria-label="Close policy">
                <X className="h-4 w-4 text-muted" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-muted">
              {policyModal === 'shipping'
                ? 'Orders dispatch within 24–48 business hours. Your bag shows the shipping price and when delivery is free. Unused items in original packaging are eligible for 14-day returns.'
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
    </StorefrontDesignProvider>
  );
};
