import { getUserBySessionToken, publicUser } from './db';

export const SESSION_COOKIE = 'qahwa_session';

export function parseCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function getSessionTokenFromRequest(req) {
  const auth = req.headers.get('authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return parseCookie(req.headers.get('cookie'), SESSION_COOKIE);
}

export async function getAuthUser(req) {
  const token = getSessionTokenFromRequest(req);
  if (!token) return null;
  const user = getUserBySessionToken(token);
  return publicUser(user);
}

function secureFlag() {
  return process.env.FLY_APP_NAME || process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PUBLIC_DOMAIN
    ? '; Secure'
    : '';
}

export function makeSessionCookie(token, maxAgeSeconds = 30 * 24 * 60 * 60) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax${secureFlag()}; Max-Age=${maxAgeSeconds}`;
}

export function makeClearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secureFlag()}; Max-Age=0`;
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}
