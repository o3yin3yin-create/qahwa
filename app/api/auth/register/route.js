import { createSession, createUser, flushDb, publicUser, syncDb } from '@/lib/db';
import { jsonResponse, makeSessionCookie } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  try {
    await syncDb();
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
    await flushDb();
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
