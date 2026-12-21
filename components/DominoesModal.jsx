'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  WifiOff,
  Send,
  Loader2,
  Smile,
  Hash,
  QrCode,
  Copy,
  Check,
  Bot,
  Users,
  ChevronLeft,
  Eye,
  EyeOff,
  RotateCcw,
  User,
  Info,
} from 'lucide-react';
import QRCode from 'qrcode';
import LocalQrScanner from './LocalQrScanner';
import {
  AMERICAN_TARGET_SCORE,
  applyAmericanMove,
  computeAmericanLayout,
  computeAmericanPipSum,
  computeHandDeduction,
  createEmptyAmBoard,
  getAmericanOpenEnds,
  getAmericanValidSides,
  getCoveredSideCount,
  hasAnyAmericanMove,
  isOpeningCovered,
  pickAmericanBotMove,
} from '@/lib/americanDomino';

function getApiBaseUrl() {
  return '';
}

async function apiFetch(path, options = {}) {
  const { timeoutMs = 15000, headers = {}, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(path, {
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      signal: controller.signal,
      ...rest,
    });
  } finally {
    clearTimeout(timer);
  }
}

function AvatarIcon({ name, size = 18, className = '' }) {
  if (name && (name.startsWith('data:') || name.startsWith('http'))) {
    return <img src={name} alt="" className={className} />;
  }
  return <User size={size} className={className} />;
}

function getDominoGuestId() {
  if (typeof window === 'undefined') return 'guest_server01';
  try {
    let id = sessionStorage.getItem('bokra_domino_guest_id');
    if (!id || !/^guest_[a-zA-Z0-9_-]{6,32}$/.test(id)) {
      id = `guest_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36).slice(-4)}`;
      sessionStorage.setItem('bokra_domino_guest_id', id);
    }
    return id;
  } catch (_) {
    return `guest_${Math.random().toString(36).slice(2, 14)}`;
  }
}

function extractFourDigitCode(raw) {
  const str = String(raw || '').trim();
  const urlMatch = str.match(/dominoCode=(\d{4})/i);
  if (urlMatch) return urlMatch[1];
  const digits = str.replace(/\D/g, '');
  return digits.length === 4 ? digits : '';
}

const PV = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const PH = PV.slice();
PH[6] = [0, 1, 2, 6, 7, 8];

const DominoTile = React.memo(function DominoTile({
  tile,
  horiz = false,
  animClass = '',
  extraClass = '',
  animDelay = '',
  onClick,
}) {
  const pips = horiz ? PH : PV;
  return (
    <div
      className={`d2-tile${horiz ? ' h' : ''}${animClass ? ' ' + animClass : ''}${extraClass ? ' ' + extraClass : ''}`}
      style={animDelay ? { animationDelay: animDelay } : undefined}
      onClick={onClick}
    >
      <div className="d2-half">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className={pips[tile[0]].includes(i) ? 'd2-pip' : undefined} />
        ))}
      </div>
      <div className="d2-half">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className={pips[tile[1]].includes(i) ? 'd2-pip' : undefined} />
        ))}
      </div>
    </div>
  );
});

const DominoBack = React.memo(function DominoBack({ animClass = '', animDelay = '' }) {
  return (
    <div
      className={`d2-back${animClass ? ' ' + animClass : ''}`}
      style={animDelay ? { animationDelay: animDelay } : undefined}
    />
  );
});

function endsOf(chain) {
  return chain.length ? [chain[0][0], chain[chain.length - 1][1]] : null;
}

function canPlayOriginal(t, chain, anyStart, startD) {
  const e = endsOf(chain);
  if (!e) return anyStart || (t[0] === t[1] && t[0] === startD);
  return t.includes(e[0]) || t.includes(e[1]);
}

function canPlayOnline(t, chain) {
  const e = endsOf(chain);
  if (!e) return true;
  return t.includes(e[0]) || t.includes(e[1]);
}

function sumHand(h) {
  return h.reduce((s, t) => s + t[0] + t[1], 0);
}

// Strategic bot move picker for Easy / Medium / Hard
function pickBotMove(hand, chain, anyStart, startD, difficulty) {
  const e = endsOf(chain);
  const candidates = [];
  hand.forEach((t, i) => {
    if (!canPlayOriginal(t, chain, anyStart, startD)) return;
    if (!e) {
      candidates.push({ t, i, side: 'r' });
    } else {
      if (t.includes(e[1])) candidates.push({ t, i, side: 'r' });
      if (t.includes(e[0]) && e[0] !== e[1]) candidates.push({ t, i, side: 'l' });
    }
  });
  if (!candidates.length) return null;

  if (difficulty === 'easy') {
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  if (difficulty === 'medium') {
    candidates.sort((a, b) => b.t[0] + b.t[1] - (a.t[0] + a.t[1]));
    return candidates[0];
  }

  // Hard: count known pips (board + bot hand) to infer scarce numbers & keep flexible ends
  const seenCount = Array(7).fill(0);
  const handCount = Array(7).fill(0);
  chain.forEach(([a, b]) => {
    seenCount[a] += 1;
    if (a !== b) seenCount[b] += 1;
  });
  hand.forEach(([a, b]) => {
    seenCount[a] += 1;
    handCount[a] += 1;
    if (a !== b) {
      seenCount[b] += 1;
      handCount[b] += 1;
    }
  });

  let best = candidates[0];
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const [a, b] = cand.t;
    const isDbl = a === b;
    const pipWeight = a + b;

    // Simulate resulting ends
    let newLeft = e ? e[0] : a;
    let newRight = e ? e[1] : b;
    if (e) {
      if (cand.side === 'r') newRight = a === e[1] ? b : a;
      else newLeft = b === e[0] ? a : b;
    }

    // Remaining hand counts after playing this tile
    const remLeft = handCount[newLeft] - (newLeft === a || newLeft === b ? 1 : 0);
    const remRight = handCount[newRight] - (newRight === a || newRight === b ? 1 : 0);

    // Higher score if we still hold matching numbers & opponent has fewer unseen tiles of those numbers
    const scarcityBonus = (seenCount[newLeft] + seenCount[newRight]) * 2.4;
    const flexibilityBonus = (remLeft > 0 ? 5 : 0) + (remRight > 0 ? 5 : 0);
    const doubleBonus = isDbl ? 4.5 : 0;

    const total = pipWeight * 0.9 + scarcityBonus + flexibilityBonus + doubleBonus;
    if (total > bestScore) {
      bestScore = total;
      best = cand;
    }
  }

  return best;
}

function createBotRoundState(lastWinner, variant = 'classic') {
  let all, p, c, d = -1;
  const anyStart = lastWinner !== null;
  const isAm = variant === 'american';
  do {
    all = [];
    for (let i = 0; i <= 6; i++) {
      for (let j = i; j <= 6; j++) all.push([i, j]);
    }
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    p = all.splice(0, 7);
    c = all.splice(0, 7);
    d = -1;
    [...p, ...c].forEach((t) => {
      if (t[0] === t[1] && t[0] > d) d = t[0];
    });
  } while (!anyStart && !isAm && d < 0);

  const turn = anyStart
    ? lastWinner
    : d >= 0
      ? p.some((t) => t[0] === d && t[1] === d)
        ? 'p'
        : 'c'
      : 'p';

  const msg =
    turn === 'p'
      ? anyStart
        ? isAm
          ? 'You won last round — open with any double'
          : 'You won the last round — start with any tile'
        : d >= 0
          ? isAm
            ? 'You start — open with any double'
            : 'You have the highest double — play it'
          : 'No doubles dealt — draw 2'
      : anyStart
        ? isAm
          ? 'Opponent won last round and opens with a double'
          : 'Opponent won the last round and starts'
        : isAm
          ? 'Opponent starts with a double'
          : 'Opponent starts with the highest double';

  return {
    variant,
    p,
    c,
    pile: all,
    chain: [],
    amBoard: isAm ? createEmptyAmBoard() : null,
    drewThisTurn: false,
    startIdx: 0,
    startD: anyStart || isAm ? -1 : d,
    anyStart,
    turn,
    passes: 0,
    over: false,
    match: false,
    deal: true,
    newestIdx: -1,
    newPIdx: -1,
    cDrew: false,
    msg,
  };
}

// Exact snake geometry from Dominoes_2.html (perpendicular 90-degree corners)
function computeLayout(chain, startIdx, W, H) {
  if (!chain.length || !W || !H) return null;
  const T = 26;
  const Ln = 52;
  const g = 3;
  const Hx = Math.max(90, W / 2 - 30);
  const RS = Ln + 2 * g;
  const safeStart = Math.min(Math.max(0, startIdx), chain.length - 1);
  const st0 = chain[safeStart];
  const sd = st0[0] === st0[1];
  const s0 = (sd ? T : Ln) / 2 + g;

  function walk(tiles) {
    let p = { x: s0, y: 0 };
    let d = { x: 1, y: 0 };
    let hdir = 1;
    let rowY = 0;
    let bridge = false;
    let prevDbl = sd;
    const out = [];
    for (let idx = 0; idx < tiles.length; idx++) {
      const item = tiles[idx];
      const t = item.t;
      const dbl = t[0] === t[1];
      const len = dbl ? T : Ln;
      let cx, cy, ang;
      if (bridge) {
        hdir = -hdir;
        const sx = p.x - (hdir * T) / 2;
        cx = sx + (hdir * Ln) / 2;
        cy = rowY;
        p = { x: sx + hdir * (Ln + g), y: rowY };
        d = { x: hdir, y: 0 };
        ang = hdir > 0 ? 0 : Math.PI;
        bridge = false;
      } else if (Math.abs(p.x + d.x * len) > Hx && !prevDbl && !dbl) {
        const sy = rowY - T / 2;
        cx = p.x + d.x * (T / 2 + g);
        cy = sy + Ln / 2;
        rowY += RS;
        p = { x: cx, y: rowY };
        d = { x: 0, y: 1 };
        ang = Math.PI / 2;
        bridge = true;
      } else {
        cx = p.x + (d.x * len) / 2;
        cy = p.y;
        p = { x: p.x + d.x * (len + g), y: p.y };
        ang = d.x > 0 ? 0 : Math.PI;
        if (dbl) ang += Math.PI / 2;
      }
      prevDbl = dbl;
      out.push({ x: cx, y: cy, ang, t, chainIdx: item.idx });
    }
    return out;
  }

  const items = [
    {
      x: 0,
      y: 0,
      ang: sd ? Math.PI / 2 : 0,
      h: chain[safeStart],
      chainIdx: safeStart,
    },
  ];
  walk(chain.slice(safeStart + 1).map((t, k) => ({ t, idx: safeStart + 1 + k }))).forEach((o) =>
    items.push({ x: o.x, y: o.y, ang: o.ang, h: o.t, chainIdx: o.chainIdx })
  );
  walk(
    chain
      .slice(0, safeStart)
      .map((t, k) => ({ t, idx: k }))
      .reverse()
  ).forEach((o) =>
    items.push({
      x: -o.x,
      y: -o.y,
      ang: o.ang + Math.PI,
      h: [o.t[1], o.t[0]],
      chainIdx: o.chainIdx,
    })
  );

  let x0 = 1e9,
    x1 = -1e9,
    y0 = 1e9,
    y1 = -1e9;
  items.forEach((i) => {
    x0 = Math.min(x0, i.x - 30);
    x1 = Math.max(x1, i.x + 30);
    y0 = Math.min(y0, i.y - 30);
    y1 = Math.max(y1, i.y + 30);
  });
  const sc = Math.min(1, (W - 8) / (x1 - x0), (H - 8) / (y1 - y0));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;

  return {
    items,
    scale: sc,
    layerTransform: `translate(${W / 2}px,${H / 2}px) scale(${sc}) translate(${-cx}px,${-cy}px)`,
  };
}

