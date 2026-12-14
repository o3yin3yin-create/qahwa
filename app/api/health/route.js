import { isRedisConfigured } from '@/lib/kv';

export const dynamic = 'force-dynamic';

export async function GET() {
  return new Response(
    JSON.stringify({
      ok: true,
      service: 'qahwa',
      storage: isRedisConfigured() ? 'upstash-redis' : 'local',
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
