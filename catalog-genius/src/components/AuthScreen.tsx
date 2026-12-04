import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, Package, User, UserPlus } from 'lucide-react';
import { api } from '../api/client';
import { AuthUser } from '../types/catalog';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'login') {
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
    <div className="min-h-screen bg-[#F7F6F2] flex flex-col justify-center py-12 px-4 sm:px-6">
      <div className="mx-auto w-full max-w-md">
        {/* Minimal Brand Mark */}
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1B4332] text-white">
            <Package className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-[#1C1917]">Catalog Genius</h1>
          </div>
        </div>

        {/* Clean White Editorial Card */}
        <div className="rounded-xl border border-[#E5E2DC] bg-white p-7 shadow-card">
          {/* Mode Switcher */}
          <div className="mb-6 grid grid-cols-2 border-b border-[#E5E2DC]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`pb-3 text-sm font-semibold transition border-b-2 -mb-px ${
                mode === 'login'
                  ? 'border-[#1B4332] text-[#1C1917]'
                  : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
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
              className={`pb-3 text-sm font-semibold transition border-b-2 -mb-px ${
                mode === 'register'
                  ? 'border-[#1B4332] text-[#1C1917]'
                  : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              Create Account
            </button>
          </div>

          <div className="mb-5">
            <h2 className="text-lg font-bold text-[#1C1917]">
              {mode === 'login' ? 'Sign in to your account' : 'Create a shopper account'}
            </h2>
            <p className="mt-1 text-xs text-[#57534E]">
              {mode === 'login'
                ? 'Enter your username and password to access the store.'
                : 'Register to browse verified products and place orders.'}
            </p>
          </div>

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
            {mode === 'register' && (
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
                  placeholder={mode === 'login' ? 'Username' : 'Choose a username (min 3 chars)'}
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
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? 'Password' : 'At least 6 characters'}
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

            {mode === 'register' && (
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
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#143628] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332]"
            >
              {mode === 'register' ? (
                <>
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  {isSubmitting ? 'Creating Account…' : 'Create Account'}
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

        <p className="mt-5 text-center text-[11px] text-[#78716C]">
          Catalog Genius • Verified Listings &amp; Order Tracking
        </p>
      </div>
    </div>
  );
};
