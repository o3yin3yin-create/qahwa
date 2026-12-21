import { EventEmitter } from 'events';
import crypto from 'crypto';
import {
  LUDO_PALETTE,
  applyLudoMove,
  createInitialTokens,
  getBoardSpec,
  getLegalLudoMoves,
  pickBotLudoMove,
  requiredGoalTokens,
} from './ludoEngine';
import { flushDb, pushGameInvite, recordMatchResult } from './db';
import { isRedisConfigured, kvDel, kvGet, kvSet } from './kv';

const globalForLudo = globalThis;

if (!globalForLudo.__qahwaLudoBus) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(500);
  globalForLudo.__qahwaLudoBus = {
    emitter,
    rooms: new Map(), // roomId -> room
    codes: new Map(), // 4-digit joinCode -> roomId
  };
}

const bus = globalForLudo.__qahwaLudoBus;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_PLAYERS = 8;

const BOT_NAMES_EN = ['Bot 1', 'Bot 2', 'Bot 3', 'Bot 4', 'Bot 5', 'Bot 6', 'Bot 7'];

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
  const domCodes = globalThis.__bokraDominoBus?.codes;
  const gmCodes = globalThis.__qahwaGameBus?.codes;
  const skrCodes = globalThis.__qahwaSkrewBus?.codes;
  for (let i = 0; i < 80; i++) {
    const code = String(1000 + crypto.randomInt(9000));
    if (
      !bus.codes.has(code) &&
      (!domCodes || !domCodes.has(code)) &&
      (!gmCodes || !gmCodes.has(code)) &&
      (!skrCodes || !skrCodes.has(code))
    ) {
      return code;
    }
  }
  return String(1000 + crypto.randomInt(9000));
}

function mkId(prefix = 'ev') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export function publishLudoRoom(roomId) {
  const room = bus.rooms.get(roomId);
  if (!room) return;
  room.updatedAt = Date.now();
  room.version = (room.version || 0) + 1;
  bus.emitter.emit(`ludo:${roomId}`, room);
}

export function subscribeLudoRoom(roomId, listener) {
  const ev = `ludo:${roomId}`;
  bus.emitter.on(ev, listener);
  return () => bus.emitter.off(ev, listener);
}

export function getLudoRoom(roomId) {
  pruneRooms();
  return bus.rooms.get(roomId) || null;
}

export async function hydrateLudoRoom(roomId) {
  if (!roomId) return null;
  if (!isRedisConfigured()) return getLudoRoom(roomId);
  const remote = await kvGet(`qahwa:room:ludo:${roomId}`);
  if (!remote || typeof remote !== 'object') return null;
  bus.rooms.set(remote.id, remote);
  if (remote.joinCode && remote.status !== 'cancelled') {
    bus.codes.set(remote.joinCode, remote.id);
  }
  return remote;
}

export async function hydrateLudoByCode(rawCode) {
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4 || !isRedisConfigured()) return null;
  const entry = await kvGet(`qahwa:code:${code}`);
  if (!entry || entry.ns !== 'ludo' || !entry.roomId) return null;
  return hydrateLudoRoom(entry.roomId);
}

export async function persistLudoRoom(room, { syncUserDb = false } = {}) {
  if (!isRedisConfigured() || !room) return;
  const ttlSec = Math.floor(ROOM_TTL_MS / 1000);
  const ops = [kvSet(`qahwa:room:ludo:${room.id}`, room, ttlSec)];
  if (room.joinCode) {
    if (room.status === 'cancelled') {
      ops.push(kvDel(`qahwa:code:${room.joinCode}`));
    } else {
      ops.push(
        kvSet(
          `qahwa:code:${room.joinCode}`,
          { ns: 'ludo', gameType: 'ludo', roomId: room.id },
          ttlSec
        )
      );
    }
  }
  if (syncUserDb || room.status === 'finished') {
    ops.push(flushDb());
  }
  await Promise.all(ops);
}