export default function DominoesModal({
  open,
  onClose,
  friends = [],
  isSignedIn = false,
  initialRoomId = null,
  initialJoinCode = null,
}) {
  const isInvitedSession = Boolean(initialRoomId || initialJoinCode);

  // Navigation screen: 'menu' | 'bot_setup' | 'friend_setup' | 'code_setup' | 'game'
  const [screen, setScreen] = useState(initialRoomId || initialJoinCode ? 'friend_setup' : 'menu');
  const [mode, setMode] = useState(initialRoomId || initialJoinCode ? 'friend' : 'bot'); // 'bot' | 'friend'
  const [gameVariant, setGameVariant] = useState('classic'); // 'classic' | 'american'
  const [botDifficulty, setBotDifficulty] = useState('medium'); // 'easy' | 'medium' | 'hard'
  const [scoringMode, setScoringMode] = useState('points101'); // 'points101' | 'rounds5'
  const [americanTarget, setAmericanTarget] = useState('points100'); // 'points100' | 'points150'
  const [openHand, setOpenHand] = useState(false); // "على المكشوف"
  const [amInfoOpen, setAmInfoOpen] = useState(false);
  const [scoreFlash, setScoreFlash] = useState(null);
  const [exitPromptOpen, setExitPromptOpen] = useState(false);
  const [turnPulse, setTurnPulse] = useState(false);

  // Offline Bot state
  const [score, setScore] = useState({ p: 0, c: 0 });
  const [lastWinner, setLastWinner] = useState(null);
  const [S, setS] = useState(() => createBotRoundState(null, 'classic'));
  const [pending, setPending] = useState(null);

  // Online & 4-Digit Room Code state (2-4 players)
  const [selectedFriends, setSelectedFriends] = useState([]);
  const [onlineRoomId, setOnlineRoomId] = useState(initialRoomId || null);
  const [onlineState, setOnlineState] = useState(null);
  const [activeRoomCandidate, setActiveRoomCandidate] = useState(null);
  const [onlineError, setOnlineError] = useState('');
  const [invitingBusy, setInvitingBusy] = useState(false);
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [onlinePending, setOnlinePending] = useState(null);
  const [reactionMenuOpen, setReactionMenuOpen] = useState(false);
  const [floatingReaction, setFloatingReaction] = useState(null);
  const lastReactionIdRef = useRef(null);
  const sseConnectedRef = useRef(false);
  const prevTurnActiveRef = useRef(false);
  const prevRoundWonRef = useRef(false);

  // 4-Digit Room Code + single QR state
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [guestName, setGuestName] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem('bokra_domino_guest_name') || '';
    } catch (_) {
      return '';
    }
  });
  const [roomQrDataUrl, setRoomQrDataUrl] = useState('');
  const [codeScanning, setCodeScanning] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState('');
  const guestIdRef = useRef(null);
  if (!guestIdRef.current && typeof window !== 'undefined') {
    guestIdRef.current = getDominoGuestId();
  }

  // Board & flight refs
  const boardRef = useRef(null);
  const compHandRef = useRef(null);
  const layerRef = useRef(null);
  const flightRef = useRef(null);
  const pendingTileRectRef = useRef(null);
  const prevOnlineBoardRef = useRef({ len: 0, firstKey: '' });
  const prevOnlineAmSeqRef = useRef(0);
  const lastAmPointsIdRef = useRef(null);
  const scoreFlashTimerRef = useRef(null);
  const [boardSize, setBoardSize] = useState({ w: 0, h: 0 });

  const botTimerRef = useRef(null);
  const sseRef = useRef(null);
  const activeRoomRef = useRef(null);
  const scoreRef = useRef(score);
  const lastWinnerRef = useRef(lastWinner);
  const scoringModeRef = useRef(scoringMode);
  const gameVariantRef = useRef(gameVariant);
  const americanTargetRef = useRef(americanTarget);

  const audioCtxRef = useRef(null);

  const triggerHaptic = useCallback((pattern, tone = null) => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
      if (tone && typeof window !== 'undefined') {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          if (!audioCtxRef.current) audioCtxRef.current = new AC();
          const ctx = audioCtxRef.current;
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          const now = ctx.currentTime;
          const playBlip = (freq, startOffset, dur, vol) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now + startOffset);
            gain.gain.setValueAtTime(0.0001, now + startOffset);
            gain.gain.linearRampToValueAtTime(vol, now + startOffset + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now + startOffset);
            osc.stop(now + startOffset + dur + 0.01);
          };
          if (tone === 'turn') {
            playBlip(580, 0, 0.065, 0.045);
            playBlip(780, 0.075, 0.08, 0.05);
          } else if (tone === 'win') {
            playBlip(523, 0, 0.09, 0.05);
            playBlip(659, 0.085, 0.09, 0.05);
            playBlip(784, 0.17, 0.14, 0.06);
          }
        }
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    scoreRef.current = score;
    lastWinnerRef.current = lastWinner;
  }, [score, lastWinner]);

  useEffect(() => {
    scoringModeRef.current = scoringMode;
  }, [scoringMode]);

  useEffect(() => {
    gameVariantRef.current = gameVariant;
  }, [gameVariant]);

  useEffect(() => {
    americanTargetRef.current = americanTarget;
  }, [americanTarget]);

  const flashAmericanPoints = useCallback((points, label) => {
    if (!points || points <= 0) return;
    if (scoreFlashTimerRef.current) clearTimeout(scoreFlashTimerRef.current);
    setScoreFlash({ id: Date.now(), points, label });
    scoreFlashTimerRef.current = setTimeout(() => setScoreFlash(null), 1600);
  }, []);

  useEffect(() => {
    activeRoomRef.current = onlineRoomId;
  }, [onlineRoomId]);

  useEffect(() => {
    if (!open || screen !== 'game') return;
    const measure = () => {
      if (boardRef.current) {
        setBoardSize({
          w: boardRef.current.clientWidth,
          h: boardRef.current.clientHeight,
        });
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, screen, mode, onlineState?.status]);

  const closeSse = useCallback(() => {
    if (sseRef.current) {
      try {
        sseRef.current.close();
      } catch (_) {}
      sseRef.current = null;
    }
  }, []);

  const getActorPayload = useCallback(() => {
    const gid = guestIdRef.current || getDominoGuestId();
    guestIdRef.current = gid;
    return {
      guestId: gid,
      ...(guestName.trim() ? { guestName: guestName.trim() } : {}),
    };
  }, [guestName]);

  const leaveActiveRoom = useCallback(
    async (roomIdToLeave) => {
      const targetId = roomIdToLeave || activeRoomRef.current;
      closeSse();
      if (!targetId) return;
      try {
        await apiFetch('/api/domino', {
          method: 'POST',
          body: JSON.stringify({
            action: 'leave',
            roomId: targetId,
            ...getActorPayload(),
          }),
        });
      } catch (_) {}
    },
    [closeSse, getActorPayload]
  );

  // Generate crisp single QR whenever waiting in a 4-digit Room Code lobby
  useEffect(() => {
    const code = onlineState?.joinCode;
    if (!open || !code || onlineState?.status !== 'waiting') {
      setRoomQrDataUrl('');
      return;
    }
    let cancelled = false;
    const qrUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?dominoCode=${code}`
        : code;
    QRCode.toDataURL(qrUrl, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setRoomQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, onlineState?.joinCode, onlineState?.status]);

  // Reset on open/close
  useEffect(() => {
    if (!open) {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      leaveActiveRoom();
      setOnlineRoomId(null);
      setOnlineState(null);
      setActiveRoomCandidate(null);
      setOnlineError('');
      setCodeError('');
      setJoinCodeInput('');
      setCodeScanning(false);
      setRoomQrDataUrl('');
      setSelectedFriends([]);
      setPending(null);
      setOnlinePending(null);
      setExitPromptOpen(false);
      setAmInfoOpen(false);
      setScoreFlash(null);
      setTurnPulse(false);
      prevTurnActiveRef.current = false;
      prevRoundWonRef.current = false;
      return;
    }

    if (initialRoomId) {
      setMode('friend');
      setScreen('friend_setup');
      setOnlineRoomId(initialRoomId);
      setActiveRoomCandidate(null);
      setOnlineError('');
      setCodeError('');
      setPending(null);
      setOnlinePending(null);
      setExitPromptOpen(false);
    } else if (initialJoinCode) {
      setMode('friend');
      setScreen('friend_setup');
      setOnlineRoomId(null);
      setOnlineState(null);
      setActiveRoomCandidate(null);
      setOnlineError('');
      setCodeError('');
      setPending(null);
      setOnlinePending(null);
      setExitPromptOpen(false);
    } else {
      setScreen('menu');
      setMode('bot');
      setScore({ p: 0, c: 0 });
      setLastWinner(null);
      setS(createBotRoundState(null, gameVariantRef.current));
      setPending(null);
      setOnlinePending(null);
      setExitPromptOpen(false);
      setSelectedFriends([]);
      setOnlineRoomId(null);
      setOnlineState(null);
      setActiveRoomCandidate(null);
      setOnlineError('');
      setCodeError('');
      setJoinCodeInput('');
      setCodeScanning(false);
    }
  }, [open, initialRoomId, initialJoinCode, leaveActiveRoom]);

  // Check for an already-active online room (e.g. friend accepted an earlier invite)
  useEffect(() => {
    if (!open || screen !== 'friend_setup' || !isSignedIn || onlineRoomId) {
      setActiveRoomCandidate(null);
      return;
    }
    let cancelled = false;
    apiFetch('/api/domino?active=1')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.roomId && data?.state && (data.state.status === 'waiting' || data.state.status === 'playing')) {
          setActiveRoomCandidate({ roomId: data.roomId, state: data.state });
        } else {
          setActiveRoomCandidate(null);
        }
      })
      .catch(() => {
        if (!cancelled) setActiveRoomCandidate(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, screen, isSignedIn, onlineRoomId]);

  // Connect SSE for online friend mode
  useEffect(() => {
    if (!open || mode !== 'friend' || !onlineRoomId) {
      closeSse();
      return;
    }

    let cancelled = false;
    const applyIncomingState = (nextState, resolvedRoomId = null) => {
      if (!nextState) return false;
      // Seamless auto-redirect if this invite/room was superseded by a newer room from the host
      const redirectId =
        nextState.supersededByRoomId ||
        (resolvedRoomId && resolvedRoomId !== onlineRoomId ? resolvedRoomId : null) ||
        (nextState.roomId && nextState.roomId !== onlineRoomId ? nextState.roomId : null);

      if (redirectId && redirectId !== onlineRoomId) {
        activeRoomRef.current = redirectId;
        setOnlineRoomId(redirectId);
        return true;
      }

      setOnlineState(nextState);
      if (nextState.status === 'playing' || nextState.status === 'ended') {
        setScreen('game');
      }
      return false;
    };

    const connect = async () => {
      const actor = getActorPayload();
      setJoiningRoom(true);
      setOnlineError('');
      try {
        const res = await apiFetch('/api/domino', {
          method: 'POST',
          body: JSON.stringify({ action: 'join', roomId: onlineRoomId, ...actor }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setOnlineError(
            data?.error === 'room_not_found'
              ? 'This match expired or was closed.'
              : 'Could not join match.'
          );
          setJoiningRoom(false);
          return;
        }
        if (data?.state) {
          const redirected = applyIncomingState(data.state, data.roomId);
          if (redirected) {
            setJoiningRoom(false);
            return;
          }
        }
      } catch (_) {
        if (!cancelled) setOnlineError('Connection lost. Check your internet.');
      } finally {
        if (!cancelled) setJoiningRoom(false);
      }

      if (cancelled) return;
      const base = getApiBaseUrl();
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('bokra_desktop_token') : null;
      const streamUrl = `${base}/api/domino/stream?roomId=${encodeURIComponent(onlineRoomId)}${
        token ? `&token=${encodeURIComponent(token)}` : ''
      }&guestId=${encodeURIComponent(actor.guestId)}`;
      sseConnectedRef.current = false;
      try {
        const es = new EventSource(streamUrl, { withCredentials: true });
        sseRef.current = es;
        es.onopen = () => {
          sseConnectedRef.current = true;
        };
        es.onerror = () => {
          sseConnectedRef.current = false;
        };
        es.onmessage = (ev) => {
          sseConnectedRef.current = true;
          try {
            const parsed = JSON.parse(ev.data);
            if (parsed?.state) {
              applyIncomingState(parsed.state, parsed.state.roomId);
            }
          } catch (_) {}
        };
      } catch (_) {}
    };

    connect();

    let tick = 0;
    const poll = setInterval(async () => {
      if (cancelled) return;
      tick += 1;
      if (sseConnectedRef.current && tick % 5 !== 0) return;
      try {
        const actor = getActorPayload();
        const res = await apiFetch(
          `/api/domino?roomId=${encodeURIComponent(onlineRoomId)}&guestId=${encodeURIComponent(actor.guestId)}`
        );
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (!cancelled && data?.state) {
            applyIncomingState(data.state, data.roomId);
          }
        }
      } catch (_) {}
    }, 1000);

    return () => {
      cancelled = true;
      sseConnectedRef.current = false;
      clearInterval(poll);
      closeSse();
    };
  }, [open, mode, onlineRoomId, closeSse, getActorPayload]);

  // Show incoming/outgoing reactions briefly
  useEffect(() => {
    const r = onlineState?.lastReaction;
    if (!r?.id || r.id === lastReactionIdRef.current) return;
    if (Date.now() - (r.at || 0) > 6000) {
      lastReactionIdRef.current = r.id;
      return;
    }
    lastReactionIdRef.current = r.id;
    setFloatingReaction(r);
    const t = setTimeout(() => setFloatingReaction(null), 2200);
    return () => clearTimeout(t);
  }, [onlineState?.lastReaction]);

  // Show American All-Fives live points flash in online matches
  useEffect(() => {
    const mp = onlineState?.lastMovePoints;
    if (!mp?.id || mp.id === lastAmPointsIdRef.current) return;
    lastAmPointsIdRef.current = mp.id;
    if (Date.now() - (mp.at || 0) > 5000) return;
    const who = mp.userId === onlineState?.myId ? 'You' : mp.name || 'Opponent';
    flashAmericanPoints(mp.points, who);
    triggerHaptic([18, 30, 24]);
  }, [onlineState?.lastMovePoints, onlineState?.myId, flashAmericanPoints, triggerHaptic]);

  // Clear one-shot deal/rise flags
  useEffect(() => {
    if (S.deal || S.newPIdx !== -1 || S.cDrew) {
      const t = setTimeout(() => {
        setS((prev) =>
          prev.deal || prev.newPIdx !== -1 || prev.cDrew
            ? { ...prev, deal: false, newPIdx: -1, cDrew: false }
            : prev
        );
      }, 650);
      return () => clearTimeout(t);
    }
  }, [S.deal, S.newPIdx, S.cDrew]);

  // Bot turn runner (at least ~1.1s pause after player moves)
  useEffect(() => {
    if (!open || screen !== 'game' || mode !== 'bot') return;
    if (S.over || S.turn !== 'c') return;

    const isBoardEmpty = S.variant === 'american' ? !S.amBoard?.root : S.chain.length === 0;
    const delay = isBoardEmpty ? 1050 : S.cDrew ? 600 : 1000;
    botTimerRef.current = setTimeout(() => {
      const backEl = compHandRef.current?.lastElementChild || compHandRef.current?.firstElementChild;
      const oppFromRect = backEl?.getBoundingClientRect?.() || null;

      setS((prev) => {
        if (prev.over || prev.turn !== 'c') return prev;
        const isAm = prev.variant === 'american';

        if (isAm) {
          const reqD = prev.amBoard?.root ? -1 : prev.startD;
          const choice = pickAmericanBotMove(prev.c, prev.amBoard, reqD, botDifficulty);
          if (choice) {
            const { t, i, side } = choice;
            const moveRes = applyAmericanMove(prev.amBoard, t, side, reqD);
            if (!moveRes.error) {
              const nextC = [...prev.c];
              nextC.splice(i, 1);

              if (oppFromRect) {
                flightRef.current = { fromRect: oppFromRect, isOpponent: true, amId: moveRes.placedId };
              }

              const livePts = moveRes.pointsScored || 0;
              const baseScore = { ...scoreRef.current, c: scoreRef.current.c + livePts };

              if (livePts > 0) {
                flashAmericanPoints(livePts, 'Opponent');
              }

              // Immediate match win at 71+ pts
              if (baseScore.c >= AMERICAN_TARGET_SCORE) {
                scoreRef.current = baseScore;
                setScore(baseScore);
                lastWinnerRef.current = 'c';
                setLastWinner('c');
                return {
                  ...prev,
                  c: nextC,
                  amBoard: moveRes.board,
                  startD: -1,
                  drewThisTurn: false,
                  passes: 0,
                  over: true,
                  match: true,
                  cDrew: false,
                  msg: `Opponent wins the match · ${baseScore.p} to ${baseScore.c}`,
                };
              }

              // Empty hand: winner keeps live points (no bonus), opponent gets hand-pip deduction (floor 0)
              if (nextC.length === 0) {
                const ded = computeHandDeduction(prev.p);
                const nextScore = { ...baseScore, p: Math.max(0, baseScore.p - ded) };
                scoreRef.current = nextScore;
                setScore(nextScore);
                lastWinnerRef.current = 'c';
                setLastWinner('c');
                const msg =
                  ded > 0
                    ? `Opponent wins the round · You -${ded}`
                    : 'Opponent wins the round';
                return {
                  ...prev,
                  c: nextC,
                  amBoard: moveRes.board,
                  startD: -1,
                  drewThisTurn: false,
                  passes: 0,
                  over: true,
                  match: false,
                  cDrew: false,
                  msg,
                };
              }

              if (livePts > 0) {
                scoreRef.current = baseScore;
                setScore(baseScore);
              }

              return {
                ...prev,
                c: nextC,
                amBoard: moveRes.board,
                startD: -1,
                drewThisTurn: false,
                passes: 0,
                turn: 'p',
                cDrew: false,
                msg: livePts > 0 ? `Opponent scored +${livePts} · Your turn` : 'Your turn',
              };
            }
          }

          // Egyptian Americani draw: draw 2 once per turn; if still no play, pass turn!
          if (!prev.drewThisTurn && prev.pile.length > 0) {
            const nextPile = [...prev.pile];
            const take = Math.min(2, nextPile.length);
            const drawn = [];
            for (let k = 0; k < take; k++) drawn.push(nextPile.pop());
            const nextC = [...prev.c, ...drawn];
            const hasMove = hasAnyAmericanMove(nextC, prev.amBoard, reqD);

            if (!hasMove) {
              return {
                ...prev,
                c: nextC,
                pile: nextPile,
                drewThisTurn: false,
                passes: 0,
                turn: 'p',
                cDrew: true,
                msg:
                  take === 2
                    ? 'Opponent drew 2 & passed — your turn'
                    : 'Opponent drew 1 & passed — your turn',
              };
            }

            return {
              ...prev,
              c: nextC,
              pile: nextPile,
              drewThisTurn: true,
              cDrew: true,
              msg: take === 2 ? 'Opponent draws 2' : 'Opponent draws 1',
            };
          }

          const nextPasses = prev.passes + 1;
          if (nextPasses >= 2) {
            const a = sumHand(prev.p);
            const b = sumHand(prev.c);
            let who = null;
            let msg = 'Blocked — draw, no deduction';
            const nextScore = { ...scoreRef.current };
            if (a < b) {
              who = 'p';
              const ded = computeHandDeduction(prev.c);
              nextScore.c = Math.max(0, nextScore.c - ded);
              msg = ded > 0 ? `Blocked — you win · Opponent -${ded}` : 'Blocked — you win the round';
            } else if (a > b) {
              who = 'c';
              const ded = computeHandDeduction(prev.p);
              nextScore.p = Math.max(0, nextScore.p - ded);
              msg = ded > 0 ? `Blocked — opponent wins · You -${ded}` : 'Blocked — opponent wins the round';
            }
            scoreRef.current = nextScore;
            setScore(nextScore);
            lastWinnerRef.current = who;
            setLastWinner(who);
            return {
              ...prev,
              passes: nextPasses,
              drewThisTurn: false,
              over: true,
              match: false,
              cDrew: false,
              msg,
            };
          }

          return {
            ...prev,
            passes: nextPasses,
            drewThisTurn: false,
            turn: 'p',
            cDrew: false,
            msg: 'Opponent passed — your turn',
          };
        } else {
          const choice = pickBotMove(prev.c, prev.chain, prev.anyStart, prev.startD, botDifficulty);

          if (choice) {
            const { t, i, side } = choice;
            const e = endsOf(prev.chain);
            const nextC = [...prev.c];
            nextC.splice(i, 1);
            const nextChain = [...prev.chain];
            let nextStartIdx = prev.startIdx;
            let newestIdx = 0;

            if (!nextChain.length) {
              nextChain.push(t);
              nextStartIdx = 0;
              newestIdx = 0;
            } else if (side === 'r') {
              const o = t[0] === e[1] ? t : [t[1], t[0]];
              nextChain.push(o);
              newestIdx = nextChain.length - 1;
            } else {
              const o = t[1] === e[0] ? t : [t[1], t[0]];
              nextChain.unshift(o);
              nextStartIdx++;
              newestIdx = 0;
            }

            if (oppFromRect) {
              flightRef.current = { fromRect: oppFromRect, isOpponent: true, targetIdx: newestIdx };
            }

            if (nextC.length === 0) {
              const isRounds = scoringModeRef.current === 'rounds5';
              const target = isRounds ? 5 : 101;
              const pts = isRounds ? 1 : sumHand(prev.p);
              const nextScore = { ...scoreRef.current, c: scoreRef.current.c + pts };
              scoreRef.current = nextScore;
              setScore(nextScore);
              setLastWinner('c');
              const isMatch = nextScore.p >= target || nextScore.c >= target;
              const msg = isMatch
                ? `${nextScore.p >= nextScore.c ? 'You win the match' : 'Opponent wins the match'} · ${nextScore.p} to ${nextScore.c}`
                : isRounds
                  ? 'Opponent wins the round'
                  : `Opponent wins the round · +${pts}`;
              return {
                ...prev,
                c: nextC,
                chain: nextChain,
                startIdx: nextStartIdx,
                newestIdx,
                passes: 0,
                over: true,
                match: isMatch,
                cDrew: false,
                msg,
              };
            }

            return {
              ...prev,
              c: nextC,
              chain: nextChain,
              startIdx: nextStartIdx,
              newestIdx,
              passes: 0,
              turn: 'p',
              cDrew: false,
              msg: 'Your turn',
            };
          }
        }

        if (prev.pile.length) {
          const nextPile = [...prev.pile];
          const drawn = nextPile.pop();
          return {
            ...prev,
            c: [...prev.c, drawn],
            pile: nextPile,
            cDrew: true,
            msg: 'Opponent draws',
          };
        }

        const nextPasses = prev.passes + 1;
        if (nextPasses >= 2) {
          const isRounds = !isAm && scoringModeRef.current === 'rounds5';
          const target = isAm ? (americanTargetRef.current === 'points150' ? 150 : 100) : isRounds ? 5 : 101;
          const a = sumHand(prev.p);
          const b = sumHand(prev.c);
          let who = null;
          let pts = 0;
          let msg = 'Blocked — it\u2019s a draw, no points';
          if (a < b) {
            who = 'p';
            pts = isAm ? roundToNearest5(b - a) : isRounds ? 1 : b - a;
            msg = isRounds ? 'Blocked — you win the round' : pts > 0 ? `Blocked — you win the round · +${pts}` : 'Blocked — you win the round';
          } else if (a > b) {
            who = 'c';
            pts = isAm ? roundToNearest5(a - b) : isRounds ? 1 : a - b;
            msg = isRounds
              ? 'Blocked — opponent wins the round'
              : pts > 0
                ? `Blocked — opponent wins the round · +${pts}`
                : 'Blocked — opponent wins the round';
          }
          const nextScore = { ...scoreRef.current };
          if (who) nextScore[who] += pts;
          scoreRef.current = nextScore;
          setScore(nextScore);
          setLastWinner(who);
          const isMatch = nextScore.p >= target || nextScore.c >= target;
          if (isMatch) {
            msg = `${nextScore.p >= nextScore.c ? 'You win the match' : 'Opponent wins the match'} · ${nextScore.p} to ${nextScore.c}`;
          }
          return {
            ...prev,
            passes: nextPasses,
            over: true,
            match: isMatch,
            cDrew: false,
            msg,
          };
        }

        return {
          ...prev,
          passes: nextPasses,
          turn: 'p',
          cDrew: false,
          msg: 'Opponent passed — your turn',
        };
      });
    }, delay);

    return () => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
  }, [open, screen, mode, botDifficulty, flashAmericanPoints, S.over, S.turn, S.variant, S.c.length, S.pile.length, S.chain.length, S.amBoard?.seq]);

  const startNewGame = useCallback((explicitVariant = null) => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    const v = explicitVariant || gameVariantRef.current;
    scoreRef.current = { p: 0, c: 0 };
    setScore({ p: 0, c: 0 });
    setLastWinner(null);
    setPending(null);
    setScoreFlash(null);
    setS(createBotRoundState(null, v));
  }, []);

  const startNextRound = useCallback(() => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    setPending(null);
    setS(createBotRoundState(lastWinnerRef.current, gameVariantRef.current));
  }, []);

  const playerPlay = useCallback((i, side, explicitRect = null) => {
    const fromRect = explicitRect || pendingTileRectRef.current || null;
    pendingTileRectRef.current = null;
    setPending(null);
    triggerHaptic(14);
    setS((prev) => {
      if (prev.over || prev.turn !== 'p') return prev;
      const nextP = [...prev.p];
      const t = nextP.splice(i, 1)[0];

      if (prev.variant === 'american') {
        const reqD = prev.amBoard?.root ? -1 : prev.startD;
        const moveRes = applyAmericanMove(prev.amBoard, t, side, reqD);
        if (moveRes.error) return prev;

        if (fromRect) {
          flightRef.current = { fromRect, isOpponent: false, amId: moveRes.placedId };
        }

        const livePts = moveRes.pointsScored || 0;
        const baseScore = { ...scoreRef.current, p: scoreRef.current.p + livePts };

        if (livePts > 0) {
          flashAmericanPoints(livePts, 'You');
          triggerHaptic([20, 35, 25]);
        }

        // Immediate win at 71+ pts
        if (baseScore.p >= AMERICAN_TARGET_SCORE) {
          scoreRef.current = baseScore;
          setScore(baseScore);
          lastWinnerRef.current = 'p';
          setLastWinner('p');
          return {
            ...prev,
            p: nextP,
            amBoard: moveRes.board,
            startD: -1,
            drewThisTurn: false,
            passes: 0,
            over: true,
            match: true,
            msg: `You win the match · ${baseScore.p} to ${baseScore.c}`,
          };
        }

        // Empty hand: winner gets NO bonus, opponent gets deducted based on remaining hand pips (floor 0)
        if (nextP.length === 0) {
          const ded = computeHandDeduction(prev.c);
          const nextScore = { ...baseScore, c: Math.max(0, baseScore.c - ded) };
          scoreRef.current = nextScore;
          setScore(nextScore);
          lastWinnerRef.current = 'p';
          setLastWinner('p');
          const msg =
            ded > 0
              ? `You win the round · Opponent -${ded}`
              : 'You win the round';
          return {
            ...prev,
            p: nextP,
            amBoard: moveRes.board,
            startD: -1,
            drewThisTurn: false,
            passes: 0,
            over: true,
            match: false,
            msg,
          };
        }

        if (livePts > 0) {
          scoreRef.current = baseScore;
          setScore(baseScore);
        }

        return {
          ...prev,
          p: nextP,
          amBoard: moveRes.board,
          startD: -1,
          drewThisTurn: false,
          passes: 0,
          turn: 'c',
          msg: livePts > 0 ? `+${livePts}! Opponent\u2019s turn` : 'Opponent\u2019s turn',
        };
      }

      const nextChain = [...prev.chain];
      let nextStartIdx = prev.startIdx;
      let newestIdx = 0;

      if (!nextChain.length) {
        nextChain.push(t);
        nextStartIdx = 0;
        newestIdx = 0;
      } else if (side === 'r') {
        const e = endsOf(nextChain);
        const o = t[0] === e[1] ? t : [t[1], t[0]];
        nextChain.push(o);
        newestIdx = nextChain.length - 1;
      } else {
        const e = endsOf(nextChain);
        const o = t[1] === e[0] ? t : [t[1], t[0]];
        nextChain.unshift(o);
        nextStartIdx++;
        newestIdx = 0;
      }

      if (fromRect) {
        flightRef.current = { fromRect, isOpponent: false, targetIdx: newestIdx };
      }

      if (nextP.length === 0) {
        const isRounds = scoringModeRef.current === 'rounds5';
        const target = isRounds ? 5 : 101;
        const pts = isRounds ? 1 : sumHand(prev.c);
        const nextScore = { ...scoreRef.current, p: scoreRef.current.p + pts };
        scoreRef.current = nextScore;
        setScore(nextScore);
        setLastWinner('p');
        const isMatch = nextScore.p >= target || nextScore.c >= target;
        const msg = isMatch
          ? `${nextScore.p >= nextScore.c ? 'You win the match' : 'Opponent wins the match'} · ${nextScore.p} to ${nextScore.c}`
          : isRounds
            ? 'You win the round'
            : `You win the round · +${pts}`;
        return {
          ...prev,
          p: nextP,
          chain: nextChain,
          startIdx: nextStartIdx,
          newestIdx,
          passes: 0,
          over: true,
          match: isMatch,
          msg,
        };
      }

      return {
        ...prev,
        p: nextP,
        chain: nextChain,
        startIdx: nextStartIdx,
        newestIdx,
        passes: 0,
        turn: 'c',
        msg: 'Opponent\u2019s turn',
      };
    });
  }, [triggerHaptic, flashAmericanPoints]);

  const clickBotTile = (i, e) => {
    if (S.over || S.turn !== 'p') return;
    const t = S.p[i];
    const fromRect = e?.currentTarget?.getBoundingClientRect?.() || null;

    if (S.variant === 'american') {
      const reqD = S.amBoard?.root ? -1 : S.startD;
      const validSides = getAmericanValidSides(t, S.amBoard, reqD);
      if (!validSides.length) return;
      if (!S.amBoard?.root) {
        playerPlay(i, 'left', fromRect);
        return;
      }
      if (validSides.length > 1) {
        pendingTileRectRef.current = fromRect;
        setPending(i);
        return;
      }
      playerPlay(i, validSides[0], fromRect);
      return;
    }

    if (!canPlayOriginal(t, S.chain, S.anyStart, S.startD)) return;
    const ends = endsOf(S.chain);
    if (!ends) {
      playerPlay(i, 'r', fromRect);
      return;
    }
    const L = t.includes(ends[0]);
    const R = t.includes(ends[1]);
    if (L && R && ends[0] !== ends[1]) {
      pendingTileRectRef.current = fromRect;
      setPending(i);
      return;
    }
    playerPlay(i, R ? 'r' : 'l', fromRect);
  };

  const botDraw = () => {
    if (S.turn !== 'p' || !S.pile.length || S.drewThisTurn) return;
    triggerHaptic(12);
    setS((prev) => {
      if (!prev.pile.length) return prev;
      if (prev.variant === 'american') {
        const nextPile = [...prev.pile];
        const take = Math.min(2, nextPile.length);
        const drawn = [];
        for (let k = 0; k < take; k++) drawn.push(nextPile.pop());
        const nextP = [...prev.p, ...drawn];
        const reqD = prev.amBoard?.root ? -1 : prev.startD;
        const hasMove = hasAnyAmericanMove(nextP, prev.amBoard, reqD);
        if (!hasMove) {
          return {
            ...prev,
            pile: nextPile,
            p: nextP,
            newPIdx: nextP.length - 1,
            drewThisTurn: true,
            turn: 'p',
            cDrew: false,
            msg: 'No play after drawing — press Pass',
          };
        }
        return {
          ...prev,
          pile: nextPile,
          p: nextP,
          newPIdx: nextP.length - 1,
          drewThisTurn: true,
          msg: 'Your turn',
        };
      }
      const nextPile = [...prev.pile];
      const drawn = nextPile.pop();
      const nextP = [...prev.p, drawn];
      return { ...prev, pile: nextPile, p: nextP, newPIdx: nextP.length - 1, msg: 'Your turn' };
    });
  };

  const botPass = () => {
    setPending(null);
    triggerHaptic(12);
    setS((prev) => {
      if (prev.variant === 'american') {
        const hasMove = hasAnyAmericanMove(
          prev.p,
          prev.amBoard,
          prev.amBoard?.root ? -1 : prev.startD
        );
        if (hasMove) return prev;
        if (prev.pile.length > 0 && !prev.drewThisTurn) return prev;
      }

      const nextPasses = prev.pile.length === 0 ? prev.passes + 1 : 0;
      if (prev.pile.length === 0 && nextPasses >= 2) {
        const isAm = prev.variant === 'american';
        if (isAm) {
          const a = sumHand(prev.p);
          const b = sumHand(prev.c);
          let who = null;
          let msg = 'Blocked — draw, no deduction';
          const nextScore = { ...scoreRef.current };
          if (a < b) {
            who = 'p';
            const ded = computeHandDeduction(prev.c);
            nextScore.c = Math.max(0, nextScore.c - ded);
            msg = ded > 0 ? `Blocked — you win · Opponent -${ded}` : 'Blocked — you win the round';
          } else if (a > b) {
            who = 'c';
            const ded = computeHandDeduction(prev.p);
            nextScore.p = Math.max(0, nextScore.p - ded);
            msg = ded > 0 ? `Blocked — opponent wins · You -${ded}` : 'Blocked — opponent wins the round';
          }
          scoreRef.current = nextScore;
          setScore(nextScore);
          lastWinnerRef.current = who;
          setLastWinner(who);
          return { ...prev, passes: nextPasses, drewThisTurn: false, over: true, match: false, msg };
        }
        const isRounds = scoringModeRef.current === 'rounds5';
        const target = isRounds ? 5 : 101;
        const a = sumHand(prev.p);
        const b = sumHand(prev.c);
        let who = null;
        let pts = 0;
        let msg = 'Blocked — it\u2019s a draw, no points';
        if (a < b) {
          who = 'p';
          pts = isRounds ? 1 : b - a;
          msg = isRounds ? 'Blocked — you win the round' : pts > 0 ? `Blocked — you win the round · +${pts}` : 'Blocked — you win the round';
        } else if (a > b) {
          who = 'c';
          pts = isRounds ? 1 : a - b;
          msg = isRounds
            ? 'Blocked — opponent wins the round'
            : pts > 0
              ? `Blocked — opponent wins the round · +${pts}`
              : 'Blocked — opponent wins the round';
        }
        const nextScore = { ...scoreRef.current };
        if (who) nextScore[who] += pts;
        scoreRef.current = nextScore;
        setScore(nextScore);
        lastWinnerRef.current = who;
        setLastWinner(who);
        const isMatch = nextScore.p >= target || nextScore.c >= target;
        if (isMatch) {
          msg = `${nextScore.p >= nextScore.c ? 'You win the match' : 'Opponent wins the match'} · ${nextScore.p} to ${nextScore.c}`;
        }
        return { ...prev, passes: nextPasses, over: true, match: isMatch, msg };
      }
      return { ...prev, passes: nextPasses, drewThisTurn: false, turn: 'c', msg: 'Opponent\u2019s turn' };
    });
  };

  // --- 4-DIGIT ROOM CODE (2-4 players, works for guests & friends) ---
  const handleCreateCodeRoom = async () => {
    if (codeBusy) return;
    setCodeBusy(true);
    setCodeError('');
    setOnlineError('');
    try {
      const res = await apiFetch('/api/domino', {
        method: 'POST',
        timeoutMs: 20000,
        body: JSON.stringify({
          action: 'create_code',
          gameVariant,
          scoringMode: gameVariant === 'american' ? 'points71' : scoringMode,
          openHand,
          ...getActorPayload(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCodeError(
          data?.error === 'too_many_requests'
            ? 'Please wait a moment and try again.'
            : 'Could not create room.'
        );
        return;
      }
      setMode('friend');
      setOnlineRoomId(data.roomId);
      setOnlineState(data.state);
      setScreen('friend_setup');
    } catch (_) {
      setCodeError('Connection error. Check your internet.');
    } finally {
      setCodeBusy(false);
    }
  };

  const handleJoinCodeRoom = useCallback(
    async (rawCode) => {
      const code = extractFourDigitCode(rawCode);
      if (code.length !== 4) {
        setCodeError('Enter a 4-digit room code.');
        return;
      }
      setCodeBusy(true);
      setCodeError('');
      setOnlineError('');
      try {
        const res = await apiFetch('/api/domino', {
          method: 'POST',
          timeoutMs: 20000,
          body: JSON.stringify({
            action: 'join_code',
            code,
            ...getActorPayload(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg =
            data?.error === 'too_many_attempts'
              ? `Too many wrong codes — wait ${data?.retryAfterSec || 10}s and try again.`
              : data?.error === 'invalid_code'
                ? data?.retryAfterSec > 0
                  ? `Room not found — wait ${data.retryAfterSec}s before trying again.`
                  : 'Room not found — check the 4-digit code.'
                : data?.error === 'already_started'
                  ? 'That match has already started.'
                  : data?.error === 'room_full'
                    ? 'This room is full (4/4 players).'
                    : 'Could not join room.';
          setCodeError(msg);
          if (initialJoinCode) setOnlineError(msg);
          return;
        }
        setCodeScanning(false);
        setJoinCodeInput('');
        setMode('friend');
        setOnlineRoomId(data.roomId);
        setOnlineState(data.state);
        setScreen(data.state?.status === 'playing' || data.state?.status === 'ended' ? 'game' : 'friend_setup');
      } catch (_) {
        setCodeError('Connection error. Check your internet.');
      } finally {
        setCodeBusy(false);
      }
    },
    [getActorPayload, initialJoinCode]
  );

  // Auto-join if opened via /?dominoCode=XXXX QR scan
  useEffect(() => {
    if (!open || !initialJoinCode || onlineRoomId) return;
    handleJoinCodeRoom(initialJoinCode);
  }, [open, initialJoinCode, onlineRoomId, handleJoinCodeRoom]);

  const copyJoinCode = async (codeToCopy) => {
    if (!codeToCopy) return;
    try {
      await navigator.clipboard.writeText(String(codeToCopy));
      setCodeCopied(true);
      setTimeout(() => setCodeCopied(false), 1800);
    } catch (_) {}
  };

  // --- ONLINE FRIEND (2-4 players) ---
  const toggleFriendSelect = (username) => {
    setSelectedFriends((prev) => {
      if (prev.includes(username)) return prev.filter((u) => u !== username);
      if (prev.length >= 3) return prev;
      return [...prev, username];
    });
  };

  const handleInviteFriends = async () => {
    if (selectedFriends.length === 0 || invitingBusy) return;
    setInvitingBusy(true);
    setOnlineError('');
    try {
      const res = await apiFetch('/api/domino', {
        method: 'POST',
        timeoutMs: 25000,
        body: JSON.stringify({
          action: 'create',
          targetUsernames: selectedFriends,
          gameVariant,
          scoringMode: gameVariant === 'american' ? 'points71' : scoringMode,
          openHand,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOnlineError(
          data?.error === 'too_many_requests'
            ? 'Please wait a moment before inviting again.'
            : data?.error
              ? `Could not send invite (${data.error}).`
              : 'Could not send invite.'
        );
        return;
      }
      setActiveRoomCandidate(null);
      setOnlineRoomId(data.roomId);
      setOnlineState(data.state);
      if (data.state?.status === 'playing' || data.state?.status === 'ended') {
        setScreen('game');
      }
    } catch (err) {
      setOnlineError(
        err?.name === 'AbortError'
          ? 'Server took too long to respond. Try again.'
          : 'Failed to send invite. Check your connection.'
      );
    } finally {
      setInvitingBusy(false);
    }
  };

  const handleOnlineAction = async (payload) => {
    if (!onlineRoomId) return;
    try {
      const res = await apiFetch('/api/domino', {
        method: 'POST',
        body: JSON.stringify({
          roomId: onlineRoomId,
          ...getActorPayload(),
          ...payload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.state) setOnlineState(data.state);
    } catch (_) {}
  };

  const playOnlineAmerican = (i, chosenSide, fromRect = null) => {
    setOnlinePending(null);
    triggerHaptic(14);
    const t = onlineState?.myHand?.[i];
    if (t && onlineState?.amBoard) {
      const reqD = onlineState.amBoard?.root ? -1 : (onlineState.requiredDouble ?? -1);
      const sim = applyAmericanMove(onlineState.amBoard, t, chosenSide, reqD);
      if (!sim.error) {
        if (fromRect) {
          flightRef.current = { fromRect, isOpponent: false, amId: sim.placedId };
        }
        setOnlineState((prev) => {
          if (!prev) return prev;
          const nextHand = [...prev.myHand];
          nextHand.splice(i, 1);
          return {
            ...prev,
            myHand: nextHand,
            amBoard: sim.board,
            amEnds: getAmericanOpenEnds(sim.board),
            amPipSum: sim.pipSum,
            amCoveredCount: sim.coveredCount,
            amOpeningCovered: sim.coveredCount === 4,
            isMyTurn: false,
          };
        });
      }
    }
    handleOnlineAction({ action: 'play', tileIndex: i, side: chosenSide });
  };

  const clickOnlineTile = (i, ev) => {
    if (!onlineState?.isMyTurn) return;
    const t = onlineState.myHand[i];
    const fromRect = ev?.currentTarget?.getBoundingClientRect?.() || null;

    if (onlineState.gameVariant === 'american') {
      const reqD = onlineState.amBoard?.root ? -1 : (onlineState.requiredDouble ?? -1);
      const validSides = getAmericanValidSides(t, onlineState.amBoard, reqD);
      if (!validSides.length) return;
      if (!onlineState.amBoard?.root) {
        playOnlineAmerican(i, 'left', fromRect);
        return;
      }
      if (validSides.length > 1) {
        pendingTileRectRef.current = fromRect;
        setOnlinePending(i);
        return;
      }
      playOnlineAmerican(i, validSides[0], fromRect);
      return;
    }

    if (!canPlayOnline(t, onlineState.board)) return;
    const e = endsOf(onlineState.board);
    if (!e) {
      setOnlinePending(null);
      triggerHaptic(14);
      if (fromRect) {
        flightRef.current = { fromRect, isOpponent: false, targetIdx: 0 };
      }
      setOnlineState((prev) => {
        if (!prev) return prev;
        const nextHand = [...prev.myHand];
        nextHand.splice(i, 1);
        return {
          ...prev,
          myHand: nextHand,
          board: [[t[0], t[1]]],
          startIdx: 0,
          leftVal: t[0],
          rightVal: t[1],
          isMyTurn: false,
        };
      });
      handleOnlineAction({ action: 'play', tileIndex: i, side: 'left' });
      return;
    }
    const L = t.includes(e[0]);
    const R = t.includes(e[1]);
    if (L && R && e[0] !== e[1]) {
      pendingTileRectRef.current = fromRect;
      setOnlinePending(i);
      return;
    }
    const chosenSide = R ? 'right' : 'left';
    setOnlinePending(null);
    triggerHaptic(14);
    if (fromRect) {
      flightRef.current = {
        fromRect,
        isOpponent: false,
        targetIdx: chosenSide === 'left' ? 0 : onlineState.board.length,
      };
    }
    setOnlineState((prev) => {
      if (!prev) return prev;
      const nextHand = [...prev.myHand];
      const played = nextHand.splice(i, 1)[0];
      const nextBoard = [...prev.board];
      let nextStartIdx = prev.startIdx || 0;
      let nextLeft = prev.leftVal;
      let nextRight = prev.rightVal;
      if (chosenSide === 'left') {
        const oriented = played[1] === prev.leftVal ? [played[0], played[1]] : [played[1], played[0]];
        nextBoard.unshift(oriented);
        nextStartIdx += 1;
        nextLeft = oriented[0];
      } else {
        const oriented = played[0] === prev.rightVal ? [played[0], played[1]] : [played[1], played[0]];
        nextBoard.push(oriented);
        nextRight = oriented[1];
      }
      return {
        ...prev,
        myHand: nextHand,
        board: nextBoard,
        startIdx: nextStartIdx,
        leftVal: nextLeft,
        rightVal: nextRight,
        isMyTurn: false,
      };
    });
    handleOnlineAction({ action: 'play', tileIndex: i, side: chosenSide });
  };

  // --- EXIT / RESTART HANDLERS ---
  const handleBackToMenu = async () => {
    setExitPromptOpen(false);
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    if (onlineRoomId) {
      await leaveActiveRoom(onlineRoomId);
      setOnlineRoomId(null);
    }
    setOnlineState(null);
    setOnlineError('');
    setCodeError('');
    setCodeScanning(false);
    setSelectedFriends([]);
    setPending(null);
    setOnlinePending(null);
    setScreen('menu');
  };

  const handleRestartFromPrompt = () => {
    setExitPromptOpen(false);
    if (mode === 'bot') {
      startNewGame();
    } else if (onlineState?.isHost) {
      handleOnlineAction({ action: 'rematch', resetScores: true });
    }
  };

  const isMultiActiveBoard =
    (mode === 'friend' || mode === 'local') &&
    onlineState &&
    (onlineState.status === 'playing' || onlineState.status === 'ended');

  const activePlayerCount = mode === 'bot' ? 2 : onlineState?.playerCount || 2;
  const activeVariant =
    mode === 'bot' ? S.variant || gameVariant : onlineState?.gameVariant || 'classic';
  const isAmericanActive = activeVariant === 'american';
  const activeChain = mode === 'bot' ? S.chain : onlineState?.board || [];
  const activeAmBoard = mode === 'bot' ? S.amBoard : onlineState?.amBoard || null;
  const activeStartIdx = mode === 'bot' ? S.startIdx : onlineState?.startIdx || 0;
  const activeHand = mode === 'bot' ? S.p : onlineState?.myHand || [];
  const activeOppCount = mode === 'bot' ? S.c.length : onlineState?.opponentCount || 0;
  const activePileCount = mode === 'bot' ? S.pile.length : onlineState?.pileCount || 0;
  const activeAmPipSum = isAmericanActive
    ? mode === 'bot'
      ? computeAmericanPipSum(S.amBoard)
      : onlineState?.amPipSum ?? computeAmericanPipSum(onlineState?.amBoard)
    : 0;

  const boardLayout = useMemo(() => {
    if (isAmericanActive) {
      return computeAmericanLayout(activeAmBoard, boardSize.w, boardSize.h);
    }
    return computeLayout(activeChain, activeStartIdx, boardSize.w, boardSize.h);
  }, [isAmericanActive, activeAmBoard, activeChain, activeStartIdx, boardSize.w, boardSize.h]);

  // Tile flight animation (player hand -> board, or opponent -> board reveal)
  useLayoutEffect(() => {
    let flight = flightRef.current;
    flightRef.current = null;

    if (mode !== 'bot' && isAmericanActive && onlineState?.amBoard) {
      const seq = onlineState.amBoard.seq || 0;
      const prevSeq = prevOnlineAmSeqRef.current;
      if (!flight && seq === prevSeq + 1 && onlineState.amBoard.lastPlacedId) {
        const backEl =
          compHandRef.current?.lastElementChild || compHandRef.current?.firstElementChild;
        const fallbackRect = boardRef.current?.getBoundingClientRect?.() || null;
        const oppFromRect =
          backEl?.getBoundingClientRect?.() ||
          (fallbackRect
            ? { left: fallbackRect.left + fallbackRect.width / 2 - 13, top: 80, width: 26, height: 46 }
            : null);
        if (oppFromRect) {
          flight = { fromRect: oppFromRect, isOpponent: true, amId: onlineState.amBoard.lastPlacedId };
        }
      }
      prevOnlineAmSeqRef.current = seq;
    } else if (mode !== 'bot' && onlineState?.board) {
      const b = onlineState.board;
      const firstKey = b.length ? `${b[0][0]}-${b[0][1]}` : '';
      const prev = prevOnlineBoardRef.current;
      if (!flight && b.length === prev.len + 1) {
        const backEl =
          compHandRef.current?.lastElementChild || compHandRef.current?.firstElementChild;
        const fallbackRect = boardRef.current?.getBoundingClientRect?.() || null;
        const oppFromRect =
          backEl?.getBoundingClientRect?.() ||
          (fallbackRect
            ? { left: fallbackRect.left + fallbackRect.width / 2 - 13, top: 80, width: 26, height: 46 }
            : null);
        if (oppFromRect) {
          const targetIdx = prev.len === 0 || firstKey !== prev.firstKey ? 0 : b.length - 1;
          flight = { fromRect: oppFromRect, isOpponent: true, targetIdx };
        }
      }
      prevOnlineBoardRef.current = { len: b.length, firstKey };
    } else if (mode === 'bot') {
      prevOnlineBoardRef.current = { len: 0, firstKey: '' };
      prevOnlineAmSeqRef.current = 0;
    }

    if (!flight || !layerRef.current) return;
    const posEl =
      flight.amId !== undefined
        ? layerRef.current.querySelector(`[data-am-id="${flight.amId}"]`)
        : layerRef.current.querySelector(`[data-chain-idx="${flight.targetIdx}"]`);
    if (!posEl) return;

    const toRect = posEl.getBoundingClientRect();
    if (!toRect.width || !toRect.height) return;

    const sc = boardLayout?.scale || 1;
    const dx =
      (flight.fromRect.left + flight.fromRect.width / 2 - (toRect.left + toRect.width / 2)) / sc;
    const dy =
      (flight.fromRect.top + flight.fromRect.height / 2 - (toRect.top + toRect.height / 2)) / sc;
    const ang = posEl.getAttribute('data-ang') || '0';

    try {
      if (flight.isOpponent) {
        posEl.animate(
          [
            {
              transform: `translate(${dx}px, ${dy}px) translate(-50%, -50%) rotate(${ang}rad) perspective(500px) rotateY(180deg) scale(1.25)`,
              opacity: 0.4,
            },
            {
              transform: `translate(${dx * 0.4}px, ${dy * 0.4}px) translate(-50%, -50%) rotate(${ang}rad) perspective(500px) rotateY(40deg) scale(1.15)`,
              opacity: 1,
              offset: 0.5,
            },
            {
              transform: `translate(0px, 0px) translate(-50%, -50%) rotate(${ang}rad) perspective(500px) rotateY(0deg) scale(1)`,
              opacity: 1,
            },
          ],
          { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      } else {
        posEl.animate(
          [
            {
              transform: `translate(${dx}px, ${dy}px) translate(-50%, -50%) rotate(0rad) scale(1.2)`,
              opacity: 0.85,
            },
            {
              transform: `translate(0px, 0px) translate(-50%, -50%) rotate(${ang}rad) scale(1)`,
              opacity: 1,
            },
          ],
          { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      }
    } catch (_) {}
  }, [activeChain, activeAmBoard?.seq, isAmericanActive, mode, onlineState?.board, onlineState?.amBoard, boardLayout?.scale]);

  const botStatusText = useMemo(() => {
    const isAm = S.variant === 'american';
    const hasBoard = isAm ? Boolean(S.amBoard?.root) : S.chain.length > 0;
    if (S.over) return S.msg;

    if (isAm) {
      const reqD = S.amBoard?.root ? -1 : S.startD;
      const canMove = hasAnyAmericanMove(S.p, S.amBoard, reqD);
      if (S.turn !== 'p') {
        return S.cDrew ? S.msg : S.msg.startsWith('+') ? S.msg : 'Opponent\u2019s turn';
      }
      if (!hasBoard) {
        if (!canMove) {
          if (S.pile.length > 0) {
            return S.pile.length >= 2 ? 'No double — draw 2' : 'No double — draw 1';
          }
          return 'No double — pass';
        }
        return S.msg;
      }
      if (pending !== null) return 'Choose which end to play';
      const covered = getCoveredSideCount(S.amBoard);
      if (!canMove) {
        if (S.drewThisTurn) {
          return 'No play after drawing 2 — press Pass';
        }
        if (S.pile.length > 0) {
          return S.pile.length >= 2 ? 'No matching tile — draw 2' : 'No matching tile — draw 1';
        }
        return 'Nothing left to draw — pass';
      }
      if (covered < 4) {
        const d = S.amBoard.root.t[0];
        return `Cover ${d}|${d} on all 4 sides (${covered}/4)`;
      }
      if (S.msg === 'Opponent passed — your turn' || S.msg.startsWith('Opponent scored +')) {
        return S.msg;
      }
      return 'Your turn';
    }

    if (!hasBoard) return S.msg;
    if (S.turn !== 'p') {
      return S.cDrew ? 'Opponent draws…' : 'Opponent\u2019s turn';
    }
    if (pending !== null) return 'Choose which end to play';
    const canMove = S.p.some((t) => canPlayOriginal(t, S.chain, S.anyStart, S.startD));
    if (!canMove) {
      return S.pile.length ? 'No matching tile — draw from the pile' : 'Nothing left to draw — pass';
    }
    if (S.msg === 'Opponent passed — your turn') return S.msg;
    return 'Your turn';
  }, [S, pending]);

  const friendStatusText = useMemo(() => {
    if (!onlineState) return '';
    const isAm = onlineState.gameVariant === 'american';
    const hasBoard = isAm ? Boolean(onlineState.amBoard?.root) : onlineState.board.length > 0;
    if (onlineState.status === 'ended') {
      if (onlineState.matchOver) {
        if (onlineState.matchWinnerUserId === onlineState.myId) {
          return onlineState.playerCount === 2
            ? `You win the match · ${onlineState.myScore} to ${onlineState.opponentScore}`
            : `You win the match · ${onlineState.myScore}`;
        }
        const mName = onlineState.matchWinnerName || onlineState.opponentName;
        return onlineState.playerCount === 2
          ? `${mName} wins the match · ${onlineState.myScore} to ${onlineState.opponentScore}`
          : `${mName} wins the match`;
      }

      if (isAm) {
        const deds = onlineState.lastRoundDeductions || {};
        const myDed = deds[onlineState.myId] || 0;
        const oppDed = onlineState.playerCount === 2 ? deds[onlineState.opponentId] || 0 : 0;
        const dedSuffix =
          myDed > 0
            ? ` · You -${myDed}`
            : oppDed > 0
              ? ` · ${onlineState.opponentName} -${oppDed}`
              : '';
        if (onlineState.winnerUserId === onlineState.myId) {
          return onlineState.endReason === 'blocked'
            ? `Blocked — you win the round${dedSuffix}`
            : `You win the round${dedSuffix}`;
        }
        if (onlineState.winnerUserId) {
          const wName = onlineState.winnerName || onlineState.opponentName;
          return onlineState.endReason === 'blocked'
            ? `Blocked — ${wName} wins${dedSuffix}`
            : `${wName} wins the round${dedSuffix}`;
        }
        return 'Blocked — draw, no deduction';
      }

      const isPoints = (onlineState.scoringMode || 'points101') === 'points101';
      const ptsSuffix =
        isPoints && onlineState.lastRoundPoints > 0 ? ` · +${onlineState.lastRoundPoints}` : '';

      if (onlineState.winnerUserId === onlineState.myId) {
        return onlineState.endReason === 'blocked'
          ? `Blocked — you win the round${ptsSuffix}`
          : `You win the round${ptsSuffix}`;
      }
      if (onlineState.winnerUserId) {
        const wName = onlineState.winnerName || onlineState.opponentName;
        return onlineState.endReason === 'blocked'
          ? `Blocked — ${wName} wins${ptsSuffix}`
          : `${wName} wins the round${ptsSuffix}`;
      }
      return 'Blocked — it\u2019s a draw';
    }
    if (onlinePending !== null) return 'Choose which end to play';
    if (onlineState.isMyTurn) {
      if (onlineState.canDraw) {
        return isAm
          ? onlineState.pileCount >= 2
            ? 'No matching tile — draw 2'
            : 'No matching tile — draw 1'
          : 'No matching tile — draw from the pile';
      }
      if (onlineState.canPass) {
        return isAm ? 'No matching tile — pass' : 'Nothing left to draw — pass';
      }
      if (isAm && hasBoard && !onlineState.amOpeningCovered) {
        const d = onlineState.amBoard.root.t[0];
        return `Cover ${d}|${d} on all 4 sides (${onlineState.amCoveredCount || 0}/4)`;
      }
    }
    const turnLabel = onlineState.turnName || onlineState.opponentName;
    if (!hasBoard && isAm) {
      return onlineState.isMyTurn
        ? onlineState.startedByLastWinner
          ? 'You won last round — open with any double'
          : 'You start — open with any double'
        : `${turnLabel} opens with a double`;
    }
    if (!hasBoard && onlineState.startedByLastWinner) {
      return onlineState.isMyTurn
        ? 'You won last round — start with any tile'
        : `${turnLabel} won last round and starts`;
    }
    return onlineState.isMyTurn ? 'Your turn' : `${turnLabel}\u2019s turn`;
  }, [onlineState, onlinePending]);

  const isRoundOver = mode === 'bot' ? S.over : onlineState?.status === 'ended';
  const isMyActiveTurn =
    open &&
    screen === 'game' &&
    !isRoundOver &&
    (mode === 'bot' ? S.turn === 'p' : Boolean(onlineState?.isMyTurn));

  const didWinRound =
    open &&
    screen === 'game' &&
    ((mode === 'bot' && S.over && lastWinner === 'p') ||
      ((mode === 'friend' || mode === 'local') &&
        onlineState?.status === 'ended' &&
        onlineState?.winnerUserId === onlineState?.myId));

  // Turn arrival phone haptic + subtle cue + brief monochrome edge pulse
  useEffect(() => {
    const wasMyTurn = prevTurnActiveRef.current;
    prevTurnActiveRef.current = isMyActiveTurn;
    if (isMyActiveTurn && !wasMyTurn) {
      triggerHaptic([35, 45, 55], 'turn');
      setTurnPulse(true);
      const t = setTimeout(() => setTurnPulse(false), 650);
      return () => clearTimeout(t);
    }
  }, [isMyActiveTurn, triggerHaptic]);

  // Win celebration haptic
  useEffect(() => {
    const wasWon = prevRoundWonRef.current;
    prevRoundWonRef.current = didWinRound;
    if (didWinRound && !wasWon) {
      triggerHaptic([55, 40, 85], 'win');
    }
  }, [didWinRound, triggerHaptic]);

  if (!open) return null;

  const botEnds = endsOf(S.chain);
  const botAmEnds = S.variant === 'american' ? getAmericanOpenEnds(S.amBoard) : null;
  const onlineEnds = endsOf(onlineState?.board || []);
  const onlineAmEnds = onlineState?.gameVariant === 'american' ? getAmericanOpenEnds(onlineState?.amBoard) : null;
  const activeTargetScore =
    mode === 'bot'
      ? (S.variant || gameVariant) === 'american'
        ? AMERICAN_TARGET_SCORE
        : scoringMode === 'rounds5'
          ? 5
          : 101
      : onlineState?.targetScore || 101;
  const activeAmCoveredCount = isAmericanActive
    ? mode === 'bot'
      ? getCoveredSideCount(S.amBoard)
      : onlineState?.amCoveredCount ?? getCoveredSideCount(onlineState?.amBoard)
    : 0;
  const activeIsOpenHand = mode === 'bot' ? openHand : Boolean(onlineState?.openHand);
  const revealOppTiles = activeIsOpenHand || isRoundOver;
  const activeOppHand = mode === 'bot' ? S.c : onlineState?.opponentHand || null;
  const multiOpponents =
    activePlayerCount >= 3 && Array.isArray(onlineState?.players)
      ? onlineState.players.filter((p) => p.id !== onlineState.myId)
      : [];

  const showLoserGg =
    screen === 'game' &&
    ((mode === 'bot' && S.over && lastWinner === 'c') ||
      ((mode === 'friend' || mode === 'local') &&
        onlineState?.status === 'ended' &&
        Boolean(onlineState?.winnerUserId) &&
        onlineState.winnerUserId !== onlineState.myId));

  const renderVariantBar = () => (
    <div className="d2-rules-box">
      <div className="d2-seg" role="group" aria-label="Dominoes mode">
        <button
          type="button"
          className={`d2-seg-btn${gameVariant === 'classic' ? ' active' : ''}`}
          onClick={() => setGameVariant('classic')}
        >
          Classic
        </button>
        <button
          type="button"
          className={`d2-seg-btn${gameVariant === 'american' ? ' active' : ''}`}
          onClick={() => setGameVariant('american')}
        >
          American · 71
        </button>
      </div>
      <button
        type="button"
        className="d2-open-pill !px-2.5"
        onClick={() => setAmInfoOpen(true)}
        aria-label="American Dominoes rules"
        title="American Dominoes rules"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const renderMatchRulesBar = () => (
    <div className="w-full flex flex-col gap-1.5">
      {renderVariantBar()}
      <div className="d2-rules-box">
        {gameVariant === 'american' ? (
          <div className="flex-1 h-[38px] px-3.5 rounded-full bg-white/[0.06] border border-white/12 flex items-center justify-center text-xs font-semibold text-white/80">
            First to 71 pts · ÷5
          </div>
        ) : (
          <div className="d2-seg" role="group" aria-label="Scoring mode">
            <button
              type="button"
              className={`d2-seg-btn${scoringMode === 'points101' ? ' active' : ''}`}
              onClick={() => setScoringMode('points101')}
            >
              101 pts
            </button>
            <button
              type="button"
              className={`d2-seg-btn${scoringMode === 'rounds5' ? ' active' : ''}`}
              onClick={() => setScoringMode('rounds5')}
            >
              5 rounds
            </button>
          </div>
        )}
        <button
          type="button"
          className={`d2-open-pill${openHand ? ' active' : ''}`}
          style={
            openHand
              ? { background: '#ffffff', borderColor: '#ffffff', color: '#000000' }
              : undefined
          }
          onClick={() => setOpenHand((v) => !v)}
          aria-pressed={openHand}
          data-active={openHand ? 'true' : 'false'}
        >
          {openHand ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span>{openHand ? 'Open · On' : 'Open · Off'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      dir="ltr"
      className={`d2-root${turnPulse ? ' d2-turn-pulse' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Dominoes"
    >
      <style>{`
        .d2-root {
          --bg: #000;
          --fg: #fff;
          position: fixed;
          inset: 0;
          z-index: 20000;
          background: var(--bg);
          color: var(--fg);
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, "Segoe UI", sans-serif;
          display: flex;
          flex-direction: column;
          user-select: none;
          -webkit-user-select: none;
          touch-action: manipulation;
          -webkit-font-smoothing: antialiased;
          padding-top: calc(env(safe-area-inset-top, 0px) + 16px);
          padding-bottom: max(14px, env(safe-area-inset-bottom, 0px));
          padding-left: env(safe-area-inset-left, 0px);
          padding-right: env(safe-area-inset-right, 0px);
        }
        .d2-root * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
        #d2-top {
          padding: 20px 16px 0;
          text-align: center;
          position: relative;
          min-height: 60px;
        }
        .d2-pile-dots {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          margin-bottom: 14px;
          min-height: 10px;
        }
        .d2-pile-dot {
          width: 6px;
          height: 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.78);
          transition: opacity 0.25s ease, transform 0.25s ease;
        }
        .d2-pile-dot.gone {
          opacity: 0;
          transform: scale(0);
        }
        .d2-close-btn {
          position: absolute;
          top: 16px;
          right: 16px;
          width: 36px;
          height: 36px;
          padding: 0;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.06);
          color: rgba(255, 255, 255, 0.72);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 25;
        }
        .d2-back-btn {
          position: absolute;
          top: 16px;
          left: 16px;
          width: 36px;
          height: 36px;
          padding: 0;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.06);
          color: rgba(255, 255, 255, 0.72);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 25;
        }
        .d2-react-btn {
          position: absolute;
          top: 16px;
          left: 16px;
          width: 36px;
          height: 36px;
          padding: 0;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.06);
          color: rgba(255, 255, 255, 0.72);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          z-index: 25;
        }
        .d2-react-tray {
          position: absolute;
          top: 58px;
          left: 16px;
          z-index: 26;
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px 6px;
          border-radius: 999px;
          background: rgba(18, 18, 20, 0.94);
          border: 1px solid rgba(255, 255, 255, 0.14);
          backdrop-filter: blur(12px);
        }
        .d2-react-chip {
          width: 32px;
          height: 32px;
          border-radius: 999px;
          border: none;
          background: transparent;
          font-size: 17px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: transform 0.12s ease, background 0.12s ease;
        }
        .d2-react-chip:active {
          transform: scale(0.88);
          background: rgba(255, 255, 255, 0.1);
        }
        .d2-react-toast {
          position: absolute;
          top: 18px;
          left: 60px;
          z-index: 25;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 11px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
          border: 1px solid rgba(255, 255, 255, 0.15);
          font-size: 12px;
          color: rgba(255, 255, 255, 0.9);
          pointer-events: none;
          animation: d2enter 0.25s ease-out both;
        }
        .d2-row { display: flex; gap: 6px; justify-content: center; flex-wrap: wrap; }
        #d2-comp { min-height: 44px; }
        #d2-info { font-size: 13px; margin-top: 12px; opacity: .55; letter-spacing: -.08px; }
        #d2-board { flex: 1; position: relative; min-height: 0; overflow: hidden; }
        #d2-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
        .d2-pos { position: absolute; width: 52px; height: 26px; }
        #d2-bottom { padding: 0 16px 12px; text-align: center; }
        #d2-status { --st-op: .55; font-size: 13px; font-weight: 500; letter-spacing: -.08px; opacity: var(--st-op); min-height: 20px; margin-bottom: 16px; }
        .d2-fade { animation: d2fade .3s ease-out both; }
        .d2-tile {
          display: flex;
          flex-direction: column;
          width: 40px;
          height: 74px;
          border: 1px solid var(--fg);
          border-radius: 8px;
          background: var(--bg);
          flex: none;
        }
        .d2-tile.h { flex-direction: row; width: 52px; height: 26px; border-radius: 6px; }
        .d2-half { flex: 1; display: grid; grid-template: repeat(3,1fr)/repeat(3,1fr); padding: 4px; }
        .d2-half + .d2-half { border-top: 1px solid var(--fg); }
        .d2-tile.h .d2-half { padding: 2px; }
        .d2-tile.h .d2-half + .d2-half { border-top: 0; border-left: 1px solid var(--fg); }
        .d2-pip { width: 6px; height: 6px; border-radius: 50%; background: var(--fg); place-self: center; }
        .d2-tile.h .d2-pip { width: 4px; height: 4px; }
        .d2-back { width: 26px; height: 46px; border-radius: 6px; background: var(--fg); position: relative; }
        .d2-back::after { content: ""; position: absolute; left: 4px; right: 4px; top: 50%; height: 1px; background: var(--bg); opacity: .5; }
        .d2-mine { margin-bottom: 20px; gap: 5px; }
        .d2-mine .d2-tile { width: 34px; height: 64px; border-radius: 7px; cursor: pointer; touch-action: manipulation; transition: transform .1s ease; }
        .d2-mine .d2-half { padding: 3px; }
        .d2-mine .d2-pip { width: 5px; height: 5px; }
        .d2-mine .d2-tile:active { transform: scale(.94); }
        .d2-bar { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; align-items: center; min-height: 44px; }
        .d2-pos.d2-spinner .d2-tile {
          box-shadow: 0 0 0 1.5px rgba(255, 255, 255, 0.55);
        }
        .d2-am-flash {
          position: absolute;
          top: 10px;
          left: 50%;
          transform: translateX(-50%);
          z-index: 28;
          padding: 4px 12px;
          border-radius: 999px;
          background: #ffffff;
          color: #000000;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: -0.01em;
          pointer-events: none;
          animation: d2fade 0.2s ease-out both;
        }
        .d2-btn {
          font: inherit;
          font-size: 17px;
          font-weight: 600;
          letter-spacing: -.4px;
          height: 44px;
          padding: 0 24px;
          border: 0;
          border-radius: 22px;
          cursor: pointer;
          background: var(--fg);
          color: var(--bg);
          transition: transform .15s ease, opacity .15s ease;
        }
        .d2-btn:active { transform: scale(.95); opacity: .8; }
        .d2-btn.plain { background: transparent; color: var(--fg); font-weight: 500; opacity: .65; }
        .d2-enter { animation: d2enter .5s cubic-bezier(.2,.9,.3,1.15) both; }
        .d2-rise { animation: d2enter .35s cubic-bezier(.2,.9,.3,1.1) both; }
        @keyframes d2enter { from { opacity: 0; transform: translateY(18px) scale(.9); } to { opacity: 1; transform: none; } }
        @keyframes d2fade { from { opacity: 0; transform: translateY(4px); } to { opacity: var(--st-op, .55); transform: none; } }
        @keyframes d2ggOverlay {
          0% { opacity: 0; backdrop-filter: blur(0px); }
          14% { opacity: 1; backdrop-filter: blur(6px); }
          80% { opacity: 1; backdrop-filter: blur(6px); }
          100% { opacity: 0; backdrop-filter: blur(0px); }
        }
        @keyframes d2ggCharL {
          0% { opacity: 0; transform: translateY(-48px) scale(1.7) rotate(-14deg); filter: blur(10px); }
          24% { opacity: 1; transform: translateY(6px) scale(0.94) rotate(3deg); filter: blur(0px); }
          36% { opacity: 1; transform: translateY(0) scale(1.03) rotate(-1deg); }
          46% { opacity: 1; transform: translateY(0) scale(1) rotate(0deg); }
          82% { opacity: 1; transform: translateY(0) scale(1); filter: blur(0px); }
          100% { opacity: 0; transform: translateY(-10px) scale(1.08); filter: blur(6px); }
        }
        @keyframes d2ggCharR {
          0%, 8% { opacity: 0; transform: translateY(48px) scale(1.7) rotate(14deg); filter: blur(10px); }
          32% { opacity: 1; transform: translateY(-6px) scale(0.94) rotate(-3deg); filter: blur(0px); }
          44% { opacity: 1; transform: translateY(0) scale(1.03) rotate(1deg); }
          54% { opacity: 1; transform: translateY(0) scale(1) rotate(0deg); }
          82% { opacity: 1; transform: translateY(0) scale(1); filter: blur(0px); }
          100% { opacity: 0; transform: translateY(-10px) scale(1.08); filter: blur(6px); }
        }
        @keyframes d2ggRing {
          0%, 16% { opacity: 0; transform: scale(0.25); border-width: 2.5px; }
          28% { opacity: 0.55; }
          65% { opacity: 0; transform: scale(2.4); border-width: 0.5px; }
          100% { opacity: 0; transform: scale(2.4); }
        }
        @keyframes d2ggRing2 {
          0%, 24% { opacity: 0; transform: scale(0.2); border-width: 2px; }
          36% { opacity: 0.35; }
          74% { opacity: 0; transform: scale(2.8); border-width: 0.5px; }
          100% { opacity: 0; transform: scale(2.8); }
        }
        @keyframes d2ggSpark {
          0%, 20% { opacity: 0; transform: translate(0, 0) scale(0); }
          32% { opacity: 0.9; transform: translate(calc(var(--tx) * 0.45), calc(var(--ty) * 0.45)) scale(1.2); }
          68% { opacity: 0; transform: translate(var(--tx), var(--ty)) scale(0.3); }
          100% { opacity: 0; }
        }
        @keyframes d2ggSub {
          0%, 30% { opacity: 0; transform: translateY(8px); letter-spacing: 0.25em; }
          48% { opacity: 0.55; transform: translateY(0); letter-spacing: 0.14em; }
          80% { opacity: 0.55; transform: translateY(0); }
          100% { opacity: 0; transform: translateY(-4px); }
        }
        .d2-gg-overlay {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          background: radial-gradient(circle at center, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0.35) 70%, transparent 100%);
          pointer-events: none;
          z-index: 30;
          animation: d2ggOverlay 3.1s ease-out forwards;
        }
        .d2-gg-stage {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 2px;
        }
        .d2-gg-ring {
          position: absolute;
          width: 110px;
          height: 110px;
          border-radius: 999px;
          border: 1.5px solid rgba(255, 255, 255, 0.65);
          animation: d2ggRing 3.1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .d2-gg-ring2 {
          position: absolute;
          width: 110px;
          height: 110px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.4);
          animation: d2ggRing2 3.1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .d2-gg-spark {
          position: absolute;
          width: 5px;
          height: 5px;
          border-radius: 999px;
          background: #ffffff;
          box-shadow: 0 0 8px rgba(255, 255, 255, 0.6);
          animation: d2ggSpark 3.1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .d2-gg-char {
          font-size: 96px;
          font-weight: 800;
          line-height: 1.25;
          padding-bottom: 8px;
          color: #ffffff;
          letter-spacing: -0.06em;
          text-shadow: 0 8px 32px rgba(255, 255, 255, 0.22);
          display: inline-block;
        }
        .d2-gg-char-l { animation: d2ggCharL 3.1s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .d2-gg-char-r { animation: d2ggCharR 3.1s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .d2-gg-sub {
          margin-top: 16px;
          font-size: 11px;
          font-weight: 600;
          text-transform: uppercase;
          color: #ffffff;
          animation: d2ggSub 3.1s ease-out forwards;
        }
        @media (prefers-reduced-motion: reduce) { .d2-root * { animation: none !important; transition: none !important; } }
        .d2-lobby {
          width: 100%;
          max-width: 360px;
          margin: 0 auto;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .d2-card-btn {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 18px;
          border-radius: 18px;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.11);
          color: #fff;
          cursor: pointer;
          transition: background 0.15s ease, transform 0.12s ease;
        }
        .d2-card-btn:active { transform: scale(0.98); background: rgba(255, 255, 255, 0.09); }
        .d2-friend-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 11px 14px;
          border-radius: 14px;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.08);
          cursor: pointer;
        }
        .d2-friend-row.selected {
          background: rgba(255, 255, 255, 0.12);
          border-color: rgba(255, 255, 255, 0.35);
        }
        .d2-invite-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 13px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.22);
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
        }
        /* Match rules bar (101 pts / 5 rounds + Open Hand) */
        .d2-rules-box {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 4px 0 2px;
        }
        .d2-seg {
          flex: 1;
          display: grid;
          grid-template-columns: 1fr 1fr;
          padding: 3px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.12);
        }
        .d2-seg-btn {
          height: 32px;
          border: 0;
          border-radius: 999px;
          background: transparent;
          color: rgba(255, 255, 255, 0.55);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }
        .d2-seg-btn.active {
          background: #fff;
          color: #000;
        }
        .d2-open-pill {
          height: 38px;
          padding: 0 13px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.06);
          color: rgba(255, 255, 255, 0.6);
          font-size: 12px;
          font-weight: 600;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
          flex-shrink: 0;
        }
        .d2-open-pill.active {
          background: #fff;
          border-color: #fff;
          color: #000;
        }
        /* Open-hand opponent face-up tiles (2-player) */
        .d2-opp-open .d2-tile {
          width: 26px;
          height: 48px;
          border-radius: 6px;
          border: 1px solid rgba(255, 255, 255, 0.72);
          background: #000;
        }
        .d2-opp-open .d2-half {
          padding: 2px;
        }
        .d2-opp-open .d2-half + .d2-half {
          border-top-color: rgba(255, 255, 255, 0.55);
        }
        .d2-opp-open .d2-pip {
          width: 3.5px;
          height: 3.5px;
        }
        /* 3-4 player opponent strip */
        .d2-multi-strip {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 6px;
          margin: 2px 36px 4px;
        }
        .d2-multi-chip {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          padding: 5px 9px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.12);
          font-size: 11px;
          color: rgba(255, 255, 255, 0.65);
          transition: border-color 0.2s ease, background 0.2s ease, color 0.2s ease;
        }
        .d2-multi-chip.active-turn {
          border-color: rgba(255, 255, 255, 0.7);
          background: rgba(255, 255, 255, 0.12);
          color: #fff;
        }
        .d2-multi-mini {
          display: flex;
          gap: 2px;
          flex-wrap: wrap;
          justify-content: center;
        }
        .d2-multi-mini .d2-tile {
          width: 18px;
          height: 34px;
          border-radius: 4px;
          border-color: rgba(255, 255, 255, 0.65);
        }
        .d2-multi-mini .d2-half {
          padding: 1.5px;
        }
        .d2-multi-mini .d2-pip {
          width: 2.5px;
          height: 2.5px;
        }
        /* Crisp monochrome bottom turn-arrival glow (flush with full screen, no top hairline) */
        .d2-root {
          transition: box-shadow 0.45s ease;
        }
        .d2-root.d2-turn-pulse {
          box-shadow: inset 0 -72px 84px -42px rgba(255, 255, 255, 0.34);
        }
        .d2-mine {
          transition: opacity 0.24s ease, transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), filter 0.24s ease;
        }
        .d2-mine.d2-hand-wait {
          opacity: 0.24;
          filter: brightness(0.65);
          transform: translateY(5px) scale(0.985);
          pointer-events: none;
        }
        .d2-mine.d2-hand-turn {
          opacity: 1;
          filter: none;
          transform: translateY(0) scale(1);
        }
        .d2-mine .d2-tile {
          transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
        }
        .d2-mine.d2-hand-turn .d2-tile {
          border-color: #ffffff;
          box-shadow: 0 3px 12px rgba(255, 255, 255, 0.14);
        }
        .d2-mine.d2-hand-turn .d2-tile.d2-selected {
          border-color: #ffffff;
          transform: translateY(-9px) scale(1.04);
          box-shadow: 0 10px 24px rgba(255, 255, 255, 0.34), 0 0 0 1.5px #ffffff;
        }
        .d2-mine.d2-hand-turn .d2-tile:active {
          transform: scale(0.95);
        }
        #d2-status.d2-status-turn {
          --st-op: 1;
          opacity: 1;
          color: #ffffff;
          font-weight: 600;
        }
      `}</style>

      {/* Top */}
      <div id="d2-top">
        {screen !== 'menu' && screen !== 'game' && !isInvitedSession && (
          <button
            type="button"
            className="d2-back-btn"
            onClick={() => {
              if (screen === 'code_setup') {
                setCodeScanning(false);
                setCodeError('');
                setScreen(isSignedIn ? 'friend_setup' : 'menu');
                return;
              }
              setScreen('menu');
            }}
            aria-label="Back"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          className="d2-close-btn"
          onClick={() => {
            if (screen === 'game') {
              setExitPromptOpen(true);
            } else {
              onClose();
            }
          }}
          aria-label="Close Dominoes"
        >
          <X className="w-4 h-4" />
        </button>

        {screen === 'game' && mode === 'bot' && isAmericanActive && (
          <button
            type="button"
            className="d2-back-btn"
            onClick={() => setAmInfoOpen(true)}
            aria-label="American Dominoes rules"
            title="American Dominoes rules"
          >
            <Info className="w-4 h-4" />
          </button>
        )}

        {screen === 'game' && (mode === 'friend' || mode === 'local') && isMultiActiveBoard && (
          <>
            <button
              type="button"
              className="d2-react-btn"
              onClick={() => setReactionMenuOpen((v) => !v)}
              aria-label="Send reaction"
            >
              <Smile className="w-4 h-4" />
            </button>

            {reactionMenuOpen && (
              <div className="d2-react-tray">
                {['👏', '🔥', '😂', '😮', '💀'].map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className="d2-react-chip"
                    onClick={() => {
                      setReactionMenuOpen(false);
                      handleOnlineAction({ action: 'react', emoji });
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {floatingReaction && (
              <div className="d2-react-toast">
                <span>{floatingReaction.emoji}</span>
                <span className="text-[11px] text-white/75">
                  {floatingReaction.userId === onlineState?.myId
                    ? 'You'
                    : floatingReaction.name}
                </span>
              </div>
            )}
          </>
        )}

        {screen === 'game' && (mode === 'bot' || isMultiActiveBoard) && (
          <>
            {/* 14-dot pile visual ONLY for 2-player matches */}
            {activePlayerCount === 2 && (
              <div className="d2-pile-dots" aria-label={`Pile ${activePileCount}`}>
                {Array.from({ length: 14 }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`d2-pile-dot${idx >= activePileCount ? ' gone' : ''}`}
                  />
                ))}
              </div>
            )}

            {/* Opponent tiles for 2-player matches (face-up in Open Hand or round end) */}
            {activePlayerCount === 2 && (
              <div
                className={`d2-row${revealOppTiles && Array.isArray(activeOppHand) ? ' d2-opp-open' : ''}`}
                id="d2-comp"
                ref={compHandRef}
                style={{ gap: activeOppCount > 9 ? (revealOppTiles ? '3px' : '-12px') : '6px' }}
              >
                {revealOppTiles && Array.isArray(activeOppHand)
                  ? activeOppHand.map((t, i) => {
                      let animClass = '';
                      let animDelay = '';
                      if (mode === 'bot') {
                        if (S.deal) {
                          animClass = 'd2-enter';
                          animDelay = `${i * 50}ms`;
                        } else if (S.cDrew && i === activeOppHand.length - 1) {
                          animClass = 'd2-rise';
                        }
                      }
                      return (
                        <DominoTile
                          key={`${t[0]}-${t[1]}-${i}`}
                          tile={t}
                          animClass={animClass}
                          animDelay={animDelay}
                        />
                      );
                    })
                  : Array.from({ length: activeOppCount }).map((_, i) => {
                      let animClass = '';
                      let animDelay = '';
                      if (mode === 'bot') {
                        if (S.deal) {
                          animClass = 'd2-enter';
                          animDelay = `${i * 50}ms`;
                        } else if (S.cDrew && i === activeOppCount - 1) {
                          animClass = 'd2-rise';
                        }
                      }
                      return <DominoBack key={i} animClass={animClass} animDelay={animDelay} />;
                    })}
              </div>
            )}

            {/* 3-4 player opponent strip (shows score, tile count, active turn, and Open Hand tiles) */}
            {activePlayerCount >= 3 && multiOpponents.length > 0 && (
              <div className="d2-multi-strip">
                {multiOpponents.map((p) => {
                  const isTurn = onlineState?.turnUserId === p.id && !isRoundOver;
                  return (
                    <div
                      key={p.id}
                      className={`d2-multi-chip${isTurn ? ' active-turn' : ''}`}
                    >
                      <div className="flex items-center gap-1.5">
                        {isTurn && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                        <span className="font-medium truncate max-w-[74px]">{p.name}</span>
                        <span className="opacity-65">· {p.score}</span>
                        {!(revealOppTiles && Array.isArray(p.hand)) && (
                          <span className="opacity-45">({p.tileCount})</span>
                        )}
                      </div>
                      {revealOppTiles && Array.isArray(p.hand) && p.hand.length > 0 && (
                        <div className="d2-multi-mini">
                          {p.hand.map((t, idx) => (
                            <DominoTile key={`${p.id}-${t[0]}-${t[1]}-${idx}`} tile={t} />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div id="d2-info" style={activePlayerCount >= 3 ? { marginTop: '4px' } : undefined}>
              {mode === 'bot' ? (
                `You ${score.p}  ·  Opponent ${score.c}  ·  to ${activeTargetScore}${
                  isAmericanActive
                    ? activeAmCoveredCount === 4
                      ? `  ·  Ends ${activeAmPipSum}`
                      : activeAmBoard?.root
                        ? `  ·  Cover ${activeAmCoveredCount}/4`
                        : ''
                    : ''
                }${activeIsOpenHand ? '  ·  Open' : ''}`
              ) : activePlayerCount === 2 ? (
                `You ${onlineState.myScore}  ·  ${onlineState.opponentName} ${onlineState.opponentScore}  ·  to ${activeTargetScore}${
                  isAmericanActive
                    ? activeAmCoveredCount === 4
                      ? `  ·  Ends ${activeAmPipSum}`
                      : activeAmBoard?.root
                        ? `  ·  Cover ${activeAmCoveredCount}/4`
                        : ''
                    : ''
                }${activeIsOpenHand ? '  ·  Open' : ''}`
              ) : (
                `You ${onlineState.myScore}  ·  to ${activeTargetScore}${
                  isAmericanActive
                    ? activeAmCoveredCount === 4
                      ? `  ·  Ends ${activeAmPipSum}`
                      : activeAmBoard?.root
                        ? `  ·  Cover ${activeAmCoveredCount}/4`
                        : ''
                    : ''
                }${activeIsOpenHand ? '  ·  Open' : ''}`
              )}
            </div>
          </>
        )}
      </div>

      {/* Main Content */}
      <div id="d2-board" ref={boardRef}>
        {screen === 'menu' && (
          <div className="h-full flex items-center justify-center px-5">
            <div className="d2-lobby items-center text-center">
              <div className="mb-3">
                <div className="text-3xl font-bold tracking-tight text-white">Dominoes</div>
                <p className="text-xs text-white/45 mt-1">
                  {gameVariant === 'american'
                    ? 'American · 71 pts · 4-Way Cross & ÷5 Scoring'
                    : 'Classic · Choose how you want to play'}
                </p>
              </div>

              {renderVariantBar()}

              <button
                type="button"
                className="d2-card-btn"
                onClick={() => {
                  setMode('bot');
                  setScreen('bot_setup');
                }}
              >
                <div className="flex items-center gap-3.5 text-left">
                  <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                    <Bot className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">vs Bot</div>
                    <div className="text-xs text-white/45">Offline · Easy, Medium or Hard</div>
                  </div>
                </div>
                <span className="text-white/35 text-sm">→</span>
              </button>

              <button
                type="button"
                className="d2-card-btn"
                onClick={() => {
                  setMode('friend');
                  if (isSignedIn) {
                    setScreen('friend_setup');
                  } else {
                    setCodeError('');
                    setCodeScanning(false);
                    setScreen('code_setup');
                  }
                }}
              >
                <div className="flex items-center gap-3.5 text-left">
                  <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                    <Users className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">vs Friend</div>
                    <div className="text-xs text-white/45">
                      {isSignedIn
                        ? '2–4 Players · Invite or 4-Digit Room Code'
                        : '2–4 Players · 4-Digit Room Code or QR'}
                    </div>
                  </div>
                </div>
                <span className="text-white/35 text-sm">→</span>
              </button>
            </div>
          </div>
        )}

        {screen === 'bot_setup' && (
          <div className="h-full flex items-center justify-center px-5">
            <div className="d2-lobby items-center text-center">
              <div className="mb-3">
                <div className="text-xl font-bold text-white">Select Difficulty</div>
                <p className="text-xs text-white/45 mt-1">1v1 against the Bot (Offline)</p>
              </div>

              {[
                { id: 'easy', title: 'Easy', desc: 'Casual — random plays' },
                { id: 'medium', title: 'Medium', desc: 'Balanced — plays highest pips' },
                { id: 'hard', title: 'Hard', desc: 'Strategic — tracks board & blocks ends' },
              ].map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  className={`d2-card-btn ${botDifficulty === lvl.id ? '!bg-white/15 !border-white/40' : ''}`}
                  onClick={() => setBotDifficulty(lvl.id)}
                >
                  <div className="text-left">
                    <div className="text-sm font-semibold text-white">{lvl.title}</div>
                    <div className="text-xs text-white/45">{lvl.desc}</div>
                  </div>
                  {botDifficulty === lvl.id && <Check className="w-4 h-4 text-white" />}
                </button>
              ))}

              {renderMatchRulesBar()}

              <button
                type="button"
                className="d2-btn mt-2 w-full"
                onClick={() => {
                  setMode('bot');
                  startNewGame(gameVariant);
                  setScreen('game');
                }}
              >
                Start Match
              </button>
            </div>
          </div>
        )}

        {screen === 'friend_setup' && (
          <div className="h-full flex items-center justify-center overflow-y-auto">
            <div className="d2-lobby">
              {joiningRoom ? (
                <div className="flex flex-col items-center gap-3 py-8 text-white/60 text-sm">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Joining match…</span>
                </div>
              ) : onlineError ? (
                <div className="flex flex-col items-center gap-3 py-6 text-center">
                  <p className="text-sm text-white/75">{onlineError}</p>
                  {!isInvitedSession && (
                    <button
                      type="button"
                      className="d2-btn"
                      onClick={() => {
                        setOnlineError('');
                        setOnlineRoomId(null);
                        setOnlineState(null);
                      }}
                    >
                      Back
                    </button>
                  )}
                </div>
              ) : onlineState?.status === 'waiting' ? (
                <div className="flex flex-col items-center gap-4 py-4 text-center">
                  {onlineState.joinCode ? (
                    <>
                      <div className="flex flex-col items-center gap-2">
                        <span className="text-[11px] uppercase tracking-[0.18em] text-white/45 font-semibold">
                          Room Code
                        </span>
                        <button
                          type="button"
                          onClick={() => copyJoinCode(onlineState.joinCode)}
                          className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-2xl bg-white/8 border border-white/20 hover:bg-white/12 transition-colors cursor-pointer"
                          title="Copy room code"
                        >
                          <span className="text-3xl font-bold font-mono tracking-[0.28em] text-white pl-1">
                            {onlineState.joinCode}
                          </span>
                          {codeCopied ? (
                            <Check className="w-4 h-4 text-white" />
                          ) : (
                            <Copy className="w-4 h-4 text-white/60" />
                          )}
                        </button>
                      </div>

                      {roomQrDataUrl && (
                        <div className="p-2.5 rounded-2xl bg-white">
                          <img src={roomQrDataUrl} alt="Room QR" className="w-40 h-40 block" />
                        </div>
                      )}

                      <p className="text-xs text-white/45">
                        {onlineState.players?.filter((p) => p.joined).length || 1} / 4 joined ·{' '}
                        {onlineState.gameVariant === 'american' ? 'American · ' : ''}
                        {onlineState.scoringMode === 'rounds5'
                          ? '5 rounds'
                          : `${onlineState.targetScore || 101} pts`}
                        {onlineState.openHand ? ' · Open' : ''}
                      </p>
                    </>
                  ) : (
                    <>
                      <Loader2 className="w-6 h-6 animate-spin text-white/70" />
                      <div>
                        <p className="text-sm font-medium text-white">Waiting Room</p>
                        <p className="text-xs text-white/45 mt-1">
                          {onlineState.players?.filter((p) => p.joined).length || 1} / {onlineState.invitedCount || 2} joined ·{' '}
                          {onlineState.gameVariant === 'american' ? 'American · ' : ''}
                          {onlineState.scoringMode === 'rounds5'
                            ? '5 rounds'
                            : `${onlineState.targetScore || 101} pts`}
                          {onlineState.openHand ? ' · Open' : ''}
                        </p>
                      </div>
                    </>
                  )}

                  <div className="w-full flex flex-col gap-2">
                    {(onlineState.players || []).map((p) => (
                      <div key={p.id} className="d2-friend-row !cursor-default">
                        <span className="text-sm text-white">
                          {p.name}
                          {p.id === onlineState.myId ? ' (You)' : ''}
                        </span>
                        <span className="text-xs text-white/50">{p.joined ? 'Ready' : 'Invited…'}</span>
                      </div>
                    ))}
                  </div>

                  {onlineState.isHost ? (
                    (onlineState.players?.filter((p) => p.joined).length || 0) >= 2 ? (
                      <button
                        type="button"
                        className="d2-btn w-full"
                        onClick={() => handleOnlineAction({ action: 'start' })}
                      >
                        Start Match ({onlineState.players.filter((p) => p.joined).length} Players)
                      </button>
                    ) : (
                      <p className="text-xs text-white/40">
                        Share the code or QR — waiting for players…
                      </p>
                    )
                  ) : (
                    <p className="text-xs text-white/45">Waiting for Host to start…</p>
                  )}

                  <button
                    type="button"
                    className="d2-btn plain"
                    onClick={async () => {
                      await leaveActiveRoom(onlineRoomId);
                      setOnlineRoomId(null);
                      setOnlineState(null);
                    }}
                  >
                    {onlineState.isHost ? 'Cancel' : 'Leave'}
                  </button>
                </div>
              ) : onlineState?.status === 'cancelled' ? (
                <div className="flex flex-col items-center gap-4 py-8 text-center">
                  <p className="text-sm text-white/75">Match was closed.</p>
                  {!isInvitedSession && (
                    <button
                      type="button"
                      className="d2-btn plain"
                      onClick={() => {
                        setOnlineRoomId(null);
                        setOnlineState(null);
                      }}
                    >
                      Back
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {activeRoomCandidate && (
                    <button
                      type="button"
                      className="d2-card-btn !bg-white/12 !border-white/35 mb-1"
                      onClick={() => {
                        setOnlineRoomId(activeRoomCandidate.roomId);
                        setOnlineState(activeRoomCandidate.state);
                        setActiveRoomCandidate(null);
                        if (
                          activeRoomCandidate.state?.status === 'playing' ||
                          activeRoomCandidate.state?.status === 'ended'
                        ) {
                          setScreen('game');
                        }
                      }}
                    >
                      <div className="flex items-center gap-3 text-left">
                        <RotateCcw className="w-4 h-4 text-white" />
                        <div>
                          <div className="text-sm font-semibold text-white">Rejoin Active Match</div>
                          <div className="text-[11px] text-white/60">
                            {activeRoomCandidate.state?.opponentName || 'Friend'} ·{' '}
                            {activeRoomCandidate.state?.status === 'playing' ? 'In progress' : 'Waiting'}
                          </div>
                        </div>
                      </div>
                      <span className="text-white text-sm">→</span>
                    </button>
                  )}

                  {/* Quick 4-Digit Room Code + Single QR option */}
                  <button
                    type="button"
                    className="d2-card-btn mb-2"
                    onClick={() => {
                      setCodeError('');
                      setCodeScanning(false);
                      setScreen('code_setup');
                    }}
                  >
                    <div className="flex items-center gap-3 text-left">
                      <Hash className="w-4 h-4 text-white/75" />
                      <div>
                        <div className="text-sm font-semibold text-white">Room Code</div>
                        <div className="text-[11px] text-white/45">
                          4-digit code or QR · 2–4 players, no login needed
                        </div>
                      </div>
                    </div>
                    <span className="text-white/35 text-sm">→</span>
                  </button>

                  {!isSignedIn ? (
                    <div className="flex flex-col items-center gap-2 py-6 text-center text-white/55 text-sm">
                      <WifiOff className="w-5 h-5 mb-1" />
                      <span>Sign in to invite online friends.</span>
                    </div>
                  ) : friends.length === 0 ? (
                    <div className="text-center py-6 text-white/50 text-sm">
                      Add friends in 3shra first to invite them online.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs text-white/45">
                          Online · Select 1–3 friends ({selectedFriends.length}/3)
                        </span>
                      </div>
                      <div className="flex flex-col gap-2 max-h-[42vh] overflow-y-auto pr-0.5">
                        {friends.map((f) => {
                          const u = f?.user || {};
                          const username = u.username;
                          if (!username) return null;
                          const isSelected = selectedFriends.includes(username);
                          return (
                            <button
                              key={f.friendshipId || username}
                              type="button"
                              onClick={() => toggleFriendSelect(username)}
                              className={`d2-friend-row text-left ${isSelected ? 'selected' : ''}`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-full bg-white/10 border border-white/15 flex items-center justify-center overflow-hidden shrink-0">
                                  <AvatarIcon
                                    name={u.avatar || 'user'}
                                    size={u.avatar && (u.avatar.startsWith('data:') || u.avatar.startsWith('http')) ? undefined : 18}
                                    className="w-full h-full object-cover text-white/80"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-sm font-medium text-white truncate">
                                    {u.name || username}
                                  </div>
                                  <div className="text-[11px] text-white/40 truncate">@{username}</div>
                                </div>
                              </div>
                              <div
                                className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                  isSelected
                                    ? 'bg-white border-white text-black'
                                    : 'border-white/25 text-transparent'
                                }`}
                              >
                                <Check className="w-3 h-3" />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      {renderMatchRulesBar()}

                      <button
                        type="button"
                        className="d2-btn w-full mt-2 flex items-center justify-center gap-2 disabled:opacity-40"
                        disabled={selectedFriends.length === 0 || invitingBusy}
                        onClick={handleInviteFriends}
                      >
                        {invitingBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>
                          {invitingBusy
                            ? 'Sending…'
                            : `Invite (${selectedFriends.length + 1} Players)`}
                        </span>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {screen === 'code_setup' && (
          <div className="h-full flex items-center justify-center overflow-y-auto px-4">
            <div className="d2-lobby items-center text-center">
              <div className="mb-1">
                <div className="text-xl font-bold text-white">Room Code</div>
                <p className="text-xs text-white/45 mt-1">
                  Play with 2–4 friends nearby using a 4-digit code or single QR
                </p>
              </div>

              {codeError && <p className="text-xs text-white/80 underline underline-offset-4">{codeError}</p>}

              {!isSignedIn && !codeScanning && (
                <input
                  type="text"
                  maxLength={16}
                  value={guestName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setGuestName(val);
                    try {
                      localStorage.setItem('bokra_domino_guest_name', val);
                    } catch (_) {}
                  }}
                  placeholder="Your name (optional)"
                  className="w-full bg-white/5 border border-white/15 rounded-2xl px-4 py-2.5 text-sm text-white text-center placeholder:text-white/30 focus:outline-none focus:border-white/40"
                />
              )}

              {codeScanning ? (
                <LocalQrScanner
                  onScan={(raw) => {
                    const extracted = extractFourDigitCode(raw);
                    setCodeScanning(false);
                    if (extracted) {
                      handleJoinCodeRoom(extracted);
                    } else {
                      setCodeError('QR does not contain a valid room code.');
                    }
                  }}
                  onCancel={() => setCodeScanning(false)}
                />
              ) : (
                <>
                  {/* Join existing 4-digit room */}
                  <div className="w-full p-4 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-col gap-3">
                    <span className="text-[11px] uppercase tracking-[0.16em] text-white/45 font-semibold">
                      Join a Room
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={joinCodeInput}
                        onChange={(e) => {
                          setCodeError('');
                          setJoinCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && joinCodeInput.length === 4) {
                            handleJoinCodeRoom(joinCodeInput);
                          }
                        }}
                        placeholder="0000"
                        className="flex-1 min-w-0 bg-black border border-white/20 rounded-xl px-3 py-2.5 text-center font-mono text-2xl font-bold tracking-[0.3em] text-white placeholder:text-white/20 focus:outline-none focus:border-white/55"
                      />
                      <button
                        type="button"
                        className="d2-btn !h-12 !px-5 !text-sm disabled:opacity-35"
                        disabled={joinCodeInput.length !== 4 || codeBusy}
                        onClick={() => handleJoinCodeRoom(joinCodeInput)}
                      >
                        {codeBusy ? '…' : 'Join'}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="d2-invite-btn justify-center w-full !py-2"
                      onClick={() => {
                        setCodeError('');
                        setCodeScanning(true);
                      }}
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Scan Room QR</span>
                    </button>
                  </div>

                  <div className="w-full flex items-center gap-3 my-0.5">
                    <div className="flex-1 h-px bg-white/10" />
                    <span className="text-[11px] uppercase tracking-widest text-white/30">or</span>
                    <div className="flex-1 h-px bg-white/10" />
                  </div>

                  {/* Create new 4-digit room */}
                  <div className="w-full flex flex-col gap-2.5">
                    {renderMatchRulesBar()}
                    <button
                      type="button"
                      className="d2-btn w-full disabled:opacity-40"
                      disabled={codeBusy}
                      onClick={handleCreateCodeRoom}
                    >
                      {codeBusy ? 'Creating…' : 'Create Room'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {screen === 'game' && scoreFlash && (
          <div key={scoreFlash.id} className="d2-am-flash">
            +{scoreFlash.points} · {scoreFlash.label}
          </div>
        )}

        {screen === 'game' && boardLayout && (
          <div id="d2-layer" ref={layerRef} style={{ transform: boardLayout.layerTransform }}>
            {boardLayout.items.map((item) => (
              <div
                key={isAmericanActive ? `am-${item.id}` : item.chainIdx}
                data-chain-idx={isAmericanActive ? undefined : item.chainIdx}
                data-am-id={isAmericanActive ? item.id : undefined}
                data-ang={item.ang}
                className={`d2-pos${item.isSpinner ? ' d2-spinner' : ''}`}
                style={{
                  left: `${item.x}px`,
                  top: `${item.y}px`,
                  transform: `translate(-50%,-50%) rotate(${item.ang}rad)`,
                }}
              >
                <DominoTile tile={item.h} horiz />
              </div>
            ))}
          </div>
        )}

        {showLoserGg && (
          <div className="d2-gg-overlay">
            <div className="d2-gg-stage">
              <div className="d2-gg-ring" />
              <div className="d2-gg-ring2" />
              <div className="d2-gg-spark" style={{ '--tx': '-74px', '--ty': '-54px' }} />
              <div className="d2-gg-spark" style={{ '--tx': '78px', '--ty': '-48px' }} />
              <div className="d2-gg-spark" style={{ '--tx': '-86px', '--ty': '38px' }} />
              <div className="d2-gg-spark" style={{ '--tx': '82px', '--ty': '44px' }} />
              <div className="d2-gg-spark" style={{ '--tx': '0px', '--ty': '-76px' }} />
              <div className="d2-gg-spark" style={{ '--tx': '0px', '--ty': '74px' }} />
              <span className="d2-gg-char d2-gg-char-l">g</span>
              <span className="d2-gg-char d2-gg-char-r">g</span>
            </div>
            <div className="d2-gg-sub">better luck next round</div>
          </div>
        )}
      </div>

      {/* Bottom (Game Only — no Restart button!) */}
      {screen === 'game' && (mode === 'bot' || isMultiActiveBoard) && (
        <div id="d2-bottom">
          <div
            id="d2-status"
            key={mode === 'bot' ? botStatusText : friendStatusText}
            className={`d2-fade${isMyActiveTurn ? ' d2-status-turn' : ''}`}
          >
            {mode === 'bot' ? botStatusText : friendStatusText}
          </div>

          <div
            className={`d2-row d2-mine${
              isRoundOver ? '' : isMyActiveTurn ? ' d2-hand-turn' : ' d2-hand-wait'
            }`}
            id="d2-hand"
          >
            {activeHand.map((t, i) => {
              let animClass = '';
              let animDelay = '';
              let extraClass = '';
              if (mode === 'bot') {
                if (S.deal) {
                  animClass = 'd2-enter';
                  animDelay = `${250 + i * 60}ms`;
                } else if (i === S.newPIdx) {
                  animClass = 'd2-rise';
                }
              }
              if (isMyActiveTurn && (mode === 'bot' ? pending : onlinePending) === i) {
                extraClass = 'd2-selected';
              }
              return (
                <DominoTile
                  key={`${t[0]}-${t[1]}-${i}`}
                  tile={t}
                  animClass={animClass}
                  extraClass={extraClass}
                  animDelay={animDelay}
                  onClick={(ev) => (mode === 'bot' ? clickBotTile(i, ev) : clickOnlineTile(i, ev))}
                />
              );
            })}
          </div>

          <div className="d2-bar" id="d2-bar">
            {mode === 'bot' ? (
              <>
                {S.over ? (
                  <button
                    type="button"
                    className="d2-btn"
                    onClick={S.match ? startNewGame : startNextRound}
                  >
                    {S.match ? 'New Match' : 'Next Round'}
                  </button>
                ) : S.turn === 'p' ? (
                  pending !== null && S.variant === 'american' && botAmEnds && S.p[pending] ? (
                    getAmericanValidSides(
                      S.p[pending],
                      S.amBoard,
                      S.amBoard?.root ? -1 : S.startD
                    ).map((side) => {
                      const lbl =
                        side === 'left'
                          ? 'Left'
                          : side === 'right'
                            ? 'Right'
                            : side === 'up'
                              ? 'Up'
                              : 'Down';
                      return (
                        <button
                          key={side}
                          type="button"
                          className="d2-btn !h-10 !px-4 !text-sm"
                          onClick={() => playerPlay(pending, side)}
                        >
                          {lbl} · {botAmEnds[side]}
                        </button>
                      );
                    })
                  ) : pending !== null && botEnds ? (
                    <>
                      <button
                        type="button"
                        className="d2-btn"
                        onClick={() => playerPlay(pending, 'l')}
                      >
                        Left · {botEnds[0]}
                      </button>
                      <button
                        type="button"
                        className="d2-btn"
                        onClick={() => playerPlay(pending, 'r')}
                      >
                        Right · {botEnds[1]}
                      </button>
                    </>
                  ) : S.variant === 'american' ? (
                    !hasAnyAmericanMove(S.p, S.amBoard, S.amBoard?.root ? -1 : S.startD) ? (
                      S.drewThisTurn ? (
                        <button type="button" className="d2-btn" onClick={botPass}>
                          Pass
                        </button>
                      ) : S.pile.length > 0 ? (
                        <button type="button" className="d2-btn" onClick={botDraw}>
                          {S.pile.length >= 2 ? 'Draw 2' : 'Draw 1'}
                        </button>
                      ) : (
                        <button type="button" className="d2-btn" onClick={botPass}>
                          Pass
                        </button>
                      )
                    ) : null
                  ) : Boolean(botEnds) && !S.p.some((t) => canPlayOriginal(t, S.chain, S.anyStart, S.startD)) ? (
                    S.pile.length ? (
                      <button type="button" className="d2-btn" onClick={botDraw}>
                        Draw
                      </button>
                    ) : (
                      <button type="button" className="d2-btn" onClick={botPass}>
                        Pass
                      </button>
                    )
                  ) : null
                ) : null}
              </>
            ) : (
              <>
                {onlineState?.status === 'ended' ? (
                  <button
                    type="button"
                    className="d2-btn"
                    onClick={() =>
                      handleOnlineAction({
                        action: 'rematch',
                        resetScores: Boolean(onlineState?.matchOver),
                      })
                    }
                  >
                    {onlineState?.matchOver ? 'New Match' : 'Next Round'}
                  </button>
                ) : onlineState?.isMyTurn ? (
                  onlinePending !== null &&
                  onlineState.gameVariant === 'american' &&
                  onlineAmEnds &&
                  onlineState.myHand?.[onlinePending] ? (
                    getAmericanValidSides(
                      onlineState.myHand[onlinePending],
                      onlineState.amBoard,
                      onlineState.amBoard?.root ? -1 : (onlineState.requiredDouble ?? -1)
                    ).map((side) => {
                      const lbl =
                        side === 'left'
                          ? 'Left'
                          : side === 'right'
                            ? 'Right'
                            : side === 'up'
                              ? 'Up'
                              : 'Down';
                      return (
                        <button
                          key={side}
                          type="button"
                          className="d2-btn !h-10 !px-4 !text-sm"
                          onClick={() =>
                            playOnlineAmerican(onlinePending, side, pendingTileRectRef.current)
                          }
                        >
                          {lbl} · {onlineAmEnds[side]}
                        </button>
                      );
                    })
                  ) : onlinePending !== null && onlineEnds ? (
                    <>
                      <button
                        type="button"
                        className="d2-btn"
                        onClick={() => {
                          const idx = onlinePending;
                          setOnlinePending(null);
                          triggerHaptic(14);
                          handleOnlineAction({ action: 'play', tileIndex: idx, side: 'left' });
                        }}
                      >
                        Left · {onlineEnds[0]}
                      </button>
                      <button
                        type="button"
                        className="d2-btn"
                        onClick={() => {
                          const idx = onlinePending;
                          setOnlinePending(null);
                          triggerHaptic(14);
                          handleOnlineAction({ action: 'play', tileIndex: idx, side: 'right' });
                        }}
                      >
                        Right · {onlineEnds[1]}
                      </button>
                    </>
                  ) : onlineState.canDraw ? (
                    <button
                      type="button"
                      className="d2-btn"
                      onClick={() => {
                        triggerHaptic(12);
                        handleOnlineAction({ action: 'draw' });
                      }}
                    >
                      {onlineState.gameVariant === 'american'
                        ? onlineState.pileCount >= 2
                          ? 'Draw 2'
                          : 'Draw 1'
                        : 'Draw'}
                    </button>
                  ) : onlineState.canPass ? (
                    <button
                      type="button"
                      className="d2-btn"
                      onClick={() => {
                        triggerHaptic(12);
                        handleOnlineAction({ action: 'pass' });
                      }}
                    >
                      Pass
                    </button>
                  ) : null
                ) : null}
              </>
            )}
          </div>
        </div>
      )}

      {/* American Dominoes Rules Sheet (tap anywhere to close) */}
      {amInfoOpen && (
        <div
          className="fixed inset-0 z-[20060] bg-black/80 flex items-center justify-center p-6"
          onClick={() => setAmInfoOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-[#0e0e0e] border border-white/15 p-5 flex flex-col gap-3 text-left"
            onClick={() => setAmInfoOpen(false)}
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-white">American Dominoes (71)</div>
              <span className="text-[11px] text-white/45">أمريكاني</span>
            </div>
            <div className="text-xs text-white/75 leading-relaxed space-y-2">
              <p>
                <span className="text-white font-semibold">Opening &amp; 4 Sides:</span> 2–4 players,
                7 tiles each. Open with a double (highest in Round 1, previous winner&apos;s double
                afterward). All 4 sides of the opening double must be covered first before extending
                any arm.
              </p>
              <p>
                <span className="text-white font-semibold">Live Scoring (÷5):</span> Once all 4
                sides are covered, sum the 4 open ends after each play. If the sum is a multiple of
                5, you immediately score <span className="text-white font-semibold">sum ÷ 5</span>{' '}
                (5→1, 10→2, 15→3, 20→4, 25→5). Doubles on an open tip count both halves (e.g. 5|5 =
                10) and continue in 1 direction.
              </p>
              <p>
                <span className="text-white font-semibold">Draw 2 &amp; Pass:</span> When you have
                no play, draw 2 tiles once (1 if only 1 is left). If the two new tiles do not
                give you a play, pass immediately. You cannot draw another 2 in the same turn.
              </p>
              <p>
                <span className="text-white font-semibold">Round End &amp; Win (71):</span> No
                round-win bonus. Loser(s) have their remaining hand pips rounded to the nearest 5
                and divided by 5 deducted from their score (0 if under 5 pips, minimum score 0).
                First to <span className="text-white font-semibold">71 points</span> wins!
              </p>
            </div>
            <div className="text-[11px] text-white/35 text-center pt-1">Tap anywhere to close</div>
          </div>
        </div>
      )}

      {/* X Button Action Sheet inside Active Game */}
      {exitPromptOpen && (
        <div
          className="fixed inset-0 z-[20050] bg-black/75 backdrop-blur-sm flex items-center justify-center p-6"
          onClick={() => setExitPromptOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-[#111] border border-white/15 p-5 flex flex-col gap-2.5 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold text-white mb-1">Leave match?</div>
            {(mode === 'bot' || onlineState?.isHost) && (
              <button
                type="button"
                className="d2-btn !h-10 !text-sm"
                onClick={handleRestartFromPrompt}
              >
                Restart Match
              </button>
            )}
            {!isInvitedSession && (
              <button
                type="button"
                className="d2-btn plain !h-10 !text-sm border border-white/15"
                onClick={handleBackToMenu}
              >
                Back to Menu
              </button>
            )}
            <button
              type="button"
              className="d2-btn plain !h-10 !text-sm !text-white/80"
              onClick={() => {
                setExitPromptOpen(false);
                onClose();
              }}
            >
              Exit Game
            </button>
            <button
              type="button"
              className="d2-btn plain !h-9 !text-xs"
              onClick={() => setExitPromptOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
