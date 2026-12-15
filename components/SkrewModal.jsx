'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  ChevronLeft,
  Copy,
  Globe,
  Loader2,
  QrCode,
  RotateCcw,
  Send,
  User,
  X,
  Zap,
} from 'lucide-react';
import QRCode from 'qrcode';
import SkrewCard, { CardGlyph } from '@/components/SkrewCard';
import LocalQrScanner from '@/components/LocalQrScanner';
import {
  SKREW_CARD_INFO,
  SKREW_THEMES,
  SKREW_VARIANT_LIST,
  canBasraMatch,
  createShuffledSkrewDeck,
  handScore,
  normalizeVariant,
} from '@/lib/skrewDeck';
import { triggerFeedback } from '@/lib/sound';

// Deterministic messy transform for each discarded card based on its uid
function messyDiscardStyle(uid, stackIdx, total) {
  let h = 2166136261;
  const str = String(uid || stackIdx);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const rot = (Math.abs(h) % 33) - 16; // -16deg .. +16deg
  const tx = (Math.abs(h >> 6) % 15) - 7; // -7px .. +7px
  const ty = (Math.abs(h >> 12) % 13) - 6; // -6px .. +6px
  const isTop = stackIdx === total - 1;
  return {
    transform: `translate(${tx}px, ${ty}px) rotate(${rot}deg)`,
    zIndex: stackIdx + 1,
    opacity: isTop ? 1 : Math.max(0.45, 0.55 + (stackIdx / Math.max(1, total)) * 0.35),
  };
}

