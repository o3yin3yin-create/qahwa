import { deleteSession } from '@/lib/db';
import { getSessionTokenFromRequest, jsonResponse, makeClearSessionCookie } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const token = getSessionTokenFromRequest(req);
  if (token) deleteSession(token);
  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': makeClearSessionCookie() });
}
