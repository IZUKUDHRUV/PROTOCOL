import React, { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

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
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved =
      window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'dark';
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
    meta.setAttribute('content', mode === 'light' ? '#F8F7F3' : '#0A0A0A');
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

  const setTheme = (next: ThemePreference) => {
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

  const toggleTheme = () => {
    const order: ThemePreference[] = ['dark', 'light', 'system'];
    const idx = order.indexOf(preference);
    setTheme(order[(idx + 1) % order.length]);
  };

  return { theme, preference, setTheme, toggleTheme };
}

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ compact = false, className = '' }) => {
  const { preference, theme, toggleTheme } = useThemeMode();
  const isLight = theme === 'light';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Theme: ${preference}. Switch theme`}
      title={`Theme: ${preference === 'system' ? 'System auto' : preference} (click to cycle Dark / Light / System)`}
      className={`inline-flex items-center justify-center gap-1.5 rounded-none border border-[#333333] bg-[#121212] text-white hover:border-white transition ${
        compact ? 'h-9 w-9' : 'min-h-[38px] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em]'
      } ${className}`}
    >
      {preference === 'system' ? (
        <Monitor className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
      ) : isLight ? (
        <Moon className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <Sun className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
      )}
      {!compact && (
        <span className="hidden sm:inline">
          {preference === 'system' ? 'Auto' : isLight ? 'Light' : 'Dark'}
        </span>
      )}
    </button>
  );
};
