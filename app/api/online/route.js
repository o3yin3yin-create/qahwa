import { getAuthUser, jsonResponse } from '@/lib/auth';
import { resolveVerifiedFriends } from '@/lib/db';
import {
  applyOnlineMove,
  createOnlineRoom,
  getOnlineRoom,
  hydrateOnlineByCode,
  hydrateOnlineRoom,
  isOnlineParticipant,
  joinOnlineRoomByCode,
  joinOnlineRoomById,
  leaveOnlineRoom,
  lookupRoomCodeAsync,
  persistOnlineRoom,
  rematchOnlineRoom,
  sanitizeOnlineRoom,
} from '@/lib/gameBus';

export const dynamic = 'force-dynamic';

const GUEST_ID_RE = /^guest_[a-zA-Z0-9_-]{6,32}$/;

async function resolveActor(req, body = null) {
  const me = await getAuthUser(req);
  if (me) return { ...me, isGuest: false };

  const { searchParams } = new URL(req.url);
  const rawGuestId = body?.guestId || searchParams.get('guestId') || '';
  const guestId = String(rawGuestId).trim();
  if (!GUEST_ID_RE.test(guestId)) return null;

  const rawName = body?.guestName || searchParams.get('guestName') || '';
  const cleanName = String(rawName).trim().slice(0, 18);

  return {
    id: guestId,
    username: 'guest',
    name: cleanName || 'Guest',
    isGuest: true,
  };
}

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const lookup = searchParams.get('lookupCode');
  if (lookup) {
    const found = await lookupRoomCodeAsync(lookup);
    if (!found) return jsonResponse({ error: 'invalid_code' }, 404);
    return jsonResponse(found);
  }

  const actor = await resolveActor(req);
  if (!actor) return jsonResponse({ error: 'unauthorized' }, 401);

  const roomId = searchParams.get('roomId');
  if (!roomId) return jsonResponse({ error: 'missing_room_id' }, 400);

  await hydrateOnlineRoom(roomId);
  const room = getOnlineRoom(roomId);
  if (!room || !isOnlineParticipant(room, actor.id)) {
    return jsonResponse({ error: 'room_not_found' }, 404);
  }
  return jsonResponse({ room: sanitizeOnlineRoom(room, actor.id) });
}

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    const actor = await resolveActor(req, body);
    if (!actor) return jsonResponse({ error: 'unauthorized' }, 401);

    if (action === 'create') {
      let targetFriend = null;
      if (body?.inviteUsername && !actor.isGuest) {
        const verified = resolveVerifiedFriends(actor.id, [body.inviteUsername]);
        if (!verified.length) return jsonResponse({ error: 'not_friends' }, 403);
        targetFriend = verified[0];
      }

      const res = createOnlineRoom({
        hostUser: actor,
        gameType: body?.gameType,
        options: body?.options || {},
        initialState: body?.initialState ?? null,
        targetFriend,
      });
      if (res.error) return jsonResponse({ error: res.error }, 400);
      await persistOnlineRoom(res.room, { syncUserDb: Boolean(targetFriend) });
      return jsonResponse({ room: sanitizeOnlineRoom(res.room, actor.id) });
    }

    if (action === 'join_code') {
      await hydrateOnlineByCode(body?.code);
      const res = joinOnlineRoomByCode(body?.code, actor, body?.gameType || null);
      if (res.error) return jsonResponse({ error: res.error }, res.error === 'invalid_code' ? 404 : 400);
      await persistOnlineRoom(res.room);
      return jsonResponse({ room: sanitizeOnlineRoom(res.room, actor.id) });
    }

    if (action === 'join_id') {
      await hydrateOnlineRoom(body?.roomId);
      const res = joinOnlineRoomById(body?.roomId, actor);
      if (res.error) return jsonResponse({ error: res.error }, res.error === 'room_not_found' ? 404 : 400);
      await persistOnlineRoom(res.room);
      return jsonResponse({ room: sanitizeOnlineRoom(res.room, actor.id) });
    }

    if (action === 'move') {
      await hydrateOnlineRoom(body?.roomId);
      const res = applyOnlineMove(body?.roomId, actor.id, body);
      if (res.error) return jsonResponse({ error: res.error }, 400);
      await persistOnlineRoom(res.room);
      return jsonResponse({ room: sanitizeOnlineRoom(res.room, actor.id) });
    }

    if (action === 'rematch') {
      await hydrateOnlineRoom(body?.roomId);
      const res = rematchOnlineRoom(body?.roomId, actor.id, body);
      if (res.error) return jsonResponse({ error: res.error }, 400);
      await persistOnlineRoom(res.room);
      return jsonResponse({ room: sanitizeOnlineRoom(res.room, actor.id) });
    }

    if (action === 'leave') {
      await hydrateOnlineRoom(body?.roomId);
      const leftRoom = leaveOnlineRoom(body?.roomId, actor.id);
      if (leftRoom) await persistOnlineRoom(leftRoom);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'unknown_action' }, 400);
  } catch (err) {
    console.error('[Online API Error]:', err);
    return jsonResponse({ error: 'internal_error' }, 500);
  }
}
