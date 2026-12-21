import { EventEmitter } from 'events';
import crypto from 'crypto';
import { flushDb, pushGameInvite, recordMatchResult } from './db';
import { isRedisConfigured, kvDel, kvGet, kvSet } from './kv';

const globalForGame = globalThis;

if (!globalForGame.__qahwaGameBus) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(500);
  globalForGame.__qahwaGameBus = {
    emitter,
    rooms: new Map(), // roomId -> room
    codes: new Map(), // 4-digit joinCode -> roomId
  };
}

const bus = globalForGame.__qahwaGameBus;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const VALID_GAMES = new Set(['tawla', 'basra', 'chess', 'checkers', 'xo']);

function pruneRooms() {
  const now = Date.now();
  for (const [id, r] of bus.rooms.entries()) {
    if (now - (r.updatedAt || r.createdAt || 0) > ROOM_TTL_MS) {
      if (r.joinCode && bus.codes.get(r.joinCode) === id) bus.codes.delete(r.joinCode);
      bus.rooms.delete(id);
    }
  }
  for (const [code, rid] of bus.codes.entries()) {
    const r = bus.rooms.get(rid);
    if (!r || r.status === 'cancelled') bus.codes.delete(code);
  }
}

function generateJoinCode() {
  const dominoCodes = globalThis.__bokraDominoBus?.codes;
  for (let i = 0; i < 60; i++) {
    const code = String(1000 + crypto.randomInt(9000));
    if (!bus.codes.has(code) && (!dominoCodes || !dominoCodes.has(code))) {
      return code;
    }
  }
  return String(1000 + crypto.randomInt(9000));
}

export function lookupRoomCode(rawCode) {
  pruneRooms();
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4) return null;

  const dominoCodes = globalThis.__bokraDominoBus?.codes;
  if (dominoCodes && dominoCodes.has(code)) {
    return { gameType: 'domino', code };
  }

  const skrewCodes = globalThis.__qahwaSkrewBus?.codes;
  if (skrewCodes && skrewCodes.has(code)) {
    return { gameType: 'skrew', code };
  }

  const ludoCodes = globalThis.__qahwaLudoBus?.codes;
  if (ludoCodes && ludoCodes.has(code)) {
    return { gameType: 'ludo', code };
  }

  const rid = bus.codes.get(code);
  const r = rid ? bus.rooms.get(rid) : null;
  if (r && r.status !== 'cancelled') {
    return { gameType: r.gameType, code, roomId: r.id };
  }
  return null;
}

export async function lookupRoomCodeAsync(rawCode) {
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4) return null;
  if (isRedisConfigured()) {
    const entry = await kvGet(`qahwa:code:${code}`);
    if (entry && entry.gameType) {
      return { gameType: entry.gameType, code, roomId: entry.roomId };
    }
    return null;
  }
  return lookupRoomCode(code);
}

// =========================================================================
// AUTHORITATIVE SERVER-SIDE BASRA ENGINE (keeps hands hidden & cheat-proof)
// =========================================================================
const BASRA_SUITS = [
  { id: 'S', glyph: '♠', hollow: false },
  { id: 'H', glyph: '♡', hollow: true },
  { id: 'D', glyph: '♢', hollow: true },
  { id: 'C', glyph: '♣', hollow: false },
];
const BASRA_RANKS = [
  { label: 'A', val: 1 },
  { label: '2', val: 2 },
  { label: '3', val: 3 },
  { label: '4', val: 4 },
  { label: '5', val: 5 },
  { label: '6', val: 6 },
  { label: '7', val: 7 },
  { label: '8', val: 8 },
  { label: '9', val: 9 },
  { label: '10', val: 10 },
  { label: 'J', val: 11 },
  { label: 'Q', val: 12 },
  { label: 'K', val: 13 },
];

function isBasraKomy(c) {
  return c.rank === '7' && c.suit === 'D';
}
function isBasraSweeper(c) {
  return c.rank === 'J' || isBasraKomy(c);
}

