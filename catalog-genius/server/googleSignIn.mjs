import crypto from 'node:crypto';
import { buildGoogleSignInUrl, exchangeGoogleAuthCode, getGoogleOAuthConfig, getGoogleRedirectUri } from './googleAuth.mjs';
import { endOAuth, isOAuthStateValid, startOAuth } from './oauthState.mjs';

/** A user name for a Google address. Two different addresses never share one. */
export function usernameFor(email) {
  const clean = email.replace(/[^a-z0-9_.@-]/g, '_').slice(0, 40);
  return clean === email ? email : `${clean.slice(0, 31)}-${crypto.createHash('sha256').update(email).digest('hex').slice(0, 8)}`;
}

/**
 * Sign-in with Google, the same on both backends.
 * @param findOrCreateUser ({ username, displayName }) => user
 * @param createSession (user) => session token
 */
export async function handleGoogleSignIn({ method, pathName, searchParams, req, res, sendJson, findOrCreateUser, createSession }) {
  if (method !== 'GET' || !pathName.startsWith('/api/auth/google/')) return false;
  const go = (location, cookie) => {
    res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...(cookie && { 'Set-Cookie': cookie }) });
    res.end();
    return true;
  };
  const fail = (message) => go(`/?auth_error=${encodeURIComponent(message)}`, endOAuth(req, 'signin'));

  if (pathName === '/api/auth/google/status') {
    sendJson(res, 200, {
      configured: getGoogleOAuthConfig().configured,
      redirectUri: getGoogleRedirectUri(req),
      requiredEnvVars: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    });
    return true;
  }
  if (pathName === '/api/auth/google/start') {
    try {
      const { state, cookie } = startOAuth(req, 'signin');
      return go(buildGoogleSignInUrl(req, state), cookie);
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Google sign-in is not configured.');
    }
  }
  if (pathName !== '/api/auth/google/callback') return false;

  const code = searchParams.get('code');
  if (searchParams.get('error') || !code) return fail('Google sign-in was cancelled.');
  if (!isOAuthStateValid(req, 'signin', searchParams.get('state'))) return fail('This Google sign-in has expired. Please try again.');
  try {
    const profile = await exchangeGoogleAuthCode({ code, redirectUri: getGoogleRedirectUri(req) });
    const username = usernameFor(profile.email);
    const token = await createSession(await findOrCreateUser({ username, displayName: profile.name || username }));
    // After "#" the token never reaches a server log.
    return go(`/#oauth_token=${encodeURIComponent(token)}`, endOAuth(req, 'signin'));
  } catch (err) {
    console.error('auth.google', err instanceof Error ? err.message : err);
    return fail(err instanceof Error ? err.message : 'Google sign-in failed.');
  }
}
