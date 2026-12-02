import { getAuthUser } from '@/lib/auth';
import {
  getOnlineRoom,
  isOnlineParticipant,
  sanitizeOnlineRoom,
  subscribeOnlineRoom,
} from '@/lib/gameBus';

export const dynamic = 'force-dynamic';

const GUEST_ID_RE = /^guest_[a-zA-Z0-9_-]{6,32}$/;

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const me = await getAuthUser(req);
  const rawGuest = searchParams.get('guestId') || '';
  const actorId = me?.id || (GUEST_ID_RE.test(rawGuest) ? rawGuest : null);
  if (!actorId) return new Response('Unauthorized', { status: 401 });

  const roomId = searchParams.get('roomId');
  if (!roomId) return new Response('Missing roomId', { status: 400 });

  const initialRoom = getOnlineRoom(roomId);
  if (!initialRoom || !isOnlineParticipant(initialRoom, actorId)) {
    return new Response('Forbidden', { status: 403 });
  }

  const encoder = new TextEncoder();
  let unsubscribe = null;
  let keepAlive = null;

  const stream = new ReadableStream({
    start(controller) {
      const cleanup = () => {
        if (keepAlive) {
          clearInterval(keepAlive);
          keepAlive = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
      };

      const push = (room) => {
        try {
          const data = sanitizeOnlineRoom(room, actorId);
          if (!data) return;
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
      unsubscribe = subscribeOnlineRoom(roomId, (updated) => push(updated));
      keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'));
        } catch {
          cleanup();
        }
      }, 20000);
    },
    cancel() {
      if (keepAlive) clearInterval(keepAlive);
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