function dealBasraRound(prevMatchScores = [0, 0], targetScore = 101, startSeat = 0) {
  const deck = [];
  for (const s of BASRA_SUITS) {
    for (const r of BASRA_RANKS) {
      deck.push({
        id: `${r.label}${s.id}`,
        rank: r.label,
        val: r.val,
        suit: s.id,
        glyph: s.glyph,
        hollow: s.hollow,
      });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  const table = [];
  const deferred = [];
  while (table.length < 4 && deck.length > 0) {
    const c = deck.pop();
    if (isBasraSweeper(c)) deferred.push(c);
    else table.push(c);
  }
  for (const d of deferred) {
    deck.splice(crypto.randomInt(deck.length + 1), 0, d);
  }

  return {
    deck,
    table,
    hands: [deck.splice(0, 4), deck.splice(0, 4)],
    captured: [0, 0],
    basraPts: [0, 0],
    matchScores: [prevMatchScores[0] || 0, prevMatchScores[1] || 0],
    targetScore,
    lastCapturer: null,
    turnSeat: startSeat,
    roundOver: false,
    matchOver: false,
    roundSummary: null,
    lastBasraEvent: null,
  };
}

function findBasraCapture(card, table) {
  if (table.length === 0) return { indices: [], isBasra: false, basraPts: 0 };

  if (isBasraSweeper(card)) {
    const allIdx = table.map((_, i) => i);
    if (isBasraKomy(card)) return { indices: allIdx, isBasra: true, basraPts: 10 };
    if (card.rank === 'J' && table.every((c) => c.rank === 'J')) {
      return { indices: allIdx, isBasra: true, basraPts: 20 };
    }
    return { indices: allIdx, isBasra: false, basraPts: 0 };
  }

  if (card.val > 10) {
    const matches = [];
    table.forEach((c, i) => {
      if (c.rank === card.rank) matches.push(i);
    });
    const isBasra = matches.length > 0 && matches.length === table.length;
    return { indices: matches, isBasra, basraPts: isBasra ? 10 : 0 };
  }

  const exactMatches = [];
  const candidates = [];
  table.forEach((c, i) => {
    if (c.val === card.val) exactMatches.push(i);
    else if (c.val < card.val) candidates.push({ idx: i, val: c.val });
  });

  const validSubsets = [];
  const n = candidates.length;
  function gen(start, sum, mask, count) {
    if (sum === card.val) {
      validSubsets.push({ mask, count });
      return;
    }
    if (sum > card.val || start >= n) return;
    for (let i = start; i < n; i++) {
      gen(i + 1, sum + candidates[i].val, mask | (1 << i), count + 1);
    }
  }
  gen(0, 0, 0, 0);

  let bestMask = 0;
  let bestCount = 0;
  function pack(pos, usedMask, totalCards) {
    if (totalCards > bestCount) {
      bestCount = totalCards;
      bestMask = usedMask;
    }
    for (let i = pos; i < validSubsets.length; i++) {
      const s = validSubsets[i];
      if ((usedMask & s.mask) === 0) pack(i + 1, usedMask | s.mask, totalCards + s.count);
    }
  }
  pack(0, 0, 0);

  const subsetIndices = [];
  for (let i = 0; i < n; i++) {
    if ((bestMask & (1 << i)) !== 0) subsetIndices.push(candidates[i].idx);
  }

  const allCaptured = [...exactMatches, ...subsetIndices];
  const isBasra = allCaptured.length > 0 && allCaptured.length === table.length;
  return { indices: allCaptured, isBasra, basraPts: isBasra ? 10 : 0 };
}

function playBasraServerMove(room, seatIdx, cardIndex) {
  const b = room.state;
  if (!b || b.roundOver || b.turnSeat !== seatIdx) return { error: 'not_your_turn' };
  const hand = b.hands[seatIdx];
  if (!hand || cardIndex < 0 || cardIndex >= hand.length) return { error: 'invalid_card' };

  const card = hand.splice(cardIndex, 1)[0];
  const { indices, isBasra, basraPts } = findBasraCapture(card, b.table);

  if (indices.length > 0) {
    const capSet = new Set(indices);
    b.table = b.table.filter((_, i) => !capSet.has(i));
    b.captured[seatIdx] += indices.length + 1;
    b.lastCapturer = seatIdx;
    if (isBasra) {
      b.basraPts[seatIdx] += basraPts;
      b.lastBasraEvent = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        seat: seatIdx,
        pts: basraPts,
      };
    }
  } else {
    b.table.push(card);
  }

  // Deal next 4 or finalize round
  if (b.hands[0].length === 0 && b.hands[1].length === 0) {
    if (b.deck.length >= 8) {
      b.hands[0] = b.deck.splice(0, 4);
      b.hands[1] = b.deck.splice(0, 4);
      b.turnSeat = 1 - seatIdx;
    } else {
      if (b.table.length > 0 && b.lastCapturer !== null) {
        b.captured[b.lastCapturer] += b.table.length;
      }
      b.table = [];
      const most0 = b.captured[0] > b.captured[1] ? 30 : 0;
      const most1 = b.captured[1] > b.captured[0] ? 30 : 0;
      const pts0 = most0 + b.basraPts[0];
      const pts1 = most1 + b.basraPts[1];
      b.matchScores[0] += pts0;
      b.matchScores[1] += pts1;
      b.roundOver = true;
      b.roundSummary = {
        cap: [...b.captured],
        basra: [...b.basraPts],
        pts: [pts0, pts1],
      };
      const isMatch =
        b.targetScore === 1 ||
        b.matchScores[0] >= b.targetScore ||
        b.matchScores[1] >= b.targetScore;
      b.matchOver = isMatch;
      room.status = 'ended';
      if (b.matchScores[0] !== b.matchScores[1]) {
        const winSeat = b.matchScores[0] > b.matchScores[1] ? 0 : 1;
        room.winnerUserId = room.players[winSeat]?.id || null;
        if (isMatch) {
          recordMatchResult(
            room.players[winSeat]?.id,
            [room.players[1 - winSeat]?.id].filter(Boolean)
          );
        }
      } else {
        room.winnerUserId = null;
      }
    }
  } else {
    b.turnSeat = 1 - seatIdx;
  }

  room.turnUserId = room.players[b.turnSeat]?.id || room.hostId;
  return { ok: true };
}

// =========================================================================
// ROOM MANAGEMENT & SSE PUB/SUB
// =========================================================================

export function publishOnlineRoom(roomId) {
  const room = bus.rooms.get(roomId);
  if (!room) return;
  room.updatedAt = Date.now();
  room.version = (room.version || 0) + 1;
  bus.emitter.emit(`online:${roomId}`, room);
}

export function subscribeOnlineRoom(roomId, listener) {
  const ev = `online:${roomId}`;
  bus.emitter.on(ev, listener);
  return () => bus.emitter.off(ev, listener);
}

export function getOnlineRoom(roomId) {
  pruneRooms();
  return bus.rooms.get(roomId) || null;
}

export async function hydrateOnlineRoom(roomId) {
  if (!roomId) return null;
  if (!isRedisConfigured()) return getOnlineRoom(roomId);
  const remote = await kvGet(`qahwa:room:online:${roomId}`);
  if (!remote || typeof remote !== 'object') return null;
  bus.rooms.set(remote.id, remote);
  if (remote.joinCode && remote.status !== 'cancelled') {
    bus.codes.set(remote.joinCode, remote.id);
  }
  return remote;
}

export async function hydrateOnlineByCode(rawCode) {
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4 || !isRedisConfigured()) return null;
  const entry = await kvGet(`qahwa:code:${code}`);
  if (!entry || entry.ns !== 'online' || !entry.roomId) return null;
  return hydrateOnlineRoom(entry.roomId);
}

