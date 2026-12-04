import React, { useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  Package,
  ShieldCheck,
  ShoppingBag,
  User,
  UserPlus,
} from 'lucide-react';
import { api } from '../api/client';
import { AuthUser } from '../types/catalog';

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (portal === 'user' && userMode === 'register' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (portal === 'user' && userMode === 'register') {
        const res = await api.register(
          username.trim(),
          password,
          displayName.trim() || username.trim()
        );
        onAuthenticated(res.user);
        return;
      }

      const res = await api.login(username.trim(), password);

      if (portal === 'admin' && res.user.role !== 'admin') {
        await api.logout();
        setError('Access denied: this account does not have Admin privileges.');
        return;
      }

      if (portal === 'user' && res.user.role === 'admin') {
        await api.logout();
        setError('This is an Admin account. Please switch to the Admin Login dashboard above.');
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
    <div className="min-h-screen bg-[#F7F6F2] flex flex-col justify-center py-10 px-4 sm:px-6">
      <div className="mx-auto w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1B4332] text-white">
            <Package className="h-4 w-4" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-[#1C1917]">Catalog Genius</h1>
        </div>

        {/* Separate Login Portal Selector */}
        <div
          role="tablist"
          aria-label="Select login dashboard"
          className="grid grid-cols-2 gap-2 rounded-xl border border-[#E5E2DC] bg-white p-1.5 shadow-card"
        >
          <button
            type="button"
            role="tab"
            aria-selected={portal === 'user'}
            onClick={() => switchPortal('user')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition ${
              portal === 'user'
                ? 'bg-[#1B4332] text-white'
                : 'text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#1C1917]'
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            User Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={portal === 'admin'}
            onClick={() => switchPortal('admin')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition ${
              portal === 'admin'
                ? 'bg-[#1C1917] text-white'
                : 'text-[#57534E] hover:bg-[#FAF9F6] hover:text-[#1C1917]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Admin Login
          </button>
        </div>

        {/* Portal Card */}
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-7 shadow-card">
          {portal === 'user' ? (
            <>
              <div className="mb-6 grid grid-cols-2 border-b border-[#E5E2DC]">
                <button
                  type="button"
                  onClick={() => {
                    setUserMode('login');
                    setError(null);
                  }}
                  className={`pb-3 text-sm font-semibold transition border-b-2 -mb-px ${
                    userMode === 'login'
                      ? 'border-[#1B4332] text-[#1C1917]'
                      : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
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
                  className={`pb-3 text-sm font-semibold transition border-b-2 -mb-px ${
                    userMode === 'register'
                      ? 'border-[#1B4332] text-[#1C1917]'
                      : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div className="mb-5">
                <h2 className="text-lg font-bold text-[#1C1917]">
                  {userMode === 'login' ? 'User Storefront Login' : 'Create a Shopper Account'}
                </h2>
                <p className="mt-1 text-xs text-[#57534E]">
                  {userMode === 'login'
                    ? 'Sign in to browse published products and purchase items.'
                    : 'Register a new shopper account in the database.'}
                </p>
              </div>
            </>
          ) : (
            <div className="mb-5 border-b border-[#F0EDE8] pb-4">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded border border-[#E5E2DC] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#1B4332]" aria-hidden="true" />
                Restricted Admin Dashboard
              </div>
              <h2 className="text-lg font-bold text-[#1C1917]">Admin Panel Login</h2>
              <p className="mt-1 text-xs text-[#57534E]">
                Sign in with administrator credentials to manage listings, authenticity checks,
                users, and orders.
              </p>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-lg border border-[#F3C5C5] bg-[#FDF2F2] px-3 py-2.5 text-xs font-medium text-[#991B1B]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {portal === 'user' && userMode === 'register' && (
              <div>
                <label
                  htmlFor="auth-display-name"
                  className="mb-1.5 block text-xs font-semibold text-[#44403C]"
                >
                  Full Name
                </label>
                <input
                  id="auth-display-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Jordan Taylor"
                  className="w-full rounded-lg border border-[#D6D3CD] bg-white px-3.5 py-2 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none focus:ring-1 focus:ring-[#1B4332]"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-username"
                className="mb-1.5 block text-xs font-semibold text-[#44403C]"
              >
                Username
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A29E]"
                  aria-hidden="true"
                />
                <input
                  id="auth-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={portal === 'admin' ? 'Admin username' : 'Username'}
                  className="w-full rounded-lg border border-[#D6D3CD] bg-white py-2 pl-9 pr-3.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none focus:ring-1 focus:ring-[#1B4332]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-semibold text-[#44403C]"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A29E]"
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
                      : 'Password'
                  }
                  className="w-full rounded-lg border border-[#D6D3CD] bg-white py-2 pl-9 pr-10 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none focus:ring-1 focus:ring-[#1B4332]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide secret' : 'Show secret'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {portal === 'user' && userMode === 'register' && (
              <div>
                <label
                  htmlFor="auth-confirm-password"
                  className="mb-1.5 block text-xs font-semibold text-[#44403C]"
                >
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A29E]"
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
                    className="w-full rounded-lg border border-[#D6D3CD] bg-white py-2 pl-9 pr-3.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#1B4332] focus:outline-none focus:ring-1 focus:ring-[#1B4332]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className={`mt-2 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-60 ${
                portal === 'admin'
                  ? 'bg-[#1C1917] hover:bg-[#292524]'
                  : 'bg-[#1B4332] hover:bg-[#143628]'
              }`}
            >
              {portal === 'admin' ? (
                <>
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Signing In…' : 'Sign In to Admin Panel'}
                </>
              ) : userMode === 'register' ? (
                <>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Creating Account…' : 'Create Account'}
                </>
              ) : (
                <>
                  <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Signing In…' : 'Sign In to Storefront'}
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
