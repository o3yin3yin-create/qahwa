// Zero-dependency Upstash Redis REST adapter (Vercel Storage) with automatic local fallback.
// When UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL + KV_REST_API_TOKEN)
// are configured in Vercel, state persists across all serverless instances.
// Locally (without env vars), isRedisConfigured() is false and Qahwa uses local disk + RAM.

function getRedisCreds() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  if (!url || !token) return null;
  return { url, token };
}

export function isRedisConfigured() {
  return Boolean(getRedisCreds());
}

async function redisCmd(args) {
  const creds = getRedisCreds();
  if (!creds) return null;
  try {
    const res = await fetch(creds.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      cache: 'no-store',
    });
    if (!res.ok) {
      console.error('[Qahwa KV HTTP Error]:', res.status, args[0]);
      return null;
    }
    const data = await res.json();
    return data?.result ?? null;
  } catch (err) {
    console.error('[Qahwa KV Error]:', args[0], err?.message || err);
    return null;
  }
}

export async function kvGet(key) {
  const raw = await redisCmd(['GET', key]);
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function kvSet(key, value, ttlSeconds = 0) {
  const payload = JSON.stringify(value);
  if (ttlSeconds > 0) {
    return redisCmd(['SET', key, payload, 'EX', String(Math.ceil(ttlSeconds))]);
  }
  return redisCmd(['SET', key, payload]);
}

export async function kvDel(key) {
  return redisCmd(['DEL', key]);
}
