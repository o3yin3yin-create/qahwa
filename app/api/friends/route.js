import { flushDb, getFriendshipsForUser, respondFriendRequest, sendFriendRequest } from '@/lib/db';
import { getAuthUser, jsonResponse } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req) {
  const user = await getAuthUser(req);
  if (!user) return jsonResponse({ error: 'unauthorized' }, 401);

  const body = await req.json().catch(() => ({}));
  const action = body?.action;

  if (action === 'add') {
    const res = sendFriendRequest(user.id, body?.username);
    if (res.error) return jsonResponse({ error: res.error }, 400);
    await flushDb();
    return jsonResponse({ ...res, ...getFriendshipsForUser(user.id) });
  }

  if (action === 'accept' || action === 'decline' || action === 'remove') {
    const res = respondFriendRequest(user.id, body?.friendshipId, action === 'accept');
    if (res.error) return jsonResponse({ error: res.error }, 400);
    await flushDb();
    return jsonResponse({ ok: true, ...getFriendshipsForUser(user.id) });
  }

  return jsonResponse({ error: 'unknown_action' }, 400);
}
