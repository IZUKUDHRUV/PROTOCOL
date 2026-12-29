export function getGoogleOAuthConfig() {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
  };
}

export function getGoogleRedirectUri(req) {
  const explicit = String(process.env.GOOGLE_OAUTH_REDIRECT_URI || '').trim();
  if (explicit) return explicit;
  const proto = String(req.headers?.['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || 'localhost:5174')
    .split(',')[0]
    .trim();
  return `${proto}://${host}/api/auth/google/callback`;
}

export function buildGoogleSignInUrl(req, state) {
  const { configured, clientId } = getGoogleOAuthConfig();
  if (!configured) {
    throw Object.assign(
      new Error('Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.'),
      { statusCode: 503 }
    );
  }
  const redirectUri = getGoogleRedirectUri(req);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleAuthCode({ code, redirectUri, fetchFn = globalThis.fetch }) {
  const { configured, clientId, clientSecret } = getGoogleOAuthConfig();
  if (!configured) {
    throw new Error('Google OAuth credentials are missing.');
  }

  const tokenRes = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: String(code || ''),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || 'Google token exchange failed.');
  }

  const userRes = await fetchFn('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = await userRes.json().catch(() => ({}));
  if (!userRes.ok || !profile.email) {
    throw new Error('Could not retrieve Google account profile.');
  }
  if (profile.verified_email !== true) throw new Error('Google has not verified this email address.');

  return {
    email: String(profile.email).toLowerCase().trim(),
    name: String(profile.name || profile.email.split('@')[0]).trim(),
    picture: String(profile.picture || '').trim(),
  };
}
