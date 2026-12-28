import crypto from 'node:crypto';
import { HttpError } from './httpError.mjs';

const PLACEHOLDER_SECRETS = new Set(['long_random_hmac_secret']);
let devSecret = null;

export function isProduction() {
  return (
    process.env.NODE_ENV === 'production' ||
    ['production', 'preview'].includes(String(process.env.VERCEL_ENV || ''))
  );
}

export function hasAuthSecret() {
  const secret = String(process.env.AUTH_SECRET || '').trim();
  return Boolean(secret) && !PLACEHOLDER_SECRETS.has(secret);
}

/** Signing secret for sessions and export links. There is no built-in fallback in production. */
export function getAuthSecret() {
  if (hasAuthSecret()) return process.env.AUTH_SECRET.trim();
  if (isProduction()) {
    throw new HttpError(
      503,
      'Server is not configured: set AUTH_SECRET to a long random value and redeploy.',
      { code: 'AUTH_SECRET_MISSING' }
    );
  }
  // Local development only: random per process, so sessions end when the server restarts.
  devSecret ||= crypto.randomBytes(32).toString('hex');
  return devSecret;
}