export function isLudoParticipant(room, actorId) {
  return Boolean(room && actorId && room.players.some((p) => p.id === actorId && !p.isBot));
}

export function createLudoRoom({ hostUser, mode = 'classic', invitedFriends = [] }) {
  pruneRooms();
  const roomId = `lud_${crypto.randomBytes(6).toString('hex')}`;
  const joinCode = generateJoinCode();
  const now = Date.now();
  const safeMode = mode === 'quick' ? 'quick' : 'classic';

  const hostPlayer = {
    id: hostUser.id,
    username: hostUser.username || 'host',
    name: hostUser.name || hostUser.username || 'Host',
    isBot: false,
    difficulty: null,
  };

  const room = {
    id: roomId,
    joinCode,
    mode: safeMode,
    status: 'waiting', // 'waiting' | 'playing' | 'finished' | 'cancelled'
    createdAt: now,
    updatedAt: now,
    version: 1,
    hostId: hostUser.id,
    players: [hostPlayer],
    tokens: [],
    turnIndex: 0,
    phase: 'roll', // 'roll' | 'move' | 'done'
    die: null,
    sixCount: 0,
    lastRoll: null,
    lastEvent: null,
    winnerId: null,
  };

  bus.rooms.set(roomId, room);
  bus.codes.set(joinCode, roomId);

  const labelMode = safeMode === 'quick' ? 'Quick' : 'Classic';
  for (const target of invitedFriends.slice(0, MAX_PLAYERS - 1)) {
    if (target?.id) {
      pushGameInvite({
        fromUser: hostUser,
        toUserId: target.id,
        gameType: 'ludo',
        roomId,
        joinCode,
        label: `Ludo · ${labelMode}`,
      });
    }
  }

  return { room };
}

function joinSeat(room, actor) {
  const existing = room.players.find((p) => p.id === actor.id && !p.isBot);
  if (existing) {
    existing.name = actor.name || existing.name;
    publishLudoRoom(room.id);
    return { room };
  }
  if (room.status !== 'waiting') return { error: 'already_started' };
  if (room.players.length >= MAX_PLAYERS) return { error: 'room_full' };

  room.players.push({
    id: actor.id,
    username: actor.username || 'guest',
    name: actor.name || actor.username || 'Player',
    isBot: false,
    difficulty: null,
  });
  publishLudoRoom(room.id);
  return { room };
}

export function joinLudoByCode(rawCode, actor) {
  pruneRooms();
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4) return { error: 'invalid_code' };
  const roomId = bus.codes.get(code);
  const room = roomId ? bus.rooms.get(roomId) : null;
  if (!room || room.status === 'cancelled') return { error: 'invalid_code' };
  return joinSeat(room, actor);
}

export function joinLudoById(roomId, actor) {
  pruneRooms();
  const room = bus.rooms.get(roomId);
  if (!room || room.status === 'cancelled') return { error: 'room_not_found' };
  return joinSeat(room, actor);
}

export function startLudoRoom(roomId, actorId) {
  const room = bus.rooms.get(roomId);
  if (!room || room.status === 'cancelled') return { error: 'room_not_found' };
  if (room.hostId !== actorId) return { error: 'only_host' };
  if (room.status !== 'waiting') return { error: 'already_started' };
  if (room.players.length < 2) return { error: 'need_more_players' };

  room.status = 'playing';
  room.tokens = createInitialTokens(room.players.length, room.mode);
  room.turnIndex = 0;
  room.phase = 'roll';
  room.die = null;
  room.sixCount = 0;
  room.winnerId = null;
  room.lastRoll = null;
  room.lastEvent = { id: mkId('start'), type: 'start' };
  publishLudoRoom(room.id);
  return { room };
}

