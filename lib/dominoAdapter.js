import { getAuthUser } from '@/lib/auth';
import { flushDb, normUsername as dbNormUsername, pushGameInvite, resolveVerifiedFriends } from '@/lib/db';

const rlBuckets = globalThis.__dominoExportRateLimits || new Map();
globalThis.__dominoExportRateLimits = rlBuckets;

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function OPTIONS() {
  return new Response(null, { status: 204 });
}

export function getClientIp(req) {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') || 'local';
}

export async function rateLimit(key, limit = 120, windowMs = 60_000) {
  const now = Date.now();
  const entry = rlBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rlBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

export function normUsername(u) {
  return dbNormUsername(u);
}

export async function requireMe(req) {
  return getAuthUser(req);
}

export async function resolveFriendTargets(me, usernames) {
  if (!me?.id) return [];
  return resolveVerifiedFriends(me.id, usernames);
}

export async function notifyInvitedFriend(me, targetUser, room, modeTag) {
  if (!me?.id || !targetUser?.id || !room?.id) return;
  pushGameInvite({
    fromUser: me,
    toUserId: targetUser.id,
    gameType: 'domino',
    roomId: room.id,
    joinCode: room.joinCode || null,
    label: modeTag || 'Dominoes',
  });
  await flushDb();
}
