import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { isRedisConfigured, kvGet, kvSet } from './kv';

const DATA_DIR =
  process.env.QAHWA_DATA_DIR ||
  process.env.RAILWAY_VOLUME_MOUNT_PATH ||
  path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'qahwa.json');
const DB_REDIS_KEY = 'qahwa:db:v1';

const globalForDb = globalThis;

function loadFromDisk() {
  if (isRedisConfigured()) {
    return { users: [], sessions: [], friendships: [] };
  }
  try {
    if (fs.existsSync(/*turbopackIgnore: true*/ DB_FILE)) {
      const raw = fs.readFileSync(/*turbopackIgnore: true*/ DB_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        friendships: Array.isArray(parsed.friendships) ? parsed.friendships : [],
      };
    }
  } catch (err) {
    console.error('[Qahwa DB Load Error]:', err);
  }
  return { users: [], sessions: [], friendships: [] };
}

function getStore() {
  if (!globalForDb.__qahwaDb) {
    globalForDb.__qahwaDb = loadFromDisk();
  }
  return globalForDb.__qahwaDb;
}

function saveToDisk() {
  if (isRedisConfigured()) return; // On Vercel/Redis, flushDb() persists to Upstash Redis
  try {
    if (!fs.existsSync(/*turbopackIgnore: true*/ DATA_DIR)) {
      fs.mkdirSync(/*turbopackIgnore: true*/ DATA_DIR, { recursive: true });
    }
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(getStore(), null, 2), 'utf8');
    fs.renameSync(/*turbopackIgnore: true*/ tmp, /*turbopackIgnore: true*/ DB_FILE);
  } catch (err) {
    console.error('[Qahwa DB Save Error]:', err);
  }
}

export async function syncDb() {
  if (!isRedisConfigured()) return;
  const remote = await kvGet(DB_REDIS_KEY);
  if (remote && typeof remote === 'object') {
    globalForDb.__qahwaDb = {
      users: Array.isArray(remote.users) ? remote.users : [],
      sessions: Array.isArray(remote.sessions) ? remote.sessions : [],
      friendships: Array.isArray(remote.friendships) ? remote.friendships : [],
    };
    globalForDb.__qahwaInvites = Array.isArray(remote.invites) ? remote.invites : [];
  } else if (!globalForDb.__qahwaDb) {
    globalForDb.__qahwaDb = { users: [], sessions: [], friendships: [] };
    globalForDb.__qahwaInvites = [];
  }
}

export async function flushDb() {
  if (!isRedisConfigured()) return;
  const store = getStore();
  const now = Date.now();
  const invites = (globalForDb.__qahwaInvites || []).filter((inv) => now - inv.createdAt < INVITE_TTL_MS);
  globalForDb.__qahwaInvites = invites;
  await kvSet(DB_REDIS_KEY, {
    users: store.users,
    sessions: store.sessions,
    friendships: store.friendships,
    invites,
  });
}

// Live in-memory game invites (ephemeral, TTL 15 min)
if (!globalForDb.__qahwaInvites) {
  globalForDb.__qahwaInvites = [];
}

const INVITE_TTL_MS = 15 * 60 * 1000;

export function normUsername(u) {
  return String(u || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '')
    .slice(0, 20);
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hex] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const target = Buffer.from(hex, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    avatar: u.avatar || 'user',
    stats: u.stats || { wins: 0, losses: 0, games: 0 },
  };
}

export function findUserByUsername(rawUsername) {
  const username = normUsername(rawUsername);
  if (!username) return null;
  return getStore().users.find((u) => u.username === username) || null;
}

export function findUserById(id) {
  if (!id) return null;
  return getStore().users.find((u) => u.id === id) || null;
}

export function createUser({ username, name, password }) {
  const cleanUser = normUsername(username);
  if (!cleanUser || cleanUser.length < 3) {
    return { error: 'username_too_short' };
  }
  if (!password || String(password).length < 4) {
    return { error: 'password_too_short' };
  }
  const store = getStore();
  if (store.users.some((u) => u.username === cleanUser)) {
    return { error: 'username_taken' };
  }
  const cleanName = String(name || cleanUser).trim().slice(0, 24) || cleanUser;
  const user = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    username: cleanUser,
    name: cleanName,
    avatar: 'user',
    passwordHash: hashPassword(password),
    stats: { wins: 0, losses: 0, games: 0 },
    createdAt: Date.now(),
  };
  store.users.push(user);
  saveToDisk();
  return { user };
}

export function createSession(userId) {
  const store = getStore();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 days

  // Prune expired sessions
  const now = Date.now();
  store.sessions = store.sessions.filter((s) => s.expiresAt > now);
  store.sessions.push({ tokenHash, userId, expiresAt });
  saveToDisk();
  return rawToken;
}

export function getUserBySessionToken(rawToken) {
  if (!rawToken) return null;
  const tokenHash = crypto.createHash('sha256').update(String(rawToken)).digest('hex');
  const store = getStore();
  const now = Date.now();
  const sess = store.sessions.find((s) => s.tokenHash === tokenHash && s.expiresAt > now);
  if (!sess) return null;
  return findUserById(sess.userId);
}