export function leaveLudoRoom(roomId, actorId) {
  const room = bus.rooms.get(roomId);
  if (!room) return null;
  const idx = room.players.findIndex((p) => p.id === actorId && !p.isBot);
  if (idx === -1) return null;

  if (room.status === 'waiting') {
    room.players.splice(idx, 1);
    const remainingHumans = room.players.filter((p) => !p.isBot);
    if (remainingHumans.length === 0) {
      room.status = 'cancelled';
      if (room.joinCode && bus.codes.get(room.joinCode) === room.id) {
        bus.codes.delete(room.joinCode);
      }
    } else if (room.hostId === actorId) {
      room.hostId = remainingHumans[0].id;
    }
    publishLudoRoom(room.id);
    return room;
  }

  // During active match: convert leaving human into an AI bot so 3–8p games keep running smoothly
  const player = room.players[idx];
  player.isBot = true;
  player.difficulty = 'medium';
  if (!player.name.includes('Bot')) {
    player.name = `${player.name} · Bot`;
  }

  const remainingHumans = room.players.filter((p) => !p.isBot);
  if (remainingHumans.length === 0) {
    room.status = 'cancelled';
    if (room.joinCode && bus.codes.get(room.joinCode) === room.id) {
      bus.codes.delete(room.joinCode);
    }
  } else if (room.hostId === actorId) {
    room.hostId = remainingHumans[0].id;
  }

  publishLudoRoom(room.id);
  return room;
}

function finalizeMatchWin(room, winnerSeatIdx) {
  const winner = room.players[winnerSeatIdx];
  room.status = 'finished';
  room.phase = 'done';
  room.die = null;
  room.winnerId = winner?.id || null;
  if (winner && !winner.isBot && !String(winner.id).startsWith('guest_')) {
    const losers = room.players
      .filter((p, i) => i !== winnerSeatIdx && !p.isBot && !String(p.id).startsWith('guest_'))
      .map((p) => p.id);
    if (losers.length > 0) {
      recordMatchResult(winner.id, losers);
    }
  }
}

