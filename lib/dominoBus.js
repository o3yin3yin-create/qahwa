import { EventEmitter } from 'events';
import crypto from 'crypto';
import { isRedisConfigured, kvDel, kvGet, kvSet } from './kv';
import {
  AMERICAN_TARGET_SCORE,
  applyAmericanMove,
  computeAmericanPipSum,
  computeHandDeduction,
  createEmptyAmBoard,
  getAmericanOpenEnds,
  getAmericanValidSides,
  getCoveredSideCount,
  hasAnyAmericanMove,
  isOpeningCovered,
} from './americanDomino';

const globalForDomino = globalThis;

if (!globalForDomino.__bokraDominoBus) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(500);
  globalForDomino.__bokraDominoBus = {
    emitter,
    rooms: new Map(), // roomId -> roomState
    codes: new Map(), // 4-digit joinCode -> roomId
  };
}
if (!globalForDomino.__bokraDominoBus.codes) {
  globalForDomino.__bokraDominoBus.codes = new Map();
}

const bus = globalForDomino.__bokraDominoBus;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;

function pruneOldRooms() {
  const now = Date.now();
  for (const [id, r] of bus.rooms.entries()) {
    if (now - (r.updatedAt || r.createdAt || 0) > ROOM_TTL_MS) {
      if (r.joinCode && bus.codes.get(r.joinCode) === id) {
        bus.codes.delete(r.joinCode);
      }
      bus.rooms.delete(id);
    }
  }
  for (const [code, roomId] of bus.codes.entries()) {
    const r = bus.rooms.get(roomId);
    if (!r || r.status === 'cancelled' || r.status === 'superseded') {
      bus.codes.delete(code);
    }
  }
}

function generateJoinCode() {
  for (let i = 0; i < 40; i++) {
    const code = String(1000 + crypto.randomInt(9000));
    if (!bus.codes.has(code)) return code;
  }
  return String(1000 + crypto.randomInt(9000));
}