export function deleteSession(rawToken) {
  if (!rawToken) return;
  const tokenHash = crypto.createHash('sha256').update(String(rawToken)).digest('hex');
  const store = getStore();
  store.sessions = store.sessions.filter((s) => s.tokenHash !== tokenHash);
  saveToDisk();
}

export function recordMatchResult(winnerId, loserIds = []) {
  const store = getStore();
  let changed = false;
  if (winnerId) {
    const w = store.users.find((u) => u.id === winnerId);
    if (w) {
      w.stats = w.stats || { wins: 0, losses: 0, games: 0 };
      w.stats.wins += 1;
      w.stats.games += 1;
      changed = true;
    }
  }
  for (const lid of loserIds) {
    if (!lid || lid === winnerId) continue;
    const l = store.users.find((u) => u.id === lid);
    if (l) {
      l.stats = l.stats || { wins: 0, losses: 0, games: 0 };
      l.stats.losses += 1;
      l.stats.games += 1;
      changed = true;
    }
  }
  if (changed) saveToDisk();
}

// --- FRIENDS ---
export function getFriendshipsForUser(userId) {
  const store = getStore();
  const accepted = [];
  const incoming = [];
  const outgoing = [];

  for (const f of store.friendships) {
    if (f.fromId !== userId && f.toId !== userId) continue;
    const otherId = f.fromId === userId ? f.toId : f.fromId;
    const other = findUserById(otherId);
    if (!other) continue;
    const entry = { friendshipId: f.id, user: publicUser(other), createdAt: f.createdAt };
    if (f.status === 'accepted') {
      accepted.push(entry);
    } else if (f.toId === userId) {
      incoming.push(entry);
    } else {
      outgoing.push(entry);
    }
  }
  return { accepted, incoming, outgoing };
}

export function sendFriendRequest(fromId, rawTargetUsername) {
  const target = findUserByUsername(rawTargetUsername);
  if (!target) return { error: 'user_not_found' };
  if (target.id === fromId) return { error: 'cannot_add_self' };

  const store = getStore();
  const existing = store.friendships.find(
    (f) =>
      (f.fromId === fromId && f.toId === target.id) ||
      (f.fromId === target.id && f.toId === fromId)
  );
  if (existing) {
    if (existing.status === 'accepted') return { error: 'already_friends' };
    if (existing.fromId === target.id) {
      // Mutual add -> auto accept!
      existing.status = 'accepted';
      saveToDisk();
      return { status: 'accepted', user: publicUser(target) };
    }
    return { error: 'request_already_sent' };
  }

  const fr = {
    id: `fr_${crypto.randomBytes(6).toString('hex')}`,
    fromId,
    toId: target.id,
    status: 'pending',
    createdAt: Date.now(),
  };
  store.friendships.push(fr);
  saveToDisk();
  return { status: 'pending', user: publicUser(target) };
}

export function respondFriendRequest(userId, friendshipId, accept) {
  const store = getStore();
  const idx = store.friendships.findIndex((f) => f.id === friendshipId);
  if (idx === -1) return { error: 'not_found' };
  const fr = store.friendships[idx];
  if (fr.toId !== userId && fr.fromId !== userId) return { error: 'forbidden' };

  if (accept && fr.toId === userId) {
    fr.status = 'accepted';
  } else {
    store.friendships.splice(idx, 1);
  }
  saveToDisk();
  return { ok: true };
}

export function resolveVerifiedFriends(meId, usernames = []) {
  const { accepted } = getFriendshipsForUser(meId);
  const map = new Map(accepted.map((a) => [a.user.username, a.user]));
  const out = [];
  for (const raw of usernames) {
    const u = normUsername(raw);
    if (map.has(u)) out.push(map.get(u));
  }
  return out;
}

// --- LIVE GAME INVITES ---
export function pushGameInvite({ fromUser, toUserId, gameType, roomId, joinCode = null, label = '' }) {
  const now = Date.now();
  globalForDb.__qahwaInvites = globalForDb.__qahwaInvites.filter(
    (inv) => now - inv.createdAt < INVITE_TTL_MS && !(inv.toUserId === toUserId && inv.fromId === fromUser.id && inv.gameType === gameType)
  );
  const inv = {
    id: `inv_${crypto.randomBytes(6).toString('hex')}`,
    fromId: fromUser.id,
    fromName: fromUser.name || fromUser.username,
    fromUsername: fromUser.username,
    toUserId,
    gameType, // 'domino' | 'tawla' | 'basra' | 'chess' | 'checkers' | 'xo'
    roomId,
    joinCode,
    label,
    createdAt: now,
  };
  globalForDb.__qahwaInvites.push(inv);
  return inv;
}

export function getInvitesForUser(userId) {
  const now = Date.now();
  globalForDb.__qahwaInvites = globalForDb.__qahwaInvites.filter(
    (inv) => now - inv.createdAt < INVITE_TTL_MS
  );
  return globalForDb.__qahwaInvites.filter((inv) => inv.toUserId === userId);
}

export function dismissInvite(userId, inviteId) {
  globalForDb.__qahwaInvites = globalForDb.__qahwaInvites.filter(
    (inv) => !(inv.id === inviteId && inv.toUserId === userId)
  );
}