export async function persistOnlineRoom(room, { syncUserDb = false } = {}) {
  if (!isRedisConfigured() || !room) return;
  const ttlSec = Math.floor(ROOM_TTL_MS / 1000);
  const ops = [kvSet(`qahwa:room:online:${room.id}`, room, ttlSec)];
  if (room.joinCode) {
    if (room.status === 'cancelled') {
      ops.push(kvDel(`qahwa:code:${room.joinCode}`));
    } else {
      ops.push(
        kvSet(`qahwa:code:${room.joinCode}`, { ns: 'online', gameType: room.gameType, roomId: room.id }, ttlSec)
      );
    }
  }
  if (syncUserDb || room.status === 'ended') {
    ops.push(flushDb());
  }
  await Promise.all(ops);
}

export function isOnlineParticipant(room, userId) {
  return Boolean(room && userId && room.players.some((p) => p.id === userId));
}

export function createOnlineRoom({ hostUser, gameType, options = {}, initialState = null, targetFriend = null }) {
  pruneRooms();
  if (!VALID_GAMES.has(gameType)) return { error: 'invalid_game' };

  const roomId = `gm_${crypto.randomBytes(6).toString('hex')}`;
  const joinCode = generateJoinCode();
  const now = Date.now();

  const players = [
    {
      id: hostUser.id,
      username: hostUser.username || 'host',
      name: hostUser.name || hostUser.username || 'Host',
      joined: true,
    },
  ];

  const room = {
    id: roomId,
    gameType,
    joinCode,
    status: 'waiting', // 'waiting' | 'playing' | 'ended' | 'cancelled'
    createdAt: now,
    updatedAt: now,
    version: 1,
    hostId: hostUser.id,
    invitedUserId: targetFriend?.id || null,
    options,
    players,
    turnUserId: hostUser.id,
    winnerUserId: null,
    state: gameType === 'basra' ? null : initialState,
    rematchSeed: 0,
  };

  bus.rooms.set(roomId, room);
  bus.codes.set(joinCode, roomId);

  if (targetFriend?.id) {
    pushGameInvite({
      fromUser: hostUser,
      toUserId: targetFriend.id,
      gameType,
      roomId,
      joinCode,
      label: gameType,
    });
  }

  return { room };
}