function getSkrewGuestId() {
  if (typeof window === 'undefined') return 'guest_ssr001';
  try {
    let id = sessionStorage.getItem('qahwa_guest_id');
    if (!id || !/^guest_[a-zA-Z0-9_-]{6,32}$/.test(id)) {
      id = `guest_${Math.random().toString(36).slice(2, 11)}${Date.now().toString(36).slice(-4)}`;
      sessionStorage.setItem('qahwa_guest_id', id);
    }
    return id;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 14)}`;
  }
}

function extractCode(raw) {
  const str = String(raw || '').trim();
  const m = str.match(/code=(\d{4})/i);
  if (m) return m[1];
  const digits = str.replace(/\D/g, '');
  return digits.length === 4 ? digits : '';
}

function drawFromBotDeck(deck, discard) {
  const nextDeck = deck.slice();
  const nextDiscard = discard.slice();
  if (nextDeck.length === 0 && nextDiscard.length > 1) {
    const top = nextDiscard.pop();
    const rec = nextDiscard.splice(0).map((c) => ({ ...c, exposed: false }));
    for (let i = rec.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rec[i], rec[j]] = [rec[j], rec[i]];
    }
    nextDeck.push(...rec);
    nextDiscard.push(top);
  }
  const card = nextDeck.pop() || null;
  return { card, deck: nextDeck, discard: nextDiscard };
}

function createBotRound(prevScores, roundNumber, totalRounds, isAr, variant = 'classic', startTurnIndex = null) {
  const safeVariant = normalizeVariant(variant);
  const deck = createShuffledSkrewDeck(safeVariant);
  const players = [
    { id: 'me', name: isAr ? 'أنت' : 'You', isBot: false, score: prevScores?.me || 0 },
    { id: 'bot_1', name: isAr ? 'البوت' : 'Bot', isBot: true, score: prevScores?.bot_1 || 0 },
  ];

  const hands = {};
  const botMem = {};
  for (const p of players) {
    hands[p.id] = deck.splice(0, 4);
    if (p.isBot) {
      botMem[p.id] = {
        2: hands[p.id][2].isDynamicMin ? 2 : hands[p.id][2].value,
        3: hands[p.id][3].isDynamicMin ? 2 : hands[p.id][3].value,
      };
    }
  }
  const firstDiscard = deck.pop();

  return {
    variant: safeVariant,
    status: 'peek_start',
    roundNumber,
    totalRounds,
    players,
    hands,
    botMem,
    exposedPlayers: [],
    deck,
    discard: firstDiscard ? [firstDiscard] : [],
    // Authentic Skrew: player sees ONLY the 2 rightmost cards (slots 2 & 3)
    initialPeeked: [2, 3],
    turnIndex: startTurnIndex !== null ? startTurnIndex % players.length : (roundNumber - 1) % players.length,
    subPhase: 'choose', // 'choose' | 'drawn' | 'action' | 'reveal_wait' | 'boom_discard'
    drawnCard: null,
    pendingAction: null,
    privateReveal: [],
    skrewCallerId: null,
    finalTurnsLeft: null,
    turnsPlayed: 0,
    discardMatchLocked: false,
    lastRoundResults: null,
    matchOver: false,
    matchWinnerId: null,
  };
}

function finalizeBotRound(state, reason = 'skrew') {
  const themeCfg = SKREW_THEMES[normalizeVariant(state.variant)];
  const rawSums = {};
  let minSum = Infinity;
  state.players.forEach((p) => {
    const s = handScore(state.hands[p.id] || []);
    rawSums[p.id] = s;
    if (s < minSum) minSum = s;
  });

  const callerId = state.skrewCallerId;
  let callerSucceeded = false;
  if (callerId) {
    const callerSum = rawSums[callerId];
    const othersMin = Math.min(
      ...state.players.filter((p) => p.id !== callerId).map((p) => rawSums[p.id])
    );
    callerSucceeded = callerSum < othersMin;
  }

  const roundPts = {};
  const nextPlayers = state.players.map((p) => {
    let pts;
    if (p.id === callerId) {
      if (callerSucceeded) pts = 0;
      else if (themeCfg?.noDoublePenalty) pts = rawSums[p.id];
      else pts = Math.max(rawSums[p.id], 1) * 2;
    } else if (reason === 'mesaharaty' && rawSums[p.id] === minSum) {
      pts = 0;
    } else {
      pts = rawSums[p.id];
    }
    roundPts[p.id] = pts;
    return { ...p, score: p.score + pts };
  });

  const matchOver = state.roundNumber >= state.totalRounds;
  const sorted = [...nextPlayers].sort((a, b) => a.score - b.score);

  return {
    ...state,
    status: 'round_end',
    subPhase: 'choose',
    drawnCard: null,
    pendingAction: null,
    privateReveal: [],
    players: nextPlayers,
    matchOver,
    matchWinnerId: matchOver ? sorted[0]?.id || null : null,
    lastRoundResults: {
      reason,
      callerId,
      callerSucceeded,
      noDoublePenalty: Boolean(themeCfg?.noDoublePenalty),
      rawSums,
      roundPts,
    },
  };
}

function advanceBotTurn(state, step = 1) {
  const next = {
    ...state,
    subPhase: 'choose',
    drawnCard: null,
    pendingAction: null,
    privateReveal: [],
    turnsPlayed: state.turnsPlayed + 1,
  };
  if (next.players.some((p) => (next.hands[p.id] || []).length === 0)) {
    return finalizeBotRound(next, 'empty');
  }
  if (next.skrewCallerId) {
    next.finalTurnsLeft -= 1;
    if (next.finalTurnsLeft <= 0) return finalizeBotRound(next, 'skrew');
  }
  const advanceBy = Math.max(1, Number(step) || 1);
  next.turnIndex = (next.turnIndex + advanceBy) % next.players.length;
  return next;
}

const WILDCARD_OPTIONS = [
  { id: 'peek_self', ar: 'بص في ورقتك', en: 'Peek Own Card', icon: 'eyeSelf' },
  { id: 'peek_opp', ar: 'بص في ورقة غيرك', en: 'Peek Opponent', icon: 'eyeOpp' },
  { id: 'basra', ar: 'بصرة (ارمي كارت)', en: 'Basra (Discard 1)', icon: 'basra' },
  { id: 'swap', ar: 'خد وهات', en: 'Blind Swap', icon: 'swap' },
  { id: 'give_only', ar: 'خد بس', en: 'Give Only', icon: 'giveOnly' },
  { id: 'around', ar: 'كعب داير', en: 'Look Around', icon: 'around' },
  { id: 'see_swap', ar: 'شوف وبدّل', en: 'See & Swap', icon: 'seeSwap' },
];

// Physical GPU-accelerated Flying Card Ghost (exact DOM rect -> exact DOM rect)
function FlyingCardGhost({ flight, theme }) {
  const [landed, setLanded] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      requestAnimationFrame(() => setLanded(true));
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const dx = flight.to.left + flight.to.width / 2 - (flight.from.left + flight.from.width / 2);
  const dy = flight.to.top + flight.to.height / 2 - (flight.from.top + flight.from.height / 2);
  const scaleX = flight.to.width / Math.max(1, flight.from.width);
  const scaleY = flight.to.height / Math.max(1, flight.from.height);
  const endScale = Math.min(scaleX, scaleY);

  return (
    <div
      className="fixed pointer-events-none z-[20080]"
      style={{
        left: `${flight.from.left}px`,
        top: `${flight.from.top}px`,
        width: `${flight.from.width}px`,
        height: `${flight.from.height}px`,
        transform: landed
          ? `translate(${dx}px, ${dy}px) scale(${endScale}) rotate(${flight.endRot || 0}deg)`
          : 'translate(0px, 0px) scale(1.06) rotate(0deg)',
        transition: `transform ${flight.dur || 440}ms cubic-bezier(0.22, 1, 0.36, 1)`,
      }}
    >
      <div className="w-full h-full flex items-center justify-center">
        <SkrewCard card={flight.card} faceUp={flight.faceUp} size={flight.size || 'md'} theme={theme} />
      </div>
    </div>
  );
}

export default function SkrewModal({
  open,
  onClose,
  lang = 'en',
  isSignedIn = false,
  friends = [],
  initialRoomId = null,
  initialJoinCode = null,
}) {
  const isAr = lang === 'ar';

  const [screen, setScreen] = useState(initialRoomId || initialJoinCode ? 'online_lobby' : 'menu');
  const [mode, setMode] = useState(initialRoomId || initialJoinCode ? 'online' : 'bot');
  const [variant, setVariant] = useState('classic');
  const [totalRounds, setTotalRounds] = useState(5);

  // Bot mode state (strictly 1v1)
  const [B, setB] = useState(() => createBotRound(null, 1, 5, false, 'classic'));
  const bRef = useRef(B);
  useEffect(() => {
    bRef.current = B;
  }, [B]);

  const [takeDiscardMode, setTakeDiscardMode] = useState(false);
  const [basraThrowMode, setBasraThrowMode] = useState(false);
  const [swapMySlot, setSwapMySlot] = useState(null);
  const [giveMySlot, setGiveMySlot] = useState(null);
  const [exitPrompt, setExitPrompt] = useState(false);
  const [quietNote, setQuietNote] = useState('');
  const [infoCard, setInfoCard] = useState(null);

  // Motion, Turn Lock & Visual Cues
  const [flights, setFlights] = useState([]);
  const [hiddenSlotKeys, setHiddenSlotKeys] = useState([]);
  const [recentSlotKeys, setRecentSlotKeys] = useState([]);
  const [turnPulse, setTurnPulse] = useState(false);
  const [botThinking, setBotThinking] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);

  const busyRef = useRef(false);
  const noteTimerRef = useRef(null);
  const flightTimersRef = useRef([]);

  // Online 2-6 player state
  const [onlineState, setOnlineState] = useState(null);
  const [onlineRoomId, setOnlineRoomId] = useState(initialRoomId || null);
  const [selectedFriends, setSelectedFriends] = useState([]);
  const [codeInput, setCodeInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineErr, setOnlineErr] = useState('');
  const [guestName, setGuestName] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem('qahwa_guest_name') || '';
    } catch {
      return '';
    }
  });

  const guestIdRef = useRef(null);
  if (!guestIdRef.current && typeof window !== 'undefined') guestIdRef.current = getSkrewGuestId();

  // Exact DOM refs for card flights
  const deckElRef = useRef(null);
  const discardElRef = useRef(null);
  const centerSlotRef = useRef(null);
  const cardElMapRef = useRef(new Map());
  const oppPodMapRef = useRef(new Map());

  const sseRef = useRef(null);
  const sseLiveRef = useRef(false);
  const botTimerRef = useRef(null);
  const lastBannerIdRef = useRef(null);
  const lastAnimIdRef = useRef(null);
  const prevTurnRef = useRef(false);
  const revealOpenedAtRef = useRef(0);

  const clearFlightTimers = useCallback(() => {
    flightTimersRef.current.forEach((t) => clearTimeout(t));
    flightTimersRef.current = [];
  }, []);

  const schedule = useCallback((fn, ms) => {
    const t = setTimeout(fn, ms);
    flightTimersRef.current.push(t);
    return t;
  }, []);

  const setCardRef = useCallback((key, el) => {
    if (el) cardElMapRef.current.set(key, el);
    else cardElMapRef.current.delete(key);
  }, []);

  const setOppPodRef = useCallback((oppId, el) => {
    if (el) oppPodMapRef.current.set(oppId, el);
    else oppPodMapRef.current.delete(oppId);
  }, []);

  const getRect = useCallback((key) => {
    let el = null;
    if (key === 'deck') el = deckElRef.current;
    else if (key === 'discard') el = discardElRef.current;
    else if (key === 'center') el = centerSlotRef.current;
    else if (key && key.startsWith('pod:')) el = oppPodMapRef.current.get(key.slice(4));
    else el = cardElMapRef.current.get(key);
    return el?.getBoundingClientRect?.() || null;
  }, []);

  const showNote = useCallback((text) => {
    if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
    setQuietNote(text);
    noteTimerRef.current = setTimeout(() => setQuietNote(''), 3000);
  }, []);

  const flashSlots = useCallback(
    (keys) => {
      const list = Array.isArray(keys) ? keys : [keys];
      setRecentSlotKeys(list);
      schedule(() => setRecentSlotKeys([]), 950);
    },
    [schedule]
  );

  // Core physical card-flight orchestrator
  const runCardFlights = useCallback(
    ({ items = [], hideKeys = [], duration = 450, onLand = null }) => {
      const readyFlights = [];
      for (const item of items) {
        const from = getRect(item.fromKey);
        const to = getRect(item.toKey);
        if (from && to) {
          readyFlights.push({
            id: `fl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            from,
            to,
            card: item.card || null,
            faceUp: Boolean(item.faceUp),
            size: item.size || 'md',
            endRot: item.endRot || 0,
            dur: item.dur || duration,
            delay: item.delay || 0,
          });
        }
      }

      if (readyFlights.length === 0) {
        onLand?.();
        return;
      }

      busyRef.current = true;
      setIsAnimating(true);
      if (hideKeys.length > 0) setHiddenSlotKeys(hideKeys);

      let maxEnd = duration;
      for (const fl of readyFlights) {
        maxEnd = Math.max(maxEnd, fl.delay + fl.dur);
        if (fl.delay > 0) {
          schedule(() => setFlights((prev) => [...prev, fl]), fl.delay);
        } else {
          setFlights((prev) => [...prev, fl]);
        }
      }

      schedule(() => {
        const ids = new Set(readyFlights.map((f) => f.id));
        setFlights((prev) => prev.filter((f) => !ids.has(f.id)));
        setHiddenSlotKeys([]);
        busyRef.current = false;
        setIsAnimating(false);
        onLand?.();
      }, maxEnd + 25);
    },
    [getRect, schedule]
  );

  const actorPayload = useCallback(() => {
    const gid = guestIdRef.current || getSkrewGuestId();
    guestIdRef.current = gid;
    return { guestId: gid, ...(guestName.trim() ? { guestName: guestName.trim() } : {}) };
  }, [guestName]);

  const closeSse = useCallback(() => {
    if (sseRef.current) {
      try {
        sseRef.current.close();
      } catch {}
      sseRef.current = null;
    }
    sseLiveRef.current = false;
  }, []);

  const postSkrew = useCallback(
    async (payload) => {
      const res = await fetch('/api/skrew', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...actorPayload(), ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, data };
    },
    [actorPayload]
  );

  const leaveOnline = useCallback(async () => {
    const rid = onlineRoomId;
    closeSse();
    setOnlineRoomId(null);
    setOnlineState(null);
    setOnlineErr('');
    if (!rid) return;
    try {
      await postSkrew({ action: 'leave', roomId: rid });
    } catch {}
  }, [onlineRoomId, closeSse, postSkrew]);

  const applyOnlineState = useCallback(
    (st) => {
      if (!st) return;

      if (st.eventBanner?.id && st.eventBanner.id !== lastBannerIdRef.current) {
        lastBannerIdRef.current = st.eventBanner.id;
        showNote(st.eventBanner.text);
        triggerFeedback(
          st.eventBanner.type === 'skrew' ? [45, 35, 70] : 18,
          st.eventBanner.type === 'skrew' ? 'win' : 'turn'
        );
      }

      const anim = st.lastMoveAnim;
      if (anim?.id && anim.id !== lastAnimIdRef.current && anim.actorId !== st.myId) {
        lastAnimIdRef.current = anim.id;
        const slotKey = `${anim.actorId}:${anim.slot}`;
        if (anim.type === 'take_discard') {
          runCardFlights({
            hideKeys: [slotKey],
            items: [
              { fromKey: 'discard', toKey: slotKey, card: anim.takenCard, faceUp: true, size: 'sm' },
              { fromKey: slotKey, toKey: 'discard', card: anim.discardedCard, faceUp: true, size: 'sm', delay: 120, endRot: -8 },
            ],
            onLand: () => {
              setOnlineState(st);
              flashSlots([slotKey]);
            },
          });
          return;
        }
        if (anim.type === 'swap_drawn') {
          runCardFlights({
            hideKeys: [slotKey],
            items: [
              { fromKey: 'deck', toKey: slotKey, faceUp: false, size: 'sm' },
              { fromKey: slotKey, toKey: 'discard', card: anim.discardedCard, faceUp: true, size: 'sm', delay: 120, endRot: 8 },
            ],
            onLand: () => {
              setOnlineState(st);
              flashSlots([slotKey]);
            },
          });
          return;
        }
        if (anim.type === 'discard_drawn') {
          runCardFlights({
            items: [{ fromKey: 'deck', toKey: 'discard', card: anim.card, faceUp: true, size: 'md', endRot: 6 }],
            onLand: () => setOnlineState(st),
          });
          return;
        }
        if (anim.type === 'to_discard') {
          runCardFlights({
            hideKeys: [slotKey],
            items: [{ fromKey: slotKey, toKey: 'discard', card: anim.card, faceUp: true, size: 'sm', endRot: -6 }],
            onLand: () => setOnlineState(st),
          });
          return;
        }
        if (anim.type === 'discard_to_player') {
          runCardFlights({
            items: [{ fromKey: 'discard', toKey: `pod:${anim.actorId}`, card: anim.card, faceUp: true, size: 'sm' }],
            onLand: () => setOnlineState(st),
          });
          return;
        }
        if (anim.type === 'give_card') {
          const fromKey = `${anim.actorId}:${anim.mySlot}`;
          const toKey = anim.targetId === st.myId ? `${st.myId}:0` : `pod:${anim.targetId}`;
          runCardFlights({
            hideKeys: [fromKey],
            duration: 500,
            items: [{ fromKey, toKey, faceUp: false, size: 'sm' }],
            onLand: () => setOnlineState(st),
          });
          return;
        }
        if (anim.type === 'swap_players') {
          const aKey = `${anim.actorId}:${anim.mySlot}`;
          const bKey = `${anim.targetId}:${anim.targetSlot}`;
          runCardFlights({
            hideKeys: [aKey, bKey],
            duration: 520,
            items: [
              { fromKey: aKey, toKey: bKey, faceUp: false, size: 'sm' },
              { fromKey: bKey, toKey: aKey, faceUp: false, size: anim.targetId === st.myId ? 'md' : 'sm' },
            ],
            onLand: () => {
              setOnlineState(st);
              flashSlots([aKey, bKey]);
            },
          });
          return;
        }
      }

      setOnlineState(st);
      if (st.roomId) setOnlineRoomId(st.roomId);
      if (st.status === 'peek_start' || st.status === 'playing' || st.status === 'round_end') {
        setScreen('game');
      }
    },
    [showNote, runCardFlights, flashSlots]
  );

  const handleJoinCode = useCallback(
    async (raw) => {
      const code = extractCode(raw);
      if (code.length !== 4) {
        setOnlineErr(isAr ? 'اكتب كود من 4 أرقام' : 'Enter a 4-digit code');
        return;
      }
      setOnlineBusy(true);
      setOnlineErr('');
      try {
        const { ok, data } = await postSkrew({ action: 'join_code', code });
        if (!ok) {
          setOnlineErr(
            data?.error === 'too_many_attempts'
              ? isAr
                ? `محاولات غلط كتير — استنى ${data?.retryAfterSec || 10} ثانية`
                : `Too many wrong codes — wait ${data?.retryAfterSec || 10}s`
              : data?.error === 'room_full'
                ? isAr ? 'الغرفة مليانة (6/6)' : 'Room is full (6/6)'
                : data?.error === 'already_started'
                  ? isAr ? 'الدور بدأ بالفعل' : 'Match already started'
                  : data?.retryAfterSec > 0
                    ? isAr
                      ? `كود غلط — استنى ${data.retryAfterSec} ثانية`
                      : `Room not found — wait ${data.retryAfterSec}s`
                    : isAr ? 'مفيش غرفة بالكود ده' : 'Room not found'
          );
          return;
        }
        setScanning(false);
        setCodeInput('');
        applyOnlineState(data.state);
      } finally {
        setOnlineBusy(false);
      }
    },
    [postSkrew, isAr, applyOnlineState]
  );

  const handleJoinId = useCallback(
    async (rid) => {
      if (!rid) return;
      setOnlineBusy(true);
      setOnlineErr('');
      try {
        const { ok, data } = await postSkrew({ action: 'join_id', roomId: rid });
        if (!ok) {
          setOnlineErr(isAr ? 'الغرفة انتهت أو اتقفلت' : 'Room expired or closed');
          return;
        }
        applyOnlineState(data.state);
      } finally {
        setOnlineBusy(false);
      }
    },
    [postSkrew, isAr, applyOnlineState]
  );

  const handleCreateRoom = async () => {
    setOnlineBusy(true);
    setOnlineErr('');
    try {
      const { ok, data } = await postSkrew({
        action: 'create',
        totalRounds,
        variant,
        inviteUsernames: selectedFriends,
      });
      if (!ok) {
        setOnlineErr(isAr ? 'معرفتش أعمل الغرفة' : 'Could not create room');
        return;
      }
      setSelectedFriends([]);
      applyOnlineState(data.state);
    } finally {
      setOnlineBusy(false);
    }
  };

  const sendOnlineAction = useCallback(
    async (payload) => {
      if (!onlineRoomId || busyRef.current) return;
      busyRef.current = true;
      try {
        const { ok, data } = await postSkrew({ roomId: onlineRoomId, ...payload });
        if (ok && data?.state) applyOnlineState(data.state);
      } finally {
        busyRef.current = false;
      }
    },
    [onlineRoomId, postSkrew, applyOnlineState]
  );

  // Reset on open/close
  useEffect(() => {
    if (!open) {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
      clearFlightTimers();
      leaveOnline();
      busyRef.current = false;
      setIsAnimating(false);
      setTakeDiscardMode(false);
      setBasraThrowMode(false);
      setSwapMySlot(null);
      setGiveMySlot(null);
      setExitPrompt(false);
      setInfoCard(null);
      setFlights([]);
      setHiddenSlotKeys([]);
      setRecentSlotKeys([]);
      setQuietNote('');
      setBotThinking(false);
      setTurnPulse(false);
      prevTurnRef.current = false;
      setScreen('menu');
      return;
    }
    if (initialRoomId) {
      setMode('online');
      setScreen('online_lobby');
      handleJoinId(initialRoomId);
    } else if (initialJoinCode) {
      setMode('online');
      setScreen('online_lobby');
      handleJoinCode(initialJoinCode);
    }
  }, [open, initialRoomId, initialJoinCode, clearFlightTimers, leaveOnline, handleJoinId, handleJoinCode]);

  // QR generation for waiting room
  useEffect(() => {
    const code = onlineState?.joinCode;
    if (!open || !code || onlineState?.status !== 'waiting') {
      setQrUrl('');
      return;
    }
    let cancelled = false;
    const link =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?joinGame=skrew&code=${code}`
        : code;
    QRCode.toDataURL(link, {
      width: 200,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((u) => { if (!cancelled) setQrUrl(u); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [open, onlineState?.joinCode, onlineState?.status]);

  // SSE stream + fallback polling
  useEffect(() => {
    if (!open || mode !== 'online' || !onlineRoomId) {
      closeSse();
      return;
    }
    let cancelled = false;
    const gid = guestIdRef.current || getSkrewGuestId();
    const url = `/api/skrew/stream?roomId=${encodeURIComponent(onlineRoomId)}&guestId=${encodeURIComponent(gid)}`;

    try {
      const es = new EventSource(url, { withCredentials: true });
      sseRef.current = es;
      es.onopen = () => { sseLiveRef.current = true; };
      es.onerror = () => { sseLiveRef.current = false; };
      es.onmessage = (ev) => {
        sseLiveRef.current = true;
        try {
          const parsed = JSON.parse(ev.data);
          if (!cancelled && parsed?.state) applyOnlineState(parsed.state);
        } catch {}
      };
    } catch {}

    let tick = 0;
    const poll = setInterval(async () => {
      if (cancelled) return;
      tick += 1;
      if (sseLiveRef.current && tick % 5 !== 0) return;
      try {
        const res = await fetch(
          `/api/skrew?roomId=${encodeURIComponent(onlineRoomId)}&guestId=${encodeURIComponent(gid)}`,
          { credentials: 'include' }
        );
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (!cancelled && data?.state) applyOnlineState(data.state);
        }
      } catch {}
    }, 1200);

    return () => {
      cancelled = true;
      clearInterval(poll);
      closeSse();
    };
  }, [open, mode, onlineRoomId, closeSse, applyOnlineState]);

  // =========================================================================
  // STRICT 1-TURN BOT RUNNER — Supports ALL 4 Modes + 11 Expansion Cards!
  // Random 2.0s–4.0s thinking delay + full physical card flight animations
  // =========================================================================
  useEffect(() => {
    if (!open || screen !== 'game' || mode !== 'bot' || B.status !== 'playing' || B.subPhase !== 'choose') {
      setBotThinking(false);
      return;
    }
    const active = B.players[B.turnIndex];
    if (!active?.isBot) {
      setBotThinking(false);
      return;
    }

    setBotThinking(true);
    const thinkDelay = 2000 + Math.floor(Math.random() * 2000); // strictly 2.0s..4.0s

    botTimerRef.current = setTimeout(() => {
      setBotThinking(false);
      const prev = bRef.current;
      if (!prev || prev.status !== 'playing' || prev.subPhase !== 'choose') return;
      const bot = prev.players[prev.turnIndex];
      if (!bot?.isBot) return;

      const hand = (prev.hands[bot.id] || []).slice();
      const mem = { ...(prev.botMem[bot.id] || {}) };
      const topDiscard = prev.discard[prev.discard.length - 1];
      const botIsExposed = (prev.exposedPlayers || []).includes(bot.id);

      let estSum = 0;
      let minKnown = 10;
      let worstSlot = 0;
      let worstVal = -99;
      hand.forEach((c, idx) => {
        const v = c.isDynamicMin ? 2 : mem[idx] !== undefined ? mem[idx] : 6;
        estSum += v;
        if (v < minKnown) minKnown = v;
        if (v > worstVal) {
          worstVal = v;
          worstSlot = idx;
        }
      });

      // 1. Call SKREW if hand is super low
      if (!prev.skrewCallerId && prev.turnsPlayed >= prev.players.length && estSum <= 7 && hand.length <= 4) {
        showNote(isAr ? 'البوت قال سكرو! آخر دور ليك' : 'Bot called SKREW — final turn');
        triggerFeedback([45, 35, 70], 'turn');
        setB({
          ...prev,
          skrewCallerId: bot.id,
          finalTurnsLeft: prev.players.length - 1,
          turnIndex: (prev.turnIndex + 1) % prev.players.length,
        });
        return;
      }

      const botSlotKey = `${bot.id}:${worstSlot}`;

      // 2. Take from discard if great (<= 2 or Life Jacket when hand has low card)
      const discardEffectiveVal = topDiscard?.isDynamicMin ? minKnown : topDiscard?.value;
      if (topDiscard && discardEffectiveVal <= 2 && discardEffectiveVal < worstVal) {
        const nextDiscard = prev.discard.slice(0, -1);
        const old = hand[worstSlot];
        hand[worstSlot] = { ...topDiscard, exposed: botIsExposed };
        nextDiscard.push({ ...old, exposed: false });
        mem[worstSlot] = discardEffectiveVal;

        const nextState = advanceBotTurn({
          ...prev,
          hands: { ...prev.hands, [bot.id]: hand },
          botMem: { ...prev.botMem, [bot.id]: mem },
          discard: nextDiscard,
          discardMatchLocked: false,
        });

        triggerFeedback(10, 'move');
        showNote(isAr ? 'البوت خد من الأرض وبدّل كارت' : 'Bot took discard & swapped');
        runCardFlights({
          hideKeys: [botSlotKey],
          items: [
            { fromKey: 'discard', toKey: botSlotKey, card: topDiscard, faceUp: true, size: 'sm' },
            { fromKey: botSlotKey, toKey: 'discard', card: old, faceUp: true, size: 'sm', delay: 140, endRot: -9 },
          ],
          onLand: () => {
            setB(nextState);
            flashSlots([botSlotKey]);
          },
        });
        return;
      }

      // 3. Draw from deck
      const { card: initialDrawn, deck: d1, discard: disc1 } = drawFromBotDeck(prev.deck, prev.discard);
      if (!initialDrawn) {
        setB(finalizeBotRound(prev, 'deck_empty'));
        return;
      }

      let card = initialDrawn;
      let nextDeck = d1;
      let baseDiscard = disc1;
      let khoshafUsed = false;

      // Bot smart Khoshaf ("الخشاف"): draws 4, picks best low card to keep or best command!
      if (card.action === 'khoshaf') {
        baseDiscard.push({ ...card, exposed: false });
        const pool = [];
        for (let k = 0; k < 4; k++) {
          const r = drawFromBotDeck(nextDeck, baseDiscard);
          nextDeck = r.deck;
          baseDiscard = r.discard;
          if (r.card) pool.push(r.card);
        }
        if (pool.length > 0) {
          pool.sort((a, b) => (a.isDynamicMin ? minKnown : a.value) - (b.isDynamicMin ? minKnown : b.value));
          card = pool[0];
          nextDeck = [...pool.slice(1), ...nextDeck]; // return 3 to bottom
          khoshafUsed = true;
        }
      }

      const drawnEffectiveVal = card.isDynamicMin ? minKnown : card.value;

      // Swap drawn card into Bot's worst slot (also keeps Boom/OscarRoar if Bot has low score!)
      const shouldKeepBoom = card.action === 'boom' && worstVal >= 9;
      const shouldKeepLifeJacket = card.isDynamicMin && minKnown <= 4 && worstVal > minKnown;
      if ((drawnEffectiveVal < worstVal && drawnEffectiveVal <= 5) || shouldKeepLifeJacket || shouldKeepBoom) {
        const old = hand[worstSlot];
        hand[worstSlot] = { ...card, exposed: botIsExposed };
        baseDiscard.push({ ...old, exposed: false });
        mem[worstSlot] = drawnEffectiveVal;

        const nextState = advanceBotTurn({
          ...prev,
          deck: nextDeck,
          discard: baseDiscard,
          hands: { ...prev.hands, [bot.id]: hand },
          botMem: { ...prev.botMem, [bot.id]: mem },
          discardMatchLocked: false,
        });

        triggerFeedback(10, 'move');
        showNote(
          khoshafUsed
            ? isAr ? 'البوت لعب الخشاف واختار كارت' : 'Bot played Khoshaf & swapped'
            : isAr ? 'البوت سحب وبدّل كارت' : 'Bot drew & swapped'
        );
        runCardFlights({
          hideKeys: [botSlotKey],
          items: [
            { fromKey: 'deck', toKey: botSlotKey, faceUp: false, size: 'sm' },
            { fromKey: botSlotKey, toKey: 'discard', card: old, faceUp: true, size: 'sm', delay: 140, endRot: 8 },
          ],
          onLand: () => {
            setB(nextState);
            flashSlots([botSlotKey]);
          },
        });
        return;
      }

      // Discard drawn card & resolve action power (if any)
      baseDiscard.push({ ...card, exposed: false });
      const nextHands = { ...prev.hands, [bot.id]: hand };
      const nextBotMem = { ...prev.botMem, [bot.id]: mem };
      let resolvedAction = card.action;

      // Wildcard ("على كيفك") -> Bot picks Basra if worst card is high, else Give Only
      if (resolvedAction === 'wildcard') {
        resolvedAction = hand.length > 1 && worstVal >= 7 ? 'give_only' : 'basra';
      }

      // 1. Mesaharaty ("المسحراتي") — Instant round end!
      if (resolvedAction === 'mesaharaty') {
        const nextState = finalizeBotRound(
          { ...prev, deck: nextDeck, discard: baseDiscard, hands: nextHands, botMem: nextBotMem },
          'mesaharaty'
        );
        triggerFeedback([45, 35, 70], 'win');
        showNote(isAr ? 'البوت رمى المسحراتي! كله كشف ورقه فوراً' : 'Bot played Mesaharaty — instant reveal!');
        runCardFlights({
          items: [{ fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 4 }],
          onLand: () => setB(nextState),
        });
        return;
      }

      // 2. Oscar Roar ("صرخة أوسكار") — Full round reset!
      if (resolvedAction === 'oscar_roar') {
        const scores = {};
        prev.players.forEach((p) => { scores[p.id] = p.score; });
        const fresh = createBotRound(scores, prev.roundNumber, prev.totalRounds, isAr, prev.variant, prev.turnIndex);
        triggerFeedback([40, 30, 60], 'win');
        showNote(isAr ? 'صرخة أوسكار! البوت عاد توزيع الجولة من الأول' : 'Oscar Roar! Round redealt');
        runCardFlights({
          items: [{ fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', endRot: -6 }],
          onLand: () => setB(fresh),
        });
        return;
      }

      // 3. Ping / Pong ("بينج / بونج") — Skip player's next turn (Bot goes again!)
      if (resolvedAction === 'skip_next') {
        const nextState = advanceBotTurn(
          { ...prev, deck: nextDeck, discard: baseDiscard, hands: nextHands, botMem: nextBotMem, discardMatchLocked: false },
          2
        );
        triggerFeedback(16, 'turn');
        showNote(isAr ? `البوت لعب ${card.label} — دورك اتفوّت` : `Bot played ${card.label} — skipped your turn`);
        runCardFlights({
          items: [{ fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 7 }],
          onLand: () => setB(nextState),
        });
        return;
      }

      // 4. Cannon ("المدفع") — Expose player's entire hand permanently!
      if (resolvedAction === 'cannon') {
        const myExposedHand = (prev.hands.me || []).map((c) => ({ ...c, exposed: true }));
        nextHands.me = myExposedHand;
        const nextExposed = (prev.exposedPlayers || []).includes('me')
          ? prev.exposedPlayers
          : [...(prev.exposedPlayers || []), 'me'];
        const nextState = advanceBotTurn({
          ...prev,
          deck: nextDeck,
          discard: baseDiscard,
          hands: nextHands,
          botMem: nextBotMem,
          exposedPlayers: nextExposed,
          discardMatchLocked: false,
        });
        triggerFeedback([35, 30, 50], 'capture');
        showNote(isAr ? 'البوت ضربك بالمدفع! ورقك مكشوف لآخر الجولة' : 'Bot hit you with Cannon — your hand is exposed!');
        runCardFlights({
          items: [{ fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', endRot: -5 }],
          onLand: () => setB(nextState),
        });
        return;
      }

      // 5. Boom ("البوم") — Blows up on Bot! Player gets to discard 1 card!
      if (resolvedAction === 'boom' && (prev.hands.me || []).length > 0) {
        const nextState = {
          ...prev,
          deck: nextDeck,
          discard: baseDiscard,
          hands: nextHands,
          botMem: nextBotMem,
          subPhase: 'boom_discard',
          pendingAction: { type: 'boom', card, boomPendingIds: ['me'] },
          discardMatchLocked: true,
        };
        triggerFeedback([30, 30, 50], 'capture');
        showNote(isAr ? 'البوت وقع في لغم! اختار كارت من عندك ترميه' : 'Bot hit a Bomb! Pick 1 card to discard');
        runCardFlights({
          items: [{ fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 8 }],
          onLand: () => setB(nextState),
        });
        return;
      }

      // 6. Give Only ("خد بس") — Bot gives its worst card to player!
      if (resolvedAction === 'give_only' && hand.length > 0) {
        const given = hand.splice(worstSlot, 1)[0];
        const myH = (prev.hands.me || []).slice();
        const meExp = (prev.exposedPlayers || []).includes('me');
        myH.push({ ...given, exposed: Boolean(given.exposed || botIsExposed || meExp) });
        nextHands.me = myH;
        const rebuiltMem = {};
        hand.forEach((_, idx) => {
          if (idx < worstSlot && mem[idx] !== undefined) rebuiltMem[idx] = mem[idx];
          else if (idx >= worstSlot && mem[idx + 1] !== undefined) rebuiltMem[idx] = mem[idx + 1];
        });
        nextBotMem[bot.id] = rebuiltMem;

        const nextState = advanceBotTurn({
          ...prev,
          deck: nextDeck,
          discard: baseDiscard,
          hands: nextHands,
          botMem: nextBotMem,
          discardMatchLocked: false,
        });
        triggerFeedback(18, 'capture');
        showNote(isAr ? 'البوت لعب خد بس ولبّسك كارت!' : 'Bot gave you a card (Give Only)');
        runCardFlights({
          hideKeys: [botSlotKey],
          duration: 520,
          items: [
            { fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', dur: 320, endRot: -5 },
            { fromKey: botSlotKey, toKey: 'me:0', faceUp: false, size: 'sm', delay: 180, dur: 480 },
          ],
          onLand: () => setB(nextState),
        });
        return;
      }

      // 7. Basra command
      if (resolvedAction === 'basra' && hand.length > 0) {
        const removed = hand.splice(worstSlot, 1)[0];
        baseDiscard.push({ ...removed, exposed: false });
        const rebuiltMem = {};
        hand.forEach((_, idx) => {
          if (idx < worstSlot && mem[idx] !== undefined) rebuiltMem[idx] = mem[idx];
          else if (idx >= worstSlot && mem[idx + 1] !== undefined) rebuiltMem[idx] = mem[idx + 1];
        });
        nextBotMem[bot.id] = rebuiltMem;
        const nextState = advanceBotTurn({
          ...prev,
          deck: nextDeck,
          discard: baseDiscard,
          hands: nextHands,
          botMem: nextBotMem,
          discardMatchLocked: false,
        });
        triggerFeedback(14, 'capture');
        showNote(isAr ? 'البوت لعب بصرة ورمى كارت' : 'Bot played Basra');
        runCardFlights({
          hideKeys: [botSlotKey],
          items: [
            { fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', endRot: -5 },
            { fromKey: botSlotKey, toKey: 'discard', card: removed, faceUp: true, size: 'sm', delay: 220, endRot: 11 },
          ],
          onLand: () => setB(nextState),
        });
        return;
      }

      // 8. Swap ("خد وهات") & See & Swap ("شوف وبدّل")
      if ((resolvedAction === 'swap' || resolvedAction === 'see_swap') && hand.length > 0 && (prev.hands.me || []).length > 0) {
        const myH = prev.hands.me.slice();
        const tSlot = Math.floor(Math.random() * myH.length);
        const oppCard = myH[tSlot];
        const shouldSwap = resolvedAction === 'swap' || oppCard.value < worstVal;
        const myKey = `me:${tSlot}`;

        if (shouldSwap) {
          const botCard = hand[worstSlot];
          const meExp = (prev.exposedPlayers || []).includes('me');
          const botWasExp = Boolean(botCard.exposed || botIsExposed);
          const oppWasExp = Boolean(oppCard.exposed || meExp);
          hand[worstSlot] = { ...oppCard, exposed: oppWasExp || botIsExposed };
          myH[tSlot] = { ...botCard, exposed: botWasExp || meExp };
          mem[worstSlot] = resolvedAction === 'see_swap' ? oppCard.value : undefined;
          if (mem[worstSlot] === undefined) delete mem[worstSlot];
          nextHands.me = myH;
          const nextState = advanceBotTurn({
            ...prev,
            deck: nextDeck,
            discard: baseDiscard,
            hands: nextHands,
            botMem: nextBotMem,
            discardMatchLocked: false,
          });
          triggerFeedback(16, 'capture');
          showNote(
            resolvedAction === 'see_swap'
              ? isAr ? 'البوت شاف وبدّل كارت معاك' : 'Bot peeked & swapped with you'
              : isAr ? 'البوت لعب خد وهات وبدّل كارت معاك' : 'Bot swapped a card with you'
          );
          runCardFlights({
            hideKeys: [botSlotKey, myKey],
            duration: 540,
            items: [
              { fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', dur: 360, endRot: -5 },
              { fromKey: botSlotKey, toKey: myKey, faceUp: botWasExp, card: botWasExp ? botCard : null, size: 'sm', delay: 200, dur: 500 },
              { fromKey: myKey, toKey: botSlotKey, faceUp: oppWasExp, card: oppWasExp ? oppCard : null, size: 'md', delay: 200, dur: 500 },
            ],
            onLand: () => {
              setB(nextState);
              flashSlots([botSlotKey, myKey]);
            },
          });
          return;
        }
      }

      // 9. Peek / Around / Plain Discard
      const peekedSlotKeys = [];
      if (resolvedAction === 'peek_self') {
        const unk = hand.findIndex((_, idx) => mem[idx] === undefined);
        const pick = unk !== -1 ? unk : 0;
        if (hand[pick]) {
          mem[pick] = hand[pick].isDynamicMin ? minKnown : hand[pick].value;
          peekedSlotKeys.push(`${bot.id}:${pick}`);
        }
        showNote(isAr ? 'البوت بص في ورقته' : 'Bot peeked own card');
      } else if (resolvedAction === 'peek_opp') {
        const myLen = (prev.hands.me || []).length;
        if (myLen > 0) peekedSlotKeys.push(`me:${Math.floor(Math.random() * myLen)}`);
        showNote(isAr ? 'البوت بص في ورقة من عندك' : 'Bot peeked one of your cards');
      } else if (resolvedAction === 'around') {
        const unkIndices = hand.map((_, idx) => idx).filter((idx) => mem[idx] === undefined);
        if (unkIndices.length >= 2) {
          mem[unkIndices[0]] = hand[unkIndices[0]].value;
          mem[unkIndices[1]] = hand[unkIndices[1]].value;
          peekedSlotKeys.push(`${bot.id}:${unkIndices[0]}`, `${bot.id}:${unkIndices[1]}`);
          showNote(isAr ? 'البوت لعب كعب داير وبص في ورقتين عنده' : 'Bot peeked 2 of its own cards');
        } else {
          const ownPick = unkIndices[0] ?? 0;
          if (hand[ownPick]) {
            mem[ownPick] = hand[ownPick].value;
            peekedSlotKeys.push(`${bot.id}:${ownPick}`);
          }
          const myLen = (prev.hands.me || []).length;
          if (myLen > 0) peekedSlotKeys.push(`me:${Math.floor(Math.random() * myLen)}`);
          showNote(isAr ? 'البوت لعب كعب داير' : 'Bot played Look Around');
        }
      } else if (resolvedAction === 'see_swap') {
        showNote(isAr ? 'البوت شاف ورقة وسابها' : 'Bot peeked & left your card');
      } else {
        showNote(isAr ? 'البوت سحب ورمى الكارت' : 'Bot drew & discarded');
      }

      const nextState = advanceBotTurn({
        ...prev,
        deck: nextDeck,
        discard: baseDiscard,
        hands: nextHands,
        botMem: nextBotMem,
        discardMatchLocked: false,
      });

      triggerFeedback(10, 'move');
      runCardFlights({
        items: [{ fromKey: 'deck', toKey: 'discard', card, faceUp: true, size: 'md', endRot: -6 }],
        onLand: () => {
          setB(nextState);
          if (peekedSlotKeys.length > 0) flashSlots(peekedSlotKeys);
        },
      });
    }, thinkDelay);

    return () => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
  }, [open, screen, mode, B.status, B.subPhase, B.turnIndex, B.roundNumber, B.turnsPlayed, isAr, showNote, runCardFlights, flashSlots]);

  // Unified derived view
  const view = useMemo(() => {
    if (mode === 'online' && onlineState) {
      return onlineState;
    }
    const active = B.players[B.turnIndex] || B.players[0];
    const revealAll = B.status === 'round_end';
    const privSet = new Set(B.privateReveal.map((t) => `${t.playerId}:${t.slotIndex}`));

    return {
      variant: B.variant || 'classic',
      status: B.status,
      myId: 'me',
      isHost: true,
      roundNumber: B.roundNumber,
      totalRounds: B.totalRounds,
      matchOver: B.matchOver,
      matchWinnerId: B.matchWinnerId,
      deckCount: B.deck.length,
      topDiscard: B.discard[B.discard.length - 1] || null,
      discardPile: B.discard.slice(-6),
      discardMatchLocked: B.discardMatchLocked,
      turnUserId: active?.id,
      turnName: active?.name || '',
      isMyTurn: B.status === 'playing' && active?.id === 'me',
      subPhase: B.subPhase,
      drawnCard: B.subPhase === 'drawn' ? B.drawnCard : null,
      pendingAction: B.pendingAction,
      exposedPlayers: B.exposedPlayers || [],
      skrewCallerId: B.skrewCallerId,
      finalTurnsLeft: B.finalTurnsLeft,
      canCallSkrew:
        B.status === 'playing' &&
        active?.id === 'me' &&
        B.subPhase === 'choose' &&
        !B.skrewCallerId &&
        B.turnsPlayed >= B.players.length,
      initialPeekCount: B.initialPeeked.length,
      amIReady: false,
      lastRoundResults: B.lastRoundResults,
      players: B.players.map((p) => {
        const raw = B.hands[p.id] || [];
        const isExp = (B.exposedPlayers || []).includes(p.id);
        return {
          id: p.id,
          name: p.name,
          team: null,
          isExposed: isExp,
          score: p.score,
          cardCount: raw.length,
          ready: p.id !== 'me',
          roundRaw: B.lastRoundResults?.rawSums?.[p.id] ?? null,
          roundPts: B.lastRoundResults?.roundPts?.[p.id] ?? null,
          hand: raw.map((c, idx) => {
            if (revealAll) return { ...c, hidden: false };
            if (isExp || c.exposed) return { ...c, hidden: false, isExposed: true };
            if (p.id === 'me' && B.status === 'peek_start' && B.initialPeeked.includes(idx)) {
              return { ...c, hidden: false, isPeeked: true };
            }
            if (privSet.has(`${p.id}:${idx}`)) return { ...c, hidden: false, isPeeked: true };
            return { uid: c.uid, hidden: true };
          }),
        };
      }),
    };
  }, [mode, onlineState, B]);

  // Active Theme Palette (switches smoothly per mode!)
  const activeVariant =
    screen === 'game'
      ? normalizeVariant(view.variant)
      : screen === 'online_lobby' && onlineState?.variant
        ? normalizeVariant(onlineState.variant)
        : normalizeVariant(variant);
  const activeTheme = SKREW_THEMES[activeVariant];

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const bg = open ? activeTheme.surface : '#000000';
    document.documentElement.style.backgroundColor = bg;
    document.body.style.backgroundColor = bg;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', bg);
    return () => {
      document.documentElement.style.backgroundColor = '#000000';
      document.body.style.backgroundColor = '#000000';
      const m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', '#000000');
    };
  }, [open, activeTheme.surface]);

  // Turn arrival pulse + tap-anywhere reveal guard (strictly above early return!)
  const isActiveTurnNow = open && screen === 'game' && view.status === 'playing' && view.isMyTurn;
  const isRevealWait = isActiveTurnNow && view.subPhase === 'reveal_wait';

  useEffect(() => {
    if (isRevealWait) {
      revealOpenedAtRef.current = Date.now();
    }
  }, [isRevealWait]);

  useEffect(() => {
    const was = prevTurnRef.current;
    prevTurnRef.current = isActiveTurnNow;
    if (isActiveTurnNow && !was) {
      triggerFeedback([30, 40, 50], 'turn');
      setTurnPulse(true);
      const t = setTimeout(() => setTurnPulse(false), 750);
      return () => clearTimeout(t);
    }
  }, [isActiveTurnNow]);

  if (!open) return null;

  const mePlayer = view.players.find((p) => p.id === view.myId) || view.players[0];
  const opponents = view.players.filter((p) => p.id !== view.myId);
  const myHand = mePlayer?.hand || [];
  const discardStack = view.discardPile?.length
    ? view.discardPile
    : view.topDiscard
      ? [view.topDiscard]
      : [];

  const pendingType = view.subPhase === 'action' ? view.pendingAction?.type : null;
  const aroundVisited = view.pendingAction?.aroundVisited || [];
  const aroundSelfSlots = view.pendingAction?.aroundSelfSlots || [];
  const aroundOppVisited = aroundVisited.filter((id) => id !== view.myId);
  const seeSwapTarget = pendingType === 'see_swap' ? view.pendingAction?.seeSwapTarget || null : null;
  const khoshafCards = pendingType === 'khoshaf' && view.isMyTurn ? view.pendingAction?.khoshafCards || [] : [];
  const boomPendingIds = view.subPhase === 'boom_discard' ? view.pendingAction?.boomPendingIds || [] : [];
  const mustPickBoom = view.status === 'playing' && view.subPhase === 'boom_discard' && boomPendingIds.includes(view.myId);

  const openCardInfo = (card) => {
    if (!card?.kind) return;
    const info = SKREW_CARD_INFO[card.kind];
    if (info) {
      triggerFeedback(8, 'tap');
      setInfoCard({ ...card, ...info });
    }
  };

  // Interactive Handlers — Strictly Guarded by busyRef
  const handleMyCardClick = (slotIndex) => {
    if (busyRef.current) return;
    const myKey = `${view.myId}:${slotIndex}`;

    // 0. Oscar Boom ("البوم") — Opponent hit a landmine, YOU discard 1 card!
    if (mustPickBoom) {
      triggerFeedback(16, 'capture');
      if (mode === 'online') {
        runCardFlights({
          hideKeys: [myKey],
          items: [{ fromKey: myKey, toKey: 'discard', faceUp: false, size: 'md' }],
          onLand: () => sendOnlineAction({ action: 'boom_pick', slotIndex }),
        });
        return;
      }
      const prev = bRef.current;
      const hand = (prev.hands.me || []).slice();
      const removed = hand.splice(slotIndex, 1)[0];
      if (!removed) return;
      const nextState = advanceBotTurn({
        ...prev,
        hands: { ...prev.hands, me: hand },
        discard: [...prev.discard, { ...removed, exposed: false }],
        discardMatchLocked: true,
      });
      runCardFlights({
        hideKeys: [myKey],
        items: [{ fromKey: myKey, toKey: 'discard', card: removed, faceUp: true, size: 'md', endRot: 7 }],
        onLand: () => setB(nextState),
      });
      return;
    }

    // 1. Basra matching throw (Option 3 of YOUR turn: ends turn! Right = -1 card, Wrong = take BOTH cards off table!)
    if (basraThrowMode && view.isMyTurn && view.subPhase === 'choose' && view.topDiscard) {
      setBasraThrowMode(false);
      if (mode === 'online') {
        runCardFlights({
          hideKeys: [myKey],
          items: [{ fromKey: myKey, toKey: 'discard', faceUp: false, size: 'md' }],
          onLand: () => sendOnlineAction({ action: 'match_basra', slotIndex }),
        });
        return;
      }

      const prev = bRef.current;
      const top = prev.discard[prev.discard.length - 1];
      const hand = (prev.hands.me || []).slice();
      if (!top || !hand[slotIndex]) return;

      if (canBasraMatch(hand[slotIndex], top)) {
        const removed = hand.splice(slotIndex, 1)[0];
        const burned = removed.matchKey === '25' && top.matchKey === '0';
        const nextState = advanceBotTurn({
          ...prev,
          hands: { ...prev.hands, me: hand },
          discard: [...prev.discard, { ...removed, exposed: false }],
          discardMatchLocked: true,
        });
        triggerFeedback([30, 30, 50], 'capture');
        showNote(
          burned
            ? isAr ? 'حرقت السكرو الأخضر بالأحمر! -1 كارت' : 'Red burned Green! -1 card'
            : isAr ? 'بصرة صح! -1 كارت' : 'Basra match! -1 card'
        );
        runCardFlights({
          hideKeys: [myKey],
          items: [{ fromKey: myKey, toKey: 'discard', card: removed, faceUp: true, size: 'md', endRot: 7 }],
          onLand: () => setB(nextState),
        });
      } else {
        // Wrong Basra: keep your card AND scoop the top discard card off the table into your hand, then end turn!
        const nextDiscard = prev.discard.slice(0, -1);
        const meExposed = (prev.exposedPlayers || []).includes('me');
        hand.push({ ...top, exposed: meExposed });
        const nextState = advanceBotTurn({
          ...prev,
          discard: nextDiscard,
          hands: { ...prev.hands, me: hand },
          discardMatchLocked: true,
        });
        triggerFeedback(40, 'lose');
        showNote(isAr ? 'بصرة غلط! خدت الورقتين' : 'Wrong match · Took both cards');
        runCardFlights({
          items: [{ fromKey: 'discard', toKey: myKey, card: top, faceUp: true, size: 'md' }],
          onLand: () => setB(nextState),
        });
      }
      return;
    }

    if (!view.isMyTurn) return;

    // 2. Take top discard into this slot
    if (takeDiscardMode && view.subPhase === 'choose') {
      setTakeDiscardMode(false);
      triggerFeedback(14, 'move');
      if (mode === 'online') {
        runCardFlights({
          hideKeys: [myKey],
          items: [
            { fromKey: 'discard', toKey: myKey, card: view.topDiscard, faceUp: true, size: 'md' },
            { fromKey: myKey, toKey: 'discard', faceUp: false, size: 'md', delay: 140 },
          ],
          onLand: () => {
            flashSlots([myKey]);
            sendOnlineAction({ action: 'take_discard', slotIndex });
          },
        });
        return;
      }

      const prev = bRef.current;
      if (!prev.discard.length) return;
      const ndisc = prev.discard.slice();
      const taken = ndisc.pop();
      const hand = (prev.hands.me || []).slice();
      const old = hand[slotIndex];
      hand[slotIndex] = { ...taken, exposed: (prev.exposedPlayers || []).includes('me') };
      ndisc.push({ ...old, exposed: false });
      const nextState = advanceBotTurn({
        ...prev,
        discard: ndisc,
        hands: { ...prev.hands, me: hand },
        discardMatchLocked: false,
      });

      runCardFlights({
        hideKeys: [myKey],
        items: [
          { fromKey: 'discard', toKey: myKey, card: taken, faceUp: true, size: 'md' },
          { fromKey: myKey, toKey: 'discard', card: old, faceUp: true, size: 'md', delay: 140, endRot: -8 },
        ],
        onLand: () => {
          setB(nextState);
          flashSlots([myKey]);
        },
      });
      return;
    }

    // 3. Drawn card: Basra match against drawnCard OR swap drawn card into this slot
    if (view.subPhase === 'drawn') {
      if (basraThrowMode && view.drawnCard) {
        setBasraThrowMode(false);
        if (mode === 'online') {
          runCardFlights({
            hideKeys: ['center', myKey],
            items: [
              { fromKey: 'center', toKey: 'discard', card: view.drawnCard, faceUp: true, size: 'md', endRot: -5 },
              { fromKey: myKey, toKey: 'discard', faceUp: false, size: 'md', delay: 110 },
            ],
            onLand: () => sendOnlineAction({ action: 'match_drawn', slotIndex }),
          });
          return;
        }

        const prev = bRef.current;
        const drawn = prev.drawnCard;
        const hand = (prev.hands.me || []).slice();
        if (!drawn || !hand[slotIndex]) return;

        if (canBasraMatch(hand[slotIndex], drawn)) {
          const removed = hand.splice(slotIndex, 1)[0];
          const burned = removed.matchKey === '25' && drawn.matchKey === '0';
          const nextState = advanceBotTurn({
            ...prev,
            drawnCard: null,
            hands: { ...prev.hands, me: hand },
            discard: [...prev.discard, { ...drawn, exposed: false }, { ...removed, exposed: false }],
            discardMatchLocked: false,
          });
          triggerFeedback([30, 30, 50], 'capture');
          showNote(
            burned
              ? isAr ? 'حرقت السكرو الأخضر بالأحمر! -1 كارت' : 'Red burned Green! -1 card'
              : isAr ? 'بصرة صح! -1 كارت' : 'Basra match! -1 card'
          );
          runCardFlights({
            hideKeys: ['center', myKey],
            items: [
              { fromKey: 'center', toKey: 'discard', card: drawn, faceUp: true, size: 'md', endRot: -6 },
              { fromKey: myKey, toKey: 'discard', card: removed, faceUp: true, size: 'md', delay: 110, endRot: 7 },
            ],
            onLand: () => setB(nextState),
          });
        } else {
          const meExposed = (prev.exposedPlayers || []).includes('me');
          hand.push({ ...drawn, exposed: meExposed });
          const nextState = advanceBotTurn({
            ...prev,
            drawnCard: null,
            hands: { ...prev.hands, me: hand },
            discardMatchLocked: false,
          });
          triggerFeedback(40, 'lose');
          showNote(isAr ? 'بصرة غلط! خدت الورقتين' : 'Wrong match · Took both cards');
          runCardFlights({
            hideKeys: ['center'],
            items: [{ fromKey: 'center', toKey: myKey, card: drawn, faceUp: true, size: 'md' }],
            onLand: () => setB(nextState),
          });
        }
        return;
      }

      triggerFeedback(14, 'move');
      if (mode === 'online') {
        runCardFlights({
          hideKeys: ['center', myKey],
          items: [
            { fromKey: 'center', toKey: myKey, card: view.drawnCard, faceUp: true, size: 'md' },
            { fromKey: myKey, toKey: 'discard', faceUp: false, size: 'md', delay: 140 },
          ],
          onLand: () => {
            flashSlots([myKey]);
            sendOnlineAction({ action: 'swap_drawn', slotIndex });
          },
        });
        return;
      }

      const prev = bRef.current;
      if (!prev.drawnCard) return;
      const hand = (prev.hands.me || []).slice();
      const old = hand[slotIndex];
      const drawn = prev.drawnCard;
      hand[slotIndex] = { ...drawn, exposed: (prev.exposedPlayers || []).includes('me') };
      const nextState = advanceBotTurn({
        ...prev,
        hands: { ...prev.hands, me: hand },
        discard: [...prev.discard, { ...old, exposed: false }],
        discardMatchLocked: false,
      });

      runCardFlights({
        hideKeys: ['center', myKey],
        items: [
          { fromKey: 'center', toKey: myKey, card: drawn, faceUp: true, size: 'md' },
          { fromKey: myKey, toKey: 'discard', card: old, faceUp: true, size: 'md', delay: 140, endRot: 9 },
        ],
        onLand: () => {
          setB(nextState);
          flashSlots([myKey]);
        },
      });
      return;
    }

    // 4. Action powers targeting own hand
    if (pendingType === 'peek_self') {
      triggerFeedback(12, 'tap');
      if (mode === 'online') {
        sendOnlineAction({ action: 'use_action', slotIndex });
      } else {
        setB((prev) => ({
          ...prev,
          subPhase: 'reveal_wait',
          privateReveal: [{ playerId: 'me', slotIndex }],
        }));
      }
      return;
    }

    if (pendingType === 'basra') {
      triggerFeedback(18, 'capture');
      if (mode === 'online') {
        runCardFlights({
          hideKeys: [myKey],
          items: [{ fromKey: myKey, toKey: 'discard', faceUp: false, size: 'md' }],
          onLand: () => sendOnlineAction({ action: 'use_action', slotIndex }),
        });
        return;
      }

      const prev = bRef.current;
      const hand = (prev.hands.me || []).slice();
      const removed = hand.splice(slotIndex, 1)[0];
      const nextState = advanceBotTurn({
        ...prev,
        hands: { ...prev.hands, me: hand },
        discard: [...prev.discard, { ...removed, exposed: false }],
        discardMatchLocked: false,
      });
      runCardFlights({
        hideKeys: [myKey],
        items: [{ fromKey: myKey, toKey: 'discard', card: removed, faceUp: true, size: 'md', endRot: -5 }],
        onLand: () => setB(nextState),
      });
      return;
    }

    // "خد بس" — Give 1 card from your hand to an opponent (auto-targets sole opponent in 1v1!)
    if (pendingType === 'give_only') {
      if (opponents.length === 1) {
        const oppId = opponents[0].id;
        triggerFeedback(16, 'capture');
        if (mode === 'online') {
          runCardFlights({
            hideKeys: [myKey],
            duration: 500,
            items: [{ fromKey: myKey, toKey: `pod:${oppId}`, faceUp: false, size: 'md' }],
            onLand: () => sendOnlineAction({ action: 'use_action', mySlot: slotIndex, targetPlayerId: oppId }),
          });
          return;
        }
        const prev = bRef.current;
        const myH = (prev.hands.me || []).slice();
        const oppH = (prev.hands[oppId] || []).slice();
        const given = myH.splice(slotIndex, 1)[0];
        if (!given) return;
        const keepExp = Boolean(
          given.exposed || (prev.exposedPlayers || []).includes('me') || (prev.exposedPlayers || []).includes(oppId)
        );
        oppH.push({ ...given, exposed: keepExp });
        const nextState = advanceBotTurn({
          ...prev,
          hands: { ...prev.hands, me: myH, [oppId]: oppH },
        });
        showNote(isAr ? 'لبّست البوت كارت (خد بس)' : 'Gave Bot a card');
        runCardFlights({
          hideKeys: [myKey],
          duration: 500,
          items: [{ fromKey: myKey, toKey: `pod:${oppId}`, faceUp: false, size: 'md' }],
          onLand: () => setB(nextState),
        });
        return;
      }
      setGiveMySlot(slotIndex);
      triggerFeedback(10, 'tap');
      return;
    }

    // "شوف وبدّل" Step 2 — swap the peeked opponent card with THIS slot in my hand!
    if (pendingType === 'see_swap' && seeSwapTarget) {
      const oppId = seeSwapTarget.playerId;
      const oppSlot = seeSwapTarget.slotIndex;
      const oppKey = `${oppId}:${oppSlot}`;
      triggerFeedback(16, 'capture');

      if (mode === 'online') {
        runCardFlights({
          hideKeys: [myKey, oppKey],
          duration: 520,
          items: [
            { fromKey: myKey, toKey: oppKey, faceUp: false, size: 'md' },
            { fromKey: oppKey, toKey: myKey, faceUp: false, size: 'sm' },
          ],
          onLand: () => {
            flashSlots([myKey, oppKey]);
            sendOnlineAction({ action: 'use_action', decision: 'swap_self', mySlot: slotIndex });
          },
        });
        return;
      }

      const prev = bRef.current;
      const myH = (prev.hands.me || []).slice();
      const oppH = (prev.hands[oppId] || []).slice();
      const myCard = myH[slotIndex];
      const oppCard = oppH[oppSlot];
      const oppWasExp = Boolean(oppCard.exposed || (prev.exposedPlayers || []).includes(oppId));
      const meWasExp = Boolean(myCard.exposed || (prev.exposedPlayers || []).includes('me'));
      myH[slotIndex] = { ...oppCard, exposed: oppWasExp || (prev.exposedPlayers || []).includes('me') };
      oppH[oppSlot] = { ...myCard, exposed: meWasExp || (prev.exposedPlayers || []).includes(oppId) };
      const nextMem = { ...prev.botMem };
      if (nextMem[oppId]) {
        nextMem[oppId] = { ...nextMem[oppId] };
        delete nextMem[oppId][oppSlot];
      }
      const nextState = advanceBotTurn({
        ...prev,
        hands: { ...prev.hands, me: myH, [oppId]: oppH },
        botMem: nextMem,
      });

      runCardFlights({
        hideKeys: [myKey, oppKey],
        duration: 520,
        items: [
          { fromKey: myKey, toKey: oppKey, faceUp: meWasExp, card: meWasExp ? myCard : null, size: 'md' },
          { fromKey: oppKey, toKey: myKey, faceUp: true, card: oppCard, size: 'sm' },
        ],
        onLand: () => {
          setB(nextState);
          flashSlots([myKey, oppKey]);
        },
      });
      return;
    }

    if (pendingType === 'around') {
      const oppCount = aroundOppVisited.length;
      if (oppCount > 0 && aroundSelfSlots.length >= 1) return;
      if (oppCount === 0 && (aroundSelfSlots.length >= 2 || aroundSelfSlots.includes(slotIndex))) return;
      triggerFeedback(12, 'tap');
      if (mode === 'online') {
        sendOnlineAction({ action: 'use_action', targetPlayerId: view.myId, slotIndex });
      } else {
        setB((prev) => {
          const prevVisited = prev.pendingAction?.aroundVisited || [];
          const prevSelf = prev.pendingAction?.aroundSelfSlots || [];
          const oppVis = prevVisited.filter((id) => id !== 'me').length;
          if (oppVis > 0 && prevSelf.length >= 1) return prev;
          if (oppVis === 0 && (prevSelf.length >= 2 || prevSelf.includes(slotIndex))) return prev;

          const nextSelf = [...prevSelf, slotIndex];
          const nextVisited = prevVisited.includes('me') ? prevVisited : [...prevVisited, 'me'];
          const reveals = [
            ...prev.privateReveal.filter((t) => !(t.playerId === 'me' && t.slotIndex === slotIndex)),
            { playerId: 'me', slotIndex },
          ];
          const totalWithCards = prev.players.filter((p) => (prev.hands[p.id] || []).length > 0).length;
          const done =
            (oppVis === 0 && nextSelf.length >= 2) ||
            (oppVis > 0 && nextVisited.length >= totalWithCards);

          return {
            ...prev,
            subPhase: done ? 'reveal_wait' : 'action',
            pendingAction: {
              ...prev.pendingAction,
              aroundVisited: nextVisited,
              aroundSelfSlots: nextSelf,
            },
            privateReveal: reveals,
          };
        });
      }
      return;
    }

    if (pendingType === 'swap') {
      setSwapMySlot(slotIndex);
      triggerFeedback(10, 'tap');
    }
  };

  const handleOppPodClick = (oppId) => {
    if (busyRef.current || !view.isMyTurn || view.subPhase !== 'action') return;

    // "المدفع" — pick opponent to expose their entire hand!
    if (pendingType === 'cannon') {
      triggerFeedback([35, 30, 50], 'capture');
      if (mode === 'online') {
        sendOnlineAction({ action: 'use_action', targetPlayerId: oppId });
      } else {
        const prev = bRef.current;
        const exposedHand = (prev.hands[oppId] || []).map((c) => ({ ...c, exposed: true }));
        const nextExposed = (prev.exposedPlayers || []).includes(oppId)
          ? prev.exposedPlayers
          : [...(prev.exposedPlayers || []), oppId];
        showNote(isAr ? 'المدفع! ورق البوت مكشوف لآخر الجولة' : 'Cannon! Bot’s hand is exposed');
        setB(
          advanceBotTurn({
            ...prev,
            hands: { ...prev.hands, [oppId]: exposedHand },
            exposedPlayers: nextExposed,
          })
        );
      }
      return;
    }

    // "خد بس" in 3+ player Online — give selected card to this opponent!
    if (pendingType === 'give_only' && giveMySlot !== null) {
      const myIdx = giveMySlot;
      const myKey = `${view.myId}:${myIdx}`;
      setGiveMySlot(null);
      triggerFeedback(16, 'capture');
      runCardFlights({
        hideKeys: [myKey],
        duration: 500,
        items: [{ fromKey: myKey, toKey: `pod:${oppId}`, faceUp: false, size: 'md' }],
        onLand: () => sendOnlineAction({ action: 'use_action', mySlot: myIdx, targetPlayerId: oppId }),
      });
    }
  };

  const handleOppCardClick = (oppId, slotIndex) => {
    if (busyRef.current || !view.isMyTurn || view.subPhase !== 'action') return;
    const oppKey = `${oppId}:${slotIndex}`;

    if (pendingType === 'cannon') {
      handleOppPodClick(oppId);
      return;
    }

    if (pendingType === 'give_only' && giveMySlot !== null) {
      handleOppPodClick(oppId);
      return;
    }

    if (pendingType === 'peek_opp') {
      triggerFeedback(12, 'tap');
      if (mode === 'online') {
        sendOnlineAction({ action: 'use_action', targetPlayerId: oppId, slotIndex });
      } else {
        setB((prev) => ({
          ...prev,
          subPhase: 'reveal_wait',
          privateReveal: [{ playerId: oppId, slotIndex }],
        }));
      }
      return;
    }

    // "شوف وبدّل" Step 1 (peek opponent card) OR Step 2 (swap with ANOTHER opponent's card in 3+ players!)
    if (pendingType === 'see_swap') {
      if (!seeSwapTarget) {
        triggerFeedback(12, 'tap');
        if (mode === 'online') {
          sendOnlineAction({ action: 'use_action', targetPlayerId: oppId, slotIndex });
        } else {
          setB((prev) => ({
            ...prev,
            pendingAction: {
              ...prev.pendingAction,
              seeSwapTarget: { playerId: oppId, slotIndex },
            },
            privateReveal: [{ playerId: oppId, slotIndex }],
          }));
        }
        return;
      }

      // Step 2: swap peeked card with a DIFFERENT opponent's card (3+ players online)
      if (oppId !== seeSwapTarget.playerId && mode === 'online') {
        const aKey = `${seeSwapTarget.playerId}:${seeSwapTarget.slotIndex}`;
        triggerFeedback(16, 'capture');
        runCardFlights({
          hideKeys: [aKey, oppKey],
          duration: 520,
          items: [
            { fromKey: aKey, toKey: oppKey, faceUp: false, size: 'sm' },
            { fromKey: oppKey, toKey: aKey, faceUp: false, size: 'sm' },
          ],
          onLand: () => {
            flashSlots([aKey, oppKey]);
            sendOnlineAction({
              action: 'use_action',
              decision: 'swap_other',
              otherPlayerId: oppId,
              otherSlot: slotIndex,
            });
          },
        });
      }
      return;
    }

    if (pendingType === 'around') {
      if (aroundSelfSlots.length >= 2 || aroundVisited.includes(oppId)) return;
      triggerFeedback(12, 'tap');
      if (mode === 'online') {
        sendOnlineAction({ action: 'use_action', targetPlayerId: oppId, slotIndex });
      } else {
        setB((prev) => {
          const prevVisited = prev.pendingAction?.aroundVisited || [];
          const prevSelf = prev.pendingAction?.aroundSelfSlots || [];
          if (prevSelf.length >= 2 || prevVisited.includes(oppId)) return prev;

          const visited = [...prevVisited, oppId];
          const reveals = [
            ...prev.privateReveal.filter((t) => t.playerId !== oppId),
            { playerId: oppId, slotIndex },
          ];
          const totalWithCards = prev.players.filter((p) => (prev.hands[p.id] || []).length > 0).length;
          const done = visited.length >= totalWithCards;
          return {
            ...prev,
            subPhase: done ? 'reveal_wait' : 'action',
            pendingAction: { ...prev.pendingAction, aroundVisited: visited, aroundSelfSlots: prevSelf },
            privateReveal: reveals,
          };
        });
      }
      return;
    }

    // "خد وهات" — BOTH cards physically glide from exact slot to exact slot preserving exposed state!
    if (pendingType === 'swap' && swapMySlot !== null) {
      const myIdx = swapMySlot;
      const myKey = `${view.myId}:${myIdx}`;
      setSwapMySlot(null);
      triggerFeedback(16, 'capture');

      if (mode === 'online') {
        runCardFlights({
          hideKeys: [myKey, oppKey],
          duration: 520,
          items: [
            { fromKey: myKey, toKey: oppKey, faceUp: false, size: 'md' },
            { fromKey: oppKey, toKey: myKey, faceUp: false, size: 'sm' },
          ],
          onLand: () => {
            flashSlots([myKey, oppKey]);
            sendOnlineAction({ action: 'use_action', mySlot: myIdx, targetPlayerId: oppId, targetSlot: slotIndex });
          },
        });
        return;
      }

      const prev = bRef.current;
      const myH = (prev.hands.me || []).slice();
      const oppH = (prev.hands[oppId] || []).slice();
      const myCard = myH[myIdx];
      const oppCard = oppH[slotIndex];
      const oppWasExp = Boolean(oppCard.exposed || (prev.exposedPlayers || []).includes(oppId));
      const meWasExp = Boolean(myCard.exposed || (prev.exposedPlayers || []).includes('me'));
      // Mesaharaty Cannon rule: card taken from an exposed player stays exposed on taker!
      myH[myIdx] = { ...oppCard, exposed: oppWasExp || (prev.exposedPlayers || []).includes('me') };
      oppH[slotIndex] = { ...myCard, exposed: meWasExp || (prev.exposedPlayers || []).includes(oppId) };

      const nextMem = { ...prev.botMem };
      if (nextMem[oppId]) {
        nextMem[oppId] = { ...nextMem[oppId] };
        delete nextMem[oppId][slotIndex];
      }
      const nextState = advanceBotTurn({
        ...prev,
        hands: { ...prev.hands, me: myH, [oppId]: oppH },
        botMem: nextMem,
      });

      runCardFlights({
        hideKeys: [myKey, oppKey],
        duration: 520,
        items: [
          { fromKey: myKey, toKey: oppKey, faceUp: meWasExp, card: meWasExp ? myCard : null, size: 'md' },
          { fromKey: oppKey, toKey: myKey, faceUp: oppWasExp, card: oppWasExp ? oppCard : null, size: 'sm' },
        ],
        onLand: () => {
          setB(nextState);
          flashSlots([myKey, oppKey]);
        },
      });
    }
  };

  const handleWildcardPick = (chosenAction) => {
    if (busyRef.current || !view.isMyTurn || pendingType !== 'wildcard') return;
    triggerFeedback(14, 'tap');
    if (mode === 'online') {
      sendOnlineAction({ action: 'use_action', chosenAction });
      return;
    }
    setB((prev) => ({
      ...prev,
      pendingAction: {
        ...prev.pendingAction,
        type: chosenAction,
        aroundVisited: [],
        aroundSelfSlots: [],
      },
    }));
  };

  const handleKhoshafPick = (pickIndex) => {
    if (busyRef.current || !view.isMyTurn || pendingType !== 'khoshaf') return;
    triggerFeedback(14, 'tap');
    if (mode === 'online') {
      sendOnlineAction({ action: 'use_action', pickIndex });
      return;
    }
    const prev = bRef.current;
    const list = prev.pendingAction?.khoshafCards || [];
    const picked = list[pickIndex];
    if (!picked) return;
    const rest = list.filter((_, i) => i !== pickIndex);
    setB({
      ...prev,
      deck: [...rest, ...prev.deck], // remaining 3 go cleanly to the bottom of the deck
      pendingAction: null,
      drawnCard: picked,
      subPhase: 'drawn',
    });
  };

  const handleSeeSwapSkip = () => {
    if (busyRef.current || !view.isMyTurn || pendingType !== 'see_swap') return;
    triggerFeedback(10, 'tap');
    if (mode === 'online') {
      sendOnlineAction({ action: 'use_action', decision: 'skip' });
    } else {
      setB((prev) => advanceBotTurn(prev));
    }
  };

  const handleDrawDeck = () => {
    if (busyRef.current || !view.isMyTurn || view.subPhase !== 'choose') return;
    setTakeDiscardMode(false);
    setBasraThrowMode(false);
    triggerFeedback(12, 'tap');

    if (mode === 'online') {
      runCardFlights({
        duration: 340,
        items: [{ fromKey: 'deck', toKey: 'center', faceUp: false, size: 'md' }],
        onLand: () => sendOnlineAction({ action: 'draw_deck' }),
      });
      return;
    }

    const prev = bRef.current;
    const { card, deck: nd, discard: ndisc } = drawFromBotDeck(prev.deck, prev.discard);
    if (!card) {
      setB(finalizeBotRound(prev, 'deck_empty'));
      return;
    }

    runCardFlights({
      duration: 340,
      items: [{ fromKey: 'deck', toKey: 'center', faceUp: false, size: 'md' }],
      onLand: () => {
        setB({ ...prev, deck: nd, discard: ndisc, drawnCard: card, subPhase: 'drawn' });
      },
    });
  };

  const handleDiscardDrawn = () => {
    if (busyRef.current || !view.isMyTurn || view.subPhase !== 'drawn' || !view.drawnCard) return;
    triggerFeedback(12, 'move');
    const cardToDiscard = view.drawnCard;

    if (mode === 'online') {
      runCardFlights({
        hideKeys: ['center'],
        items: [{ fromKey: 'center', toKey: 'discard', card: cardToDiscard, faceUp: true, size: 'md', endRot: 6 }],
        onLand: () => sendOnlineAction({ action: 'discard_drawn' }),
      });
      return;
    }

    const prev = bRef.current;
    const card = prev.drawnCard;
    if (!card) return;
    const nextDisc = [...prev.discard, { ...card, exposed: false }];

    // Immediate expansion card powers in Bot mode
    if (card.action === 'mesaharaty') {
      const nextState = finalizeBotRound({ ...prev, drawnCard: null, discard: nextDisc }, 'mesaharaty');
      triggerFeedback([45, 35, 70], 'win');
      showNote(isAr ? 'المسحراتي! كله كشف ورقه فوراً' : 'Mesaharaty! Everyone revealed instantly');
      runCardFlights({
        hideKeys: ['center'],
        items: [{ fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 5 }],
        onLand: () => setB(nextState),
      });
      return;
    }

    if (card.action === 'oscar_roar') {
      const scores = {};
      prev.players.forEach((p) => { scores[p.id] = p.score; });
      const fresh = createBotRound(scores, prev.roundNumber, prev.totalRounds, isAr, prev.variant, prev.turnIndex);
      triggerFeedback([40, 30, 60], 'win');
      showNote(isAr ? 'صرخة أوسكار! إعادة توزيع الجولة من الأول' : 'Oscar Roar! Round redealt');
      runCardFlights({
        hideKeys: ['center'],
        items: [{ fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: -5 }],
        onLand: () => setB(fresh),
      });
      return;
    }

    if (card.action === 'skip_next') {
      const nextState = advanceBotTurn({ ...prev, discard: nextDisc, discardMatchLocked: false }, 2);
      showNote(isAr ? `${card.label}! تخطيت دور البوت — دورك تاني` : `${card.label}! Skipped Bot — your turn again`);
      runCardFlights({
        hideKeys: ['center'],
        items: [{ fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 6 }],
        onLand: () => setB(nextState),
      });
      return;
    }

    if (card.action === 'cannon') {
      const botId = 'bot_1';
      const exposedBotHand = (prev.hands[botId] || []).map((c) => ({ ...c, exposed: true }));
      const nextExposed = (prev.exposedPlayers || []).includes(botId)
        ? prev.exposedPlayers
        : [...(prev.exposedPlayers || []), botId];
      const nextState = advanceBotTurn({
        ...prev,
        discard: nextDisc,
        hands: { ...prev.hands, [botId]: exposedBotHand },
        exposedPlayers: nextExposed,
        discardMatchLocked: false,
      });
      triggerFeedback([35, 30, 50], 'capture');
      showNote(isAr ? 'المدفع! ورق البوت مكشوف لآخر الجولة' : 'Cannon! Bot’s hand is exposed');
      runCardFlights({
        hideKeys: ['center'],
        items: [{ fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: -4 }],
        onLand: () => setB(nextState),
      });
      return;
    }

    if (card.action === 'khoshaf') {
      let nd = prev.deck.slice();
      let ndisc = nextDisc.slice();
      const pool = [];
      for (let i = 0; i < 4; i++) {
        const r = drawFromBotDeck(nd, ndisc);
        nd = r.deck;
        ndisc = r.discard;
        if (r.card) pool.push(r.card);
      }
      const nextState =
        pool.length === 0
          ? advanceBotTurn({ ...prev, deck: nd, discard: ndisc, discardMatchLocked: false })
          : {
              ...prev,
              deck: nd,
              discard: ndisc,
              drawnCard: null,
              discardMatchLocked: false,
              subPhase: 'action',
              pendingAction: { type: 'khoshaf', card, khoshafCards: pool },
            };
      runCardFlights({
        hideKeys: ['center'],
        items: [{ fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 5 }],
        onLand: () => setB(nextState),
      });
      return;
    }

    if (card.action === 'boom') {
      // Explodes on YOU! Bot immediately discards its worst card!
      const botId = 'bot_1';
      const botH = (prev.hands[botId] || []).slice();
      const mem = { ...(prev.botMem[botId] || {}) };
      if (botH.length === 0) {
        const nextState = advanceBotTurn({ ...prev, discard: nextDisc, discardMatchLocked: true });
        runCardFlights({
          hideKeys: ['center'],
          items: [{ fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 6 }],
          onLand: () => setB(nextState),
        });
        return;
      }
      let worstIdx = 0;
      let worstV = -99;
      botH.forEach((c, i) => {
        const v = c.isDynamicMin ? 2 : mem[i] !== undefined ? mem[i] : 6;
        if (v > worstV) { worstV = v; worstIdx = i; }
      });
      const removed = botH.splice(worstIdx, 1)[0];
      const rebuiltMem = {};
      botH.forEach((_, idx) => {
        if (idx < worstIdx && mem[idx] !== undefined) rebuiltMem[idx] = mem[idx];
        else if (idx >= worstIdx && mem[idx + 1] !== undefined) rebuiltMem[idx] = mem[idx + 1];
      });
      const nextState = advanceBotTurn({
        ...prev,
        hands: { ...prev.hands, [botId]: botH },
        botMem: { ...prev.botMem, [botId]: rebuiltMem },
        discard: [...nextDisc, { ...removed, exposed: false }],
        discardMatchLocked: true,
      });
      triggerFeedback([30, 30, 55], 'lose');
      showNote(isAr ? 'بوم! لغم فرقع فيك — البوت بصّر كارت' : 'Boom! Landmine blew up — Bot discarded 1 card');
      const botSlotKey = `${botId}:${worstIdx}`;
      runCardFlights({
        hideKeys: ['center', botSlotKey],
        items: [
          { fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 4 },
          { fromKey: botSlotKey, toKey: 'discard', card: removed, faceUp: true, size: 'sm', delay: 220, endRot: -10 },
        ],
        onLand: () => setB(nextState),
      });
      return;
    }

    const nextState = card.action
      ? {
          ...prev,
          drawnCard: null,
          discard: nextDisc,
          discardMatchLocked: false,
          subPhase: 'action',
          pendingAction: { type: card.action, card, aroundVisited: [], aroundSelfSlots: [] },
        }
      : advanceBotTurn({ ...prev, discard: nextDisc, discardMatchLocked: false });

    runCardFlights({
      hideKeys: ['center'],
      items: [{ fromKey: 'center', toKey: 'discard', card, faceUp: true, size: 'md', endRot: 6 }],
      onLand: () => setB(nextState),
    });
  };

  const handleFinishAction = () => {
    if (busyRef.current) return;
    setSwapMySlot(null);
    setGiveMySlot(null);
    triggerFeedback(10, 'tap');
    if (mode === 'online') sendOnlineAction({ action: 'finish_action' });
    else setB((prev) => advanceBotTurn(prev));
  };

  const handleCallSkrew = () => {
    if (busyRef.current || !view.canCallSkrew) return;
    setTakeDiscardMode(false);
    setBasraThrowMode(false);
    triggerFeedback([45, 35, 70], 'win');
    if (mode === 'online') {
      sendOnlineAction({ action: 'call_skrew' });
    } else {
      showNote(isAr ? 'سكرو! آخر دور للبوت' : 'SKREW · Final turn for Bot');
      setB((prev) => ({
        ...prev,
        skrewCallerId: 'me',
        finalTurnsLeft: prev.players.length - 1,
        turnIndex: (prev.turnIndex + 1) % prev.players.length,
      }));
    }
  };

  const handleReadyInitial = () => {
    if (busyRef.current) return;
    triggerFeedback(14, 'turn');
    if (mode === 'online') {
      sendOnlineAction({ action: 'ready_initial' });
    } else {
      setB((prev) => ({ ...prev, status: 'playing', initialPeeked: [] }));
    }
  };

  const handleNextRound = () => {
    if (busyRef.current) return;
    setTakeDiscardMode(false);
    setBasraThrowMode(false);
    setSwapMySlot(null);
    setGiveMySlot(null);
    setQuietNote('');
    if (mode === 'online') {
      sendOnlineAction({ action: 'next_round' });
    } else {
      setB((prev) => {
        const scoreMap = {};
        if (!prev.matchOver) prev.players.forEach((p) => { scoreMap[p.id] = p.score; });
        return createBotRound(
          scoreMap,
          prev.matchOver ? 1 : prev.roundNumber + 1,
          prev.totalRounds,
          isAr,
          prev.variant
        );
      });
    }
  };

  const instructionText = (() => {
    if (mode === 'online' && onlineState?.status === 'cancelled') return isAr ? 'الغرفة اتقفلت' : 'Room closed';
    if (view.status === 'peek_start') {
      if (view.amIReady) return isAr ? 'في انتظار باقي اللعيبة…' : 'Waiting for others…';
      return isAr ? 'احفظ الكارتين اللي على اليمين واضغط جاهز' : 'Memorize your 2 right cards';
    }
    if (view.status === 'round_end') {
      return view.matchOver
        ? isAr ? 'انتهى الماتش' : 'Match Over'
        : isAr ? `نهاية الجولة ${view.roundNumber}` : `Round ${view.roundNumber} Over`;
    }
    if (mustPickBoom) {
      return isAr ? 'بوم! لغم فرقع — اختار كارت من عندك ترميه' : 'Boom! Pick 1 of your cards to discard';
    }
    if (view.subPhase === 'boom_discard') {
      return isAr ? 'في انتظار باقي اللعيبة يبصّروا…' : 'Waiting for others to discard…';
    }
    if (basraThrowMode) return isAr ? 'اختار الكارت المطابق من عندك' : 'Tap your matching card';
    if (!view.isMyTurn) {
      return botThinking
        ? isAr ? 'البوت بيفكر…' : 'Bot is thinking…'
        : isAr ? `دور ${view.turnName}…` : `${view.turnName}’s turn…`;
    }
    if (takeDiscardMode) return isAr ? 'اختار كارت تبدله مع المرمي' : 'Pick a card to swap';
    if (view.subPhase === 'drawn') return isAr ? 'بدّله مع كارت من عندك أو ارميه' : 'Swap with a card or discard';
    if (view.subPhase === 'reveal_wait') return isAr ? 'احفظ الكارت واضغط في أي مكان' : 'Memorize & tap anywhere';
    if (pendingType === 'peek_self') return isAr ? 'بص في ورقتك — اختار كارت' : 'Peek 1 of your own cards';
    if (pendingType === 'peek_opp') return isAr ? 'بص في ورقة غيرك — اختار كارت خصم' : 'Peek 1 opponent card';
    if (pendingType === 'basra') return isAr ? 'بصرة — اختار كارت ترميه' : 'Basra — discard any 1 card';
    if (pendingType === 'wildcard') return isAr ? 'على كيفك — اختار الأمر اللي عايزه' : 'Wildcard — choose any command';
    if (pendingType === 'khoshaf') return isAr ? 'الخشاف — اختار أحلى كارت في الـ 4' : 'Khoshaf — pick the best card';
    if (pendingType === 'cannon') return isAr ? 'المدفع — اختار خصم يكشف ورقه كله' : 'Cannon — pick an opponent to expose';
    if (pendingType === 'give_only') {
      if (opponents.length === 1) return isAr ? 'خد بس — اختار كارت تلبّسه للخصم' : 'Give Only — pick a card to pass';
      return giveMySlot === null
        ? isAr ? 'خد بس — اختار كارت من عندك' : 'Give Only — pick your card'
        : isAr ? 'اختار الخصم اللي هتلبّسه الكارت' : 'Tap the opponent to give it to';
    }
    if (pendingType === 'see_swap') {
      if (!seeSwapTarget) return isAr ? 'شوف وبدّل — اختار كارت من خصم تشوفه' : 'See & Swap — peek an opponent card';
      return opponents.length > 1
        ? isAr ? 'بدّله مع كارت من عندك أو خصم تاني أو سيبه' : 'Swap with yours, another player, or skip'
        : isAr ? 'اختار كارت من عندك تبدله معاه أو سيبه' : 'Tap your card to swap, or skip';
    }
    if (pendingType === 'swap') {
      return swapMySlot === null
        ? isAr ? 'خد وهات — اختار كارت من عندك' : 'Swap — pick your card first'
        : isAr ? 'اختار كارت من الخصم' : 'Pick an opponent card';
    }
    if (pendingType === 'around') {
      if (aroundVisited.length === 0) {
        return isAr
          ? 'كعب داير — اكشف ورقة من كل لاعب أو ورقتين من عندك'
          : 'Look Around — 1 card per player, or 2 of yours';
      }
      if (aroundOppVisited.length === 0 && aroundSelfSlots.length === 1) {
        return isAr
          ? 'اكشف ورقة تانية من عندك أو ورقة من الخصم'
          : 'Pick a 2nd card of yours, or 1 per opponent';
      }
      if (!aroundVisited.includes(view.myId) && aroundOppVisited.length >= opponents.length) {
        return isAr ? 'كعب داير — اكشف ورقة من عندك' : 'Look Around — peek 1 of your cards';
      }
      return isAr
        ? `كعب داير — اكشف ورقة من باقي اللعيبة (${aroundVisited.length}/${view.players.length})`
        : `Look Around — peek remaining players (${aroundVisited.length}/${view.players.length})`;
    }
    return isAr ? 'اسحب من الكومة أو خد من الأرض' : 'Draw or take discard';
  })();

  const canAroundMyHand =
    pendingType === 'around' &&
    (aroundOppVisited.length === 0 ? aroundSelfSlots.length < 2 : aroundSelfSlots.length === 0);

  const highlightMyCards =
    !isAnimating &&
    (mustPickBoom ||
      basraThrowMode ||
      (view.isMyTurn &&
        (takeDiscardMode ||
          view.subPhase === 'drawn' ||
          pendingType === 'peek_self' ||
          pendingType === 'basra' ||
          canAroundMyHand ||
          (pendingType === 'swap' && swapMySlot === null) ||
          (pendingType === 'give_only' && giveMySlot === null) ||
          (pendingType === 'see_swap' && Boolean(seeSwapTarget)))));

  const highlightOppPod = (oppId) =>
    !isAnimating &&
    view.isMyTurn &&
    view.subPhase === 'action' &&
    (pendingType === 'cannon' || (pendingType === 'give_only' && giveMySlot !== null));

  const highlightOppCards = (oppId) =>
    !isAnimating &&
    view.isMyTurn &&
    view.subPhase === 'action' &&
    (pendingType === 'peek_opp' ||
      (pendingType === 'swap' && swapMySlot !== null) ||
      (pendingType === 'see_swap' && (!seeSwapTarget || (opponents.length > 1 && oppId !== seeSwapTarget.playerId))) ||
      (pendingType === 'around' && aroundSelfSlots.length < 2 && !aroundVisited.includes(oppId)));

  const roundsSeg = (
    <div className="q-seg w-full">
      <button
        type="button"
        className={`q-seg-btn ${totalRounds === 5 ? 'active' : ''}`}
        onClick={() => setTotalRounds(5)}
      >
        {isAr ? '5 جولات' : '5 Rounds'}
      </button>
      <button
        type="button"
        className={`q-seg-btn ${totalRounds === 1 ? 'active' : ''}`}
        onClick={() => setTotalRounds(1)}
      >
        {isAr ? 'جولة واحدة' : '1 Round'}
      </button>
    </div>
  );

  const variantGrid = (
    <div className="w-full grid grid-cols-2 gap-2 text-start">
      {SKREW_VARIANT_LIST.map((vid) => {
        const th = SKREW_THEMES[vid];
        const sel = variant === vid;
        return (
          <button
            key={vid}
            type="button"
            onClick={() => {
              setVariant(vid);
              triggerFeedback(8, 'tap');
            }}
            className="rounded-2xl p-3 border text-start transition-colors cursor-pointer flex flex-col gap-1"
            style={{
              background: sel ? th.cardBg : 'rgba(255,255,255,0.02)',
              borderColor: sel ? th.accent : 'rgba(255,255,255,0.12)',
            }}
          >
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: th.accent }} />
              <span className="text-xs font-extrabold truncate" style={{ color: sel ? th.accent : '#ffffff' }}>
                {isAr ? th.nameAr : th.nameEn}
              </span>
            </div>
            <span className="text-[10px] leading-snug text-white/45 line-clamp-2">
              {isAr ? th.subAr : th.subEn}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div
      className="q-modal transition-colors duration-300"
      role="dialog"
      aria-modal="true"
      aria-label="Skrew"
      style={{
        fontFamily: 'var(--font-changa), -apple-system, sans-serif',
        backgroundColor: activeTheme.surface,
      }}
    >
      {/* Physical Flying Cards Layer */}
      {flights.map((fl) => (
        <FlyingCardGhost key={fl.id} flight={fl} theme={activeVariant} />
      ))}

      {/* Top Bar */}
      <div className="relative flex items-center justify-between px-4 h-12 shrink-0">
        {screen === 'bot_setup' || screen === 'online_lobby' ? (
          <button
            type="button"
            className="q-icon-btn"
            onClick={() => {
              if (screen === 'online_lobby') leaveOnline();
              setScreen('menu');
            }}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : (
          <div className="w-9" />
        )}

        {screen === 'game' && (
          <div className="flex items-center gap-2 text-xs font-semibold tabular-nums" style={{ color: activeTheme.accent }}>
            <span className="opacity-75">
              {isAr ? activeTheme.nameAr : activeTheme.nameEn}
            </span>
            <span className="opacity-25">·</span>
            <span className="text-white/65">
              {isAr ? `جولة ${view.roundNumber}/${view.totalRounds}` : `Round ${view.roundNumber}/${view.totalRounds}`}
            </span>
            <span className="opacity-25">·</span>
            <span className="text-white/75">{isAr ? 'نقاطك' : 'Score'}: {mePlayer?.score || 0}</span>
          </div>
        )}

        <button
          type="button"
          className="q-icon-btn"
          onClick={() => (screen === 'game' ? setExitPrompt(true) : onClose())}
          aria-label="Close Skrew"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* MENU */}
      {screen === 'menu' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-3 text-center q-fade">
            <div className="mb-3">
              <div className="text-3xl font-extrabold tracking-tight">{isAr ? 'سكرو' : 'Skrew'}</div>
              <p className="text-xs text-white/45 mt-1">
                {isAr ? 'كلاسيك · صاحب صاحبه · المسحراتي · أوسكار' : 'Classic · Saheb Sahbo · Mesaharaty · Oscar'}
              </p>
            </div>

            <button type="button" className="q-card-btn" onClick={() => { setMode('bot'); setScreen('bot_setup'); }}>
              <div className="flex items-center gap-3.5 text-left">
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center"><Bot className="w-5 h-5" /></div>
                <div>
                  <div className="text-sm font-bold">{isAr ? 'ضد البوت' : 'vs Bot'}</div>
                  <div className="text-xs text-white/45">{isAr ? 'أوفلاين · 1 ضد 1 · كل المودات' : 'Offline · 1v1 · All 4 modes'}</div>
                </div>
              </div>
              <span className="text-white/35 text-sm">→</span>
            </button>

            <button type="button" className="q-card-btn" onClick={() => { setMode('online'); setOnlineErr(''); setScreen('online_lobby'); }}>
              <div className="flex items-center gap-3.5 text-left">
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center"><Globe className="w-5 h-5" /></div>
                <div>
                  <div className="text-sm font-bold">{isAr ? 'أونلاين مع صحابك' : 'Play Online'}</div>
                  <div className="text-xs text-white/45">{isAr ? 'لحد 6 لاعيبة · كود غرفة و QR أو دعوة' : 'Up to 6 players · Room code, QR or invites'}</div>
                </div>
              </div>
              <span className="text-white/35 text-sm">→</span>
            </button>
          </div>
        </div>
      )}

      {/* BOT SETUP (1v1 + 4 Mode Selector) */}
      {screen === 'bot_setup' && (
        <div className="flex-1 flex items-center justify-center px-5 overflow-y-auto">
          <div className="w-full max-w-[360px] flex flex-col gap-3.5 py-4 text-center q-fade">
            <div>
              <div className="text-xl font-bold">{isAr ? 'ضد البوت' : 'vs Bot'}</div>
              <p className="text-xs text-white/45 mt-1">{isAr ? '1 ضد 1 · اختار المود وعدد الجولات' : '1v1 · Pick mode & match length'}</p>
            </div>
            {variantGrid}
            {roundsSeg}
            <button
              type="button"
              className="q-pill-btn w-full"
              style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
              onClick={() => {
                setB(createBotRound(null, 1, totalRounds, isAr, variant));
                setTakeDiscardMode(false);
                setBasraThrowMode(false);
                setSwapMySlot(null);
                setGiveMySlot(null);
                setInfoCard(null);
                setQuietNote('');
                setScreen('game');
              }}
            >
              {isAr ? `ابدأ · ${activeTheme.nameAr}` : `Start · ${activeTheme.nameEn}`}
            </button>
          </div>
        </div>
      )}

      {/* ONLINE LOBBY (2..6 Players + 4 Mode Selector) */}
      {screen === 'online_lobby' && (
        <div className="flex-1 flex items-center justify-center px-5 overflow-y-auto">
          {onlineState?.status === 'waiting' ? (
            <div className="w-full max-w-[350px] flex flex-col items-center gap-4 py-4 text-center q-fade">
              <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: activeTheme.accent }}>
                <span className="w-2 h-2 rounded-full" style={{ background: activeTheme.accent }} />
                <span>{isAr ? activeTheme.nameAr : activeTheme.nameEn}</span>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                <span className="text-[11px] uppercase tracking-[0.2em] text-white/45 font-semibold">
                  {isAr ? 'كود الغرفة' : 'Room Code'}
                </span>
                <button
                  type="button"
                  dir="ltr"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(onlineState.joinCode);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1600);
                    } catch {}
                  }}
                  className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/20 hover:bg-white/10 cursor-pointer"
                >
                  <span className="text-3xl font-bold font-mono tracking-[0.28em] text-white pl-1">{onlineState.joinCode}</span>
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4 text-white/55" />}
                </button>
              </div>

              {qrUrl && (
                <div className="p-2.5 rounded-2xl bg-white">
                  <img src={qrUrl} alt="Skrew Room QR" className="w-36 h-36 block" />
                </div>
              )}

              <p className="text-xs text-white/50">
                {onlineState.players.length} / 6 {isAr ? 'لعيبة' : 'players'} ·{' '}
                {onlineState.totalRounds === 5 ? (isAr ? '5 جولات' : '5 rounds') : isAr ? 'جولة واحدة' : '1 round'}
              </p>

              <div className="w-full flex flex-col gap-1.5 max-h-[160px] overflow-y-auto">
                {onlineState.players.map((p) => (
                  <div key={p.id} className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-xs">
                    <span className="font-semibold text-white">
                      {p.name}{p.id === onlineState.myId ? (isAr ? ' (أنت)' : ' (You)') : ''}
                    </span>
                    <span className="text-white/45">{isAr ? 'جاهز' : 'Ready'}</span>
                  </div>
                ))}
              </div>

              {onlineState.isHost ? (
                onlineState.players.length >= 2 ? (
                  <button
                    type="button"
                    className="q-pill-btn w-full"
                    style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                    onClick={() => sendOnlineAction({ action: 'start' })}
                  >
                    {isAr ? `ابدأ الدور (${onlineState.players.length} لعيبة)` : `Start Match (${onlineState.players.length} Players)`}
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-white/45">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isAr ? 'شارك الكود — في انتظار اللعيبة…' : 'Share code — waiting…'}</span>
                  </div>
                )
              ) : (
                <div className="flex items-center gap-2 text-xs text-white/45">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isAr ? 'في انتظار صاحب الغرفة يبدأ…' : 'Waiting for host…'}</span>
                </div>
              )}

              <button type="button" className="q-pill-btn ghost !h-9 !text-xs" onClick={leaveOnline}>
                {onlineState.isHost ? (isAr ? 'إلغاء' : 'Cancel') : isAr ? 'خروج' : 'Leave'}
              </button>
            </div>
          ) : (
            <div className="w-full max-w-[360px] flex flex-col items-center gap-3 py-4 text-center q-fade">
              <div>
                <div className="text-xl font-bold">{isAr ? 'سكرو · أونلاين' : 'Skrew · Online'}</div>
                <p className="text-xs text-white/45 mt-1">{isAr ? 'من 2 لـ 6 لاعيبة · كود غرفة و QR أو دعوة أصدقاء' : '2–6 Players · Code, QR or Friend Invites'}</p>
              </div>

              {onlineErr && <p className="text-xs text-white/80 underline underline-offset-4">{onlineErr}</p>}

              {!isSignedIn && !scanning && (
                <input
                  type="text"
                  maxLength={16}
                  value={guestName}
                  onChange={(e) => {
                    setGuestName(e.target.value);
                    try { localStorage.setItem('qahwa_guest_name', e.target.value); } catch {}
                  }}
                  placeholder={isAr ? 'اسمك (اختياري)' : 'Your name (optional)'}
                  className="w-full bg-white/[0.04] border border-white/15 rounded-2xl px-4 py-2 text-sm text-white text-center placeholder:text-white/30 focus:outline-none focus:border-white/45"
                />
              )}

              {scanning ? (
                <LocalQrScanner
                  onScan={(raw) => { setScanning(false); handleJoinCode(raw); }}
                  onCancel={() => setScanning(false)}
                />
              ) : (
                <>
                  <div className="w-full p-3.5 rounded-2xl bg-white/[0.035] border border-white/10 flex flex-col gap-2.5">
                    <span className="text-[10px] uppercase tracking-[0.18em] text-white/45 font-semibold">
                      {isAr ? 'دخول غرفة بكود' : 'Join Room'}
                    </span>
                    <div className="flex items-center gap-2" dir="ltr">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={codeInput}
                        onChange={(e) => { setOnlineErr(''); setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4)); }}
                        onKeyDown={(e) => { if (e.key === 'Enter' && codeInput.length === 4) handleJoinCode(codeInput); }}
                        placeholder="0000"
                        className="flex-1 min-w-0 bg-black border border-white/20 rounded-xl px-3 py-2 text-center font-mono text-2xl font-bold tracking-[0.28em] text-white placeholder:text-white/20 focus:outline-none focus:border-white/55"
                      />
                      <button type="button" disabled={codeInput.length !== 4 || onlineBusy} onClick={() => handleJoinCode(codeInput)} className="q-pill-btn !h-11 !px-5 !text-xs">
                        {onlineBusy ? '…' : isAr ? 'دخول' : 'Join'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setOnlineErr(''); setScanning(true); }}
                      className="w-full h-8 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/10 text-[11px] font-medium text-white/75 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>{isAr ? 'امسح QR' : 'Scan QR'}</span>
                    </button>
                  </div>

                  {isSignedIn && friends.length > 0 && (
                    <div className="w-full flex flex-col gap-1.5 text-start">
                      <span className="text-[10px] uppercase tracking-[0.16em] text-white/45 font-semibold px-1">
                        {isAr ? `دعوة أصدقاء (${selectedFriends.length}/5)` : `Invite friends (${selectedFriends.length}/5)`}
                      </span>
                      <div className="flex flex-wrap gap-1.5 max-h-[84px] overflow-y-auto">
                        {friends.map((f) => {
                          const u = f?.user;
                          if (!u?.username) return null;
                          const sel = selectedFriends.includes(u.username);
                          return (
                            <button
                              key={f.friendshipId || u.username}
                              type="button"
                              onClick={() =>
                                setSelectedFriends((prev) =>
                                  prev.includes(u.username)
                                    ? prev.filter((x) => x !== u.username)
                                    : prev.length < 5 ? [...prev, u.username] : prev
                                )
                              }
                              className={`px-3 py-1 rounded-full text-xs border inline-flex items-center gap-1.5 cursor-pointer ${
                                sel ? 'bg-white text-black border-white font-bold' : 'bg-white/[0.04] text-white/75 border-white/12'
                              }`}
                            >
                              <User className="w-3 h-3" />
                              <span>{u.name || u.username}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {variantGrid}
                  {roundsSeg}

                  <button
                    type="button"
                    disabled={onlineBusy}
                    onClick={handleCreateRoom}
                    className="q-pill-btn w-full"
                    style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                  >
                    {selectedFriends.length > 0 && <Send className="w-3.5 h-3.5" />}
                    <span>
                      {onlineBusy
                        ? isAr ? 'جاري الإنشاء…' : 'Creating…'
                        : selectedFriends.length > 0
                          ? isAr ? `اعمل غرفة ${activeTheme.nameAr} وادعي (${selectedFriends.length})` : `Create & Invite (${selectedFriends.length})`
                          : isAr ? `اعمل غرفة · ${activeTheme.nameAr}` : `Create · ${activeTheme.nameEn}`}
                    </span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* ACTIVE GAME TABLE */}
      {screen === 'game' && (
        <div className="relative flex-1 flex flex-col justify-between px-3 sm:px-6 pb-4 min-h-0 overflow-hidden">
          {/* Tap anywhere on the table to dismiss peek reveal ("بص في ورقتك" / "بص في ورقة غيرك" / "كعب داير") */}
          {isRevealWait && !isAnimating && !exitPrompt && !infoCard && (
            <div
              role="button"
              tabIndex={0}
              aria-label={isAr ? 'اضغط في أي مكان للمتابعة' : 'Tap anywhere to continue'}
              onClick={() => {
                if (Date.now() - revealOpenedAtRef.current < 220) return;
                handleFinishAction();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleFinishAction();
                }
              }}
              className="absolute inset-0 z-25 cursor-pointer"
            />
          )}

          {/* Opponents Strip */}
          <div className="w-full max-w-[780px] mx-auto flex flex-wrap items-start justify-center gap-2 pt-1">
            {opponents.map((opp) => {
              const isTurn = view.status === 'playing' && view.turnUserId === opp.id;
              const isCaller = view.skrewCallerId === opp.id;
              const targetable = highlightOppCards(opp.id);
              const podTargetable = highlightOppPod(opp.id);
              return (
                <div
                  key={opp.id}
                  ref={(el) => setOppPodRef(opp.id, el)}
                  onClick={podTargetable ? () => handleOppPodClick(opp.id) : undefined}
                  className={`rounded-2xl border px-3 py-2 flex flex-col items-center gap-1.5 transition-all duration-300 ${
                    podTargetable ? 'cursor-pointer hover:scale-[1.02]' : ''
                  }`}
                  style={{
                    borderColor:
                      isTurn || podTargetable
                        ? activeTheme.accent
                        : targetable
                          ? activeTheme.accentSoft
                          : 'rgba(255,255,255,0.12)',
                    background:
                      isTurn || podTargetable
                        ? activeTheme.accentFaint
                        : 'rgba(255,255,255,0.02)',
                  }}
                >
                  <div className="flex items-center gap-1.5 text-[11px]">
                    {isTurn && (
                      <span
                        className="w-1.5 h-1.5 rounded-full animate-pulse"
                        style={{ background: activeTheme.accent }}
                      />
                    )}
                    <span className="font-bold text-white truncate max-w-[76px]">{opp.name}</span>
                    {opp.team && (
                      <span className="text-[9px] opacity-60">
                        {isAr ? `فريق ${opp.team}` : `T${opp.team}`}
                      </span>
                    )}
                    <span className="text-white/45 tabular-nums">· {opp.score}</span>
                    {opp.isExposed && (
                      <span className="text-[9px] font-bold" style={{ color: activeTheme.accent }}>
                        · {isAr ? 'مكشوف' : 'EXPOSED'}
                      </span>
                    )}
                    {isTurn && botThinking && mode === 'bot' && (
                      <span className="text-[10px] text-white/55 animate-pulse">•••</span>
                    )}
                    {isCaller && (
                      <span className="text-[9px] font-extrabold tracking-widest uppercase" style={{ color: activeTheme.accent }}>
                        · SKREW
                      </span>
                    )}
                  </div>

                  <div dir="ltr" className="flex items-center justify-center gap-1.5 flex-wrap">
                    {(opp.hand || []).map((c, idx) => {
                      const slotKey = `${opp.id}:${idx}`;
                      const isRecent = recentSlotKeys.includes(slotKey);
                      const isHiddenMidFlight = hiddenSlotKeys.includes(slotKey);
                      const isSeeSwapPicked =
                        seeSwapTarget && seeSwapTarget.playerId === opp.id && seeSwapTarget.slotIndex === idx;
                      return (
                        <div
                          key={c.uid || idx}
                          ref={(el) => setCardRef(slotKey, el)}
                          className={`rounded-[13px] transition-all duration-300 ${
                            isRecent ? 'ring-2 ring-offset-2 ring-offset-black scale-105' : ''
                          }`}
                          style={isRecent ? { '--tw-ring-color': activeTheme.accent } : undefined}
                        >
                          <SkrewCard
                            card={c}
                            faceUp={!c.hidden}
                            invisible={isHiddenMidFlight}
                            size={opponents.length > 2 ? 'xs' : 'sm'}
                            theme={activeVariant}
                            selected={Boolean(isSeeSwapPicked)}
                            highlight={targetable}
                            onClick={targetable ? () => handleOppCardClick(opp.id, idx) : null}
                            onInfoClick={openCardInfo}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Center Table — Quiet Note + Always-Mounted Piles + Special Overlays */}
          <div className="flex-1 flex flex-col items-center justify-center gap-3 min-h-0">
            {/* Whisper-quiet plain text note (no pill/box!) */}
            <div className="min-h-[18px] flex items-center justify-center px-3">
              {quietNote && (
                <span className="text-[11px] font-medium text-white/50 text-center q-fade">
                  {quietNote}
                </span>
              )}
            </div>

            {view.status === 'round_end' ? (
              <div
                className="w-full max-w-[360px] rounded-3xl border p-4 flex flex-col gap-3 q-fade"
                style={{
                  background: activeTheme.cardBg,
                  borderColor: activeTheme.accentSoft,
                }}
              >
                <div className="text-center">
                  <div className="text-base font-extrabold" style={{ color: activeTheme.accent }}>
                    {view.matchOver
                      ? isAr ? 'انتهى الماتش!' : 'Match Finished!'
                      : isAr ? `نتيجة الجولة ${view.roundNumber}` : `Round ${view.roundNumber} Results`}
                  </div>
                  {view.lastRoundResults?.reason === 'mesaharaty' ? (
                    <p className="text-[11px] text-white/55 mt-0.5">
                      {isAr ? 'انتهت بكارت المسحراتي · أقل مجموع خد 0' : 'Ended by Mesaharaty · Lowest hand scored 0'}
                    </p>
                  ) : view.lastRoundResults?.callerId ? (
                    <p className="text-[11px] text-white/55 mt-0.5">
                      {view.lastRoundResults.callerSucceeded
                        ? isAr ? 'سكرو ناجحة! صاحب النداء خد 0' : 'Skrew succeeded! Caller scored 0'
                        : view.lastRoundResults.noDoublePenalty
                          ? isAr ? 'سكرو فاشلة (بدون ×2 في صاحب صاحبه)' : 'Skrew failed (no ×2 in Saheb Sahbo)'
                          : isAr ? 'سكرو فاشلة! نقاط صاحب النداء اتضاعفت ×2' : 'Skrew failed! Caller doubled ×2'}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5 max-h-[190px] overflow-y-auto">
                  {[...view.players]
                    .sort((a, b) => a.score - b.score)
                    .map((p, rank) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between px-3.5 py-2 rounded-xl border text-xs"
                        style={
                          rank === 0
                            ? { background: activeTheme.accent, color: activeTheme.cardBg, borderColor: activeTheme.accent, fontWeight: 700 }
                            : { background: 'rgba(255,255,255,0.04)', color: '#ffffff', borderColor: 'rgba(255,255,255,0.1)' }
                        }
                      >
                        <div className="flex items-center gap-2">
                          <span className="opacity-55">#{rank + 1}</span>
                          <span>{p.name}</span>
                        </div>
                        <div className="flex items-center gap-2 tabular-nums">
                          <span className="opacity-65">+{p.roundPts ?? 0}</span>
                          <span className="font-extrabold">{p.score}</span>
                        </div>
                      </div>
                    ))}
                </div>

                <button
                  type="button"
                  className="q-pill-btn w-full"
                  style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                  onClick={handleNextRound}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{view.matchOver ? (isAr ? 'ماتش جديد' : 'New Match') : isAr ? 'الجولة الجاية' : 'Next Round'}</span>
                </button>
              </div>
            ) : pendingType === 'wildcard' && view.isMyTurn ? (
              /* Wildcard ("على كيفك") Command Picker */
              <div
                className="w-full max-w-[360px] rounded-3xl border p-4 flex flex-col gap-2.5 q-fade"
                style={{ background: activeTheme.cardBg, borderColor: activeTheme.accentSoft }}
              >
                <div className="text-xs font-extrabold text-center" style={{ color: activeTheme.accent }}>
                  {isAr ? 'على كيفك — اختار الأمر' : 'Wildcard — Choose Command'}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {WILDCARD_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleWildcardPick(opt.id)}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-colors hover:bg-white/10"
                      style={{
                        borderColor: activeTheme.accentFaint,
                        color: activeTheme.accent,
                        background: 'rgba(255,255,255,0.03)',
                      }}
                    >
                      <span className="shrink-0 opacity-85">
                        <CardGlyph name={opt.icon} size="xs" cardBg={activeTheme.cardBg} />
                      </span>
                      <span className="truncate text-white">{isAr ? opt.ar : opt.en}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : pendingType === 'khoshaf' && khoshafCards.length > 0 ? (
              /* Khoshaf ("الخشاف") Private 4-Card Picker */
              <div
                className="w-full max-w-[440px] rounded-3xl border p-4 flex flex-col items-center gap-3 q-fade"
                style={{ background: activeTheme.cardBg, borderColor: activeTheme.accentSoft }}
              >
                <div className="text-xs font-extrabold" style={{ color: activeTheme.accent }}>
                  {isAr ? 'الخشاف — اختار أحلى كارت (والباقي يرجع تحت)' : 'Khoshaf — Pick 1 card (others go to bottom)'}
                </div>
                <div dir="ltr" className="flex items-center justify-center gap-2 flex-wrap">
                  {khoshafCards.map((kc, kIdx) => (
                    <SkrewCard
                      key={kc.uid || kIdx}
                      card={kc}
                      faceUp
                      size="sm"
                      theme={activeVariant}
                      highlight
                      onClick={() => handleKhoshafPick(kIdx)}
                      onInfoClick={openCardInfo}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="relative flex flex-col items-center justify-center min-h-[188px] sm:min-h-[208px]">
                {/* Always-mounted Deck & Discard piles so card flights ALWAYS have exact origin/target rects */}
                <div
                  className={`flex items-center justify-center gap-8 sm:gap-12 transition-opacity duration-200 ${
                    view.drawnCard ? 'opacity-25 pointer-events-none' : 'opacity-100'
                  }`}
                  dir="ltr"
                >
                  {/* NEAT SQUARED DRAW PILE */}
                  <div className="flex flex-col items-center gap-2">
                    <div ref={deckElRef} className="relative">
                      {view.deckCount > 4 && (
                        <div
                          className="absolute inset-0 translate-y-[6px] rounded-[14px] border pointer-events-none"
                          style={{ background: activeTheme.cardBg, borderColor: activeTheme.accentFaint }}
                        />
                      )}
                      {view.deckCount > 2 && (
                        <div
                          className="absolute inset-0 translate-y-[4px] rounded-[14px] border pointer-events-none"
                          style={{ background: activeTheme.cardBg, borderColor: activeTheme.accentSoft }}
                        />
                      )}
                      {view.deckCount > 1 && (
                        <div
                          className="absolute inset-0 translate-y-[2px] rounded-[14px] border pointer-events-none"
                          style={{ background: activeTheme.cardBg, borderColor: activeTheme.accentSoft }}
                        />
                      )}
                      <div className="relative z-10">
                        <SkrewCard
                          faceUp={false}
                          size="md"
                          theme={activeVariant}
                          highlight={!isAnimating && view.isMyTurn && view.subPhase === 'choose' && !takeDiscardMode}
                          badge={String(view.deckCount)}
                          onClick={!isAnimating && view.isMyTurn && view.subPhase === 'choose' ? handleDrawDeck : null}
                        />
                      </div>
                    </div>
                    <span className="text-[10px] text-white/40 font-semibold">{isAr ? 'اسحب' : 'Draw'}</span>
                  </div>

                  {/* MESSY ORGANIC DISCARD PILE */}
                  <div className="flex flex-col items-center gap-2">
                    <div
                      ref={discardElRef}
                      className="relative w-[78px] h-[116px] sm:w-[92px] sm:h-[136px] flex items-center justify-center"
                    >
                      {discardStack.length === 0 ? (
                        <div className="w-full h-full rounded-[14px] border border-dashed border-white/15 flex items-center justify-center text-[10px] text-white/25">
                          {isAr ? 'فاضي' : 'Empty'}
                        </div>
                      ) : (
                        discardStack.map((card, sIdx) => {
                          const isTop = sIdx === discardStack.length - 1;
                          const style = messyDiscardStyle(card.uid, sIdx, discardStack.length);
                          return (
                            <div
                              key={card.uid}
                              className="absolute inset-0 transition-transform duration-300"
                              style={style}
                            >
                              <SkrewCard
                                card={card}
                                faceUp
                                size="md"
                                theme={activeVariant}
                                selected={isTop && takeDiscardMode}
                                highlight={isTop && !isAnimating && view.isMyTurn && view.subPhase === 'choose' && !takeDiscardMode}
                                onInfoClick={isTop ? openCardInfo : null}
                                onClick={
                                  isTop && !isAnimating && view.isMyTurn && view.subPhase === 'choose'
                                    ? () => {
                                        setBasraThrowMode(false);
                                        setTakeDiscardMode((v) => !v);
                                        triggerFeedback(10, 'tap');
                                      }
                                    : null
                                }
                              />
                            </div>
                          );
                        })
                      )}
                    </div>
                    <span className="text-[10px] text-white/40 font-semibold">{isAr ? 'الأرض' : 'Discard'}</span>
                  </div>
                </div>

                {/* Centered drawn-card anchor / overlay */}
                {view.drawnCard ? (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2.5 q-fade">
                    <div ref={centerSlotRef}>
                      <SkrewCard
                        card={view.drawnCard}
                        faceUp
                        size="lg"
                        theme={activeVariant}
                        highlight
                        invisible={hiddenSlotKeys.includes('center')}
                        onInfoClick={openCardInfo}
                      />
                    </div>
                    <div className="flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={isAnimating}
                        onClick={() => {
                          setBasraThrowMode(false);
                          handleDiscardDrawn();
                        }}
                        className="q-pill-btn !h-9 !px-5 !text-xs disabled:opacity-40"
                        style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                      >
                        {view.drawnCard.action
                          ? isAr ? `ارمي وفعّل (${view.drawnCard.label})` : `Discard & Use (${view.drawnCard.label})`
                          : isAr ? 'ارمي الكارت' : 'Discard Card'}
                      </button>
                      <button
                        type="button"
                        disabled={isAnimating}
                        onClick={() => {
                          setBasraThrowMode((v) => !v);
                          triggerFeedback(10, 'tap');
                        }}
                        className="h-9 px-4 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40"
                        style={
                          basraThrowMode
                            ? { background: activeTheme.accent, color: activeTheme.cardBg, borderColor: activeTheme.accent }
                            : { background: 'rgba(0,0,0,0.72)', color: 'rgba(255,255,255,0.88)', borderColor: 'rgba(255,255,255,0.28)' }
                        }
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>{basraThrowMode ? (isAr ? 'إلغاء' : 'Cancel') : isAr ? 'بصرة!' : 'Match!'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    ref={centerSlotRef}
                    className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[86px] h-[128px] sm:w-[98px] sm:h-[146px]"
                  />
                )}
              </div>
            )}
          </div>

          {/* Bottom Player Area — Minimal Turn Cue (plain text + pulsing dot, NO bulky pill) */}
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex items-center justify-center gap-1.5 min-h-[20px]">
              {(isActiveTurnNow || mustPickBoom) && (
                <span
                  className="w-1.5 h-1.5 rounded-full animate-pulse shrink-0"
                  style={{ background: activeTheme.accent }}
                />
              )}
              <span
                className={`text-xs font-medium text-center transition-colors ${
                  isActiveTurnNow || mustPickBoom || view.status === 'peek_start' ? 'text-white' : 'text-white/40'
                }`}
              >
                {isActiveTurnNow && !mustPickBoom
                  ? `${isAr ? 'دورك' : 'Your turn'} · ${instructionText}`
                  : instructionText}
              </span>
            </div>

            {/* Player Cards Row (ALWAYS dir="ltr" so slots 2 & 3 are on the RIGHT!) */}
            <div
              dir="ltr"
              className={`flex items-center justify-center gap-2 sm:gap-3 flex-wrap transition-all duration-300 ${
                view.status === 'playing' && !view.isMyTurn && !basraThrowMode && !mustPickBoom
                  ? 'opacity-40 translate-y-1 scale-[0.985]'
                  : 'opacity-100 translate-y-0 scale-100'
              }`}
            >
              {myHand.map((c, idx) => {
                const myKey = `${view.myId}:${idx}`;
                const isRecent = recentSlotKeys.includes(myKey);
                const isHiddenMidFlight = hiddenSlotKeys.includes(myKey);
                const isInitialLeftLocked = view.status === 'peek_start' && c.hidden;
                const canTapThisSlot =
                  highlightMyCards && !(pendingType === 'around' && aroundSelfSlots.includes(idx));
                return (
                  <div
                    key={c.uid || idx}
                    ref={(el) => setCardRef(myKey, el)}
                    className={`rounded-[15px] transition-all duration-300 ${
                      isRecent ? 'ring-2 ring-offset-2 ring-offset-black -translate-y-1.5' : ''
                    }`}
                    style={isRecent ? { '--tw-ring-color': activeTheme.accent } : undefined}
                  >
                    <SkrewCard
                      card={c}
                      faceUp={!c.hidden}
                      invisible={isHiddenMidFlight}
                      size="md"
                      theme={activeVariant}
                      dimmed={isInitialLeftLocked}
                      highlight={canTapThisSlot}
                      selected={
                        (pendingType === 'swap' && swapMySlot === idx) ||
                        (pendingType === 'give_only' && giveMySlot === idx)
                      }
                      onClick={canTapThisSlot ? () => handleMyCardClick(idx) : null}
                      onInfoClick={openCardInfo}
                    />
                  </div>
                );
              })}
            </div>

            {/* Action Controls Bar */}
            <div className="flex items-center justify-center gap-2 min-h-[40px] flex-wrap">
              {view.status === 'peek_start' && !view.amIReady && (
                <button
                  type="button"
                  className="q-pill-btn !h-9 !px-6 !text-xs"
                  style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                  onClick={handleReadyInitial}
                >
                  {isAr ? 'حفظتهم — ابدأ!' : 'Got it — Start!'}
                </button>
              )}

              {view.isMyTurn &&
                view.subPhase !== 'reveal_wait' &&
                pendingType === 'around' &&
                aroundVisited.length > 0 && (
                  <button
                    type="button"
                    className="q-pill-btn !h-9 !px-6 !text-xs"
                    style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                    onClick={handleFinishAction}
                  >
                    {isAr ? 'تمام' : 'Done'}
                  </button>
                )}

              {view.isMyTurn && pendingType === 'see_swap' && seeSwapTarget && (
                <button
                  type="button"
                  onClick={handleSeeSwapSkip}
                  className="h-9 px-5 rounded-full text-xs font-bold border border-white/25 text-white/80 hover:bg-white/10 cursor-pointer"
                >
                  {isAr ? 'سيبها' : 'Keep / Skip'}
                </button>
              )}

              {view.isMyTurn &&
                view.subPhase === 'choose' &&
                !isAnimating &&
                view.topDiscard && (
                  <button
                    type="button"
                    onClick={() => {
                      setTakeDiscardMode(false);
                      setBasraThrowMode((v) => !v);
                      triggerFeedback(10, 'tap');
                    }}
                    className="h-9 px-4 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    style={
                      basraThrowMode
                        ? { background: activeTheme.accent, color: activeTheme.cardBg, borderColor: activeTheme.accent }
                        : { background: 'transparent', color: 'rgba(255,255,255,0.82)', borderColor: 'rgba(255,255,255,0.24)' }
                    }
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>{basraThrowMode ? (isAr ? 'إلغاء البصرة' : 'Cancel') : isAr ? 'بصرة!' : 'Match!'}</span>
                  </button>
                )}

              {view.canCallSkrew && !isAnimating && (
                <button
                  type="button"
                  onClick={handleCallSkrew}
                  className="q-pill-btn !h-9 !px-6 !text-xs font-extrabold tracking-wide"
                  style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                >
                  {isAr ? 'سكرو!' : 'SKREW!'}
                </button>
              )}

              {mode === 'online' && onlineState?.status === 'cancelled' && (
                <button
                  type="button"
                  className="q-pill-btn ghost !h-9 !text-xs"
                  onClick={() => {
                    leaveOnline();
                    setScreen('menu');
                  }}
                >
                  {isAr ? 'القائمة' : 'Back to Menu'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Expansion Card (i) Info Sheet — Tap anywhere to dismiss */}
      {infoCard && (
        <div
          className="fixed inset-0 z-[20060] bg-black/75 backdrop-blur-sm flex items-center justify-center p-6 q-fade cursor-pointer"
          onClick={() => setInfoCard(null)}
        >
          <div
            className="w-full max-w-[320px] rounded-3xl border p-5 flex flex-col items-center gap-3 text-center"
            style={{
              background: activeTheme.cardBg,
              borderColor: activeTheme.accent,
            }}
            onClick={(e) => {
              e.stopPropagation();
              setInfoCard(null);
            }}
          >
            <div
              className="w-14 h-14 rounded-2xl border flex items-center justify-center"
              style={{
                borderColor: activeTheme.accentSoft,
                color: activeTheme.accent,
                background: activeTheme.accentFaint,
              }}
            >
              <CardGlyph name={infoCard.icon} size="lg" cardBg={activeTheme.cardBg} />
            </div>
            <div>
              <div className="text-base font-extrabold" style={{ color: activeTheme.accent }}>
                {infoCard.label}
              </div>
              <div className="text-[11px] text-white/45 mt-0.5">
                {infoCard.isDynamicMin
                  ? isAr ? 'القيمة: نفس أقل كارت في إيدك' : 'Value: matches your lowest card'
                  : isAr ? `القيمة في الإيد: ${infoCard.value} نقط` : `Hand value: ${infoCard.value} pts`}
              </div>
            </div>
            <p className="text-xs leading-relaxed text-white/85">
              {isAr ? infoCard.infoAr : infoCard.infoEn}
            </p>
            <span className="text-[10px] text-white/35 mt-1">
              {isAr ? 'اضغط في أي مكان للإغلاق' : 'Tap anywhere to close'}
            </span>
          </div>
        </div>
      )}

      {/* Exit Sheet */}
      {exitPrompt && (
        <div
          className="fixed inset-0 z-[20050] bg-black/75 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={() => setExitPrompt(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-[#111] border border-white/15 p-5 flex flex-col gap-2.5 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold mb-1">{isAr ? 'تطلع من الدور؟' : 'Leave match?'}</div>
            {mode === 'bot' && (
              <button
                type="button"
                className="q-pill-btn !h-10 !text-sm"
                style={{ background: activeTheme.accent, color: activeTheme.cardBg }}
                onClick={() => {
                  setExitPrompt(false);
                  setB(createBotRound(null, 1, totalRounds, isAr, activeVariant));
                }}
              >
                {isAr ? 'إعادة الماتش' : 'Restart Match'}
              </button>
            )}
            <button
              type="button"
              className="q-pill-btn ghost !h-10 !text-sm"
              onClick={() => {
                setExitPrompt(false);
                if (mode === 'online') leaveOnline();
                setScreen('menu');
              }}
            >
              {isAr ? 'رجوع لقائمة سكرو' : 'Back to Skrew Menu'}
            </button>
            <button
              type="button"
              className="q-pill-btn ghost !h-10 !text-sm"
              onClick={() => {
                setExitPrompt(false);
                onClose();
              }}
            >
              {isAr ? 'رجوع لعشرة' : 'Back to 3shra'}
            </button>
            <button type="button" className="text-xs text-white/45 py-1.5 cursor-pointer" onClick={() => setExitPrompt(false)}>
              {isAr ? 'كمّل لعب' : 'Keep Playing'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
