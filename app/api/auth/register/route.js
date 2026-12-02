import { createSession, createUser, publicUser } from '@/lib/db';
import { jsonResponse, makeSessionCookie } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const res = createUser({
      username: body?.username,
      name: body?.name,
      password: body?.password,
    });
    if (res.error) {
      return jsonResponse({ error: res.error }, 400);
    }
    const token = createSession(res.user.id);
    return jsonResponse(
      { user: publicUser(res.user) },
      200,
      { 'Set-Cookie': makeSessionCookie(token) }
    );
  } catch (err) {
    console.error('[Register Error]:', err);
    return jsonResponse({ error: 'internal_error' }, 500);
  }
}
