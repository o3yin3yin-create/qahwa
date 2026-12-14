import { dismissInvite, flushDb, getFriendshipsForUser, getInvitesForUser } from '@/lib/db';
import { getAuthUser, jsonResponse } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req) {
  const user = await getAuthUser(req);
  if (!user) {
    return jsonResponse({ user: null, friends: [], incoming: [], outgoing: [], invites: [] }, 200);
  }
  const { accepted, incoming, outgoing } = getFriendshipsForUser(user.id);
  const invites = getInvitesForUser(user.id);
  return jsonResponse({
    user,
    friends: accepted,
    incoming,
    outgoing,
    invites,
  });
}

export async function POST(req) {
  const user = await getAuthUser(req);
  if (!user) return jsonResponse({ error: 'unauthorized' }, 401);
  const body = await req.json().catch(() => ({}));
  if (body?.action === 'dismiss_invite' && body?.inviteId) {
    dismissInvite(user.id, body.inviteId);
    await flushDb();
    return jsonResponse({ ok: true });
  }
  return jsonResponse({ error: 'unknown_action' }, 400);
}
