import { EventEmitter } from 'events';
import crypto from 'crypto';
import {
  SKREW_THEMES,
  canBasraMatch,
  createShuffledSkrewDeck,
  handScore,
  normalizeVariant,
} from './skrewDeck';
import { flushDb, pushGameInvite, recordMatchResult } from './db';
import { isRedisConfigured, kvDel, kvGet, kvSet } from './kv';

const globalForSkrew = globalThis;

if (!globalForSkrew.__qahwaSkrewBus) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(500);
  globalForSkrew.__qahwaSkrewBus = {
    emitter,
    rooms: new Map(), // roomId -> room
    codes: new Map(), // 4-digit joinCode -> roomId
  };
}

const bus = globalForSkrew.__qahwaSkrewBus;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_PLAYERS = 6;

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
  for (let i = 0; i < 60; i++) {
    const code = String(1000 + crypto.randomInt(9000));
    if (!bus.codes.has(code) && (!domCodes || !domCodes.has(code)) && (!gmCodes || !gmCodes.has(code))) {
      return code;
    }
  }
  return String(1000 + crypto.randomInt(9000));
}

function drawOneFromDeck(room) {
  if (room.deck.length === 0 && room.discard.length > 1) {
    const top = room.discard.pop();
    const recycled = room.discard.splice(0).map((c) => ({ ...c, exposed: false }));
    for (let i = recycled.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [recycled[i], recycled[j]] = [recycled[j], recycled[i]];
    }
    room.deck = recycled;
    room.discard = [top];
  }
  return room.deck.pop() || null;
}

function dealNewRound(room, startSeat = 0) {
  const deck = createShuffledSkrewDeck(
    room.variant || 'classic',
    () => crypto.randomInt(1_000_000) / 1_000_000
  );
  const hands = {};
  const initialPeeked = {};
  for (const p of room.players) {
    hands[p.id] = deck.splice(0, 4);
    // Authentic Skrew rule: players see ONLY the 2 rightmost cards (slots 2 & 3) at round start
    initialPeeked[p.id] = [2, 3];
  }
  const firstDiscard = deck.pop();
  room.deck = deck;
  room.discard = firstDiscard ? [firstDiscard] : [];
  room.hands = hands;
  room.initialPeeked = initialPeeked;
  room.exposedPlayers = [];
  room.readyIds = [];
  room.status = 'peek_start'; // 'waiting' | 'peek_start' | 'playing' | 'round_end' | 'cancelled'
  room.turnIndex = startSeat % room.players.length;
  room.subPhase = 'choose'; // 'choose' | 'drawn' | 'action' | 'reveal_wait' | 'boom_discard'
  room.drawnCard = null;
  room.pendingAction = null;
  room.privateReveal = null;
  room.skrewCallerId = null;
  room.finalTurnsLeft = null;
  room.turnsPlayed = 0;
  room.discardMatchLocked = false;
  room.lastRoundResults = null;
  room.eventBanner = null;
  room.lastMoveAnim = null;
}

function setMoveAnim(room, anim) {
  room.lastMoveAnim = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ...anim,
  };
}

function setBanner(room, text, type = 'info') {
  room.eventBanner = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    text,
    type,
  };
}

function finalizeRound(room, reason = 'skrew') {
  room.status = 'round_end';
  room.subPhase = 'choose';
  room.drawnCard = null;
  room.pendingAction = null;
  room.privateReveal = null;

  const themeCfg = SKREW_THEMES[normalizeVariant(room.variant)];
  const rawSums = {};
  let minSum = Infinity;
  for (const p of room.players) {
    const s = handScore(room.hands[p.id] || []);
    rawSums[p.id] = s;
    if (s < minSum) minSum = s;
  }

  const callerId = room.skrewCallerId;
  let callerSucceeded = false;
  if (callerId) {
    const callerSum = rawSums[callerId];
    const othersMin = Math.min(
      ...room.players.filter((p) => p.id !== callerId).map((p) => rawSums[p.id])
    );
    callerSucceeded = callerSum < othersMin;
  }

  const roundPts = {};
  for (const p of room.players) {
    if (p.id === callerId) {
      if (callerSucceeded) {
        roundPts[p.id] = 0;
      } else if (themeCfg?.noDoublePenalty) {
        roundPts[p.id] = rawSums[p.id];
      } else {
        roundPts[p.id] = Math.max(rawSums[p.id], 1) * 2;
      }
    } else if (reason === 'mesaharaty' && rawSums[p.id] === minSum) {
      roundPts[p.id] = 0;
    } else {
      roundPts[p.id] = rawSums[p.id];
    }
    room.scores[p.id] = (room.scores[p.id] || 0) + roundPts[p.id];
  }

  room.lastRoundResults = {
    reason,
    callerId,
    callerSucceeded,
    noDoublePenalty: Boolean(themeCfg?.noDoublePenalty),
    rawSums,
    roundPts,
  };

  if (room.roundNumber >= room.totalRounds) {
    room.matchOver = true;
    const sorted = [...room.players].sort((a, b) => (room.scores[a.id] || 0) - (room.scores[b.id] || 0));
    room.matchWinnerId = sorted[0]?.id || null;
    if (room.matchWinnerId) {
      recordMatchResult(
        room.matchWinnerId,
        sorted.slice(1).map((p) => p.id)
      );
    }
  }
}

