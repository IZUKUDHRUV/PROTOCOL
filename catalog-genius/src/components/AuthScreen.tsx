import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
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
  const [showRecoveryInfo, setShowRecoveryInfo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const switchPortal = (nextPortal: LoginPortal) => {
    setPortal(nextPortal);
    setError(null);
    setSuccessMsg(null);
    setPassword('');
    setConfirmPassword('');
    if (nextPortal === 'admin') {
      setUserMode('login');
      window.history.replaceState(null, '', '/admin');
    } else {
      window.history.replaceState(null, '', '/');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError('Please enter both username/email and password.');
      return;
    }

    if (portal === 'user' && userMode === 'register') {
      if (!/^[a-zA-Z0-9_.@-]{3,40}$/.test(cleanUsername)) {
        setError('Username must be 3–40 characters using letters, numbers, _, ., @, or -.');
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
        setSuccessMsg('Account created. Redirecting to Catalog Genius...');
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
          'This is an Admin account. Please switch to the Admin Workspace tab above.'
        );
        return;
      }

      setSuccessMsg('Signed in successfully.');
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] grid grid-cols-1 lg:grid-cols-2 astryx-shell">
      {/* LEFT PANEL — Modern Account Creation / Login Form */}
      <div className="flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-16">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface)]">
              <Package className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <span className="text-sm font-bold tracking-tight block leading-none">
                Catalog Genius
              </span>
              <span className="text-[11px] text-[var(--astryx-muted)]">
                AI Catalog Automation
              </span>
            </div>
          </div>
          <ThemeToggle />
        </div>

        <div className="mx-auto w-full max-w-md py-8 space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {portal === 'admin'
                ? 'Welcome back, Admin'
                : userMode === 'register'
                ? 'Create your account'
                : 'Sign in to your account'}
            </h1>
            <p className="text-sm text-[var(--astryx-muted)]">
              {portal === 'admin'
                ? 'Access AI Product Studio, Bulk Catalog Automation, MCP tools, and Shopify sync.'
                : userMode === 'register'
                ? 'Create a shopper account to browse verified listings, inspect AI labels, and order.'
                : 'Sign in across desktop or mobile to continue.'}
            </p>
          </div>

          {/* Portal Switcher */}
          <div
            role="tablist"
            aria-label="Select login portal"
            className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface-alt)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'user'}
              onClick={() => switchPortal('user')}
              className={`flex min-h-[40px] items-center justify-center gap-2 rounded-md px-3 text-xs font-semibold transition ${
                portal === 'user'
                  ? 'bg-[var(--astryx-accent)] text-[var(--astryx-accent-fg)] shadow-sm'
                  : 'text-[var(--astryx-muted)] hover:text-[var(--astryx-text)]'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
              Shopper Portal
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'admin'}
              onClick={() => switchPortal('admin')}
              className={`flex min-h-[40px] items-center justify-center gap-2 rounded-md px-3 text-xs font-semibold transition ${
                portal === 'admin'
                  ? 'bg-[var(--astryx-accent)] text-[var(--astryx-accent-fg)] shadow-sm'
                  : 'text-[var(--astryx-muted)] hover:text-[var(--astryx-text)]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Admin Workspace
            </button>
          </div>

          {portal === 'user' && (
            <div className="flex border-b border-[var(--astryx-border)] text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setUserMode('login');
                  setError(null);
                }}
                className={`pb-2.5 pr-5 border-b-2 -mb-px transition ${
                  userMode === 'login'
                    ? 'border-[var(--astryx-accent)] text-[var(--astryx-text)]'
                    : 'border-transparent text-[var(--astryx-muted)]'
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
                className={`pb-2.5 px-5 border-b-2 -mb-px transition ${
                  userMode === 'register'
                    ? 'border-[var(--astryx-accent)] text-[var(--astryx-text)]'
                    : 'border-transparent text-[var(--astryx-muted)]'
                }`}
              >
                Create Account
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-400"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {portal === 'user' && userMode === 'register' && (
              <div>
                <label
                  htmlFor="auth-display-name"
                  className="mb-1.5 block text-xs font-medium"
                >
                  Full Name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Jordan Taylor"
                  className="w-full min-h-[42px] rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface)] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--astryx-accent)]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-username"
                className="mb-1.5 block text-xs font-medium"
              >
                Username or Email
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--astryx-muted)]"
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
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={portal === 'admin' ? 'Admin username' : 'you@example.com or username'}
                  className="w-full min-h-[42px] rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface)] py-2 pl-10 pr-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--astryx-accent)]"
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="auth-password" className="text-xs font-medium">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowRecoveryInfo((v) => !v)}
                  className="text-xs font-medium text-[var(--astryx-muted)] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--astryx-muted)]"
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
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    portal === 'user' && userMode === 'register'
                      ? 'At least 6 characters'
                      : 'Enter your password'
                  }
                  className="w-full min-h-[42px] rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface)] py-2 pl-10 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--astryx-accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-md text-[var(--astryx-muted)] hover:text-[var(--astryx-text)]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {showRecoveryInfo && (
                <p className="mt-2 rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface-alt)] p-2.5 text-[11px] text-[var(--astryx-muted)]">
                  Password recovery emails require an SMTP/OAuth reset provider. Contact your workspace administrator to reset local credentials.
                </p>
              )}
            </div>

            {portal === 'user' && userMode === 'register' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="mb-1.5 block text-xs font-medium"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--astryx-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full min-h-[42px] rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface)] py-2 pl-10 pr-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--astryx-accent)]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[var(--astryx-accent)] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--astryx-accent-fg)] transition hover:opacity-90 disabled:opacity-60"
            >
              {portal === 'admin' ? (
                <>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Signing In…' : 'Sign In to Admin Workspace'}
                </>
              ) : userMode === 'register' ? (
                <>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Creating Account…' : 'Create Account'}
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Signing In…' : 'Sign In'}
                </>
              )}
            </button>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-[var(--astryx-border)]" />
              </div>
              <div className="relative flex justify-center text-[10px] uppercase">
                <span className="bg-[var(--astryx-bg)] px-2 text-[var(--astryx-muted)]">
                  External Sign-In
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled
              title="Google Sign-In requires GOOGLE_CLIENT_ID / OAuth configuration on the backend."
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[var(--astryx-border)] bg-[var(--astryx-surface)] px-4 py-2 text-xs font-medium text-[var(--astryx-muted)] opacity-70 cursor-not-allowed"
            >
              Continue with Google (OAuth not configured)
            </button>
          </form>
        </div>

        <p className="text-[11px] text-[var(--astryx-muted)]">
          Catalog Genius · Per-image AI disclosure &amp; Shopify-ready catalog automation
        </p>
      </div>

      {/* RIGHT PANEL — Curated Visual Panel with Editorial Overlay Card */}
      <div className="keep-dark-pill relative hidden lg:flex flex-col justify-between overflow-hidden border-l border-[var(--astryx-border)] bg-[#15110C] p-12 text-white">
        <div
          className="absolute inset-0 bg-cover bg-center opacity-55"
          style={{
            backgroundImage:
              "url('https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1400&q=80')",
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/30" />

        <div className="relative z-10 inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-black/50 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-widest backdrop-blur-sm">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Astryx Studio · Verified Commerce
        </div>

        <div className="relative z-10 max-w-lg space-y-5">
          <h2 className="text-3xl font-bold leading-tight tracking-tight">
            Turn raw product data into studio-grade, authentic, Shopify-ready catalogs.
          </h2>
          <div className="rounded-xl border border-white/15 bg-black/65 p-5 backdrop-blur-md space-y-2">
            <p className="text-sm font-medium text-white/95">
              “Reference-guided product photography, automated authenticity disclosure, and single-prompt bulk catalog generation in one unified workspace.”
            </p>
            <div className="flex items-center justify-between pt-2 text-xs text-white/70 border-t border-white/10">
              <span>AI Product Studio + MCP Orchestrator</span>
              <span className="font-semibold text-emerald-400">Shopify &amp; CSV Ready</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