function seatJoinRoom(room, actor) {
  const existing = room.players.find((p) => p.id === actor.id);
  if (existing) {
    existing.joined = true;
    if (actor.name) existing.name = actor.name;
    publishOnlineRoom(room.id);
    return { room };
  }

  if (room.status !== 'waiting') return { error: 'already_started' };
  if (room.players.length >= 2) return { error: 'room_full' };

  room.players.push({
    id: actor.id,
    username: actor.username || 'player2',
    name: actor.name || actor.username || 'Player 2',
    joined: true,
  });

  room.status = 'playing';
  room.turnUserId = room.players[0].id;
  if (room.gameType === 'basra') {
    const targetScore = room.options?.targetScore === 1 ? 1 : 101;
    room.state = dealBasraRound([0, 0], targetScore, 0);
  }
  publishOnlineRoom(room.id);
  return { room };
}

export function joinOnlineRoomByCode(rawCode, actor, expectedGameType = null) {
  pruneRooms();
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4) return { error: 'invalid_code' };
  const rid = bus.codes.get(code);
  const room = rid ? bus.rooms.get(rid) : null;
  if (!room || room.status === 'cancelled') return { error: 'invalid_code' };
  if (expectedGameType && room.gameType !== expectedGameType) {
    return { error: 'wrong_game' };
  }
  return seatJoinRoom(room, actor);
}

export function joinOnlineRoomById(roomId, actor) {
  pruneRooms();
  const room = bus.rooms.get(roomId);
  if (!room || room.status === 'cancelled') return { error: 'room_not_found' };
  return seatJoinRoom(room, actor);
}

export function applyOnlineMove(roomId, actorId, payload) {
  const room = bus.rooms.get(roomId);
  if (!room || !isOnlineParticipant(room, actorId)) return { error: 'room_not_found' };
  if (room.status !== 'playing') return { error: 'not_playing' };

  const seatIdx = room.players.findIndex((p) => p.id === actorId);
  if (seatIdx === -1) return { error: 'forbidden' };

  if (room.gameType === 'basra') {
    const res = playBasraServerMove(room, seatIdx, Number(payload?.cardIndex));
    if (res.error) return res;
    publishOnlineRoom(roomId);
    return { room };
  }

  // Open-board games: enforce active turn
  if (room.turnUserId !== actorId) return { error: 'not_your_turn' };

  room.state = payload.state;

  if (payload.status === 'ended') {
    room.status = 'ended';
    if (payload.winnerSeat === 0 || payload.winnerSeat === 1) {
      const winnerId = room.players[payload.winnerSeat]?.id || null;
      const loserId = room.players[1 - payload.winnerSeat]?.id || null;
      room.winnerUserId = winnerId;
      if (payload.recordWin !== false && winnerId) {
        recordMatchResult(winnerId, loserId ? [loserId] : []);
      }
    } else {
      room.winnerUserId = null;
    }
  } else if (payload.nextTurnSeat === 0 || payload.nextTurnSeat === 1) {
    room.turnUserId = room.players[payload.nextTurnSeat]?.id || room.hostId;
  }

  publishOnlineRoom(roomId);
  return { room };
}