function advanceTurn(room, step = 1) {
  room.subPhase = 'choose';
  room.drawnCard = null;
  room.pendingAction = null;
  room.privateReveal = null;
  room.turnsPlayed += 1;

  // Check if anyone emptied their hand
  const emptyPlayer = room.players.find((p) => (room.hands[p.id] || []).length === 0);
  if (emptyPlayer) {
    finalizeRound(room, 'empty');
    return;
  }

  if (room.skrewCallerId) {
    room.finalTurnsLeft -= 1;
    if (room.finalTurnsLeft <= 0) {
      finalizeRound(room, 'skrew');
      return;
    }
  }

  const advanceBy = Math.max(1, Number(step) || 1);
  room.turnIndex = (room.turnIndex + advanceBy) % room.players.length;
}

export function publishSkrewRoom(roomId) {
  const room = bus.rooms.get(roomId);
  if (!room) return;
  room.updatedAt = Date.now();
  room.version = (room.version || 0) + 1;
  bus.emitter.emit(`skrew:${roomId}`, room);
}

export function subscribeSkrewRoom(roomId, listener) {
  const ev = `skrew:${roomId}`;
  bus.emitter.on(ev, listener);
  return () => bus.emitter.off(ev, listener);
}

export function getSkrewRoom(roomId) {
  pruneRooms();
  return bus.rooms.get(roomId) || null;
}

export async function hydrateSkrewRoom(roomId) {
  if (!roomId) return null;
  if (!isRedisConfigured()) return getSkrewRoom(roomId);
  const remote = await kvGet(`qahwa:room:skrew:${roomId}`);
  if (!remote || typeof remote !== 'object') return null;
  bus.rooms.set(remote.id, remote);
  if (remote.joinCode && remote.status !== 'cancelled') {
    bus.codes.set(remote.joinCode, remote.id);
  }
  return remote;
}

export async function hydrateSkrewByCode(rawCode) {
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4 || !isRedisConfigured()) return null;
  const entry = await kvGet(`qahwa:code:${code}`);
  if (!entry || entry.ns !== 'skrew' || !entry.roomId) return null;
  return hydrateSkrewRoom(entry.roomId);
}

export async function persistSkrewRoom(room, { syncUserDb = false } = {}) {
  if (!isRedisConfigured() || !room) return;
  const ttlSec = Math.floor(ROOM_TTL_MS / 1000);
  const ops = [kvSet(`qahwa:room:skrew:${room.id}`, room, ttlSec)];
  if (room.joinCode) {
    if (room.status === 'cancelled') {
      ops.push(kvDel(`qahwa:code:${room.joinCode}`));
    } else {
      ops.push(kvSet(`qahwa:code:${room.joinCode}`, { ns: 'skrew', gameType: 'skrew', roomId: room.id }, ttlSec));
    }
  }
  if (syncUserDb || room.matchOver) {
    ops.push(flushDb());
  }
  await Promise.all(ops);
}

export function isSkrewParticipant(room, actorId) {
  return Boolean(room && actorId && room.players.some((p) => p.id === actorId));
}

export function createSkrewRoom({ hostUser, totalRounds = 5, variant = 'classic', invitedFriends = [] }) {
  pruneRooms();
  const roomId = `skr_${crypto.randomBytes(6).toString('hex')}`;
  const joinCode = generateJoinCode();
  const now = Date.now();
  const safeVariant = normalizeVariant(variant);

  const hostPlayer = {
    id: hostUser.id,
    username: hostUser.username || 'host',
    name: hostUser.name || hostUser.username || 'Host',
    joined: true,
  };

  const room = {
    id: roomId,
    joinCode,
    variant: safeVariant,
    status: 'waiting',
    createdAt: now,
    updatedAt: now,
    version: 1,
    hostId: hostUser.id,
    totalRounds: totalRounds === 1 ? 1 : 5,
    roundNumber: 1,
    matchOver: false,
    matchWinnerId: null,
    players: [hostPlayer],
    scores: { [hostUser.id]: 0 },
    hands: {},
    deck: [],
    discard: [],
    initialPeeked: {},
    exposedPlayers: [],
    readyIds: [],
    turnIndex: 0,
    subPhase: 'choose',
    drawnCard: null,
    pendingAction: null,
    privateReveal: null,
    skrewCallerId: null,
    finalTurnsLeft: null,
    turnsPlayed: 0,
    discardMatchLocked: false,
    lastRoundResults: null,
    eventBanner: null,
    lastMoveAnim: null,
  };

  bus.rooms.set(roomId, room);
  bus.codes.set(joinCode, roomId);

  const modeTitle = SKREW_THEMES[safeVariant]?.nameAr || 'Skrew';
  for (const target of invitedFriends.slice(0, MAX_PLAYERS - 1)) {
    if (target?.id) {
      pushGameInvite({
        fromUser: hostUser,
        toUserId: target.id,
        gameType: 'skrew',
        roomId,
        joinCode,
        label: `Skrew · ${modeTitle}`,
      });
    }
  }

  return { room };
}

