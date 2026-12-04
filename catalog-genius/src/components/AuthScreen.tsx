import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  UserPlus,
} from 'lucide-react';
import { api } from '../api/client';
import { AuthUser } from '../types/catalog';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [hasAdmin, setHasAdmin] = useState<boolean>(true);
  const [mode, setMode] = useState<'login' | 'register' | 'setup-admin'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    api
      .authStatus()
      .then((res) => {
        setHasAdmin(res.hasAdmin);
        if (!res.hasAdmin) {
          setMode('setup-admin');
        }
      })
      .catch(() => {
        // Fallback to login mode if status check fails
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if ((mode === 'register' || mode === 'setup-admin') && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'setup-admin') {
        const res = await api.setupAdmin(
          username.trim(),
          password,
          displayName.trim() || username.trim()
        );
        onAuthenticated(res.user);
      } else if (mode === 'login') {
        const res = await api.login(username.trim(), password);
        onAuthenticated(res.user);
      } else {
        const res = await api.register(
          username.trim(),
          password,
          displayName.trim() || username.trim()
        );
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6">
      <div className="mx-auto w-full max-w-4xl grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left Brand & Role Overview */}
        <div className="lg:col-span-5 rounded-3xl bg-slate-900 p-7 text-white flex flex-col justify-between shadow-elevated">
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500 text-white">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-lg font-extrabold tracking-tight">Catalog Genius</h1>
                <p className="text-xs text-slate-300">Marketplace &amp; AI Catalog Studio</p>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <h2 className="text-xl font-bold leading-snug">
                Separate spaces for catalog admins and everyday shoppers.
              </h2>
              <p className="text-xs leading-relaxed text-slate-300">
                Sign in with your account or register a new shopper login stored securely in the
                SQLite database.
              </p>
            </div>

            <div className="space-y-3 pt-2">
              <div className="rounded-2xl border border-slate-700/80 bg-slate-800/70 p-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-300">
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  Shopper Area (Users)
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                  Browse verified published products, inspect details &amp; screening status, and
                  place orders with live stock tracking.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-700/80 bg-slate-800/70 p-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Admin Control Center
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
                  Full access to AI listing generation, authenticity screening, stock &amp; pricing
                  edits, publish toggles, and customer order fulfillment.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-slate-800 pt-4 text-[11px] text-slate-400">
            {hasAdmin
              ? 'Database active • Create a shopper account or sign in with your credentials.'
              : 'Fresh database detected • Create the initial Admin account to get started.'}
          </div>
        </div>

        {/* Right Auth Form */}
        <div className="lg:col-span-7 rounded-3xl border border-slate-200 bg-white p-7 sm:p-9 shadow-card flex flex-col justify-center">
          {/* Mode Switcher */}
          <div className="mb-6 flex rounded-xl bg-slate-100 p-1">
            {!hasAdmin && (
              <button
                type="button"
                onClick={() => {
                  setMode('setup-admin');
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                  mode === 'setup-admin'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Admin Setup
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-bold transition ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create New Account
            </button>
          </div>

          <div className="mb-5">
            <h2 className="text-xl font-extrabold text-slate-900">
              {mode === 'setup-admin'
                ? 'Set up your Admin account'
                : mode === 'login'
                ? 'Welcome back'
                : 'Create your shopper account'}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {mode === 'setup-admin'
                ? 'No admin exists in the database yet. Create the primary Admin account to manage products.'
                : mode === 'login'
                ? 'Enter your username and password to continue.'
                : 'New accounts are saved to the database with Shopper permissions.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'register' || mode === 'setup-admin') && (
              <div>
                <label
                  htmlFor="auth-display-name"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Full Name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={mode === 'setup-admin' ? 'e.g., Catalog Admin' : 'e.g., Jordan Taylor'}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-username" className="mb-1.5 block text-xs font-bold text-slate-700">
                Username
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="auth-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={
                    mode === 'login'
                      ? 'Enter your username'
                      : 'Choose a username (min 3 characters)'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-1.5 block text-xs font-bold text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? 'Enter your password' : 'At least 6 characters'}
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-10 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide secret' : 'Show secret'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {(mode === 'register' || mode === 'setup-admin') && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="mb-1.5 block text-xs font-bold text-slate-700"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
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
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {mode === 'setup-admin' ? (
                <>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Creating Admin…' : 'Create Admin Account'}
                </>
              ) : mode === 'register' ? (
                <>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Creating Account…' : 'Create Account & Enter Storefront'}
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Signing In…' : 'Sign In'}
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
