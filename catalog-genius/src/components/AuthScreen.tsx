import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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

const SHOWCASE_SLIDES = [
  {
    badge: 'AI Product Studio',
    headline: 'Turn raw product photos into studio-grade, consistent catalogs.',
    quote:
      'Reference-guided photography preserves shape, colour, logo, and material while keeping every generated image under human approval.',
    tag: 'Gemini 3.1 + Qwen 3.0',
    image:
      'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1400&q=80',
  },
  {
    badge: 'AI Transparency Lab',
    headline: 'Every image carries clear, verifiable origin disclosure.',
    quote:
      'Shoppers inspect per-image AI labels, provenance credentials, and forensic evidence—building real trust on every storefront.',
    tag: '5-Tier Disclosure System',
    image:
      'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1400&q=80',
  },
  {
    badge: 'Bulk Create & MCP',
    headline: 'One prompt, one spreadsheet, complete Shopify-ready catalogs.',
    quote:
      'Import .XLSX or .CSV catalogs, orchestrate MCP tools, and export standardized Shopify CSVs in minutes.',
    tag: 'MCP + Shopify Ready',
    image:
      'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1400&q=80',
  },
];

const GoogleIcon: React.FC = () => (
  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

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
  const [showGoogleSetup, setShowGoogleSetup] = useState(false);
  const [googleStatus, setGoogleStatus] = useState<{
    configured: boolean;
    redirectUri: string;
  }>({
    configured: false,
    redirectUri: `${typeof window !== 'undefined' ? window.location.origin : ''}/api/auth/google/callback`,
  });
  const [slideIdx, setSlideIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const authErr = params.get('auth_error');
      if (authErr) {
        setError(authErr);
        params.delete('auth_error');
        const nextQs = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}`
        );
      }
    } catch {
      // Ignore query parse error
    }

    fetch('/api/auth/google/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data.configured === 'boolean') {
          setGoogleStatus({
            configured: data.configured,
            redirectUri: data.redirectUri || googleStatus.redirectUri,
          });
        }
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, []);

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

  const slide = SHOWCASE_SLIDES[slideIdx];

  return (
    <div className="cg-auth-scope min-h-[100dvh] grid grid-cols-1 lg:grid-cols-2 astryx-ambient-bg text-[var(--cg-text)]">
      {/* LEFT PANEL — Animated Form Panel */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-16"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] shadow-sm">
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

        <div className="mx-auto w-full max-w-md py-6 my-4 rounded-2xl border border-[var(--cg-border)] bg-[var(--cg-surface)] p-6 sm:p-8 shadow-sm space-y-6">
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
            className="grid grid-cols-2 gap-1 rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'user'}
              onClick={() => switchPortal('user')}
              className={`flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold transition ${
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
              className={`flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-3 text-xs font-semibold transition ${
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
              className="flex items-start gap-2 rounded-[10px] border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-500"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-[10px] border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-500"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {portal === 'user' && userMode === 'register' && (
              <div>
                <label htmlFor="auth-display-name" className="mb-1.5 block text-xs font-medium">
                  Full Name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Jordan Taylor"
                  className="w-full min-h-[42px] rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0074e2]"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-username" className="mb-1.5 block text-xs font-medium">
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
                  className="w-full min-h-[42px] rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] py-2 pl-10 pr-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0074e2]"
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
                  className="w-full min-h-[42px] rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] py-2 pl-10 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-[#0074e2]"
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
                <p className="mt-2 rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] p-2.5 text-[11px] text-[var(--astryx-muted)]">
                  Password recovery emails require an SMTP/OAuth reset provider. Contact your workspace administrator to reset local credentials.
                </p>
              )}
            </div>

            {portal === 'user' && userMode === 'register' && (
              <div>
                <label htmlFor="auth-confirm-password" className="mb-1.5 block text-xs font-medium">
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
                    className="w-full min-h-[42px] rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] py-2 pl-10 pr-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0074e2]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--astryx-accent)] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--astryx-accent-fg)] transition hover:opacity-90 disabled:opacity-60"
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
              <div className="relative flex justify-center text-[10px] font-semibold uppercase tracking-wider">
                <span className="bg-[var(--cg-surface)] px-2 text-[var(--cg-text-muted)]">
                  External Sign-In
                </span>
              </div>
            </div>

            {googleStatus.configured ? (
              <a
                href="/api/auth/google/start"
                className="flex min-h-[42px] w-full items-center justify-center gap-2.5 rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] px-4 py-2 text-xs font-semibold text-[var(--astryx-text)] transition hover:border-[#0074e2]"
              >
                <GoogleIcon />
                Continue with Google
              </a>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowGoogleSetup((v) => !v)}
                  className="flex min-h-[42px] w-full items-center justify-center gap-2.5 rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] px-4 py-2 text-xs font-semibold text-[var(--astryx-text)] transition hover:border-[#0074e2]"
                >
                  <GoogleIcon />
                  Continue with Google
                  <span className="text-[10px] font-normal text-[var(--astryx-muted)]">
                    (Setup needed)
                  </span>
                </button>
                {showGoogleSetup && (
                  <div className="rounded-[10px] border border-[var(--astryx-border)] bg-[var(--astryx-surface)] p-3 text-[11px] text-[var(--astryx-muted)] space-y-1">
                    <p className="font-semibold text-[var(--astryx-text)]">
                      Google OAuth routes are ready on the server.
                    </p>
                    <p>
                      Add <code className="font-mono">GOOGLE_CLIENT_ID</code> and{' '}
                      <code className="font-mono">GOOGLE_CLIENT_SECRET</code> in Vercel Environment Variables, with Authorized Redirect URI:
                    </p>
                    <p className="font-mono break-all text-[10px] text-[var(--astryx-text)]">
                      {googleStatus.redirectUri}
                    </p>
                  </div>
                )}
              </div>
            )}
          </form>
        </div>

        <p className="text-[11px] text-[var(--astryx-muted)]">
          Catalog Genius · Per-image AI disclosure &amp; Shopify-ready catalog automation
        </p>
      </motion.div>

      {/* RIGHT PANEL — Animated Multi-Slide Studio Showcase */}
      <div className="keep-dark-pill relative hidden lg:flex flex-col justify-between overflow-hidden border-l border-[var(--astryx-border)] bg-[#141416] p-12 text-white">
        <AnimatePresence mode="wait">
          <motion.div
            key={slideIdx}
            initial={{ opacity: 0, scale: 1.06 }}
            animate={{ opacity: 0.62, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-0 bg-cover bg-center"
            style={{ backgroundImage: `url('${slide.image}')` }}
          />
        </AnimatePresence>
        <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/45 to-black/35" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-black/55 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-white backdrop-blur-sm">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {slide.badge}
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1 text-[10px] font-medium text-emerald-400 border border-white/15 backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Live Studio Ready
          </span>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={`copy-${slideIdx}`}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 max-w-lg space-y-5"
          >
            <h2 className="text-3xl font-bold leading-tight tracking-tight text-white">
              {slide.headline}
            </h2>
            <div className="rounded-xl border border-white/15 bg-black/65 p-5 backdrop-blur-md space-y-2.5">
              <p className="text-sm font-medium text-white/95">“{slide.quote}”</p>
              <div className="flex items-center justify-between pt-2 text-xs text-white/75 border-t border-white/10">
                <span>Catalog Genius · Astryx Neutral</span>
                <span className="font-semibold text-emerald-400">{slide.tag}</span>
              </div>
            </div>

            {/* Interactive Slide Dots */}
            <div className="flex items-center gap-2 pt-1">
              {SHOWCASE_SLIDES.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`View showcase slide ${idx + 1}`}
                  onClick={() => setSlideIdx(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === slideIdx ? 'w-8 bg-white' : 'w-2 bg-white/40 hover:bg-white/70'
                  }`}
                />
              ))}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