export function handleLudoAction(roomId, actorId, body = {}) {
  const room = bus.rooms.get(roomId);
  if (!room || room.status === 'cancelled') return { error: 'room_not_found' };
  if (!isLudoParticipant(room, actorId)) return { error: 'forbidden' };

  const action = body?.action;

  // Lobby actions: add/remove AI bots or toggle mode before start
  if (action === 'add_bot') {
    if (room.hostId !== actorId) return { error: 'only_host' };
    if (room.status !== 'waiting') return { error: 'already_started' };
    if (room.players.length >= MAX_PLAYERS) return { error: 'room_full' };
    const botCount = room.players.filter((p) => p.isBot).length;
    const diff = ['easy', 'medium', 'hard'].includes(body?.difficulty) ? body.difficulty : 'medium';
    room.players.push({
      id: `bot_${crypto.randomBytes(4).toString('hex')}`,
      username: 'bot',
      name: BOT_NAMES_EN[botCount] || `Bot ${botCount + 1}`,
      isBot: true,
      difficulty: diff,
    });
    publishLudoRoom(room.id);
    return { room };
  }

  if (action === 'remove_bot') {
    if (room.hostId !== actorId) return { error: 'only_host' };
    if (room.status !== 'waiting') return { error: 'already_started' };
    const targetId = body?.botId;
    const bIdx = targetId
      ? room.players.findIndex((p) => p.isBot && p.id === targetId)
      : room.players.findLastIndex((p) => p.isBot);
    if (bIdx === -1) return { error: 'bot_not_found' };
    room.players.splice(bIdx, 1);
    publishLudoRoom(room.id);
    return { room };
  }

  if (action === 'set_mode') {
    if (room.hostId !== actorId) return { error: 'only_host' };
    if (room.status !== 'waiting') return { error: 'already_started' };
    room.mode = body?.mode === 'quick' ? 'quick' : 'classic';
    publishLudoRoom(room.id);
    return { room };
  }

  if (action === 'rematch') {
    if (room.status !== 'finished') return { error: 'not_finished' };
    room.status = 'playing';
    room.tokens = createInitialTokens(room.players.length, room.mode);
    room.turnIndex = 0;
    room.phase = 'roll';
    room.die = null;
    room.sixCount = 0;
    room.winnerId = null;
    room.lastRoll = null;
    room.lastEvent = { id: mkId('rematch'), type: 'start' };
    publishLudoRoom(room.id);
    return { room };
  }

  if (room.status !== 'playing') return { error: 'not_playing' };

  const seatIdx = room.turnIndex;
  const activePlayer = room.players[seatIdx];
  if (!activePlayer) return { error: 'invalid_turn' };

  // Client-paced bot step (version-guarded so multiple clients never double-fire!)
  if (action === 'bot_step') {
    if (!activePlayer.isBot) return { room };
    if (
      typeof body?.expectedVersion === 'number' &&
      body.expectedVersion !== room.version
    ) {
      return { room };
    }

    if (room.phase === 'roll') {
      const die = 1 + crypto.randomInt(6);
      room.lastRoll = { id: mkId('roll'), seatIdx, die };

      if (die === 6 && room.sixCount + 1 >= 3) {
        room.die = null;
        room.sixCount = 0;
        room.lastEvent = { id: mkId('3six'), type: 'triple_six', seatIdx, die };
        room.turnIndex = (seatIdx + 1) % room.players.length;
        room.phase = 'roll';
        publishLudoRoom(room.id);
        return { room };
      }

      room.sixCount = die === 6 ? room.sixCount + 1 : 0;
      const legal = getLegalLudoMoves(room.tokens, seatIdx, die, room.mode);
      if (legal.length === 0) {
        room.die = null;
        room.sixCount = 0;
        room.lastEvent = { id: mkId('pass'), type: 'no_moves', seatIdx, die };
        room.turnIndex = (seatIdx + 1) % room.players.length;
        room.phase = 'roll';
        publishLudoRoom(room.id);
        return { room };
      }

      room.die = die;
      room.phase = 'move';
      publishLudoRoom(room.id);
      return { room };
    }

    if (room.phase === 'move') {
      const choice = pickBotLudoMove(
        room.tokens,
        seatIdx,
        room.die,
        activePlayer.difficulty || 'medium',
        room.mode
      );
      if (!choice) {
        room.die = null;
        room.sixCount = 0;
        room.turnIndex = (seatIdx + 1) % room.players.length;
        room.phase = 'roll';
        publishLudoRoom(room.id);
        return { room };
      }
      const res = applyLudoMove(room.tokens, seatIdx, choice.tokenIdx, room.die, room.mode);
      if (res.error) return { error: res.error };

      const usedDie = room.die;
      room.tokens = res.tokens;
      room.lastEvent = {
        id: mkId('mv'),
        type: res.won
          ? 'win'
          : res.captured.length > 0
            ? 'capture'
            : res.move.reachesGoal
              ? 'goal'
              : 'move',
        seatIdx,
        tokenIdx: choice.tokenIdx,
        die: usedDie,
        captured: res.captured,
      };

      if (res.won) {
        finalizeMatchWin(room, seatIdx);
      } else if (res.bonusTurn) {
        room.phase = 'roll';
        room.die = null;
        if (usedDie !== 6) room.sixCount = 0;
      } else {
        room.turnIndex = (seatIdx + 1) % room.players.length;
        room.phase = 'roll';
        room.die = null;
        room.sixCount = 0;
      }
      publishLudoRoom(room.id);
      return { room };
    }

    return { room };
  }

  // Human player turn actions
  if (activePlayer.isBot || activePlayer.id !== actorId) {
    return { error: 'not_your_turn' };
  }

  if (action === 'roll') {
    if (room.phase !== 'roll') return { error: 'must_move_first' };
    const die = 1 + crypto.randomInt(6);
    room.lastRoll = { id: mkId('roll'), seatIdx, die };

    if (die === 6 && room.sixCount + 1 >= 3) {
      room.die = null;
      room.sixCount = 0;
      room.lastEvent = { id: mkId('3six'), type: 'triple_six', seatIdx, die };
      room.turnIndex = (seatIdx + 1) % room.players.length;
      room.phase = 'roll';
      publishLudoRoom(room.id);
      return { room };
    }

    room.sixCount = die === 6 ? room.sixCount + 1 : 0;
    const legal = getLegalLudoMoves(room.tokens, seatIdx, die, room.mode);
    if (legal.length === 0) {
      room.die = null;
      room.sixCount = 0;
      room.lastEvent = { id: mkId('pass'), type: 'no_moves', seatIdx, die };
      room.turnIndex = (seatIdx + 1) % room.players.length;
      room.phase = 'roll';
      publishLudoRoom(room.id);
      return { room };
    }

    room.die = die;
    room.phase = 'move';
    publishLudoRoom(room.id);
    return { room };
  }

  if (action === 'move') {
    if (room.phase !== 'move' || !room.die) return { error: 'roll_first' };
    const tokenIdx = Number(body?.tokenIdx);
    const res = applyLudoMove(room.tokens, seatIdx, tokenIdx, room.die, room.mode);
    if (res.error) return { error: res.error };

    const usedDie = room.die;
    room.tokens = res.tokens;
    room.lastEvent = {
      id: mkId('mv'),
      type: res.won
        ? 'win'
        : res.captured.length > 0
          ? 'capture'
          : res.move.reachesGoal
            ? 'goal'
            : 'move',
      seatIdx,
      tokenIdx,
      die: usedDie,
      captured: res.captured,
    };

    if (res.won) {
      finalizeMatchWin(room, seatIdx);
    } else if (res.bonusTurn) {
      room.phase = 'roll';
      room.die = null;
      if (usedDie !== 6) room.sixCount = 0;
    } else {
      room.turnIndex = (seatIdx + 1) % room.players.length;
      room.phase = 'roll';
      room.die = null;
      room.sixCount = 0;
    }
    publishLudoRoom(room.id);
    return { room };
  }

  return { error: 'unknown_action' };
}