function joinSeat(room, actor) {
  const existing = room.players.find((p) => p.id === actor.id);
  if (existing) {
    existing.joined = true;
    if (actor.name) existing.name = actor.name;
    publishSkrewRoom(room.id);
    return { room };
  }
  if (room.status !== 'waiting') return { error: 'already_started' };
  if (room.players.length >= MAX_PLAYERS) return { error: 'room_full' };

  room.players.push({
    id: actor.id,
    username: actor.username || `player${room.players.length + 1}`,
    name: actor.name || actor.username || `Player ${room.players.length + 1}`,
    joined: true,
  });
  room.scores[actor.id] = 0;
  publishSkrewRoom(room.id);
  return { room };
}

export function joinSkrewByCode(rawCode, actor) {
  pruneRooms();
  const code = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
  if (code.length !== 4) return { error: 'invalid_code' };
  const rid = bus.codes.get(code);
  const room = rid ? bus.rooms.get(rid) : null;
  if (!room || room.status === 'cancelled') return { error: 'invalid_code' };
  return joinSeat(room, actor);
}

export function joinSkrewById(roomId, actor) {
  pruneRooms();
  const room = bus.rooms.get(roomId);
  if (!room || room.status === 'cancelled') return { error: 'room_not_found' };
  return joinSeat(room, actor);
}

export function startSkrewRoom(roomId, actorId) {
  const room = bus.rooms.get(roomId);
  if (!room || room.hostId !== actorId) return { error: 'forbidden' };
  if (room.status !== 'waiting') return { error: 'already_started' };
  if (room.players.length < 2) return { error: 'need_more_players' };

  room.roundNumber = 1;
  room.matchOver = false;
  room.matchWinnerId = null;
  room.players.forEach((p) => { room.scores[p.id] = 0; });
  dealNewRound(room, 0);
  publishSkrewRoom(roomId);
  return { room };
}

