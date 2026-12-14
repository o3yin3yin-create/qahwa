// Shared brute-force guard for 4-digit room code lookups and joins.
// Works seamlessly on Vercel (Upstash Redis) and Local (in-memory Map).
import { isRedisConfigured, kvDel, kvGet, kvSet } from './kv';

const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const WINDOW_SEC = 600;

const globalForGuard = globalThis;
if (!globalForGuard.__qahwaCodeGuard) {
  globalForGuard.__qahwaCodeGuard = new Map();
}
const localStore = globalForGuard.__qahwaCodeGuard;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getGuardIp(req) {
  const fwd = req?.headers?.get?.('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim().slice(0, 64) || 'local';
  const realIp = req?.headers?.get?.('x-real-ip');
  if (realIp) return realIp.trim().slice(0, 64) || 'local';
  return 'local';
}

function guardKey(ip) {
  return `qahwa:cg:${ip}`;
}

async function readEntry(ip) {
  const now = Date.now();
  let entry = null;
  if (isRedisConfigured()) {
    entry = await kvGet(guardKey(ip));
  } else {
    entry = localStore.get(ip) || null;
  }
  if (!entry || typeof entry !== 'object') return null;
  if (now - (entry.windowStart || 0) > WINDOW_MS && now >= (entry.lockedUntil || 0)) {
    return null;
  }
  return entry;
}

async function writeEntry(ip, entry) {
  if (isRedisConfigured()) {
    await kvSet(guardKey(ip), entry, WINDOW_SEC);
  } else {
    localStore.set(ip, entry);
    if (localStore.size > 4000) {
      const now = Date.now();
      for (const [k, v] of localStore.entries()) {
        if (now - (v.windowStart || 0) > WINDOW_MS && now >= (v.lockedUntil || 0)) {
          localStore.delete(k);
        }
      }
    }
  }
}

export async function checkCodeAttempt(req) {
  const ip = getGuardIp(req);
  const entry = await readEntry(ip);
  const now = Date.now();
  if (entry && entry.lockedUntil && now < entry.lockedUntil) {
    const retryAfterSec = Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000));
    return { blocked: true, retryAfterSec, failures: entry.failures || 0 };
  }
  return { blocked: false, retryAfterSec: 0, failures: entry?.failures || 0 };
}

export async function recordCodeFailure(req) {
  const ip = getGuardIp(req);
  const now = Date.now();
  const prev = await readEntry(ip);
  const failures = (prev?.failures || 0) + 1;
  const windowStart = prev?.windowStart || now;

  // Progressive server-side delay + escalating lockout
  let delayMs = 400;
  let lockoutSec = 0;
  if (failures === 2) {
    delayMs = 650;
    lockoutSec = 0;
  } else if (failures === 3) {
    delayMs = 900;
    lockoutSec = 10;
  } else if (failures === 4) {
    delayMs = 1100;
    lockoutSec = 30;
  } else if (failures >= 5 && failures < 8) {
    delayMs = 1200;
    lockoutSec = 60;
  } else if (failures >= 8) {
    delayMs = 1200;
    lockoutSec = 300;
  }

  const lockedUntil = lockoutSec > 0 ? now + lockoutSec * 1000 : 0;
  await writeEntry(ip, { failures, windowStart, lockedUntil });

  // Enforce progressive server-side delay before responding
  await sleep(delayMs);

  return {
    failures,
    retryAfterSec: lockoutSec,
    attemptsLeft: Math.max(0, 3 - failures),
  };
}

export async function clearCodeFailures(req) {
  const ip = getGuardIp(req);
  if (isRedisConfigured()) {
    await kvDel(guardKey(ip));
  } else {
    localStore.delete(ip);
  }
}
