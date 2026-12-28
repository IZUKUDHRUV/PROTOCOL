import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

export type ThemeMode = 'dark' | 'light';
export type ThemePreference = 'dark' | 'light' | 'system';

const STORAGE_KEY = 'cg_theme_pref';
const LEGACY_KEY = 'cg_theme_mode';
const THEME_EVENT = 'cg-theme-change';

export function resolveEffectiveTheme(pref: ThemePreference): ThemeMode {
  if (pref === 'system') {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    return 'dark';
  }
  return pref;
}

export function getInitialThemePref(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const saved =
      window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'system';
}

export function applyThemeToDom(pref: ThemePreference) {
  if (typeof document === 'undefined') return;
  const mode = resolveEffectiveTheme(pref);
  const root = document.documentElement;
  root.classList.toggle('light', mode === 'light');
  root.classList.toggle('dark', mode === 'dark');
  root.style.colorScheme = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', mode === 'light' ? '#F7F8FA' : '#0A0A0A');
  }
}

export function useThemeMode() {
  const [preference, setPreferenceState] = useState<ThemePreference>(getInitialThemePref);
  const theme = resolveEffectiveTheme(preference);

  useEffect(() => {
    applyThemeToDom(preference);
    const onSync = (e: Event) => {
      const next = (e as CustomEvent<ThemePreference>).detail;
      if (next === 'light' || next === 'dark' || next === 'system') {
        setPreferenceState(next);
        applyThemeToDom(next);
      }
    };
    const mql =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: light)')
        : null;
    const onMediaChange = () => {
      if (preference === 'system') applyThemeToDom('system');
    };
    window.addEventListener(THEME_EVENT, onSync);
    mql?.addEventListener?.('change', onMediaChange);
    return () => {
      window.removeEventListener(THEME_EVENT, onSync);
      mql?.removeEventListener?.('change', onMediaChange);
    };
  }, [preference]);

  const commitTheme = (next: ThemePreference) => {
    setPreferenceState(next);
    applyThemeToDom(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      window.localStorage.setItem(LEGACY_KEY, resolveEffectiveTheme(next));
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent<ThemePreference>(THEME_EVENT, { detail: next }));
  };

  const setTheme = (next: ThemePreference, origin?: { x: number; y: number }) => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    if (
      !prefersReduced &&
      origin &&
      typeof doc.startViewTransition === 'function'
    ) {
      const x = origin.x;
      const y = origin.y;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      const transition = doc.startViewTransition(() => {
        commitTheme(next);
      });
      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 450,
              easing: 'ease-in-out',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {});
      return;
    }

    commitTheme(next);
  };

  const toggleTheme = (e?: React.MouseEvent<HTMLElement>) => {
    const next: ThemePreference = theme === 'light' ? 'dark' : 'light';
    if (e && e.currentTarget) {
      const rect = e.currentTarget.getBoundingClientRect();
      setTheme(next, {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      return;
    }
    setTheme(next);
  };

  return { theme, preference, setTheme, toggleTheme };
}

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ compact = false, className = '' }) => {
  const { theme, toggleTheme } = useThemeMode();
  const isLight = theme === 'light';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
      title={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
      className={`cg-btn inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-[var(--cg-border-strong)] bg-[var(--cg-surface)] text-[var(--cg-text)] hover:border-[var(--cg-accent)] ${
        compact ? 'h-9 w-9' : 'min-h-[36px] px-3 py-1.5 text-xs font-semibold'
      } ${className}`}
    >
      {isLight ? (
        <Moon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      ) : (
        <Sun className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      )}
      {!compact && <span className="hidden sm:inline">{isLight ? 'Dark' : 'Light'}</span>}
    </button>
  );
};