export function handleSkrewAction(roomId, actorId, body) {
  const room = bus.rooms.get(roomId);
  if (!room || !isSkrewParticipant(room, actorId)) return { error: 'room_not_found' };
  if (room.status === 'cancelled') return { error: 'cancelled' };

  const action = body?.action;
  const activePlayer = room.players[room.turnIndex];
  const isTurn = room.status === 'playing' && activePlayer?.id === actorId;
  const actorObj = room.players.find((p) => p.id === actorId);

  // 1. Initial peek phase (each player sees only the 2 rightmost cards: slots 2 & 3)
  if (action === 'ready_initial') {
    if (room.status !== 'peek_start') return { error: 'wrong_phase' };
    if (!room.readyIds.includes(actorId)) room.readyIds.push(actorId);
    if (room.readyIds.length >= room.players.length) {
      room.status = 'playing';
      room.initialPeeked = {};
    }
    publishSkrewRoom(roomId);
    return { room };
  }

  // 1b. Oscar Boom ("البوم") — every OTHER player discards 1 card of their choice
  if (action === 'boom_pick') {
    if (room.status !== 'playing' || room.subPhase !== 'boom_discard' || !room.pendingAction) {
      return { error: 'not_boom_phase' };
    }
    const pendingIds = room.pendingAction.boomPendingIds || [];
    if (!pendingIds.includes(actorId)) return { error: 'not_your_boom' };
    const slot = Number(body?.slotIndex);
    const hand = room.hands[actorId] || [];
    if (slot < 0 || slot >= hand.length) return { error: 'invalid_slot' };

    const removed = hand.splice(slot, 1)[0];
    room.discard.push({ ...removed, exposed: false });
    room.discardMatchLocked = true;
    room.pendingAction.boomPendingIds = pendingIds.filter((id) => id !== actorId);
    setMoveAnim(room, { type: 'to_discard', actorId, slot, card: removed });

    if (hand.length === 0) {
      finalizeRound(room, 'empty');
    } else if (room.pendingAction.boomPendingIds.length === 0) {
      advanceTurn(room);
    }
    publishSkrewRoom(roomId);
    return { room };
  }

  // 2. Matching throw ("بصرة" on top discard, including Red 25 burning Green 0)
  // Authentic rule: Option 3 of your turn (ends your turn! Right = -1 card, Wrong = you take BOTH cards off the table!)
  if (action === 'match_basra') {
    if (!isTurn || room.subPhase !== 'choose') return { error: 'cannot_match' };
    const slot = Number(body?.slotIndex);
    const hand = room.hands[actorId] || [];
    const top = room.discard[room.discard.length - 1];
    if (!top || slot < 0 || slot >= hand.length) return { error: 'invalid_slot' };

    const card = hand[slot];
    if (canBasraMatch(card, top)) {
      hand.splice(slot, 1);
      room.discard.push({ ...card, exposed: false });
      room.discardMatchLocked = true;
      setMoveAnim(room, { type: 'to_discard', actorId, slot, card });
      const burned = card.matchKey === '25' && top.matchKey === '0';
      setBanner(
        room,
        burned ? `${actorObj?.name || 'Player'} burned Green 0 with Red 25!` : `${actorObj?.name || 'Player'} matched Basra!`,
        'basra'
      );
      advanceTurn(room);
    } else {
      // Wrong Basra: player keeps their card AND must take the top discard card off the table (both cards in hand!)
      const takenTop = room.discard.pop();
      if (takenTop) {
        hand.push({ ...takenTop, exposed: room.exposedPlayers.includes(actorId) });
      }
      room.discardMatchLocked = true;
      setMoveAnim(room, { type: 'discard_to_player', actorId, slot: hand.length - 1, card: takenTop });
      setBanner(room, `${actorObj?.name || 'Player'} missed Basra — took both cards`, 'penalty');
      advanceTurn(room);
    }
    publishSkrewRoom(roomId);
    return { room };
  }

  // 2b. Basra matching throw directly against your own drawn card!
  if (action === 'match_drawn') {
    if (!isTurn || room.subPhase !== 'drawn' || !room.drawnCard) return { error: 'cannot_match' };
    const slot = Number(body?.slotIndex);
    const hand = room.hands[actorId] || [];
    if (slot < 0 || slot >= hand.length) return { error: 'invalid_slot' };

    const drawn = room.drawnCard;
    const card = hand[slot];
    room.drawnCard = null;
    if (canBasraMatch(card, drawn)) {
      hand.splice(slot, 1);
      room.discard.push({ ...drawn, exposed: false }, { ...card, exposed: false });
      setMoveAnim(room, { type: 'to_discard', actorId, slot, card });
      const burned = card.matchKey === '25' && drawn.matchKey === '0';
      setBanner(
        room,
        burned ? `${actorObj?.name || 'Player'} burned Green 0 with Red 25!` : `${actorObj?.name || 'Player'} matched Basra!`,
        'basra'
      );
      advanceTurn(room);
    } else {
      hand.push({ ...drawn, exposed: room.exposedPlayers.includes(actorId) });
      setMoveAnim(room, { type: 'discard_to_player', actorId, slot: hand.length - 1, card: drawn });
      setBanner(room, `${actorObj?.name || 'Player'} missed Basra — took drawn card`, 'penalty');
      advanceTurn(room);
    }
    publishSkrewRoom(roomId);
    return { room };
  }

  // 3. Turn-specific actions
  if (action === 'draw_deck') {
    if (!isTurn || room.subPhase !== 'choose') return { error: 'not_your_turn' };
    const c = drawOneFromDeck(room);
    if (!c) {
      finalizeRound(room, 'deck_empty');
      publishSkrewRoom(roomId);
      return { room };
    }
    room.drawnCard = c;
    room.subPhase = 'drawn';
    publishSkrewRoom(roomId);
    return { room };
  }

  if (action === 'take_discard') {
    if (!isTurn || room.subPhase !== 'choose') return { error: 'not_your_turn' };
    if (room.discard.length === 0) return { error: 'no_discard' };
    const slot = Number(body?.slotIndex);
    const hand = room.hands[actorId] || [];
    if (slot < 0 || slot >= hand.length) return { error: 'invalid_slot' };

    const taken = room.discard.pop();
    const old = hand[slot];
    hand[slot] = { ...taken, exposed: room.exposedPlayers.includes(actorId) };
    room.discard.push({ ...old, exposed: false });
    room.discardMatchLocked = false;
    setMoveAnim(room, { type: 'take_discard', actorId, slot, takenCard: taken, discardedCard: old });
    advanceTurn(room);
    publishSkrewRoom(roomId);
    return { room };
  }

  if (action === 'swap_drawn') {
    if (!isTurn || room.subPhase !== 'drawn' || !room.drawnCard) return { error: 'invalid_state' };
    const slot = Number(body?.slotIndex);
    const hand = room.hands[actorId] || [];
    if (slot < 0 || slot >= hand.length) return { error: 'invalid_slot' };

    const old = hand[slot];
    hand[slot] = { ...room.drawnCard, exposed: room.exposedPlayers.includes(actorId) };
    room.drawnCard = null;
    room.discard.push({ ...old, exposed: false });
    room.discardMatchLocked = false;
    setMoveAnim(room, { type: 'swap_drawn', actorId, slot, discardedCard: old });
    advanceTurn(room);
    publishSkrewRoom(roomId);
    return { room };
  }

  if (action === 'discard_drawn') {
    if (!isTurn || room.subPhase !== 'drawn' || !room.drawnCard) return { error: 'invalid_state' };
    const card = room.drawnCard;
    room.drawnCard = null;
    room.discard.push({ ...card, exposed: false });
    room.discardMatchLocked = false;
    setMoveAnim(room, { type: 'discard_drawn', actorId, card });

    // Immediate expansion effects upon discard
    if (card.action === 'mesaharaty') {
      setBanner(room, `${actorObj?.name || 'لاعب'} رمى المسحراتي! كله كشف ورقه فوراً`, 'skrew');
      finalizeRound(room, 'mesaharaty');
      publishSkrewRoom(roomId);
      return { room };
    }

    if (card.action === 'oscar_roar') {
      dealNewRound(room, room.turnIndex);
      setBanner(room, `صرخة أوسكار! ${actorObj?.name || 'لاعب'} عاد توزيع الجولة من الأول`, 'skrew');
      publishSkrewRoom(roomId);
      return { room };
    }

    if (card.action === 'skip_next') {
      setBanner(room, `${actorObj?.name || 'لاعب'} لعب ${card.label} — تخطي دور الخصم`, 'info');
      advanceTurn(room, 2);
      publishSkrewRoom(roomId);
      return { room };
    }

    if (card.action === 'khoshaf') {
      const khoshafCards = [];
      for (let i = 0; i < 4; i++) {
        const c = drawOneFromDeck(room);
        if (c) khoshafCards.push(c);
      }
      if (khoshafCards.length === 0) {
        advanceTurn(room);
      } else {
        room.subPhase = 'action';
        room.pendingAction = { type: 'khoshaf', card, khoshafCards };
      }
      publishSkrewRoom(roomId);
      return { room };
    }

    if (card.action === 'boom') {
      const boomPendingIds = room.players
        .filter((p) => p.id !== actorId && (room.hands[p.id] || []).length > 0)
        .map((p) => p.id);
      if (boomPendingIds.length === 0) {
        advanceTurn(room);
      } else {
        room.subPhase = 'boom_discard';
        room.pendingAction = { type: 'boom', card, boomPendingIds };
        setBanner(room, `بوم! ${actorObj?.name || 'لاعب'} وقع في لغم — الكل يرمي كارت`, 'skrew');
      }
      publishSkrewRoom(roomId);
      return { room };
    }

    if (card.action) {
      room.subPhase = 'action';
      room.pendingAction = {
        type: card.action,
        card,
        aroundVisited: [],
        aroundSelfSlots: [],
      };
    } else {
      advanceTurn(room);
    }
    publishSkrewRoom(roomId);
    return { room };
  }

  if (action === 'use_action') {
    if (!isTurn || room.subPhase !== 'action' || !room.pendingAction) return { error: 'no_action' };
    const type = room.pendingAction.type;

    if (type === 'peek_self') {
      const slot = Number(body?.slotIndex);
      const hand = room.hands[actorId] || [];
      if (slot < 0 || slot >= hand.length) return { error: 'invalid_slot' };
      room.privateReveal = {
        viewerId: actorId,
        targets: [{ playerId: actorId, slotIndex: slot, card: hand[slot] }],
      };
      room.subPhase = 'reveal_wait';
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'peek_opp') {
      const targetId = body?.targetPlayerId;
      const slot = Number(body?.slotIndex);
      if (!targetId || targetId === actorId) return { error: 'invalid_target' };
      const tHand = room.hands[targetId] || [];
      if (slot < 0 || slot >= tHand.length) return { error: 'invalid_slot' };
      room.privateReveal = {
        viewerId: actorId,
        targets: [{ playerId: targetId, slotIndex: slot, card: tHand[slot] }],
      };
      room.subPhase = 'reveal_wait';
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'swap') {
      const mySlot = Number(body?.mySlot);
      const targetId = body?.targetPlayerId;
      const targetSlot = Number(body?.targetSlot);
      const myHand = room.hands[actorId] || [];
      const tHand = room.hands[targetId] || [];
      if (!targetId || targetId === actorId || mySlot < 0 || mySlot >= myHand.length || targetSlot < 0 || targetSlot >= tHand.length) {
        return { error: 'invalid_swap' };
      }
      const myCard = myHand[mySlot];
      const oppCard = tHand[targetSlot];
      // Mesaharaty Cannon rule: card taken FROM an exposed player stays exposed on taker!
      const oppWasExposed = Boolean(oppCard.exposed || room.exposedPlayers.includes(targetId));
      const meWasExposed = Boolean(myCard.exposed || room.exposedPlayers.includes(actorId));
      myHand[mySlot] = { ...oppCard, exposed: oppWasExposed || room.exposedPlayers.includes(actorId) };
      tHand[targetSlot] = { ...myCard, exposed: meWasExposed || room.exposedPlayers.includes(targetId) };

      const opp = room.players.find((p) => p.id === targetId);
      setMoveAnim(room, { type: 'swap_players', actorId, mySlot, targetId, targetSlot });
      setBanner(room, `${actorObj?.name} بدّل كارت مع ${opp?.name}`, 'swap');
      advanceTurn(room);
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'basra') {
      const slot = Number(body?.slotIndex);
      const hand = room.hands[actorId] || [];
      if (slot < 0 || slot >= hand.length) return { error: 'invalid_slot' };
      const removed = hand.splice(slot, 1)[0];
      room.discard.push({ ...removed, exposed: false });
      room.discardMatchLocked = false;
      setMoveAnim(room, { type: 'to_discard', actorId, slot, card: removed });
      advanceTurn(room);
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'give_only') {
      const mySlot = Number(body?.mySlot);
      const targetId = body?.targetPlayerId;
      const myHand = room.hands[actorId] || [];
      const tHand = room.hands[targetId] || [];
      if (!targetId || targetId === actorId || mySlot < 0 || mySlot >= myHand.length) {
        return { error: 'invalid_give' };
      }
      const given = myHand.splice(mySlot, 1)[0];
      const keepExposed = Boolean(given.exposed || room.exposedPlayers.includes(actorId) || room.exposedPlayers.includes(targetId));
      tHand.push({ ...given, exposed: keepExposed });
      const opp = room.players.find((p) => p.id === targetId);
      setMoveAnim(room, { type: 'give_card', actorId, mySlot, targetId, targetSlot: tHand.length - 1 });
      setBanner(room, `${actorObj?.name} لبّس ${opp?.name} كارت (خد بس)`, 'swap');
      advanceTurn(room);
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'see_swap') {
      // Step 1: pick an opponent card to peek
      if (!room.pendingAction.seeSwapTarget) {
        const targetId = body?.targetPlayerId;
        const slot = Number(body?.slotIndex);
        if (!targetId || targetId === actorId) return { error: 'invalid_target' };
        const tHand = room.hands[targetId] || [];
        if (slot < 0 || slot >= tHand.length) return { error: 'invalid_slot' };
        room.pendingAction.seeSwapTarget = { playerId: targetId, slotIndex: slot };
        room.privateReveal = {
          viewerId: actorId,
          targets: [{ playerId: targetId, slotIndex: slot, card: tHand[slot] }],
        };
        publishSkrewRoom(roomId);
        return { room };
      }

      // Step 2: decide to swap with self, swap with another opponent, or skip
      const decision = body?.decision;
      const target = room.pendingAction.seeSwapTarget;
      const tHand = room.hands[target.playerId] || [];
      if (decision === 'skip') {
        advanceTurn(room);
        publishSkrewRoom(roomId);
        return { room };
      }
      if (decision === 'swap_self') {
        const mySlot = Number(body?.mySlot);
        const myHand = room.hands[actorId] || [];
        if (mySlot < 0 || mySlot >= myHand.length || target.slotIndex >= tHand.length) return { error: 'invalid_swap' };
        const myCard = myHand[mySlot];
        const oppCard = tHand[target.slotIndex];
        const oppWasExposed = Boolean(oppCard.exposed || room.exposedPlayers.includes(target.playerId));
        const meWasExposed = Boolean(myCard.exposed || room.exposedPlayers.includes(actorId));
        myHand[mySlot] = { ...oppCard, exposed: oppWasExposed || room.exposedPlayers.includes(actorId) };
        tHand[target.slotIndex] = { ...myCard, exposed: meWasExposed || room.exposedPlayers.includes(target.playerId) };
        setMoveAnim(room, {
          type: 'swap_players',
          actorId,
          mySlot,
          targetId: target.playerId,
          targetSlot: target.slotIndex,
        });
        advanceTurn(room);
        publishSkrewRoom(roomId);
        return { room };
      }
      if (decision === 'swap_other') {
        const otherId = body?.otherPlayerId;
        const otherSlot = Number(body?.otherSlot);
        const oHand = room.hands[otherId] || [];
        if (!otherId || otherId === actorId || otherId === target.playerId || otherSlot < 0 || otherSlot >= oHand.length) {
          return { error: 'invalid_swap' };
        }
        const aCard = tHand[target.slotIndex];
        const bCard = oHand[otherSlot];
        const aExp = Boolean(aCard.exposed || room.exposedPlayers.includes(target.playerId));
        const bExp = Boolean(bCard.exposed || room.exposedPlayers.includes(otherId));
        tHand[target.slotIndex] = { ...bCard, exposed: bExp || room.exposedPlayers.includes(target.playerId) };
        oHand[otherSlot] = { ...aCard, exposed: aExp || room.exposedPlayers.includes(otherId) };
        setMoveAnim(room, {
          type: 'swap_players',
          actorId: target.playerId,
          mySlot: target.slotIndex,
          targetId: otherId,
          targetSlot: otherSlot,
        });
        advanceTurn(room);
        publishSkrewRoom(roomId);
        return { room };
      }
      return { error: 'invalid_decision' };
    }

    if (type === 'wildcard') {
      const allowed = ['peek_self', 'peek_opp', 'basra', 'swap', 'around', 'give_only', 'see_swap'];
      const chosen = body?.chosenAction;
      if (!allowed.includes(chosen)) return { error: 'invalid_wildcard' };
      room.pendingAction = {
        type: chosen,
        card: room.pendingAction.card,
        aroundVisited: [],
        aroundSelfSlots: [],
      };
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'cannon') {
      const targetId = body?.targetPlayerId;
      if (!targetId || targetId === actorId) return { error: 'invalid_target' };
      const tHand = room.hands[targetId] || [];
      if (!room.exposedPlayers.includes(targetId)) room.exposedPlayers.push(targetId);
      tHand.forEach((c) => { c.exposed = true; });
      const opp = room.players.find((p) => p.id === targetId);
      setBanner(room, `المدفع! ورق ${opp?.name || 'الخصم'} مكشوف لآخر الجولة`, 'skrew');
      advanceTurn(room);
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'khoshaf') {
      const pickIdx = Number(body?.pickIndex);
      const list = room.pendingAction.khoshafCards || [];
      if (pickIdx < 0 || pickIdx >= list.length) return { error: 'invalid_pick' };
      const picked = list[pickIdx];
      const rest = list.filter((_, i) => i !== pickIdx);
      // Put remaining 3 cards cleanly at the bottom of the deck
      room.deck.unshift(...rest);
      room.pendingAction = null;
      room.drawnCard = picked;
      room.subPhase = 'drawn';
      publishSkrewRoom(roomId);
      return { room };
    }

    if (type === 'around') {
      const targetId = body?.targetPlayerId || actorId;
      const slot = Number(body?.slotIndex);
      const tHand = room.hands[targetId] || [];
      if (!targetId || slot < 0 || slot >= tHand.length) return { error: 'invalid_slot' };

      const visited = Array.isArray(room.pendingAction.aroundVisited)
        ? room.pendingAction.aroundVisited.slice()
        : [];
      const selfSlots = Array.isArray(room.pendingAction.aroundSelfSlots)
        ? room.pendingAction.aroundSelfSlots.slice()
        : [];
      const oppVisitedCount = visited.filter((id) => id !== actorId).length;
      const totalWithCards = room.players.filter((p) => (room.hands[p.id] || []).length > 0).length;
      const prevTargets = room.privateReveal?.viewerId === actorId ? room.privateReveal.targets : [];

      if (targetId === actorId) {
        if (oppVisitedCount > 0 && selfSlots.length >= 1) return { error: 'already_peeked_self' };
        if (oppVisitedCount === 0 && (selfSlots.length >= 2 || selfSlots.includes(slot))) {
          return { error: 'invalid_self_peek' };
        }
        selfSlots.push(slot);
        if (!visited.includes(actorId)) visited.push(actorId);
        const nextTargets = [
          ...prevTargets.filter((t) => !(t.playerId === actorId && t.slotIndex === slot)),
          { playerId: actorId, slotIndex: slot, card: tHand[slot] },
        ];
        room.pendingAction.aroundVisited = visited;
        room.pendingAction.aroundSelfSlots = selfSlots;
        room.privateReveal = { viewerId: actorId, targets: nextTargets };

        if ((oppVisitedCount === 0 && selfSlots.length >= 2) || (oppVisitedCount > 0 && visited.length >= totalWithCards)) {
          room.subPhase = 'reveal_wait';
        }
      } else {
        if (selfSlots.length >= 2 || visited.includes(targetId)) return { error: 'invalid_target' };
        visited.push(targetId);
        const nextTargets = [
          ...prevTargets.filter((t) => t.playerId !== targetId),
          { playerId: targetId, slotIndex: slot, card: tHand[slot] },
        ];
        room.pendingAction.aroundVisited = visited;
        room.pendingAction.aroundSelfSlots = selfSlots;
        room.privateReveal = { viewerId: actorId, targets: nextTargets };

        if (visited.length >= totalWithCards) {
          room.subPhase = 'reveal_wait';
        }
      }

      publishSkrewRoom(roomId);
      return { room };
    }
  }

  if (action === 'finish_action') {
    if (!isTurn) return { error: 'not_your_turn' };
    if (room.subPhase === 'reveal_wait' || room.subPhase === 'action') {
      advanceTurn(room);
      publishSkrewRoom(roomId);
    }
    return { room };
  }

  if (action === 'call_skrew') {
    if (!isTurn || room.subPhase !== 'choose') return { error: 'cannot_skrew' };
    if (room.skrewCallerId) return { error: 'already_called' };
    if (room.turnsPlayed < room.players.length) return { error: 'too_early' };

    room.skrewCallerId = actorId;
    room.finalTurnsLeft = room.players.length - 1;
    setBanner(room, `سكرو! (${actorObj?.name || 'لاعب'}) — آخر دور للباقي`, 'skrew');
    room.turnIndex = (room.turnIndex + 1) % room.players.length;
    publishSkrewRoom(roomId);
    return { room };
  }

  if (action === 'next_round') {
    if (room.status !== 'round_end') return { error: 'not_round_end' };
    if (room.matchOver) {
      room.roundNumber = 1;
      room.matchOver = false;
      room.matchWinnerId = null;
      room.players.forEach((p) => { room.scores[p.id] = 0; });
    } else {
      room.roundNumber += 1;
    }
    dealNewRound(room, room.roundNumber - 1);
    publishSkrewRoom(roomId);
    return { room };
  }

  return { error: 'unknown_action' };
}

