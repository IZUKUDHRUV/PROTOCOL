import React, { useState } from 'react';
import { Heart, LogOut, Menu, Search, User } from 'lucide-react';
import { formatCents } from '../../api/client';
import { ProductListing } from '../../types/catalog';
import { ThemeToggle } from '../ThemeToggle';
import { useStorefrontDesign } from './storefrontDesign';
import { getPriceCents } from './storefrontHelpers';

export interface StorefrontNavLink {
  label: string;
  active?: boolean;
  onClick: () => void;
}

interface StorefrontHeaderProps {
  links: StorefrontNavLink[];
  cartCount: number;
  wishlistCount: number;
  search: string;
  suggestions: ProductListing[];
  recentSearches: string[];
  onSearchChange: (value: string) => void;
  onSearchSubmit: (term: string) => void;
  onSelectProduct: (product: ProductListing) => void;
  onHome: () => void;
  onOpenMenu: () => void;
  onOpenBag: () => void;
  onOpenWishlist: () => void;
  onOpenAccount: () => void;
  onLogout?: () => void;
}

const iconButton =
  'cg-btn relative h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-sandstone hover:text-espresso';

export const StorefrontHeader: React.FC<StorefrontHeaderProps> = ({
  links,
  cartCount,
  wishlistCount,
  search,
  suggestions,
  recentSearches,
  onSearchChange,
  onSearchSubmit,
  onSelectProduct,
  onHome,
  onOpenMenu,
  onOpenBag,
  onOpenWishlist,
  onOpenAccount,
  onLogout,
}) => {
  const design = useStorefrontDesign();
  const [searchFocused, setSearchFocused] = useState(false);
  const showRecent = !search.trim() && recentSearches.length > 0;
  const showPanel = searchFocused && (suggestions.length > 0 || showRecent);

  const searchBox = (
    <form
      role="search"
      className="relative w-full"
      onFocus={() => setSearchFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setSearchFocused(false);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        setSearchFocused(false);
        onSearchSubmit(search);
      }}
    >
      <Search
        className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
        aria-hidden="true"
      />
      <input
        type="search"
        aria-label="Search the collection"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Search the collection"
        className="w-full rounded-full border border-line py-2 pl-9 pr-4 text-[13px] focus:border-line-strong"
      />
      {showPanel && (
        <div className="absolute inset-x-0 top-full z-50 mt-2 min-w-[260px] rounded-xl border border-line bg-surface p-3 shadow-lift">
          {suggestions.length > 0 ? (
            <>
              <p className="eyebrow px-2 pb-1.5">Matches</p>
              {suggestions.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSearchFocused(false);
                    onSelectProduct(p);
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-[13px] hover:bg-sandstone"
                >
                  <span className="truncate">{p.generatedTitle}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted">{formatCents(getPriceCents(p))}</span>
                </button>
              ))}
            </>
          ) : (
            <>
              <p className="eyebrow px-2 pb-2">Recent searches</p>
              <div className="flex flex-wrap gap-1.5 px-2 pb-1">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => {
                      setSearchFocused(false);
                      onSearchSubmit(term);
                    }}
                    className="rounded-full border border-line px-2.5 py-1 text-xs hover:border-line-strong"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </form>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-8 lg:gap-8">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open navigation menu"
          className={`${iconButton} inline-flex lg:hidden`}
        >
          <Menu className="h-[18px] w-[18px]" strokeWidth={1.5} />
        </button>

        <button
          type="button"
          onClick={onHome}
          className="min-w-0 truncate rounded font-serif text-base font-medium tracking-tight sm:text-lg"
        >
          {design.wordmark}
        </button>

        <div className="mx-auto hidden w-full max-w-xs md:block">{searchBox}</div>

        <nav aria-label="Storefront" className="hidden items-center gap-6 text-[13px] lg:flex">
          {links.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={link.onClick}
              aria-current={link.active ? 'page' : undefined}
              className={`whitespace-nowrap rounded underline-offset-8 transition ${
                link.active ? 'text-espresso underline decoration-gold' : 'text-muted hover:text-espresso'
              }`}
            >
              {link.label}
            </button>
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0">
          <button
            type="button"
            onClick={onOpenBag}
            aria-label={`Shopping bag (${cartCount} items)`}
            className="cg-btn whitespace-nowrap rounded-full border border-line px-3.5 py-1.5 text-[13px] text-espresso hover:border-line-strong"
          >
            Bag ({cartCount})
          </button>
          <button
            type="button"
            onClick={onOpenWishlist}
            aria-label={`Wishlist (${wishlistCount})`}
            className={`${iconButton} hidden sm:inline-flex`}
          >
            <Heart className="h-[17px] w-[17px]" strokeWidth={1.5} />
            {wishlistCount > 0 && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-terracotta" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label="Account and orders"
            className={`${iconButton} hidden sm:inline-flex`}
          >
            <User className="h-[17px] w-[17px]" strokeWidth={1.5} />
          </button>
          {design.palette === 'warm-editorial' && (
            <ThemeToggle compact className="hidden !border-transparent !bg-transparent sm:inline-flex" />
          )}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className={`${iconButton} hidden sm:inline-flex`}
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
      <div className="border-t border-line px-4 py-2 md:hidden">{searchBox}</div>
    </header>
  );
};