function createShuffledDeck(excludeDoubleZero = false) {
  const deck = [];
  for (let i = 0; i <= 6; i++) {
    for (let j = i; j <= 6; j++) {
      if (excludeDoubleZero && i === 0 && j === 0) continue;
      deck.push([i, j]);
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function dealRoundState(playerIds, lastRoundWinnerId = null, gameVariant = 'classic') {
  const count = playerIds.length;
  const isAm = gameVariant === 'american';
  // Egyptian Americani: ALWAYS 28 tiles, 7 tiles per player (2–4 players).
  // Classic: 3 players deal 9 tiles each excluding 0|0.
  const isThreeClassic = !isAm && count === 3;
  const deck = createShuffledDeck(isThreeClassic);
  const perPlayer = isThreeClassic ? 9 : 7;

  const hands = {};
  playerIds.forEach((id, idx) => {
    hands[id] = deck.slice(idx * perPlayer, (idx + 1) * perPlayer);
  });
  const pile = deck.slice(count * perPlayer);

  let turnUserId = playerIds[0];
  let requiredDouble = -1;
  const startedByLastWinner = Boolean(lastRoundWinnerId && playerIds.includes(lastRoundWinnerId));
  if (startedByLastWinner) {
    turnUserId = lastRoundWinnerId;
    requiredDouble = -1; // Any double in Americani, any tile in Classic
  } else {
    let bestDouble = -1;
    for (const id of playerIds) {
      for (const [a, b] of hands[id]) {
        if (a === b && a > bestDouble) {
          bestDouble = a;
          turnUserId = id;
        }
      }
    }
    if (bestDouble >= 0) {
      requiredDouble = bestDouble;
    } else if (!isAm) {
      let bestSum = -1;
      for (const id of playerIds) {
        for (const [a, b] of hands[id]) {
          if (a + b > bestSum) {
            bestSum = a + b;
            turnUserId = id;
          }
        }
      }
    }
  }

  return {
    hands,
    pile,
    board: [],
    amBoard: isAm ? createEmptyAmBoard() : null,
    requiredDouble,
    drewThisTurn: false,
    lastMovePoints: null,
    lastRoundDeductions: null,
    startIdx: 0,
    leftVal: null,
    rightVal: null,
    turnUserId,
    startedByLastWinner,
    consecutivePasses: 0,
    winnerUserId: null,
    lastRoundPoints: 0,
    endReason: null,
  };
}

export function canPlayTileOnRoom(tile, room) {
  if (room?.gameVariant === 'american') {
    const reqD = room.amBoard?.root ? -1 : (room.requiredDouble ?? -1);
    const sides = getAmericanValidSides(tile, room.amBoard, reqD);
    return {
      left: sides.includes('left'),
      right: sides.includes('right'),
      up: sides.includes('up'),
      down: sides.includes('down'),
    };
  }
  if (!room || room.board.length === 0) return { left: true, right: true };
  return {
    left: tile[0] === room.leftVal || tile[1] === room.leftVal,
    right: tile[0] === room.rightVal || tile[1] === room.rightVal,
  };
}

function hasAnyValidMove(hand, room) {
  if (room?.gameVariant === 'american') {
    const reqD = room.amBoard?.root ? -1 : (room.requiredDouble ?? -1);
    return hasAnyAmericanMove(hand, room.amBoard, reqD);
  }
  return hand.some((t) => {
    const c = canPlayTileOnRoom(t, room);
    return c.left || c.right;
  });
}

function handPipSum(hand) {
  return hand.reduce((acc, [a, b]) => acc + a + b, 0);
}

export function publishDominoUpdate(roomId) {
  const room = bus.rooms.get(roomId);
  if (!room) return;
  room.updatedAt = Date.now();
  bus.emitter.emit(`domino:${roomId}`, room);
}

export function subscribeDominoRoom(roomId, listener) {
  const eventName = `domino:${roomId}`;
  bus.emitter.on(eventName, listener);
  return () => {
    bus.emitter.off(eventName, listener);
  };
}

export function getDominoRoom(roomId) {
  pruneOldRooms();
  return bus.rooms.get(roomId) || null;
}

export function isRoomParticipant(room, userId) {
  return Boolean(room && userId && room.players.some((p) => p.id === userId));
}

// Find the most recent active (waiting or playing) room that includes userId
export function findActiveDominoRoomForUser(userId, preferredHostId = null) {
  pruneOldRooms();
  let best = null;
  for (const r of bus.rooms.values()) {
    if (r.status !== 'waiting' && r.status !== 'playing') continue;
    if (!isRoomParticipant(r, userId)) continue;
    if (preferredHostId && r.hostId !== preferredHostId) continue;
    if (!best || (r.updatedAt || r.createdAt || 0) > (best.updatedAt || best.createdAt || 0)) {
      best = r;
    }
  }
  return best;
}

// Resolve a potentially stale/superseded/cancelled roomId to the latest active room for this participant
export function resolveDominoRoomForUser(roomId, userId) {
  pruneOldRooms();
  let current = bus.rooms.get(roomId) || null;

  // Follow superseded redirect chain (e.g. host cancelled/re-invited in a newer room)
  const visited = new Set();
  while (current && current.supersededByRoomId && !visited.has(current.id)) {
    visited.add(current.id);
    const nextRoom = bus.rooms.get(current.supersededByRoomId);
    if (nextRoom && isRoomParticipant(nextRoom, userId)) {
      current = nextRoom;
    } else {
      break;
    }
  }

  // If target room is missing, cancelled, or superseded, fall back to the newest live room
  // from the same host (or any waiting/playing room inviting this user)
  if (!current || !isRoomParticipant(current, userId) || current.status === 'cancelled' || current.status === 'superseded') {
    const preferredHost = current?.hostId || null;
    const sameHostLive = preferredHost ? findActiveDominoRoomForUser(userId, preferredHost) : null;
    if (sameHostLive) return sameHostLive;
    const anyLive = findActiveDominoRoomForUser(userId, null);
    if (anyLive) return anyLive;
  }

  if (current && isRoomParticipant(current, userId)) {
    return current;
  }
  return null;
}

export function createDominoRoom(hostUser, guestUsers, options = {}) {
  pruneOldRooms();

  const gameVariant = options?.gameVariant === 'american' ? 'american' : 'classic';
  const scoringMode =
    gameVariant === 'american'
      ? 'points71'
      : options?.scoringMode === 'rounds5'
        ? 'rounds5'
        : 'points101';
  const targetScore =
    gameVariant === 'american'
      ? AMERICAN_TARGET_SCORE
      : scoringMode === 'rounds5'
        ? 5
        : 101;
  const openHand = Boolean(options?.openHand);

  const allUsers = [hostUser, ...guestUsers.slice(0, 3)];
  const requestedIdSet = new Set(allUsers.map((u) => u.id));

  // If the guest ALREADY joined an existing non-cancelled room with the exact same players
  // in the last 10 minutes, rejoin them seamlessly instead of splitting into two separate rooms!
  const now = Date.now();
  for (const existing of bus.rooms.values()) {
    if (existing.status !== 'waiting' && existing.status !== 'playing') continue;
    if (now - (existing.updatedAt || existing.createdAt || 0) > 10 * 60 * 1000) continue;
    if (existing.players.length !== allUsers.length) continue;
    const sameGroup = existing.players.every((p) => requestedIdSet.has(p.id));
    const anotherAlreadyJoined = existing.players.some((p) => p.id !== hostUser.id && p.joined);
    if (sameGroup && anotherAlreadyJoined) {
      const hostEntry = existing.players.find((p) => p.id === hostUser.id);
      if (hostEntry) hostEntry.joined = true;
      publishDominoUpdate(existing.id);
      return existing;
    }
  }

  const roomId = `dom_${crypto.randomBytes(6).toString('hex')}`;
  const players = allUsers.map((u, idx) => ({
    id: u.id,
    username: u.username || `player${idx + 1}`,
    name: u.name || u.username || `Player ${idx + 1}`,
    avatar: u.avatar || 'user',
    joined: idx === 0,
  }));
  const scores = {};
  players.forEach((p) => {
    scores[p.id] = 0;
  });

  const room = {
    id: roomId,
    status: 'waiting', // 'waiting' | 'playing' | 'ended' | 'cancelled' | 'superseded'
    createdAt: now,
    updatedAt: now,
    hostId: hostUser.id,
    gameVariant,
    scoringMode,
    targetScore,
    openHand,
    matchOver: false,
    matchWinnerUserId: null,
    lastRoundPoints: 0,
    lastMovePoints: null,
    players,
    activeOrder: players.map((p) => p.id),
    scores,
    hands: {},
    pile: [],
    board: [],
    amBoard: gameVariant === 'american' ? createEmptyAmBoard() : null,
    startIdx: 0,
    leftVal: null,
    rightVal: null,
    turnUserId: hostUser.id,
    consecutivePasses: 0,
    winnerUserId: null,
    endReason: null,
    lastReaction: null,
    supersededByRoomId: null,
  };

  bus.rooms.set(roomId, room);

  // Supersede any previous waiting or recently-cancelled rooms created by this host
  // so delayed invites to an older room seamlessly redirect guests straight into this new room!
  for (const oldRoom of bus.rooms.values()) {
    if (oldRoom.id !== roomId && oldRoom.hostId === hostUser.id && (oldRoom.status === 'waiting' || oldRoom.status === 'cancelled')) {
      oldRoom.supersededByRoomId = roomId;
      if (oldRoom.status === 'waiting') {
        oldRoom.status = 'superseded';
      }
      publishDominoUpdate(oldRoom.id);
    }
  }

  return room;
}

export function createDominoCodeRoom(hostUser, options = {}) {
  pruneOldRooms();

  const gameVariant = options?.gameVariant === 'american' ? 'american' : 'classic';
  const scoringMode =
    gameVariant === 'american'
      ? 'points71'
      : options?.scoringMode === 'rounds5'
        ? 'rounds5'
        : 'points101';
  const targetScore =
    gameVariant === 'american'
      ? AMERICAN_TARGET_SCORE
      : scoringMode === 'rounds5'
        ? 5
        : 101;
  const openHand = Boolean(options?.openHand);
  const now = Date.now();

  const roomId = `dom_${crypto.randomBytes(6).toString('hex')}`;
  const joinCode = generateJoinCode();

  const hostPlayer = {
    id: hostUser.id,
    username: hostUser.username || 'host',
    name: hostUser.name || hostUser.username || 'Host',
    avatar: hostUser.avatar || 'user',
    joined: true,
  };

  const room = {
    id: roomId,
    joinCode,
    isCodeRoom: true,
    status: 'waiting',
    createdAt: now,
    updatedAt: now,
    hostId: hostUser.id,
    gameVariant,
    scoringMode,
    targetScore,
    openHand,
    matchOver: false,
    matchWinnerUserId: null,
    lastRoundPoints: 0,
    lastMovePoints: null,
    players: [hostPlayer],
    activeOrder: [hostUser.id],
    scores: { [hostUser.id]: 0 },
    hands: {},
    pile: [],
    board: [],
    amBoard: gameVariant === 'american' ? createEmptyAmBoard() : null,
    startIdx: 0,
    leftVal: null,
    rightVal: null,
    turnUserId: hostUser.id,
    startedByLastWinner: false,
    consecutivePasses: 0,
    winnerUserId: null,
    lastWinnerUserId: null,
    endReason: null,
    lastReaction: null,
    supersededByRoomId: null,
  };

  bus.rooms.set(roomId, room);
  bus.codes.set(joinCode, roomId);

  // Close any previous waiting code rooms by the same host
  for (const oldRoom of bus.rooms.values()) {
    if (oldRoom.id !== roomId && oldRoom.isCodeRoom && oldRoom.hostId === hostUser.id && oldRoom.status === 'waiting') {
      if (oldRoom.joinCode && bus.codes.get(oldRoom.joinCode) === oldRoom.id) {
        bus.codes.delete(oldRoom.joinCode);
      }
      oldRoom.supersededByRoomId = roomId;
      oldRoom.status = 'superseded';
      publishDominoUpdate(oldRoom.id);
    }
  }

  return room;
}

export function joinDominoRoomByCode(rawCode, guestUser) {
  pruneOldRooms();
  const cleanCode = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (cleanCode.length !== 4) {
    return { error: 'invalid_code' };
  }
  const roomId = bus.codes.get(cleanCode);
  const room = roomId ? bus.rooms.get(roomId) : null;
  if (!room || room.status === 'cancelled' || room.status === 'superseded') {
    return { error: 'invalid_code' };
  }

  const existing = room.players.find((p) => p.id === guestUser.id);
  if (existing) {
    existing.joined = true;
    if (guestUser.name) existing.name = guestUser.name;
    publishDominoUpdate(room.id);
    return { room };
  }

  if (room.status !== 'waiting') {
    return { error: 'already_started' };
  }
  if (room.players.length >= 4) {
    return { error: 'room_full' };
  }

  const nextNum = room.players.length + 1;
  const fallbackName =
    guestUser.username && guestUser.username !== 'guest'
      ? guestUser.username
      : `Player ${nextNum}`;
  room.players.push({
    id: guestUser.id,
    username: guestUser.username || `player${nextNum}`,
    name: guestUser.name || fallbackName,
    avatar: guestUser.avatar || 'user',
    joined: true,
  });
  room.scores[guestUser.id] = 0;
  if (!room.activeOrder.includes(guestUser.id)) {
    room.activeOrder.push(guestUser.id);
  }
  publishDominoUpdate(room.id);
  return { room };
}

export function joinDominoRoom(roomId, userId) {
  const room = resolveDominoRoomForUser(roomId, userId);
  if (!room || !isRoomParticipant(room, userId)) return null;
  if (room.status === 'cancelled' || room.status === 'superseded') return room;

  const player = room.players.find((p) => p.id === userId);
  if (player && !player.joined) {
    player.joined = true;
    const allJoined = room.players.every((p) => p.joined);
    if (allJoined && room.status === 'waiting') {
      const activeIds = room.players.map((p) => p.id);
      room.activeOrder = activeIds;
      Object.assign(room, dealRoundState(activeIds, null, room.gameVariant), { status: 'playing', matchOver: false, matchWinnerUserId: null });
    }
    publishDominoUpdate(room.id);
  }
  return room;
}

export function startDominoRoom(roomId, userId) {
  const room = bus.rooms.get(roomId);
  if (!room || room.hostId !== userId) return { error: 'forbidden' };
  if (room.status !== 'waiting') return { error: 'already_started' };
  const joinedPlayers = room.players.filter((p) => p.joined);
  if (joinedPlayers.length < 2) return { error: 'need_more_players' };

  const activeIds = joinedPlayers.map((p) => p.id);
  room.activeOrder = activeIds;
  Object.assign(room, dealRoundState(activeIds, null, room.gameVariant), { status: 'playing', matchOver: false, matchWinnerUserId: null });
  publishDominoUpdate(roomId);
  return { room };
}

function getNextTurnId(room, currentId) {
  const order = room.activeOrder || [];
  const idx = order.indexOf(currentId);
  if (idx === -1 || order.length === 0) return currentId;
  return order[(idx + 1) % order.length];
}

function applyRoundWin(room, winnerId, reason) {
  room.status = 'ended';
  room.endReason = reason;
  room.winnerUserId = winnerId;
  if (winnerId) {
    room.lastWinnerUserId = winnerId;
  }

  if (room.gameVariant === 'american') {
    const deductions = {};
    const activeIds = room.activeOrder || room.players.map((p) => p.id);
    if (reason === 'domino' && winnerId) {
      // Winner keeps live points (no bonus); every opponent gets deducted from their own hand pips
      for (const pid of activeIds) {
        if (pid === winnerId) continue;
        const d = computeHandDeduction(room.hands[pid] || []);
        if (d > 0) {
          room.scores[pid] = Math.max(0, (room.scores[pid] || 0) - d);
          deductions[pid] = d;
        }
      }
    } else if (reason === 'blocked') {
      // Largest hand pip sum gets deducted; nobody gains from the other
      const pipMap = {};
      let minPips = Infinity;
      let maxPips = -1;
      for (const pid of activeIds) {
        const s = handPipSum(room.hands[pid] || []);
        pipMap[pid] = s;
        if (s < minPips) minPips = s;
        if (s > maxPips) maxPips = s;
      }
      if (maxPips > minPips) {
        for (const pid of activeIds) {
          if (pipMap[pid] === maxPips) {
            const d = computeHandDeduction(room.hands[pid] || []);
            if (d > 0) {
              room.scores[pid] = Math.max(0, (room.scores[pid] || 0) - d);
              deductions[pid] = d;
            }
          }
        }
      }
    }
    room.lastRoundPoints = 0;
    room.lastRoundDeductions = deductions;
    if (winnerId && (room.scores[winnerId] || 0) >= (room.targetScore || AMERICAN_TARGET_SCORE)) {
      room.matchOver = true;
      room.matchWinnerUserId = winnerId;
    }
    return;
  }

  if (!winnerId) {
    room.lastRoundPoints = 0;
    return;
  }

  let pts = 1;
  if (room.scoringMode === 'points101') {
    const activeIds = room.activeOrder || room.players.map((p) => p.id);
    if (reason === 'domino') {
      pts = activeIds.reduce((sum, pid) => {
        if (pid === winnerId) return sum;
        return sum + handPipSum(room.hands[pid] || []);
      }, 0);
    } else {
      // Blocked: sum of (each opponent's pips - winner's pips)
      const winnerPips = handPipSum(room.hands[winnerId] || []);
      pts = activeIds.reduce((sum, pid) => {
        if (pid === winnerId) return sum;
        return sum + Math.max(0, handPipSum(room.hands[pid] || []) - winnerPips);
      }, 0);
    }
  }

  room.lastRoundPoints = pts;
  room.scores[winnerId] = (room.scores[winnerId] || 0) + pts;

  const target = room.targetScore || (room.scoringMode === 'rounds5' ? 5 : 101);
  if (room.scores[winnerId] >= target) {
    room.matchOver = true;
    room.matchWinnerUserId = winnerId;
  }
}

export function playDominoTile(roomId, userId, tileIndex, side) {
  const room = bus.rooms.get(roomId);
  if (!room || !isRoomParticipant(room, userId)) return { error: 'room_not_found' };
  if (room.status !== 'playing') return { error: 'not_playing' };
  if (room.turnUserId !== userId) return { error: 'not_your_turn' };

  const hand = room.hands[userId] || [];
  if (tileIndex < 0 || tileIndex >= hand.length) return { error: 'invalid_tile' };
  const tile = hand[tileIndex];

  if (room.gameVariant === 'american') {
    const reqD = room.amBoard?.root ? -1 : (room.requiredDouble ?? -1);
    const validSides = getAmericanValidSides(tile, room.amBoard, reqD);
    if (!validSides.length) return { error: 'tile_does_not_fit' };

    let chosenSide = side;
    if (!room.amBoard?.root) {
      chosenSide = 'left';
    } else if (!validSides.includes(chosenSide)) {
      if (validSides.length === 1) chosenSide = validSides[0];
      else return { error: 'ambiguous_side' };
    }

    const moveRes = applyAmericanMove(room.amBoard, tile, chosenSide, reqD);
    if (moveRes.error) return { error: moveRes.error };

    hand.splice(tileIndex, 1);
    room.amBoard = moveRes.board;
    room.requiredDouble = -1;
    room.drewThisTurn = false;
    room.consecutivePasses = 0;

    if (moveRes.pointsScored > 0) {
      room.scores[userId] = (room.scores[userId] || 0) + moveRes.pointsScored;
      const actorObj = room.players.find((p) => p.id === userId);
      room.lastMovePoints = {
        id: `${Date.now()}_${moveRes.placedId}`,
        userId,
        name: actorObj?.name || 'Player',
        points: moveRes.pointsScored,
        pipSum: moveRes.pipSum,
        at: Date.now(),
      };
    }

    const target = room.targetScore || AMERICAN_TARGET_SCORE;
    if (room.scores[userId] >= target) {
      applyRoundWin(room, userId, 'target_reached');
    } else if (hand.length === 0) {
      applyRoundWin(room, userId, 'domino');
    } else {
      room.turnUserId = getNextTurnId(room, userId);
    }

    publishDominoUpdate(roomId);
    return { room };
  }

  const fit = canPlayTileOnRoom(tile, room);

  let chosenSide = side;
  if (room.board.length === 0) {
    chosenSide = 'left';
  } else if (chosenSide !== 'left' && chosenSide !== 'right') {
    if (fit.left && !fit.right) chosenSide = 'left';
    else if (fit.right && !fit.left) chosenSide = 'right';
    else return { error: 'ambiguous_side' };
  }

  if (room.board.length > 0 && !fit[chosenSide]) {
    return { error: 'tile_does_not_fit' };
  }

  hand.splice(tileIndex, 1);

  if (room.board.length === 0) {
    room.board.push([tile[0], tile[1]]);
    room.startIdx = 0;
    room.leftVal = tile[0];
    room.rightVal = tile[1];
  } else if (chosenSide === 'left') {
    const oriented = tile[1] === room.leftVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
    room.board.unshift(oriented);
    room.startIdx = (room.startIdx || 0) + 1;
    room.leftVal = oriented[0];
  } else {
    const oriented = tile[0] === room.rightVal ? [tile[0], tile[1]] : [tile[1], tile[0]];
    room.board.push(oriented);
    room.rightVal = oriented[1];
  }

  room.consecutivePasses = 0;

  if (hand.length === 0) {
    applyRoundWin(room, userId, 'domino');
  } else {
    room.turnUserId = getNextTurnId(room, userId);
  }

  publishDominoUpdate(roomId);
  return { room };
}

export function drawDominoTile(roomId, userId) {
  const room = bus.rooms.get(roomId);
  if (!room || !isRoomParticipant(room, userId)) return { error: 'room_not_found' };
  if (room.status !== 'playing') return { error: 'not_playing' };
  if (room.turnUserId !== userId) return { error: 'not_your_turn' };
  if (room.pile.length === 0) return { error: 'pile_empty' };

  const hand = room.hands[userId] || [];
  if (hasAnyValidMove(hand, room)) {
    return { error: 'has_valid_move' };
  }

  if (room.gameVariant === 'american') {
    if (room.drewThisTurn) return { error: 'already_drew' };
    const count = Math.min(2, room.pile.length);
    for (let k = 0; k < count; k++) {
      hand.push(room.pile.pop());
    }
    room.drewThisTurn = true;
    publishDominoUpdate(roomId);
    return { room };
  }

  const drawn = room.pile.pop();
  hand.push(drawn);
  publishDominoUpdate(roomId);
  return { room };
}

export function passDominoTurn(roomId, userId) {
  const room = bus.rooms.get(roomId);
  if (!room || !isRoomParticipant(room, userId)) return { error: 'room_not_found' };
  if (room.status !== 'playing') return { error: 'not_playing' };
  if (room.turnUserId !== userId) return { error: 'not_your_turn' };

  const hand = room.hands[userId] || [];
  const isAm = room.gameVariant === 'american';
  if (hasAnyValidMove(hand, room)) {
    return { error: 'cannot_pass' };
  }
  if (!isAm && room.pile.length > 0) {
    return { error: 'cannot_pass' };
  }
  if (isAm && room.pile.length > 0 && !room.drewThisTurn) {
    return { error: 'must_draw_first' };
  }

  room.drewThisTurn = false;
  room.consecutivePasses += 1;
  const playerCount = (room.activeOrder || []).length || 2;

  if (room.consecutivePasses >= playerCount) {
    let minPips = Infinity;
    let winners = [];
    for (const pid of room.activeOrder) {
      const s = handPipSum(room.hands[pid] || []);
      if (s < minPips) {
        minPips = s;
        winners = [pid];
      } else if (s === minPips) {
        winners.push(pid);
      }
    }
    applyRoundWin(room, winners.length === 1 ? winners[0] : null, 'blocked');
  } else {
    room.turnUserId = getNextTurnId(room, userId);
  }

  publishDominoUpdate(roomId);
  return { room };
}

export function requestDominoRematch(roomId, userId, resetScores = false) {
  const room = bus.rooms.get(roomId);
  if (!room || !isRoomParticipant(room, userId)) return { error: 'room_not_found' };
  if (room.status === 'cancelled' || room.status === 'superseded') return { error: 'cancelled' };

  // Ignore duplicate "Next Round" clicks if the next round already started
  if (!resetScores && room.status === 'playing') {
    return { room };
  }

  const activeIds = room.activeOrder?.length ? room.activeOrder : room.players.filter((p) => p.joined).map((p) => p.id);
  const shouldReset = Boolean(resetScores || room.matchOver);

  if (shouldReset) {
    room.players.forEach((p) => {
      room.scores[p.id] = 0;
    });
    room.matchOver = false;
    room.matchWinnerUserId = null;
    room.lastWinnerUserId = null;
  }

  const prevWinner = shouldReset ? null : (room.winnerUserId || room.lastWinnerUserId || null);
  const round = dealRoundState(activeIds, prevWinner, room.gameVariant);
  Object.assign(room, round, { status: 'playing' });
  publishDominoUpdate(roomId);
  return { room };
}

export function leaveDominoRoom(roomId, userId) {
  const room = bus.rooms.get(roomId);
  if (!room || !isRoomParticipant(room, userId)) return null;
  if (room.status === 'superseded') return room;

  // In a waiting Room Code lobby, a guest leaving simply vacates their seat
  if (room.isCodeRoom && room.status === 'waiting' && room.hostId !== userId) {
    room.players = room.players.filter((p) => p.id !== userId);
    room.activeOrder = room.activeOrder.filter((id) => id !== userId);
    delete room.scores[userId];
    publishDominoUpdate(roomId);
    return room;
  }

  room.status = 'cancelled';
  room.cancelledBy = userId;
  if (room.joinCode && bus.codes.get(room.joinCode) === room.id) {
    bus.codes.delete(room.joinCode);
  }
  publishDominoUpdate(roomId);
  return room;
}

const ALLOWED_REACTIONS = ['👏', '🔥', '😂', '😮', '💀'];

export function sendDominoReaction(roomId, userId, emoji) {
  const room = bus.rooms.get(roomId);
  if (!room || !isRoomParticipant(room, userId)) return { error: 'room_not_found' };
  const safeEmoji = ALLOWED_REACTIONS.includes(emoji) ? emoji : '👏';
  const sender = room.players.find((p) => p.id === userId);
  room.lastReaction = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId,
    name: sender?.name || 'Player',
    emoji: safeEmoji,
    at: Date.now(),
  };
  publishDominoUpdate(roomId);
  return { room };
}

export function sanitizeDominoRoom(room, userId) {
  if (!room || !isRoomParticipant(room, userId)) return null;
  const isHost = room.hostId === userId;
  const me = room.players.find((p) => p.id === userId) || room.players[0];
  const activeIds = room.activeOrder || room.players.map((p) => p.id);
  const activePlayers = room.players.filter((p) => activeIds.includes(p.id));
  const others = activePlayers.filter((p) => p.id !== userId);
  const myHand = room.hands[userId] || [];
  const canMove = hasAnyValidMove(myHand, room);
  const turnPlayer = room.players.find((p) => p.id === room.turnUserId);
  const winnerPlayer = room.players.find((p) => p.id === room.winnerUserId);
  const matchWinnerPlayer = room.players.find((p) => p.id === room.matchWinnerUserId);
  const opp = others[0] || room.players[1] || me;
  const oppHand = room.hands[opp.id] || [];
  const revealHands = Boolean(room.openHand || room.status === 'ended');

  return {
    roomId: room.id,
    joinCode: room.joinCode || null,
    isCodeRoom: Boolean(room.isCodeRoom),
    status: room.status,
    supersededByRoomId: room.supersededByRoomId || null,
    isHost,
    gameVariant: room.gameVariant || 'classic',
    scoringMode: room.scoringMode || 'points101',
    targetScore: room.targetScore || 101,
    openHand: Boolean(room.openHand),
    matchOver: Boolean(room.matchOver),
    matchWinnerUserId: room.matchWinnerUserId || null,
    matchWinnerName: matchWinnerPlayer?.name || '',
    lastRoundPoints: room.lastRoundPoints || 0,
    lastMovePoints: room.lastMovePoints || null,
    playerCount: room.status === 'waiting' ? room.players.filter((p) => p.joined).length : activeIds.length,
    invitedCount: room.isCodeRoom ? 4 : room.players.length,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      username: p.username,
      joined: p.joined,
      score: room.scores[p.id] || 0,
      tileCount: (room.hands[p.id] || []).length,
      hand: revealHands || p.id === userId ? (room.hands[p.id] || []) : null,
    })),
    board: room.board,
    amBoard: room.gameVariant === 'american' ? room.amBoard || createEmptyAmBoard() : null,
    amEnds: room.gameVariant === 'american' ? getAmericanOpenEnds(room.amBoard) : null,
    amPipSum: room.gameVariant === 'american' ? computeAmericanPipSum(room.amBoard) : 0,
    amCoveredCount: room.gameVariant === 'american' ? getCoveredSideCount(room.amBoard) : 0,
    amOpeningCovered: room.gameVariant === 'american' ? isOpeningCovered(room.amBoard) : true,
    requiredDouble: room.requiredDouble ?? -1,
    drewThisTurn: Boolean(room.drewThisTurn),
    lastRoundDeductions: room.lastRoundDeductions || null,
    startIdx: room.startIdx || 0,
    leftVal: room.leftVal,
    rightVal: room.rightVal,
    pileCount: room.pile.length,
    turnUserId: room.turnUserId,
    turnName: turnPlayer?.name || 'Player',
    startedByLastWinner: Boolean(room.startedByLastWinner),
    isMyTurn: room.status === 'playing' && room.turnUserId === userId,
    winnerUserId: room.winnerUserId,
    winnerName: winnerPlayer?.name || '',
    endReason: room.endReason,
    cancelledBy: room.cancelledBy || null,
    myId: me.id,
    myName: me.name,
    myScore: room.scores[me.id] || 0,
    myHand,
    opponentId: opp.id,
    opponentName: opp.name,
    opponentUsername: opp.username,
    opponentScore: room.scores[opp.id] || 0,
    opponentCount: oppHand.length,
    opponentHand: revealHands ? oppHand : null,
    canPass:
      room.status === 'playing' &&
      room.turnUserId === userId &&
      !canMove &&
      (room.pile.length === 0 || (room.gameVariant === 'american' && Boolean(room.drewThisTurn))),
    canDraw:
      room.status === 'playing' &&
      room.turnUserId === userId &&
      !canMove &&
      room.pile.length > 0 &&
      (room.gameVariant !== 'american' || !room.drewThisTurn),
    lastReaction: room.lastReaction || null,
  };
}