export function rematchOnlineRoom(roomId, actorId, payload = {}) {
  const room = bus.rooms.get(roomId);
  if (!room || !isOnlineParticipant(room, actorId)) return { error: 'room_not_found' };
  if (room.status === 'cancelled') return { error: 'cancelled' };

  room.rematchSeed = (room.rematchSeed || 0) + 1;
  room.status = 'playing';
  room.winnerUserId = null;

  if (room.gameType === 'basra') {
    const resetScores = Boolean(payload.resetScores || room.state?.matchOver);
    const prevScores = resetScores ? [0, 0] : room.state?.matchScores || [0, 0];
    const targetScore = room.options?.targetScore === 1 ? 1 : 101;
    const startSeat = room.rematchSeed % 2;
    room.state = dealBasraRound(prevScores, targetScore, startSeat);
    room.turnUserId = room.players[startSeat]?.id || room.hostId;
  } else {
    room.state = payload.initialState ?? room.state;
    const startSeat = payload.startSeat === 1 ? 1 : 0;
    room.turnUserId = room.players[startSeat]?.id || room.hostId;
  }

  publishOnlineRoom(roomId);
  return { room };
}

export function leaveOnlineRoom(roomId, actorId) {
  const room = bus.rooms.get(roomId);
  if (!room || !isOnlineParticipant(room, actorId)) return null;
  room.status = 'cancelled';
  if (room.joinCode && bus.codes.get(room.joinCode) === room.id) {
    bus.codes.delete(room.joinCode);
  }
  publishOnlineRoom(roomId);
  return room;
}

export function sanitizeOnlineRoom(room, actorId) {
  if (!room || !isOnlineParticipant(room, actorId)) return null;
  const mySeat = room.players.findIndex((p) => p.id === actorId);
  const oppSeat = mySeat === 0 ? 1 : 0;
  const me = room.players[mySeat] || room.players[0];
  const opp = room.players[oppSeat] || null;

  let clientState = room.state;
  if (room.gameType === 'basra' && room.state) {
    const b = room.state;
    clientState = {
      deckCount: b.deck.length,
      table: b.table,
      myHand: b.hands[mySeat] || [],
      oppHandCount: (b.hands[oppSeat] || []).length,
      myCaptured: b.captured[mySeat] || 0,
      oppCaptured: b.captured[oppSeat] || 0,
      myBasraPts: b.basraPts[mySeat] || 0,
      oppBasraPts: b.basraPts[oppSeat] || 0,
      myMatchScore: b.matchScores[mySeat] || 0,
      oppMatchScore: b.matchScores[oppSeat] || 0,
      targetScore: b.targetScore,
      isMyTurn: room.status === 'playing' && b.turnSeat === mySeat,
      roundOver: b.roundOver,
      matchOver: b.matchOver,
      roundSummary: b.roundSummary
        ? {
            myCap: b.roundSummary.cap[mySeat],
            oppCap: b.roundSummary.cap[oppSeat],
            myBasra: b.roundSummary.basra[mySeat],
            oppBasra: b.roundSummary.basra[oppSeat],
            myPts: b.roundSummary.pts[mySeat],
            oppPts: b.roundSummary.pts[oppSeat],
          }
        : null,
      lastBasraEvent: b.lastBasraEvent
        ? {
            ...b.lastBasraEvent,
            isMine: b.lastBasraEvent.seat === mySeat,
          }
        : null,
    };
  }

  return {
    roomId: room.id,
    gameType: room.gameType,
    joinCode: room.joinCode,
    status: room.status,
    version: room.version,
    options: room.options,
    mySeat,
    isHost: room.hostId === actorId,
    isMyTurn: room.status === 'playing' && room.turnUserId === actorId,
    turnUserId: room.turnUserId,
    winnerUserId: room.winnerUserId,
    me: { id: me.id, name: me.name, username: me.username },
    opponent: opp ? { id: opp.id, name: opp.name, username: opp.username } : null,
    players: room.players.map((p) => ({ id: p.id, name: p.name, username: p.username, joined: p.joined })),
    state: clientState,
  };
}