export function sanitizeLudoRoom(room, viewerId) {
  if (!room) return null;
  const spec = getBoardSpec(Math.max(2, room.players.length));
  const mySeat = room.players.findIndex((p) => p.id === viewerId && !p.isBot);
  const legalMoves =
    room.status === 'playing' &&
    room.phase === 'move' &&
    room.die &&
    room.turnIndex === mySeat
      ? getLegalLudoMoves(room.tokens, mySeat, room.die, room.mode)
      : [];

  return {
    id: room.id,
    joinCode: room.joinCode,
    mode: room.mode,
    status: room.status,
    version: room.version || 1,
    hostId: room.hostId,
    myId: viewerId,
    mySeat,
    maxPlayers: MAX_PLAYERS,
    goalNeeded: requiredGoalTokens(room.mode),
    goalProgress: spec.goalProgress,
    players: room.players.map((p, idx) => {
      const wing = spec.seatWings[idx] ?? idx;
      const color = LUDO_PALETTE[wing] || LUDO_PALETTE[idx % LUDO_PALETTE.length];
      const finished = (room.tokens?.[idx] || []).filter((pr) => pr >= spec.goalProgress).length;
      return {
        id: p.id,
        name: p.name,
        username: p.username,
        isBot: Boolean(p.isBot),
        difficulty: p.difficulty || null,
        seatIdx: idx,
        wing,
        colorHex: color.hex,
        finished,
      };
    }),
    tokens: room.tokens,
    turnIndex: room.turnIndex,
    phase: room.phase,
    die: room.die,
    sixCount: room.sixCount,
    lastRoll: room.lastRoll,
    lastEvent: room.lastEvent,
    winnerId: room.winnerId,
    legalMoves,
  };
}