export function leaveSkrewRoom(roomId, actorId) {
  const room = bus.rooms.get(roomId);
  if (!room || !isSkrewParticipant(room, actorId)) return null;
  if (room.status === 'waiting' && room.hostId !== actorId) {
    room.players = room.players.filter((p) => p.id !== actorId);
    delete room.scores[actorId];
    publishSkrewRoom(roomId);
    return room;
  }
  room.status = 'cancelled';
  if (room.joinCode && bus.codes.get(room.joinCode) === room.id) {
    bus.codes.delete(room.joinCode);
  }
  publishSkrewRoom(roomId);
  return room;
}

export function sanitizeSkrewRoom(room, actorId) {
  if (!room || !isSkrewParticipant(room, actorId)) return null;
  const activePlayer = room.players[room.turnIndex] || room.players[0];
  const isMyTurn = room.status === 'playing' && activePlayer?.id === actorId;
  const revealAll = room.status === 'round_end';

  const privateMap = new Map();
  if (room.privateReveal && room.privateReveal.viewerId === actorId) {
    for (const t of room.privateReveal.targets) {
      privateMap.set(`${t.playerId}:${t.slotIndex}`, t.card);
    }
  }
  const initialSeen = room.status === 'peek_start' ? room.initialPeeked[actorId] || [] : [];

  const players = room.players.map((p, seatIdx) => {
    const rawHand = room.hands[p.id] || [];
    const playerExposed = (room.exposedPlayers || []).includes(p.id);
    const safeHand = rawHand.map((card, idx) => {
      const priv = privateMap.get(`${p.id}:${idx}`);
      if (revealAll) return { ...card, hidden: false };
      if (playerExposed || card.exposed) return { ...card, hidden: false, isExposed: true };
      if (p.id === actorId && initialSeen.includes(idx)) return { ...card, hidden: false, isPeeked: true };
      if (priv) return { ...priv, hidden: false, isPeeked: true };
      return { uid: card.uid, hidden: true };
    });

    return {
      id: p.id,
      name: p.name,
      username: p.username,
      joined: p.joined,
      team: room.variant === 'saheb' && room.players.length === 4 ? (seatIdx % 2 === 0 ? 1 : 2) : null,
      isExposed: playerExposed,
      score: room.scores[p.id] || 0,
      cardCount: rawHand.length,
      hand: safeHand,
      ready: room.readyIds.includes(p.id),
      roundRaw: room.lastRoundResults?.rawSums?.[p.id] ?? null,
      roundPts: room.lastRoundResults?.roundPts?.[p.id] ?? null,
    };
  });

  // Sanitize pendingAction (never leak Khoshaf cards to non-active players)
  let safePending = null;
  if (room.pendingAction) {
    const { khoshafCards, ...rest } = room.pendingAction;
    safePending = {
      ...rest,
      ...(isMyTurn && khoshafCards ? { khoshafCards } : {}),
    };
  }

  return {
    roomId: room.id,
    joinCode: room.joinCode,
    variant: room.variant || 'classic',
    status: room.status,
    version: room.version,
    isHost: room.hostId === actorId,
    myId: actorId,
    maxPlayers: MAX_PLAYERS,
    roundNumber: room.roundNumber,
    totalRounds: room.totalRounds,
    matchOver: room.matchOver,
    matchWinnerId: room.matchWinnerId,
    deckCount: room.deck.length,
    topDiscard: room.discard[room.discard.length - 1] || null,
    discardPile: room.discard.slice(-6),
    discardMatchLocked: room.discardMatchLocked,
    turnUserId: activePlayer?.id || null,
    turnName: activePlayer?.name || '',
    isMyTurn,
    subPhase: room.subPhase,
    drawnCard: isMyTurn && room.subPhase === 'drawn' ? room.drawnCard : null,
    pendingAction: safePending,
    exposedPlayers: room.exposedPlayers || [],
    skrewCallerId: room.skrewCallerId,
    finalTurnsLeft: room.finalTurnsLeft,
    canCallSkrew:
      isMyTurn &&
      room.subPhase === 'choose' &&
      !room.skrewCallerId &&
      room.turnsPlayed >= room.players.length,
    initialPeekCount: initialSeen.length,
    amIReady: room.readyIds.includes(actorId),
    lastRoundResults: room.lastRoundResults,
    eventBanner: room.eventBanner,
    lastMoveAnim: room.lastMoveAnim || null,
    players,
  };
}
