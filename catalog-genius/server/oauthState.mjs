import crypto from 'node:crypto';

/** Ties a Google answer to the browser that asked for it, so nobody can finish a sign-in for someone else. */
const name = (purpose) => `cg_oauth_${purpose}`;
const secure = (req) => (String(req.headers['x-forwarded-proto'] || '').toLowerCase().startsWith('https') ? '; Secure' : '');

export function startOAuth(req, purpose) {
  const state = crypto.randomBytes(24).toString('base64url');
  return { state, cookie: `${name(purpose)}=${state}; HttpOnly; SameSite=Lax; Path=/api/; Max-Age=600${secure(req)}` };
}

export function isOAuthStateValid(req, purpose, given) {
  const saved = new RegExp(`(?:^|;\\s*)${name(purpose)}=([\\w-]+)`).exec(req.headers.cookie || '')?.[1];
  const [a, b] = [Buffer.from(String(saved || '')), Buffer.from(String(given || ''))];
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export const endOAuth = (req, purpose) => `${name(purpose)}=; HttpOnly; SameSite=Lax; Path=/api/; Max-Age=0${secure(req)}`;
