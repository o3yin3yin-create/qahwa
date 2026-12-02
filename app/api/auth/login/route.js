import { createSession, findUserByUsername, publicUser, verifyPassword } from '@/lib/db';
import { jsonResponse, makeSessionCookie } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const user = findUserByUsername(body?.username);
    if (!user || !verifyPassword(body?.password, user.passwordHash)) {
      return jsonResponse({ error: 'invalid_credentials' }, 401);
    }
    const token = createSession(user.id);
    return jsonResponse(
      { user: publicUser(user) },
      200,
      { 'Set-Cookie': makeSessionCookie(token) }
    );
  } catch (err) {
    console.error('[Login Error]:', err);
    return jsonResponse({ error: 'internal_error' }, 500);
  }
}
