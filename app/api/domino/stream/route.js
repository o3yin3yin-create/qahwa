import { requireMe } from '@/lib/dominoAdapter';
import { isRedisConfigured } from '@/lib/kv';
import {
  hydrateDominoRoom,
  resolveDominoRoomForUser,
  isRoomParticipant,
  sanitizeDominoRoom,
  subscribeDominoRoom,
} from '@/lib/dominoBus';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const GUEST_ID_RE = /^guest_[a-zA-Z0-9_-]{6,32}$/;

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const queryToken = searchParams.get('token');
  let authReq = req;
  if (queryToken && !req.headers.get('authorization')) {
    const headers = new Headers(req.headers);
    headers.set('authorization', `Bearer ${queryToken}`);
    authReq = new Request(req.url, { headers });
  }

  const me = await requireMe(authReq);
  const rawGuestId = searchParams.get('guestId') || '';
  const isGuest = !me && GUEST_ID_RE.test(rawGuestId);
  const actorId = me?.id || (isGuest ? rawGuestId : null);

  if (!actorId) {
    return new Response('Unauthorized', { status: 401 });
  }

  const roomId = searchParams.get('roomId');
  if (!roomId) {
    return new Response('Missing roomId', { status: 400 });
  }

  await hydrateDominoRoom(roomId);
  const initialRoom = resolveDominoRoomForUser(roomId, actorId);
  if (!initialRoom || !isRoomParticipant(initialRoom, actorId) || (isGuest && !initialRoom.isCodeRoom)) {
    return new Response('Forbidden', { status: 403 });
  }
  const activeRoomId = initialRoom.id;

  const useRedis = isRedisConfigured();
  const encoder = new TextEncoder();
  let unsubscribe = null;
  let keepAliveTimer = null;
  let redisPoll = null;
  let closeTimer = null;
  let lastVersion = initialRoom.version || 0;

  const stream = new ReadableStream({
    start(controller) {
      const cleanup = () => {
        if (keepAliveTimer) { clearInterval(keepAliveTimer); keepAliveTimer = null; }
        if (redisPoll) { clearInterval(redisPoll); redisPoll = null; }
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (unsubscribe) { unsubscribe(); unsubscribe = null; }
      };

      const sendEvent = (room) => {
        try {
          const state = sanitizeDominoRoom(room, actorId);
          if (!state) return;
          lastVersion = room.version || lastVersion;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ state })}\n\n`));
        } catch {
          cleanup();
        }
      };

      try {
        controller.enqueue(encoder.encode(': connected\n\n'));
      } catch {
        cleanup();
        return;
      }

      sendEvent(initialRoom);

      if (useRedis) {
        redisPoll = setInterval(async () => {
          try {
            const fresh = await hydrateDominoRoom(activeRoomId);
            if (fresh && (fresh.version || 0) !== lastVersion) {
              sendEvent(fresh);
            }
          } catch {}
        }, 900);
        closeTimer = setTimeout(() => {
          cleanup();
          try { controller.close(); } catch {}
        }, 48_000);
      } else {
        unsubscribe = subscribeDominoRoom(activeRoomId, (updatedRoom) => {
          sendEvent(updatedRoom);
        });
      }

      keepAliveTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          cleanup();
        }
      }, 20_000);
    },
    cancel() {
      if (keepAliveTimer) clearInterval(keepAliveTimer);
      if (redisPoll) clearInterval(redisPoll);
      if (closeTimer) clearTimeout(closeTimer);
      if (unsubscribe) unsubscribe();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
