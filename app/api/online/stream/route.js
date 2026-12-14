import { getAuthUser } from '@/lib/auth';
import { isRedisConfigured } from '@/lib/kv';
import {
  getOnlineRoom,
  hydrateOnlineRoom,
  isOnlineParticipant,
  sanitizeOnlineRoom,
  subscribeOnlineRoom,
} from '@/lib/gameBus';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const GUEST_ID_RE = /^guest_[a-zA-Z0-9_-]{6,32}$/;

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const me = await getAuthUser(req);
  const rawGuest = searchParams.get('guestId') || '';
  const actorId = me?.id || (GUEST_ID_RE.test(rawGuest) ? rawGuest : null);
  if (!actorId) return new Response('Unauthorized', { status: 401 });

  const roomId = searchParams.get('roomId');
  if (!roomId) return new Response('Missing roomId', { status: 400 });

  await hydrateOnlineRoom(roomId);
  const initialRoom = getOnlineRoom(roomId);
  if (!initialRoom || !isOnlineParticipant(initialRoom, actorId)) {
    return new Response('Forbidden', { status: 403 });
  }

  const useRedis = isRedisConfigured();
  const encoder = new TextEncoder();
  let unsubscribe = null;
  let keepAlive = null;
  let redisPoll = null;
  let closeTimer = null;
  let lastVersion = initialRoom.version || 0;

  const stream = new ReadableStream({
    start(controller) {
      const cleanup = () => {
        if (keepAlive) { clearInterval(keepAlive); keepAlive = null; }
        if (redisPoll) { clearInterval(redisPoll); redisPoll = null; }
        if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
        if (unsubscribe) { unsubscribe(); unsubscribe = null; }
      };

      const push = (room) => {
        try {
          const data = sanitizeOnlineRoom(room, actorId);
          if (!data) return;
          lastVersion = room.version || lastVersion;
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ room: data })}\n\n`));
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

      push(initialRoom);

      if (useRedis) {
        redisPoll = setInterval(async () => {
          try {
            const fresh = await hydrateOnlineRoom(roomId);
            if (fresh && (fresh.version || 0) !== lastVersion) {
              push(fresh);
            }
          } catch {}
        }, 900);
        closeTimer = setTimeout(() => {
          cleanup();
          try { controller.close(); } catch {}
        }, 48_000);
      } else {
        unsubscribe = subscribeOnlineRoom(roomId, (updated) => push(updated));
      }

      keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          cleanup();
        }
      }, 20_000);
    },
    cancel() {
      if (keepAlive) clearInterval(keepAlive);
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
