import { getAuthUser, jsonResponse } from '@/lib/auth';
import { checkCodeAttempt, clearCodeFailures, recordCodeFailure } from '@/lib/codeGuard';
import { resolveVerifiedFriends } from '@/lib/db';
import {
  createSkrewRoom,
  getSkrewRoom,
  handleSkrewAction,
  hydrateSkrewByCode,
  hydrateSkrewRoom,
  isSkrewParticipant,
  joinSkrewByCode,
  joinSkrewById,
  leaveSkrewRoom,
  persistSkrewRoom,
  sanitizeSkrewRoom,
  startSkrewRoom,
} from '@/lib/skrewBus';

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
  return {
    id: guestId,
    username: 'guest',
    name: String(rawName).trim().slice(0, 18) || 'Guest',
    isGuest: true,
  };
}

export async function GET(req) {
  const actor = await resolveActor(req);
  if (!actor) return jsonResponse({ error: 'unauthorized' }, 401);
  const { searchParams } = new URL(req.url);
  const roomId = searchParams.get('roomId');
  if (!roomId) return jsonResponse({ error: 'missing_room_id' }, 400);
  await hydrateSkrewRoom(roomId);
  const room = getSkrewRoom(roomId);
  if (!room || !isSkrewParticipant(room, actor.id)) {
    return jsonResponse({ error: 'room_not_found' }, 404);
  }
  return jsonResponse({ state: sanitizeSkrewRoom(room, actor.id) });
}

export async function POST(req) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;
    const actor = await resolveActor(req, body);
    if (!actor) return jsonResponse({ error: 'unauthorized' }, 401);

    if (action === 'create') {
      let invitedFriends = [];
      if (Array.isArray(body?.inviteUsernames) && body.inviteUsernames.length > 0 && !actor.isGuest) {
        invitedFriends = resolveVerifiedFriends(actor.id, body.inviteUsernames);
      }
      const res = createSkrewRoom({
        hostUser: actor,
        totalRounds: body?.totalRounds === 1 ? 1 : 5,
        variant: body?.variant || 'classic',
        invitedFriends,
      });
      await persistSkrewRoom(res.room, { syncUserDb: invitedFriends.length > 0 });
      return jsonResponse({ state: sanitizeSkrewRoom(res.room, actor.id) });
    }

    if (action === 'join_code') {
      const guard = await checkCodeAttempt(req);
      if (guard.blocked) {
        const out = jsonResponse(
          { error: 'too_many_attempts', retryAfterSec: guard.retryAfterSec },
          429
        );
        out.headers.set('Retry-After', String(guard.retryAfterSec));
        return out;
      }
      await hydrateSkrewByCode(body?.code);
      const res = joinSkrewByCode(body?.code, actor);
      if (res.error) {
        if (res.error === 'invalid_code') {
          const fail = await recordCodeFailure(req);
          const out = jsonResponse(
            {
              error: 'invalid_code',
              retryAfterSec: fail.retryAfterSec,
              attemptsLeft: fail.attemptsLeft,
            },
            404
          );
          if (fail.retryAfterSec > 0) out.headers.set('Retry-After', String(fail.retryAfterSec));
          return out;
        }
        return jsonResponse({ error: res.error }, 400);
      }
      await clearCodeFailures(req);
      await persistSkrewRoom(res.room);
      return jsonResponse({ state: sanitizeSkrewRoom(res.room, actor.id) });
    }

    if (action === 'join_id') {
      await hydrateSkrewRoom(body?.roomId);
      const res = joinSkrewById(body?.roomId, actor);
      if (res.error) return jsonResponse({ error: res.error }, res.error === 'room_not_found' ? 404 : 400);
      await persistSkrewRoom(res.room);
      return jsonResponse({ state: sanitizeSkrewRoom(res.room, actor.id) });
    }

    if (action === 'start') {
      await hydrateSkrewRoom(body?.roomId);
      const res = startSkrewRoom(body?.roomId, actor.id);
      if (res.error) return jsonResponse({ error: res.error }, 400);
      await persistSkrewRoom(res.room);
      return jsonResponse({ state: sanitizeSkrewRoom(res.room, actor.id) });
    }

    if (action === 'leave') {
      await hydrateSkrewRoom(body?.roomId);
      const leftRoom = leaveSkrewRoom(body?.roomId, actor.id);
      if (leftRoom) await persistSkrewRoom(leftRoom);
      return jsonResponse({ ok: true });
    }

    await hydrateSkrewRoom(body?.roomId);
    const res = handleSkrewAction(body?.roomId, actor.id, body);
    if (res.error) return jsonResponse({ error: res.error }, 400);
    await persistSkrewRoom(res.room);
    return jsonResponse({ state: sanitizeSkrewRoom(res.room, actor.id) });
  } catch (err) {
    console.error('[Skrew API Error]:', err);
    return jsonResponse({ error: 'internal_error' }, 500);
  }
}
