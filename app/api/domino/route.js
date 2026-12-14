import {
  json,
  OPTIONS,
  getClientIp,
  rateLimit,
  normUsername,
  requireMe,
  resolveFriendTargets,
  notifyInvitedFriend,
} from '@/lib/dominoAdapter';
import { checkCodeAttempt, clearCodeFailures, recordCodeFailure } from '@/lib/codeGuard';
import {
  createDominoCodeRoom,
  createDominoRoom,
  drawDominoTile,
  findActiveDominoRoomForUser,
  getDominoRoom,
  hydrateActiveDominoForUser,
  hydrateDominoByCode,
  hydrateDominoRoom,
  isRoomParticipant,
  joinDominoRoom,
  joinDominoRoomByCode,
  leaveDominoRoom,
  passDominoTurn,
  persistDominoRoom,
  playDominoTile,
  requestDominoRematch,
  resolveDominoRoomForUser,
  sanitizeDominoRoom,
  sendDominoReaction,
  startDominoRoom,
} from '@/lib/dominoBus';

export { OPTIONS };
export const dynamic = 'force-dynamic';

const GUEST_ID_RE = /^guest_[a-zA-Z0-9_-]{6,32}$/;

async function resolveActor(req, body = null) {
  const me = await requireMe(req);
  if (me) {
    return { ...me, isGuest: false };
  }
  const { searchParams } = new URL(req.url);
  const rawGuestId =
    body?.guestId || searchParams.get('guestId') || req.headers.get('x-domino-guest-id') || '';
  const guestId = String(rawGuestId).trim();
  if (!GUEST_ID_RE.test(guestId)) return null;

  const rawName =
    body?.guestName || searchParams.get('guestName') || req.headers.get('x-domino-guest-name') || '';
  const cleanName = String(rawName).trim().slice(0, 18);

  return {
    id: guestId,
    username: 'guest',
    name: cleanName || '',
    avatar: 'user',
    isGuest: true,
  };
}

export async function GET(req) {
  const actor = await resolveActor(req);
  if (!actor) return json({ error: 'unauthorized' }, 401, req);

  const { searchParams } = new URL(req.url);
  if (searchParams.get('active') === '1') {
    if (actor.isGuest) return json({ state: null }, 200, req);
    await hydrateActiveDominoForUser(actor.id);
    const activeRoom = findActiveDominoRoomForUser(actor.id);
    if (!activeRoom) return json({ state: null }, 200, req);
    return json({ roomId: activeRoom.id, state: sanitizeDominoRoom(activeRoom, actor.id) }, 200, req);
  }

  const roomId = searchParams.get('roomId');
  if (!roomId) return json({ error: 'missing_room_id' }, 400, req);

  await hydrateDominoRoom(roomId);
  const room = resolveDominoRoomForUser(roomId, actor.id);
  if (!room || !isRoomParticipant(room, actor.id)) {
    return json({ error: 'room_not_found' }, 404, req);
  }
  if (actor.isGuest && !room.isCodeRoom) {
    return json({ error: 'unauthorized' }, 401, req);
  }

  return json(
    {
      roomId: room.id,
      redirected: room.id !== roomId,
      state: sanitizeDominoRoom(room, actor.id),
    },
    200,
    req
  );
}

