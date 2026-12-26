import React, { useState } from 'react';
import {
  AlertCircle,
  Camera,
  Eye,
  EyeOff,
  Lock,
  MessageSquareText,
  Package,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  UserPlus,
} from 'lucide-react';
import { api } from '../api/client';
import { AuthUser } from '../types/catalog';
import { ThemeToggle } from './ThemeToggle';

export type LoginPortal = 'user' | 'admin';

interface AuthScreenProps {
  initialPortal?: LoginPortal;
  onAuthenticated: (user: AuthUser) => void;
}

function generateQuickShopperCreds() {
  const suffix = Math.random().toString(36).slice(2, 7);
  const randPass = `Cg!${Math.random().toString(36).slice(2, 10)}`;
  return {
    username: `shopper_${suffix}`,
    password: randPass,
    displayName: `Shopper ${suffix.toUpperCase()}`,
  };
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialPortal = 'user',
  onAuthenticated,
}) => {
  const [portal, setPortal] = useState<LoginPortal>(initialPortal);
  const [userMode, setUserMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const switchPortal = (nextPortal: LoginPortal) => {
    setPortal(nextPortal);
    setError(null);
    setPassword('');
    setConfirmPassword('');
    if (nextPortal === 'admin') {
      setUserMode('login');
      window.history.replaceState(null, '', '/admin');
    } else {
      window.history.replaceState(null, '', '/');
    }
  };

  const handleInstantShopper = async () => {
    if (isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const creds = generateQuickShopperCreds();
      const res = await api.register(creds.username, creds.password, creds.displayName);
      onAuthenticated(res.user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to start instant shopper session.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError('Please enter both username and password.');
      return;
    }

    if (portal === 'user' && userMode === 'register') {
      if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(cleanUsername)) {
        setError('Username must be 3–30 characters using letters, numbers, _, ., or -.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (portal === 'user' && userMode === 'register') {
        const res = await api.register(
          cleanUsername,
          password,
          displayName.trim() || cleanUsername
        );
        onAuthenticated(res.user);
        return;
      }

      const res = await api.login(cleanUsername, password);

      if (portal === 'admin' && res.user.role !== 'admin') {
        await api.logout();
        setError('Access denied: this account does not have Admin privileges.');
        return;
      }

      if (portal === 'user' && res.user.role === 'admin') {
        await api.logout();
        setError(
          'This is an Admin account. Please switch to the Admin Login dashboard above.'
        );
        return;
      }

      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-[100dvh] forma-grid-backdrop text-white flex flex-col justify-center py-6 sm:py-10 px-4 sm:px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto mb-4 flex w-full max-w-5xl justify-end">
        <ThemeToggle />
      </div>
      <div className="mx-auto w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Laptop / Desktop Overview Column */}
        <div className="hidden lg:flex lg:col-span-6 flex-col justify-center space-y-6 pr-6">
          <div className="inline-flex w-fit items-center gap-2 rounded-none border border-[#00D4FF]/40 bg-[#0B1117] px-3.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#00D4FF]">
            <Sparkles className="h-3.5 w-3.5 text-[#00D4FF]" aria-hidden="true" />
            FORMA STOREFRONT · ESALE MERCHANT OS
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-none border border-[#444444] bg-[#121212] text-white">
                <Package className="h-5 w-5" aria-hidden="true" />
              </div>
              <h1 className="font-display text-4xl font-bold uppercase tracking-[0.1em] text-white">
                CATALOG GENIUS
              </h1>
            </div>
            <p className="text-xs leading-relaxed text-[#8E8E93] max-w-md">
              Built for phones, tablets, and laptops. Shoppers inspect individual image origin
              badges, leave verified reviews, and chat with our assistant, while admins curate
              listings and run AI Product Studio.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 max-w-md">
            <div className="flex items-start gap-3 rounded-none border border-[#262626] bg-[#121212] p-3.5">
              <ShieldCheck className="h-5 w-5 shrink-0 text-white mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white">Per-Image AI Transparency</p>
                <p className="text-[11px] text-[#8E8E93]">
                  Every photo carries a clear origin label (AI-generated, AI-modified, Seller-declared, or Unverified).
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-none border border-[#262626] bg-[#121212] p-3.5">
              <Camera className="h-5 w-5 shrink-0 text-white mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white">Unified AI Product Studio</p>
                <p className="text-[11px] text-[#8E8E93]">
                  Create and refine consistent product views while preserving item identity.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-none border border-[#262626] bg-[#121212] p-3.5">
              <MessageSquareText className="h-5 w-5 shrink-0 text-white mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white">Live Storefront &amp; Review AI</p>
                <p className="text-[11px] text-[#8E8E93]">
                  Real customer ratings, verified-buyer badges, and AI support on any screen size.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Auth Card Column */}
        <div className="w-full max-w-md mx-auto lg:col-span-6 space-y-4">
          <div className="flex lg:hidden items-center justify-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-none border border-[#444444] bg-[#121212] text-white">
              <Package className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold uppercase tracking-[0.12em] text-white leading-tight">
                CATALOG GENIUS
              </h1>
              <p className="text-[10px] uppercase tracking-[0.16em] text-[#8E8E93]">Storefront &amp; Admin</p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Select login dashboard"
            className="grid grid-cols-2 gap-1 rounded-none border border-[#262626] bg-[#121212] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'user'}
              onClick={() => switchPortal('user')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-none px-3 text-xs font-semibold uppercase tracking-[0.12em] transition ${
                portal === 'user'
                  ? 'bg-white text-[#0A0A0A]'
                  : 'text-[#8E8E93] hover:text-white'
              }`}
            >
              <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
              User Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'admin'}
              onClick={() => switchPortal('admin')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-none px-3 text-xs font-semibold uppercase tracking-[0.12em] transition ${
                portal === 'admin'
                  ? 'bg-white text-[#0A0A0A]'
                  : 'text-[#8E8E93] hover:text-white'
              }`}
            >
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              Admin Login
            </button>
          </div>

          <div className="rounded-none border border-[#262626] bg-[#121212] p-5 sm:p-7">
            {portal === 'user' ? (
              <>
                <div className="mb-5 grid grid-cols-2 border-b border-[#262626]">
                  <button
                    type="button"
                    onClick={() => {
                      setUserMode('login');
                      setError(null);
                    }}
                    className={`min-h-[44px] pb-2.5 text-xs font-semibold uppercase tracking-[0.12em] transition border-b-2 -mb-px ${
                      userMode === 'login'
                        ? 'border-white text-white'
                        : 'border-transparent text-[#8E8E93] hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMode('register');
                      setError(null);
                    }}
                    className={`min-h-[44px] pb-2.5 text-xs font-semibold uppercase tracking-[0.12em] transition border-b-2 -mb-px ${
                      userMode === 'register'
                        ? 'border-white text-white'
                        : 'border-transparent text-[#8E8E93] hover:text-white'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div className="mb-4">
                  <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">
                    {userMode === 'login' ? 'Shopper Login' : 'Create Shopper Account'}
                  </h2>
                  <p className="mt-1 text-xs text-[#8E8E93]">
                    {userMode === 'login'
                      ? 'Sign in on any phone or laptop to browse, review, and purchase items.'
                      : 'Register once and use your username across phones and computers.'}
                  </p>
                </div>
              </>
            ) : (
              <div className="mb-5 border-b border-[#262626] pb-4">
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-none border border-[#333333] bg-[#0A0A0A] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-white">
                  <ShieldCheck className="h-3.5 w-3.5 text-white" aria-hidden="true" />
                  Restricted Admin Dashboard
                </div>
                <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-white">Admin Panel Login</h2>
                <p className="mt-1 text-xs text-[#8E8E93]">
                  Sign in with administrator credentials to manage listings, AI transparency,
                  customer reviews, users, and orders.
                </p>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2 rounded-none border border-[#522626] bg-[#1F1212] px-3 py-2.5 text-xs font-medium text-[#FCA5A5]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {portal === 'user' && userMode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-display-name"
                    className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A1A1AA]"
                  >
                    Full Name
                  </label>
                  <input
                    id="auth-display-name"
                    type="text"
                    autoComplete="name"
                    enterKeyHint="next"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Jordan Taylor"
                    className="w-full min-h-[44px] rounded-none border border-[#333333] bg-[#0A0A0A] px-3.5 py-2 text-base sm:text-sm text-white placeholder:text-[#77736D] focus:border-white focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-username"
                  className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A1A1AA]"
                >
                  Username
                </label>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E8E93]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-username"
                    type="text"
                    required
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="next"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={portal === 'admin' ? 'Admin username' : 'e.g. alex_shopper'}
                    className="w-full min-h-[44px] rounded-none border border-[#333333] bg-[#0A0A0A] py-2 pl-10 pr-3.5 text-base sm:text-sm text-white placeholder:text-[#77736D] focus:border-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A1A1AA]"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E8E93]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete={
                      portal === 'user' && userMode === 'register'
                        ? 'new-password'
                        : 'current-password'
                    }
                    enterKeyHint={
                      portal === 'user' && userMode === 'register' ? 'next' : 'go'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      portal === 'user' && userMode === 'register'
                        ? 'At least 6 characters'
                        : 'Password'
                    }
                    className="w-full min-h-[44px] rounded-none border border-[#333333] bg-[#0A0A0A] py-2 pl-10 pr-12 text-base sm:text-sm text-white placeholder:text-[#77736D] focus:border-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide secret' : 'Show secret'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-none text-[#8E8E93] hover:text-white"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {portal === 'user' && userMode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-confirm-password"
                    className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A1A1AA]"
                  >
                    Confirm Password
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E8E93]"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-confirm-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      enterKeyHint="go"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full min-h-[44px] rounded-none border border-[#333333] bg-[#0A0A0A] py-2 pl-10 pr-3.5 text-base sm:text-sm text-white placeholder:text-[#77736D] focus:border-white focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="mt-2 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-none border border-white bg-white px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#0A0A0A] transition hover:bg-transparent hover:text-white disabled:opacity-60"
              >
                {portal === 'admin' ? (
                  <>
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {isSubmitting ? 'Signing In…' : 'Sign In to Admin Panel'}
                  </>
                ) : userMode === 'register' ? (
                  <>
                    <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {isSubmitting ? 'Creating Account…' : 'Create Account'}
                  </>
                ) : (
                  <>
                    <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {isSubmitting ? 'Signing In…' : 'Sign In to Storefront'}
                  </>
                )}
              </button>
            </form>

            {portal === 'user' && (
              <div className="mt-5 border-t border-[#262626] pt-4 space-y-2.5">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleInstantShopper}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-none border border-[#444444] bg-[#0A0A0A] px-4 py-2 text-xs font-semibold uppercase tracking-[0.14em] text-white transition hover:border-white hover:bg-[#1A1A1A] disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  1-Tap Instant Shopper Access
                </button>
                <p className="text-center text-[11px] text-[#8E8E93]">
                  Opens a standard shopper session immediately on mobile or desktop without typing.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