export async function hydrateDominoRoom(roomId) {
  if (!roomId) return null;
  if (!isRedisConfigured()) return bus.rooms.get(roomId) || null;
  let currentId = roomId;
  let last = null;
  for (let i = 0; i < 6; i++) {
    const remote = await kvGet(`qahwa:room:domino:${currentId}`);
    if (!remote || typeof remote !== 'object') break;
    bus.rooms.set(remote.id, remote);
    if (remote.joinCode && remote.status !== 'cancelled' && remote.status !== 'superseded') {
      bus.codes.set(remote.joinCode, remote.id);
    }
    last = remote;
    if (remote.status === 'superseded' && remote.supersededBy && remote.supersededBy !== currentId) {
      currentId = remote.supersededBy;
      continue;
    }
    break;
  }
  return last;
}

export async function hydrateDominoByCode(rawCode) {
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4 || !isRedisConfigured()) return null;
  const entry = await kvGet(`qahwa:code:${code}`);
  if (!entry || entry.ns !== 'domino' || !entry.roomId) return null;
  return hydrateDominoRoom(entry.roomId);
}

export async function hydrateActiveDominoForUser(userId) {
  if (!userId || !isRedisConfigured()) return null;
  const activeId = await kvGet(`qahwa:domino:active:${userId}`);
  if (typeof activeId !== 'string' || !activeId) return null;
  return hydrateDominoRoom(activeId);
}

export async function persistDominoRoom(room) {
  if (!isRedisConfigured() || !room) return;
  const ttlSec = Math.floor(ROOM_TTL_MS / 1000);
  const ops = [kvSet(`qahwa:room:domino:${room.id}`, room, ttlSec)];
  if (room.joinCode) {
    if (room.status === 'cancelled' || room.status === 'superseded') {
      ops.push(kvDel(`qahwa:code:${room.joinCode}`));
    } else {
      ops.push(kvSet(`qahwa:code:${room.joinCode}`, { ns: 'domino', gameType: 'domino', roomId: room.id }, ttlSec));
    }
  }
  // Track active room per signed-in participant
  if (room.status === 'waiting' || room.status === 'playing') {
    for (const p of room.players || []) {
      if (p?.id && !String(p.id).startsWith('guest_')) {
        ops.push(kvSet(`qahwa:domino:active:${p.id}`, room.id, ttlSec));
      }
    }
  } else if (room.status === 'cancelled') {
    for (const p of room.players || []) {
      if (p?.id && !String(p.id).startsWith('guest_')) {
        ops.push(kvDel(`qahwa:domino:active:${p.id}`));
      }
    }
  }
  await Promise.all(ops);
}