export async function POST(req) {
  const ip = getClientIp(req);
  if (!(await rateLimit(`domino-ip:${ip}`, 120, 60_000))) {
    return json({ error: 'too_many_requests' }, 429, req);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    const actor = await resolveActor(req, body);
    if (!actor) return json({ error: 'unauthorized' }, 401, req);

    if (action === 'create_code') {
      if (!(await rateLimit(`domino-code-create:${actor.id}`, 15, 60_000))) {
        return json({ error: 'too_many_requests' }, 429, req);
      }
      const gameVariant = body?.gameVariant === 'american' ? 'american' : 'classic';
      const scoringMode =
        gameVariant === 'american'
          ? body?.scoringMode === 'points150'
            ? 'points150'
            : 'points100'
          : body?.scoringMode === 'rounds5'
            ? 'rounds5'
            : 'points101';
      const openHand = Boolean(body?.openHand);
      const room = createDominoCodeRoom(
        {
          ...actor,
          name: actor.name || (actor.isGuest ? 'Host' : actor.username || 'Host'),
        },
        { gameVariant, scoringMode, openHand }
      );
      await persistDominoRoom(room);
      return json(
        {
          roomId: room.id,
          joinCode: room.joinCode,
          state: sanitizeDominoRoom(room, actor.id),
        },
        200,
        req
      );
    }

    if (action === 'join_code') {
      const guard = await checkCodeAttempt(req);
      if (guard.blocked) {
        const out = json(
          { error: 'too_many_attempts', retryAfterSec: guard.retryAfterSec },
          429,
          req
        );
        out.headers.set('Retry-After', String(guard.retryAfterSec));
        return out;
      }
      await hydrateDominoByCode(body?.code);
      const result = joinDominoRoomByCode(body?.code, actor);
      if (result.error) {
        if (result.error === 'invalid_code') {
          const fail = await recordCodeFailure(req);
          const out = json(
            {
              error: 'invalid_code',
              retryAfterSec: fail.retryAfterSec,
              attemptsLeft: fail.attemptsLeft,
            },
            404,
            req
          );
          if (fail.retryAfterSec > 0) out.headers.set('Retry-After', String(fail.retryAfterSec));
          return out;
        }
        return json({ error: result.error }, 400, req);
      }
      await clearCodeFailures(req);
      await persistDominoRoom(result.room);
      return json(
        {
          roomId: result.room.id,
          joinCode: result.room.joinCode,
          state: sanitizeDominoRoom(result.room, actor.id),
        },
        200,
        req
      );
    }

    if (action === 'create') {
      if (actor.isGuest) return json({ error: 'unauthorized' }, 401, req);
      const me = actor;
      if (!(await rateLimit(`domino-create:${me.id}`, 10, 60_000))) {
        return json({ error: 'too_many_requests' }, 429, req);
      }

      const rawList = Array.isArray(body?.targetUsernames)
        ? body.targetUsernames
        : body?.targetUsername
          ? [body.targetUsername]
          : [];
      const usernames = [...new Set(rawList.map(normUsername).filter(Boolean))].slice(0, 3);
      if (usernames.length === 0) return json({ error: 'missing_username' }, 400, req);

      const verifiedTargets = await resolveFriendTargets(me, usernames);
      if (!verifiedTargets.length) return json({ error: 'not_friends' }, 403, req);

      const gameVariant = body?.gameVariant === 'american' ? 'american' : 'classic';
      const scoringMode =
        gameVariant === 'american'
          ? body?.scoringMode === 'points150'
            ? 'points150'
            : 'points100'
          : body?.scoringMode === 'rounds5'
            ? 'rounds5'
            : 'points101';
      const openHand = Boolean(body?.openHand);
      const room = createDominoRoom(me, verifiedTargets, { gameVariant, scoringMode, openHand });
      await persistDominoRoom(room);
      const modeTag = `${gameVariant === 'american' ? 'American · ' : ''}${
        room.scoringMode === 'rounds5'
          ? '5 Rounds'
          : room.scoringMode === 'points150'
            ? '150 pts'
            : room.scoringMode === 'points100'
              ? '100 pts'
              : '101 pts'
      }${room.openHand ? ' · Open Hand' : ''}`;

      if (room.status === 'waiting') {
        await Promise.all(
          verifiedTargets.map((targetUser) =>
            notifyInvitedFriend(me, targetUser, room, modeTag).catch(() => {})
          )
        );
      }

      return json({ roomId: room.id, state: sanitizeDominoRoom(room, me.id) }, 200, req);
    }

    const roomId = body?.roomId;
    if (!roomId) return json({ error: 'missing_room_id' }, 400, req);

    await hydrateDominoRoom(roomId);

    if (actor.isGuest) {
      const targetRoom = getDominoRoom(roomId) || resolveDominoRoomForUser(roomId, actor.id);
      if (!targetRoom || !targetRoom.isCodeRoom || !isRoomParticipant(targetRoom, actor.id)) {
        return json({ error: 'unauthorized' }, 401, req);
      }
    }

    if (action === 'join') {
      const room = joinDominoRoom(roomId, actor.id);
      if (!room) return json({ error: 'room_not_found' }, 404, req);
      await persistDominoRoom(room);
      return json(
        {
          roomId: room.id,
          redirected: room.id !== roomId,
          state: sanitizeDominoRoom(room, actor.id),
        },
        200,
        req
      );
    }

    if (action === 'start') {
      const result = startDominoRoom(roomId, actor.id);
      if (result.error) return json({ error: result.error }, 400, req);
      await persistDominoRoom(result.room);
      return json({ state: sanitizeDominoRoom(result.room, actor.id) }, 200, req);
    }

    if (action === 'play') {
      const result = playDominoTile(roomId, actor.id, Number(body?.tileIndex), body?.side);
      if (result.error) return json({ error: result.error }, 400, req);
      await persistDominoRoom(result.room);
      return json({ state: sanitizeDominoRoom(result.room, actor.id) }, 200, req);
    }

    if (action === 'draw') {
      const result = drawDominoTile(roomId, actor.id);
      if (result.error) return json({ error: result.error }, 400, req);
      await persistDominoRoom(result.room);
      return json({ state: sanitizeDominoRoom(result.room, actor.id) }, 200, req);
    }

    if (action === 'pass') {
      const result = passDominoTurn(roomId, actor.id);
      if (result.error) return json({ error: result.error }, 400, req);
      await persistDominoRoom(result.room);
      return json({ state: sanitizeDominoRoom(result.room, actor.id) }, 200, req);
    }

    if (action === 'rematch') {
      const result = requestDominoRematch(roomId, actor.id, Boolean(body?.resetScores));
      if (result.error) return json({ error: result.error }, 400, req);
      await persistDominoRoom(result.room);
      return json({ state: sanitizeDominoRoom(result.room, actor.id) }, 200, req);
    }

    if (action === 'react') {
      const result = sendDominoReaction(roomId, actor.id, body?.emoji);
      if (result.error) return json({ error: result.error }, 400, req);
      await persistDominoRoom(result.room);
      return json({ state: sanitizeDominoRoom(result.room, actor.id) }, 200, req);
    }

    if (action === 'leave') {
      const leftRoom = leaveDominoRoom(roomId, actor.id);
      if (leftRoom) await persistDominoRoom(leftRoom);
      return json({ success: true }, 200, req);
    }

    return json({ error: 'unknown_action' }, 400, req);
  } catch (err) {
    console.error('[Domino API Error]:', err);
    return json({ error: 'internal_error' }, 500, req);
  }
}
