'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Info, Plus, QrCode, Trash2, Users, Wifi, X } from 'lucide-react';
import QRCode from 'qrcode';
import LocalQrScanner from './LocalQrScanner';
import {
  LUDO_PALETTE,
  applyLudoMove,
  buildBoardGeometry,
  computeTokenPlacements,
  createInitialTokens,
  getBoardSpec,
  getLegalLudoMoves,
  pickBotLudoMove,
  requiredGoalTokens,
} from '@/lib/ludoEngine';

const DIE_PIPS = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

const randMs = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function DieFace({ value, rolling = false, accentHex = '#FFFFFF', size = 44 }) {
  const [tumbleTick, setTumbleTick] = useState(0);
  const [tumbleFace, setTumbleFace] = useState(value || 5);

  useEffect(() => {
    if (!rolling) return;
    const iv = setInterval(() => {
      setTumbleTick((t) => t + 1);
      setTumbleFace(1 + Math.floor(Math.random() * 6));
    }, 75);
    return () => clearInterval(iv);
  }, [rolling]);

  const shownValue = rolling ? tumbleFace : value;
  const pips = DIE_PIPS[shownValue] || DIE_PIPS[5];
  const isPlaceholder = !rolling && !DIE_PIPS[value];
  const tiltAngles = [-14, 12, -9, 10, -5, 7];
  const scales = [1.1, 0.94, 1.07, 0.96, 1.04, 0.98];
  const transform = rolling
    ? `rotate(${tiltAngles[tumbleTick % tiltAngles.length]}deg) scale(${scales[tumbleTick % scales.length]})`
    : 'rotate(0deg) scale(1)';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      style={{
        transform,
        transition: rolling
          ? 'transform 70ms ease-out'
          : 'transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1)',
      }}
    >
      <rect
        x="6"
        y="6"
        width="88"
        height="88"
        rx="22"
        fill="#0B0B0B"
        stroke={accentHex}
        strokeOpacity={isPlaceholder ? 0.5 : 0.9}
        strokeWidth="4"
      />
      {pips.map(([cx, cy], idx) => (
        <circle
          key={idx}
          cx={cx}
          cy={cy}
          r="8"
          fill={accentHex}
          fillOpacity={isPlaceholder ? 0.35 : 1}
        />
      ))}
    </svg>
  );
}

function getOrCreateGuestIdentity() {
  if (typeof window === 'undefined') return { id: 'guest_local001', name: 'Guest' };
  try {
    let gid = localStorage.getItem('qahwa_guest_id');
    if (!gid || !/^guest_[a-zA-Z0-9_-]{6,32}$/.test(gid)) {
      const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      gid = `guest_${rand}`;
      localStorage.setItem('qahwa_guest_id', gid);
    }
    const gname = localStorage.getItem('qahwa_guest_name') || 'Player';
    return { id: gid, name: gname };
  } catch {
    return { id: 'guest_fallback01', name: 'Player' };
  }
}

function LudoBoardSvg({
  playerCount,
  tokens,
  playersMeta,
  turnIndex,
  mySeat = 0,
  legalMoves = [],
  onSelectToken,
}) {
  const [renderTokens, setRenderTokens] = useState(tokens);
  const [hoppingKey, setHoppingKey] = useState(null);
  const prevTokensRef = useRef(tokens);
  const animTimersRef = useRef([]);

  useEffect(() => {
    animTimersRef.current.forEach((id) => clearTimeout(id));
    animTimersRef.current = [];

    const prev = prevTokensRef.current;
    prevTokensRef.current = tokens;

    if (!prev || prev.length !== tokens?.length) {
      setHoppingKey(null);
      setRenderTokens(tokens);
      return;
    }

    // Detect advancing token and any captured tokens
    let mover = null;
    const captured = [];
    for (let s = 0; s < tokens.length; s++) {
      const pArr = prev[s] || [];
      const nArr = tokens[s] || [];
      for (let t = 0; t < nArr.length; t++) {
        const oldP = pArr[t];
        const newP = nArr[t];
        if (oldP === newP) continue;
        if (newP > oldP) {
          mover = { s, t, oldP, newP };
        } else if (oldP >= 0 && newP === -1) {
          captured.push({ s, t, oldP });
        }
      }
    }

    if (!mover) {
      setHoppingKey(null);
      setRenderTokens(tokens);
      return;
    }

    const steps = [];
    if (mover.oldP === -1) {
      steps.push(mover.newP);
    } else {
      for (let p = mover.oldP + 1; p <= mover.newP; p++) {
        steps.push(p);
      }
    }

    const moverKey = `${mover.s}-${mover.t}`;
    setHoppingKey(moverKey);

    const STEP_MS = 155;
    steps.forEach((stepProg, idx) => {
      const isLast = idx === steps.length - 1;
      const tid = setTimeout(() => {
        const frame = tokens.map((arr) => arr.slice());
        frame[mover.s][mover.t] = stepProg;
        // Keep captured tokens in place until mover lands on their square
        if (!isLast) {
          for (const c of captured) {
            frame[c.s][c.t] = c.oldP;
          }
        }
        setRenderTokens(frame);
        if (isLast) {
          const endId = setTimeout(() => setHoppingKey(null), 160);
          animTimersRef.current.push(endId);
        }
      }, idx * STEP_MS);
      animTimersRef.current.push(tid);
    });

    return () => {
      animTimersRef.current.forEach((id) => clearTimeout(id));
      animTimersRef.current = [];
    };
  }, [tokens]);

  const geom = useMemo(() => buildBoardGeometry(playerCount), [playerCount]);
  const placements = useMemo(() => computeTokenPlacements(geom, renderTokens), [geom, renderTokens]);

  const { spec, trackCells, homeCells, yards, goalTriangles, tokenRadius } = geom;
  const wings = spec.wings;

  // Rotate board so viewer's own wing sits naturally at the bottom (6 o'clock)
  const viewerSeat = mySeat >= 0 && mySeat < playerCount ? mySeat : 0;
  const viewerWing = spec.seatWings[viewerSeat] ?? 0;
  const boardRotateDeg = -(viewerWing * (360 / wings));

  const legalSet = useMemo(() => new Set(legalMoves.map((m) => m.tokenIdx)), [legalMoves]);

  // Sort tokens so active seat and movable tokens render last (on top for crisp tapping)
  const sortedPlacements = useMemo(() => {
    return [...placements].sort((a, b) => {
      const aTurn = a.seatIdx === turnIndex ? 1 : 0;
      const bTurn = b.seatIdx === turnIndex ? 1 : 0;
      if (aTurn !== bTurn) return aTurn - bTurn;
      const aMov = a.seatIdx === mySeat && legalSet.has(a.tokenIdx) ? 1 : 0;
      const bMov = b.seatIdx === mySeat && legalSet.has(b.tokenIdx) ? 1 : 0;
      return aMov - bMov;
    });
  }, [placements, turnIndex, mySeat, legalSet]);

  const wingColor = (w) => LUDO_PALETTE[w] || LUDO_PALETTE[w % LUDO_PALETTE.length];
  const activeWing = spec.seatWings[turnIndex] ?? -1;

  return (
    <div className="w-full max-w-[440px] aspect-square mx-auto flex items-center justify-center select-none">
      <svg
        viewBox="0 0 600 600"
        className="w-full h-full overflow-visible"
        role="img"
        aria-label="Ludo board"
      >
        {/* Subtle architectural frame */}
        {wings === 4 ? (
          <rect
            x="2"
            y="2"
            width="596"
            height="596"
            rx="28"
            fill="#040404"
            stroke="rgba(255,255,255,0.11)"
            strokeWidth="1.5"
          />
        ) : (
          <>
            <circle
              cx="300"
              cy="300"
              r="294"
              fill="#030303"
              stroke="rgba(255,255,255,0.1)"
              strokeWidth="1.4"
            />
            <circle
              cx="300"
              cy="300"
              r="282"
              fill="none"
              stroke="rgba(255,255,255,0.05)"
              strokeWidth="1"
              strokeDasharray="2 7"
            />
          </>
        )}

        <g transform={`rotate(${boardRotateDeg} 300 300)`}>
          {/* 1. Home Yards */}
          {yards.map((yd) => {
            const seatIdx = yd.seatIdx;
            const occupied = seatIdx >= 0;
            const pal = wingColor(yd.wing);
            const isTurn = yd.wing === activeWing;
            const half = yd.boxSize / 2;
            const rx = wings === 4 ? 24 : wings === 6 ? 16 : 13;
            const slotR = tokenRadius + (wings === 4 ? 4.5 : 2.8);

            return (
              <g key={`yard-${yd.wing}`}>
                <g transform={`translate(${yd.cx} ${yd.cy}) rotate(${yd.angleDeg})`}>
                  <rect
                    x={-half}
                    y={-half}
                    width={yd.boxSize}
                    height={yd.boxSize}
                    rx={rx}
                    fill={occupied ? pal.hex : '#FFFFFF'}
                    fillOpacity={occupied ? (isTurn ? 0.11 : 0.05) : 0.015}
                    stroke={occupied ? pal.hex : 'rgba(255,255,255,0.08)'}
                    strokeOpacity={occupied ? (isTurn ? 0.85 : 0.34) : 1}
                    strokeWidth={isTurn ? 2 : 1.2}
                  />
                  {wings === 4 && (
                    <rect
                      x={-half + 18}
                      y={-half + 18}
                      width={yd.boxSize - 36}
                      height={yd.boxSize - 36}
                      rx={16}
                      fill="#050505"
                      stroke={occupied ? pal.hex : 'rgba(255,255,255,0.06)'}
                      strokeOpacity={occupied ? 0.22 : 1}
                      strokeWidth="1"
                    />
                  )}
                </g>

                {/* 4 Token Sockets */}
                {yd.slots.map((sl, sIdx) => (
                  <circle
                    key={`slot-${yd.wing}-${sIdx}`}
                    cx={sl.x}
                    cy={sl.y}
                    r={slotR}
                    fill="#000000"
                    stroke={occupied ? pal.hex : 'rgba(255,255,255,0.08)'}
                    strokeOpacity={occupied ? 0.35 : 1}
                    strokeWidth="1.2"
                  />
                ))}
              </g>
            );
          })}

          {/* 2. Outer Track Cells */}
          {trackCells.map((cell) => {
            const isStart = cell.startWing >= 0;
            const startPal = isStart ? wingColor(cell.startWing) : null;
            const startOccupied = isStart && geom.seatByWing[cell.startWing] >= 0;
            const rx = wings === 4 ? 6 : 4.5;
            const starSize = wings === 4 ? 7 : 5.4;

            return (
              <g
                key={`tr-${cell.absIdx}`}
                transform={`translate(${cell.cx} ${cell.cy}) rotate(${cell.angleDeg})`}
              >
                <rect
                  x={-cell.w / 2}
                  y={-cell.h / 2}
                  width={cell.w}
                  height={cell.h}
                  rx={rx}
                  fill={isStart ? startPal.hex : '#FFFFFF'}
                  fillOpacity={isStart ? (startOccupied ? 0.24 : 0.08) : cell.isStar ? 0.06 : 0.025}
                  stroke={isStart ? startPal.hex : 'rgba(255,255,255,0.14)'}
                  strokeOpacity={isStart ? (startOccupied ? 0.8 : 0.3) : 1}
                  strokeWidth={isStart ? 1.5 : 1}
                />

                {/* Crisp 4-point geometric safe star */}
                {cell.isStar && (
                  <path
                    d={`M 0 ${-starSize} L ${starSize * 0.3} ${-starSize * 0.3} L ${starSize} 0 L ${starSize * 0.3} ${starSize * 0.3} L 0 ${starSize} L ${-starSize * 0.3} ${starSize * 0.3} L ${-starSize} 0 L ${-starSize * 0.3} ${-starSize * 0.3} Z`}
                    fill="none"
                    stroke="rgba(255,255,255,0.48)"
                    strokeWidth="1.2"
                  />
                )}

                {/* Minimal start marker ring */}
                {isStart && (
                  <circle
                    cx="0"
                    cy="0"
                    r={wings === 4 ? 4.5 : 3.5}
                    fill="none"
                    stroke={startPal.hex}
                    strokeOpacity={startOccupied ? 0.75 : 0.25}
                    strokeWidth="1.3"
                  />
                )}
              </g>
            );
          })}

          {/* 3. Home Stretch Lanes */}
          {homeCells.map((arm, w) => {
            const pal = wingColor(w);
            const occupied = geom.seatByWing[w] >= 0;
            const rx = wings === 4 ? 6 : 4.5;
            return arm.map((cell) => (
              <g
                key={`hm-${w}-${cell.stepIdx}`}
                transform={`translate(${cell.cx} ${cell.cy}) rotate(${cell.angleDeg})`}
              >
                <rect
                  x={-cell.w / 2}
                  y={-cell.h / 2}
                  width={cell.w}
                  height={cell.h}
                  rx={rx}
                  fill={pal.hex}
                  fillOpacity={occupied ? 0.19 : 0.04}
                  stroke={pal.hex}
                  strokeOpacity={occupied ? 0.56 : 0.14}
                  strokeWidth="1.15"
                />
              </g>
            ));
          })}

          {/* 4. Central Crown Goal */}
          <g>
            {goalTriangles.map((gt) => {
              const pal = wingColor(gt.wing);
              const occupied = gt.seatIdx >= 0;
              const isTurn = gt.wing === activeWing;
              return (
                <polygon
                  key={`goal-${gt.wing}`}
                  points={gt.points}
                  fill={pal.hex}
                  fillOpacity={occupied ? (isTurn ? 0.3 : 0.18) : 0.04}
                  stroke={occupied ? pal.hex : 'rgba(255,255,255,0.12)'}
                  strokeOpacity={occupied ? 0.65 : 1}
                  strokeWidth="1.3"
                  strokeLinejoin="round"
                />
              );
            })}
            {/* Center Crown Hub Medallion */}
            <circle
              cx="300"
              cy="300"
              r={wings === 4 ? 15 : wings === 6 ? 17 : 19}
              fill="#050505"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="1.4"
            />
            <circle cx="300" cy="300" r="4" fill="rgba(255,255,255,0.55)" />
          </g>

          {/* 5. Tokens (Step-by-step hopping across squares) */}
          {sortedPlacements.map((tok) => {
            const pal = wingColor(tok.wing);
            const isMovable = tok.seatIdx === mySeat && legalSet.has(tok.tokenIdx);
            const isHopping = hoppingKey === `${tok.seatIdx}-${tok.tokenIdx}`;
            const isFinished = tok.progress >= spec.goalProgress;
            const r = isFinished ? tokenRadius * 0.84 : tokenRadius;
            const meta = playersMeta?.[tok.seatIdx];

            return (
              <g
                key={`tok-${tok.seatIdx}-${tok.tokenIdx}`}
                style={{
                  transform: `translate(${tok.x}px, ${tok.y}px) scale(${isHopping ? 1.2 : 1})`,
                  transition: isHopping
                    ? 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)'
                    : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
                  cursor: isMovable ? 'pointer' : 'default',
                }}
                onClick={
                  isMovable && onSelectToken
                    ? (e) => {
                        e.stopPropagation();
                        onSelectToken(tok.tokenIdx);
                      }
                    : undefined
                }
              >
                {/* Generous touch target for mobile fingers */}
                {isMovable && <circle cx="0" cy="0" r={r + 10} fill="transparent" />}

                {/* Crisp pulsing ring when movable */}
                {isMovable && (
                  <circle
                    cx="0"
                    cy="0"
                    r={r + 4.5}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="1.8"
                    className="animate-ping"
                    style={{ animationDuration: '1.25s' }}
                  />
                )}
                {isMovable && (
                  <circle
                    cx="0"
                    cy="0"
                    r={r + 3.5}
                    fill="none"
                    stroke={pal.hex}
                    strokeWidth="1.6"
                  />
                )}

                {/* Flat-matte token body */}
                <circle
                  cx="0"
                  cy="0"
                  r={r}
                  fill={pal.hex}
                  stroke="#000000"
                  strokeWidth="1.8"
                />
                <circle
                  cx="0"
                  cy="0"
                  r={r * 0.54}
                  fill="none"
                  stroke={pal.ink}
                  strokeOpacity="0.32"
                  strokeWidth="1.2"
                />
                <circle
                  cx="0"
                  cy="0"
                  r={r * 0.17}
                  fill={pal.ink}
                  fillOpacity="0.5"
                />

                {meta?.name && (
                  <title>{`${meta.name} · #${tok.tokenIdx + 1}`}</title>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

export default function LudoModal({
  open,
  onClose,
  lang = 'en',
  isSignedIn = false,
  friends = [],
  initialRoomId = null,
  initialJoinCode = null,
}) {
  const isAr = lang === 'ar';

  // 'menu' | 'bot_setup' | 'online_home' | 'online_waiting' | 'game'
  const [screen, setScreen] = useState('menu');
  const [playType, setPlayType] = useState('bot'); // 'bot' | 'online'

  // Offline vs Bot config (2..8 players!)
  const [botPlayerCount, setBotPlayerCount] = useState(4);
  const [gameMode, setGameMode] = useState('classic'); // 'classic' | 'quick'
  const [difficulty, setDifficulty] = useState('medium'); // 'easy' | 'medium' | 'hard'

  // Offline local match state
  const [localGame, setLocalGame] = useState(() => ({
    status: 'idle', // 'idle' | 'playing' | 'finished'
    playerCount: 4,
    mode: 'classic',
    difficulty: 'medium',
    tokens: createInitialTokens(4, 'classic'),
    turnIndex: 0,
    phase: 'roll', // 'roll' | 'move' | 'done'
    die: null,
    lastDie: null,
    sixCount: 0,
    winnerSeat: null,
    banner: '',
  }));
  const [rollingAnim, setRollingAnim] = useState(false);

  // Leave confirmation & rules sheet
  const [confirmExit, setConfirmExit] = useState(false);
  const [showRules, setShowRules] = useState(false);

  // Online state
  const [guest, setGuest] = useState(() => ({ id: 'guest_local001', name: 'Player' }));
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [selectedFriends, setSelectedFriends] = useState([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [onlineState, setOnlineState] = useState(null);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineErr, setOnlineErr] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const localRef = useRef(localGame);
  localRef.current = localGame;
  const onlineRef = useRef(onlineState);
  onlineRef.current = onlineState;

  useEffect(() => {
    setGuest(getOrCreateGuestIdentity());
  }, []);

  // Reset modal cleanly on open/close
  useEffect(() => {
    if (!open) {
      setConfirmExit(false);
      setShowRules(false);
      setScannerOpen(false);
      return;
    }
    setOnlineErr('');
    setConfirmExit(false);
    setShowRules(false);
  }, [open]);

  const ludoApi = useCallback(
    async (payload) => {
      const body = isSignedIn
        ? payload
        : { ...payload, guestId: guest.id, guestName: guest.name };
      const res = await fetch('/api/ludo', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    },
    [isSignedIn, guest]
  );

  // Handle auto-launch from Home Quick Join (# code) or Friend Invite
  useEffect(() => {
    if (!open) return;
    if (initialRoomId) {
      setPlayType('online');
      setOnlineBusy(true);
      setOnlineErr('');
      ludoApi({ action: 'join_id', roomId: initialRoomId })
        .then(({ ok, data }) => {
          if (ok && data?.state) {
            setOnlineState(data.state);
            setScreen(data.state.status === 'waiting' ? 'online_waiting' : 'game');
          } else {
            setOnlineErr(isAr ? 'الغرفة غير متاحة' : 'Room no longer available');
            setScreen('online_home');
          }
        })
        .finally(() => setOnlineBusy(false));
    } else if (initialJoinCode) {
      setPlayType('online');
      setOnlineBusy(true);
      setOnlineErr('');
      ludoApi({ action: 'join_code', code: initialJoinCode })
        .then(({ ok, data }) => {
          if (ok && data?.state) {
            setOnlineState(data.state);
            setScreen(data.state.status === 'waiting' ? 'online_waiting' : 'game');
          } else {
            setOnlineErr(isAr ? 'كود الغرفة غير صحيح' : 'Invalid room code');
            setScreen('online_home');
          }
        })
        .finally(() => setOnlineBusy(false));
    } else {
      setScreen('menu');
    }
  }, [open, initialRoomId, initialJoinCode, ludoApi, isAr]);

  // Generate QR code for waiting room
  useEffect(() => {
    const code = onlineState?.joinCode;
    if (!open || !code || typeof window === 'undefined') {
      setQrDataUrl('');
      return;
    }
    const url = `${window.location.origin}/?joinGame=ludo&code=${code}`;
    QRCode.toDataURL(url, {
      width: 176,
      margin: 1,
      color: { dark: '#FFFFFF', light: '#000000' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [open, onlineState?.joinCode]);

  // Live SSE Stream + fallback poll when inside an online Ludo room
  const activeOnlineRoomId =
    open && playType === 'online' && (screen === 'online_waiting' || screen === 'game')
      ? onlineState?.id
      : null;

  useEffect(() => {
    if (!activeOnlineRoomId) return;
    let closed = false;
    let es = null;
    let reconnectTimer = null;

    const guestQuery = isSignedIn ? '' : `&guestId=${encodeURIComponent(guest.id)}`;
    const connect = () => {
      if (closed) return;
      es = new EventSource(`/api/ludo/stream?roomId=${encodeURIComponent(activeOnlineRoomId)}${guestQuery}`);
      es.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          if (parsed?.state) {
            setOnlineState(parsed.state);
            setScreen(parsed.state.status === 'waiting' ? 'online_waiting' : 'game');
          }
        } catch {}
      };
      es.onerror = () => {
        try { es.close(); } catch {}
        if (!closed) {
          reconnectTimer = setTimeout(connect, 1400);
        }
      };
    };

    connect();

    const poll = setInterval(async () => {
      if (closed) return;
      try {
        const res = await fetch(
          `/api/ludo?roomId=${encodeURIComponent(activeOnlineRoomId)}${guestQuery}`,
          { credentials: 'include' }
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.state) {
            setOnlineState(data.state);
            setScreen(data.state.status === 'waiting' ? 'online_waiting' : 'game');
          }
        }
      } catch {}
    }, 2600);

    return () => {
      closed = true;
      clearInterval(poll);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (es) {
        try { es.close(); } catch {}
      }
    };
  }, [activeOnlineRoomId, isSignedIn, guest.id]);

  // Trigger tactile die tumble animation whenever an online roll arrives
  const lastOnlineRollIdRef = useRef(null);
  useEffect(() => {
    const rollId = onlineState?.lastRoll?.id;
    if (!open || playType !== 'online' || !rollId) return;
    if (lastOnlineRollIdRef.current === rollId) return;
    lastOnlineRollIdRef.current = rollId;
    setRollingAnim(true);
    const t = setTimeout(() => setRollingAnim(false), 420);
    return () => clearTimeout(t);
  }, [open, playType, onlineState?.lastRoll?.id]);

  // Pace online AI bots with natural human-like timing (host drives at 1.25–1.85s, fallback at 2.4s)
  useEffect(() => {
    if (!open || playType !== 'online' || screen !== 'game' || !onlineState) return;
    if (onlineState.status !== 'playing') return;
    const turnPlayer = onlineState.players?.[onlineState.turnIndex];
    if (!turnPlayer?.isBot) return;

    const isHost = onlineState.hostId === onlineState.myId;
    const delay = isHost ? randMs(1250, 1850) : 2400;
    const ver = onlineState.version;
    const rid = onlineState.id;

    const t = setTimeout(() => {
      ludoApi({ action: 'bot_step', roomId: rid, expectedVersion: ver }).then(({ ok, data }) => {
        if (ok && data?.state) setOnlineState(data.state);
      });
    }, delay);

    return () => clearTimeout(t);
  }, [
    open,
    playType,
    screen,
    onlineState?.id,
    onlineState?.status,
    onlineState?.version,
    onlineState?.turnIndex,
    onlineState?.phase,
    ludoApi,
  ]);

  // ============================================================================
  // OFFLINE VS BOT (2–8 PLAYERS) ENGINE & PACING
  // ============================================================================
  const startBotMatch = () => {
    const count = Math.min(8, Math.max(2, botPlayerCount));
    setPlayType('bot');
    setLocalGame({
      status: 'playing',
      playerCount: count,
      mode: gameMode,
      difficulty,
      tokens: createInitialTokens(count, gameMode),
      turnIndex: 0,
      phase: 'roll',
      die: null,
      lastDie: null,
      sixCount: 0,
      winnerSeat: null,
      banner: isAr ? 'دورك — ارمي الزهر' : 'Your turn — roll the die',
    });
    setScreen('game');
  };

  const handleLocalHumanRoll = () => {
    const g = localRef.current;
    if (g.status !== 'playing' || g.turnIndex !== 0 || g.phase !== 'roll' || rollingAnim) return;

    setRollingAnim(true);
    setTimeout(() => {
      setRollingAnim(false);
      const cur = localRef.current;
      if (cur.status !== 'playing' || cur.turnIndex !== 0 || cur.phase !== 'roll') return;

      const die = 1 + Math.floor(Math.random() * 6);

      // Three consecutive 6s => forfeit turn!
      if (die === 6 && cur.sixCount + 1 >= 3) {
        setLocalGame((prev) => ({
          ...prev,
          die: null,
          lastDie: 6,
          sixCount: 0,
          phase: 'roll',
          turnIndex: 1 % prev.playerCount,
          banner: isAr ? '٣ ستات ورا بعض — الدور راح' : 'Three 6s — turn skipped',
        }));
        return;
      }

      const nextSix = die === 6 ? cur.sixCount + 1 : 0;
      const legal = getLegalLudoMoves(cur.tokens, 0, die, cur.mode);

      if (legal.length === 0) {
        setLocalGame((prev) => ({
          ...prev,
          die,
          lastDie: die,
          sixCount: 0,
          phase: 'no_moves',
          banner: isAr ? `طلع ${die} — مفيش نقلة` : `Rolled ${die} — no legal move`,
        }));
        setTimeout(() => {
          setLocalGame((prev) => {
            if (prev.status !== 'playing' || prev.turnIndex !== 0) return prev;
            return {
              ...prev,
              die: null,
              phase: 'roll',
              turnIndex: 1 % prev.playerCount,
              banner: '',
            };
          });
        }, 1050);
        return;
      }

      setLocalGame((prev) => ({
        ...prev,
        die,
        lastDie: die,
        sixCount: nextSix,
        phase: 'move',
        banner: isAr ? `طلع ${die} — اختار قطعة` : `Rolled ${die} — tap a piece`,
      }));
    }, 480);
  };

  const handleLocalHumanMove = (tokenIdx) => {
    const cur = localRef.current;
    if (cur.status !== 'playing' || cur.turnIndex !== 0 || cur.phase !== 'move' || !cur.die) return;

    const res = applyLudoMove(cur.tokens, 0, tokenIdx, cur.die, cur.mode);
    if (res.error) return;

    if (res.won) {
      setLocalGame((prev) => ({
        ...prev,
        tokens: res.tokens,
        status: 'finished',
        phase: 'done',
        die: null,
        winnerSeat: 0,
        banner: isAr ? 'مبروك! كسبت الجيم' : 'You win the match!',
      }));
      return;
    }

    if (res.bonusTurn) {
      const reasonAr =
        res.captured.length > 0
          ? 'أكلت قطعة! ليك رول زيادة'
          : res.move.reachesGoal
            ? 'وصلت البيت! ليك رول زيادة'
            : 'طلع ٦ — ارمي تاني';
      const reasonEn =
        res.captured.length > 0
          ? 'Captured! Bonus roll'
          : res.move.reachesGoal
            ? 'Home! Bonus roll'
            : 'Rolled 6 — bonus roll';

      setLocalGame((prev) => ({
        ...prev,
        tokens: res.tokens,
        phase: 'roll',
        die: null,
        sixCount: cur.die === 6 ? prev.sixCount : 0,
        banner: isAr ? reasonAr : reasonEn,
      }));
      return;
    }

    setLocalGame((prev) => ({
      ...prev,
      tokens: res.tokens,
      phase: 'roll',
      die: null,
      sixCount: 0,
      turnIndex: 1 % prev.playerCount,
      banner: '',
    }));
  };

  // Offline Bot Turn Driver (clean ref-safe effect — never cancels active sub-timers unexpectedly)
  useEffect(() => {
    if (!open || screen !== 'game' || playType !== 'bot') return;
    const g = localRef.current;
    if (g.status !== 'playing' || g.turnIndex === 0) return;

    const seat = g.turnIndex;
    const botLabel = isAr ? `بوت ${seat}` : `Bot ${seat}`;

    if (g.phase === 'roll') {
      let rollEndTimer = null;
      const thinkDelay = randMs(850, 1450);

      const t = setTimeout(() => {
        const cur0 = localRef.current;
        if (cur0.status !== 'playing' || cur0.turnIndex !== seat || cur0.phase !== 'roll') return;

        setRollingAnim(true);
        rollEndTimer = setTimeout(() => {
          setRollingAnim(false);
          const cur = localRef.current;
          if (cur.status !== 'playing' || cur.turnIndex !== seat || cur.phase !== 'roll') return;

          const die = 1 + Math.floor(Math.random() * 6);
          if (die === 6 && cur.sixCount + 1 >= 3) {
            setLocalGame((prev) => ({
              ...prev,
              die: 6,
              lastDie: 6,
              sixCount: 0,
              phase: 'no_moves',
              banner: isAr
                ? `${botLabel} جاب ٣ ستات — الدور اتنقل`
                : `${botLabel} rolled three 6s`,
            }));
            return;
          }

          const nextSix = die === 6 ? cur.sixCount + 1 : 0;
          const legal = getLegalLudoMoves(cur.tokens, seat, die, cur.mode);
          if (legal.length === 0) {
            setLocalGame((prev) => ({
              ...prev,
              die,
              lastDie: die,
              sixCount: 0,
              phase: 'no_moves',
              banner: isAr ? `${botLabel} جاب ${die} — مفيش نقلة` : `${botLabel} rolled ${die} — no move`,
            }));
            return;
          }

          setLocalGame((prev) => ({
            ...prev,
            die,
            lastDie: die,
            sixCount: nextSix,
            phase: 'move',
            banner: isAr ? `${botLabel} جاب ${die}` : `${botLabel} rolled ${die}`,
          }));
        }, 460);
      }, thinkDelay);

      return () => {
        clearTimeout(t);
        if (rollEndTimer) clearTimeout(rollEndTimer);
      };
    }

    if (g.phase === 'no_moves') {
      const t = setTimeout(() => {
        const cur = localRef.current;
        if (cur.status !== 'playing' || cur.turnIndex !== seat || cur.phase !== 'no_moves') return;
        const nextTurn = (seat + 1) % cur.playerCount;
        setLocalGame((prev) => ({
          ...prev,
          die: null,
          turnIndex: nextTurn,
          phase: 'roll',
          banner:
            nextTurn === 0
              ? isAr
                ? 'دورك — ارمي الزهر'
                : 'Your turn — roll the die'
              : '',
        }));
      }, 950);
      return () => clearTimeout(t);
    }

    if (g.phase === 'move') {
      const moveDelay = randMs(850, 1400);
      const t = setTimeout(() => {
        const cur = localRef.current;
        if (cur.status !== 'playing' || cur.turnIndex !== seat || cur.phase !== 'move' || !cur.die) {
          return;
        }
        const pick = pickBotLudoMove(cur.tokens, seat, cur.die, cur.difficulty, cur.mode);
        if (!pick) {
          const nextTurn = (seat + 1) % cur.playerCount;
          setLocalGame((prev) => ({
            ...prev,
            die: null,
            sixCount: 0,
            turnIndex: nextTurn,
            phase: 'roll',
          }));
          return;
        }

        const res = applyLudoMove(cur.tokens, seat, pick.tokenIdx, cur.die, cur.mode);
        if (res.error) return;

        if (res.won) {
          setLocalGame((prev) => ({
            ...prev,
            tokens: res.tokens,
            status: 'finished',
            phase: 'done',
            die: null,
            winnerSeat: seat,
            banner: isAr ? `${botLabel} كسب الجيم` : `${botLabel} wins the match`,
          }));
          return;
        }

        if (res.bonusTurn) {
          setLocalGame((prev) => ({
            ...prev,
            tokens: res.tokens,
            phase: 'roll',
            die: null,
            sixCount: cur.die === 6 ? prev.sixCount : 0,
            banner: isAr ? `${botLabel} بيلعب رول إضافي` : `${botLabel} gets a bonus roll`,
          }));
          return;
        }

        const nextTurn = (seat + 1) % cur.playerCount;
        setLocalGame((prev) => ({
          ...prev,
          tokens: res.tokens,
          phase: 'roll',
          die: null,
          sixCount: 0,
          turnIndex: nextTurn,
          banner:
            nextTurn === 0
              ? isAr
                ? 'دورك — ارمي الزهر'
                : 'Your turn — roll the die'
              : '',
        }));
      }, moveDelay);
      return () => clearTimeout(t);
    }
  }, [
    open,
    screen,
    playType,
    localGame.status,
    localGame.turnIndex,
    localGame.phase,
    localGame.sixCount,
    isAr,
  ]);

  // ============================================================================
  // ONLINE ROOM ACTIONS
  // ============================================================================
  const saveGuestName = (val) => {
    const clean = val.slice(0, 18);
    setGuest((prev) => ({ ...prev, name: clean }));
    try {
      localStorage.setItem('qahwa_guest_name', clean || 'Player');
    } catch {}
  };

  const handleCreateOnlineRoom = async () => {
    if (onlineBusy) return;
    setPlayType('online');
    setOnlineBusy(true);
    setOnlineErr('');
    try {
      const { ok, data } = await ludoApi({
        action: 'create',
        mode: gameMode,
        inviteUsernames: selectedFriends,
      });
      if (ok && data?.state) {
        setOnlineState(data.state);
        setScreen('online_waiting');
      } else {
        setOnlineErr(isAr ? 'مقدرناش نعمل الغرفة' : 'Could not create room');
      }
    } finally {
      setOnlineBusy(false);
    }
  };

  const handleJoinByCode = async (rawCode) => {
    const clean = String(rawCode || joinCodeInput).replace(/\D/g, '').slice(0, 4);
    if (clean.length !== 4 || onlineBusy) return;
    setPlayType('online');
    setOnlineBusy(true);
    setOnlineErr('');
    try {
      const { ok, status, data } = await ludoApi({ action: 'join_code', code: clean });
      if (ok && data?.state) {
        setJoinCodeInput('');
        setOnlineState(data.state);
        setScreen(data.state.status === 'waiting' ? 'online_waiting' : 'game');
      } else if (status === 429 || data?.retryAfterSec > 0) {
        const w = data?.retryAfterSec || 10;
        setOnlineErr(
          isAr ? `محاولات كتير — استنى ${w} ثانية` : `Wait ${w}s before trying again`
        );
      } else if (data?.error === 'room_full') {
        setOnlineErr(isAr ? 'الغرفة كاملة (٨ لاعيبة)' : 'Room is full (8 players)');
      } else if (data?.error === 'already_started') {
        setOnlineErr(isAr ? 'الماتش بدأ بالفعل' : 'Match already started');
      } else {
        setOnlineErr(isAr ? 'كود الغرفة غير صحيح' : 'Room code not found');
      }
    } finally {
      setOnlineBusy(false);
    }
  };

  const handleQrScan = (scannedText) => {
    setScannerOpen(false);
    let extracted = '';
    try {
      const u = new URL(scannedText);
      extracted = u.searchParams.get('code') || '';
    } catch {
      extracted = String(scannedText || '');
    }
    const clean = extracted.replace(/\D/g, '').slice(0, 4);
    if (clean.length === 4) {
      setJoinCodeInput(clean);
      handleJoinByCode(clean);
    } else {
      setOnlineErr(isAr ? 'QR غير صالح' : 'Invalid QR code');
    }
  };

  const handleLeaveOnline = async () => {
    const rid = onlineRef.current?.id;
    setOnlineState(null);
    if (rid) {
      ludoApi({ action: 'leave', roomId: rid }).catch(() => {});
    }
  };

  const requestBackOrClose = (closeEntireModal = false) => {
    const inActiveBotMatch =
      screen === 'game' && playType === 'bot' && localGame.status === 'playing';
    const inActiveOnlineMatch =
      screen === 'game' && playType === 'online' && onlineState?.status === 'playing';

    if (inActiveBotMatch || inActiveOnlineMatch) {
      setConfirmExit(closeEntireModal ? 'close' : 'menu');
      return;
    }

    if (screen === 'online_waiting') {
      handleLeaveOnline();
    }

    if (closeEntireModal || screen === 'menu') {
      onClose();
    } else {
      setScreen('menu');
    }
  };

  const confirmLeaveNow = () => {
    const target = confirmExit;
    setConfirmExit(false);
    if (playType === 'online') {
      handleLeaveOnline();
    }
    setLocalGame((prev) => ({ ...prev, status: 'idle' }));
    if (target === 'close') {
      onClose();
    } else {
      setScreen('menu');
    }
  };

  if (!open) return null;

  // ============================================================================
  // UNIFIED VIEW MODEL FOR GAME SCREEN (OFFLINE BOT OR ONLINE ROOM)
  // ============================================================================
  const isOnlineGame = playType === 'online' && onlineState;
  const activeCount = isOnlineGame
    ? Math.max(2, onlineState.players?.length || 2)
    : localGame.playerCount;
  const activeSpec = getBoardSpec(activeCount);
  const activeMode = isOnlineGame ? onlineState.mode : localGame.mode;
  const goalNeeded = requiredGoalTokens(activeMode);

  const playersView = isOnlineGame
    ? onlineState.players
    : Array.from({ length: localGame.playerCount }, (_, idx) => {
        const wing = activeSpec.seatWings[idx] ?? idx;
        const pal = LUDO_PALETTE[wing] || LUDO_PALETTE[idx];
        const finished = (localGame.tokens[idx] || []).filter(
          (p) => p >= activeSpec.goalProgress
        ).length;
        return {
          id: idx === 0 ? 'me' : `bot_${idx}`,
          name: idx === 0 ? (isAr ? 'أنت' : 'You') : isAr ? `بوت ${idx}` : `Bot ${idx}`,
          isBot: idx > 0,
          seatIdx: idx,
          wing,
          colorHex: pal.hex,
          finished,
        };
      });

  const activeTokens = isOnlineGame ? onlineState.tokens : localGame.tokens;
  const activeTurnIndex = isOnlineGame ? onlineState.turnIndex : localGame.turnIndex;
  const mySeat = isOnlineGame ? onlineState.mySeat : 0;
  const activePhase = isOnlineGame ? onlineState.phase : localGame.phase;
  const activeDie = isOnlineGame
    ? onlineState.die ?? onlineState.lastRoll?.die ?? null
    : localGame.die ?? localGame.lastDie ?? null;
  const isFinished = isOnlineGame
    ? onlineState.status === 'finished'
    : localGame.status === 'finished';

  const activeLegalMoves = isOnlineGame
    ? onlineState.legalMoves || []
    : localGame.status === 'playing' &&
        localGame.turnIndex === 0 &&
        localGame.phase === 'move' &&
        localGame.die
      ? getLegalLudoMoves(localGame.tokens, 0, localGame.die, localGame.mode)
      : [];

  const isMyTurn = !isFinished && activeTurnIndex === mySeat;
  const canRollNow = isMyTurn && activePhase === 'roll' && !rollingAnim;
  const canMoveNow = isMyTurn && activePhase === 'move' && activeLegalMoves.length > 0;

  const turnPlayerMeta = playersView[activeTurnIndex] || playersView[0];
  const turnAccentHex = turnPlayerMeta?.colorHex || '#FFFFFF';

  const winnerPlayerMeta = isFinished
    ? isOnlineGame
      ? playersView.find((p) => p.id === onlineState.winnerId)
      : playersView[localGame.winnerSeat]
    : null;

  const deriveStatusLine = () => {
    if (isFinished) {
      if (!winnerPlayerMeta) return isAr ? 'انتهى الجيم' : 'Match finished';
      const meWon = winnerPlayerMeta.seatIdx === mySeat;
      return meWon
        ? isAr
          ? 'مبروك! كسبت الجيم'
          : 'You won the match!'
        : isAr
          ? `${winnerPlayerMeta.name} كسب الجيم`
          : `${winnerPlayerMeta.name} won the match`;
    }

    if (!isOnlineGame && localGame.banner) return localGame.banner;

    if (isOnlineGame && onlineState.lastEvent) {
      const ev = onlineState.lastEvent;
      const actorName = playersView[ev.seatIdx]?.name || '';
      if (ev.type === 'triple_six' && !canMoveNow) {
        return isAr
          ? `${actorName} جاب ٣ ستات — الدور اتنقل`
          : `${actorName} rolled three 6s — turn skipped`;
      }
      if (ev.type === 'no_moves' && !canMoveNow && activePhase === 'roll' && isMyTurn) {
        return isAr
          ? `${actorName} جاب ${ev.die} (مفيش نقلة) — دورك`
          : `${actorName} rolled ${ev.die} (no move) — your turn`;
      }
    }

    if (canRollNow) return isAr ? 'دورك — ارمي الزهر' : 'Your turn — tap to roll';
    if (canMoveNow) return isAr ? 'اختار قطعة مضيئة للتحريك' : 'Tap a highlighted piece';
    return isAr ? `دور ${turnPlayerMeta?.name || ''}` : `${turnPlayerMeta?.name || 'Opponent'}'s turn`;
  };

  const boardBadgeForCount = (n) => {
    if (n <= 4) return isAr ? 'لوحة كلاسيك رباعية' : '4-Wing Classic Cross';
    if (n <= 6) return isAr ? 'نجمة سداسية (٦ أجنحة)' : '6-Wing Hex Star';
    return isAr ? 'نجمة ثمانية (٨ أجنحة)' : '8-Wing Octa Star';
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="q-modal bg-black text-white flex flex-col justify-between overflow-y-auto"
    >
      {/* Top Bar */}
      <div className="w-full max-w-[460px] mx-auto px-4 pt-[max(0.9rem,calc(env(safe-area-inset-top)+0.45rem))] pb-2 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          {screen !== 'menu' && (
            <button
              type="button"
              onClick={() => requestBackOrClose(false)}
              className="q-icon-btn"
              aria-label={isAr ? 'رجوع' : 'Back'}
            >
              <ArrowLeft className={`w-4 h-4 ${isAr ? 'rotate-180' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRules(true)}
            className="q-icon-btn"
            aria-label={isAr ? 'القوانين' : 'Rules'}
          >
            <Info className="w-4 h-4" />
          </button>
        </div>

        <div className="text-center">
          <div className="text-sm font-bold tracking-tight">
            {isAr ? 'لودو' : 'Ludo'}
          </div>
          {screen === 'game' && (
            <div className="text-[10px] text-white/40 font-medium">
              {activeMode === 'quick'
                ? isAr
                  ? `سريع · ${activeCount} لاعيبة`
                  : `Quick · ${activeCount}P`
                : isAr
                  ? `كلاسيك · ${activeCount} لاعيبة`
                  : `Classic · ${activeCount}P`}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => requestBackOrClose(true)}
          className="q-icon-btn"
          aria-label={isAr ? 'إغلاق' : 'Close'}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* ==================================================================== */}
      {/* SCREEN 1: MAIN LUDO MENU                                             */}
      {/* ==================================================================== */}
      {screen === 'menu' && (
        <div className="w-full max-w-[380px] mx-auto px-5 my-auto py-6 flex flex-col gap-6 q-fade">
          <div className="text-center flex flex-col items-center gap-2">
            <div className="w-12 h-12 rounded-2xl border border-white/15 bg-white/[0.03] flex items-center justify-center">
              <svg viewBox="0 0 28 28" className="w-6 h-6" fill="none">
                <circle cx="8.5" cy="8.5" r="3.4" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="19.5" cy="8.5" r="3.4" fill="currentColor" fillOpacity="0.85" />
                <circle cx="8.5" cy="19.5" r="3.4" fill="currentColor" fillOpacity="0.45" />
                <circle cx="19.5" cy="19.5" r="3.4" stroke="currentColor" strokeWidth="1.5" />
                <circle cx="14" cy="14" r="1.7" fill="currentColor" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold tracking-tight">
              {isAr ? 'لودو' : 'Ludo'}
            </h2>
            <p className="text-xs text-white/45">
              {isAr
                ? 'من ٢ لحد ٨ لاعيبة · لوحة بتتشكل تلقائياً على عددكم'
                : '2 to 8 players · Adaptive 4, 6 & 8-wing boards'}
            </p>
          </div>

          {/* Mode Toggle: Classic vs Quick */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl border border-white/12 bg-white/[0.02]">
            {[
              {
                id: 'classic',
                en: 'Classic · 4',
                ar: 'كلاسيك · ٤ قطع',
              },
              {
                id: 'quick',
                en: 'Quick · 2',
                ar: 'سريع · قطعتين',
              },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setGameMode(m.id)}
                className={`py-2.5 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                  gameMode === m.id
                    ? 'bg-white text-black'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                {isAr ? m.ar : m.en}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setScreen('bot_setup')}
              className="w-full rounded-2xl bg-white text-black px-5 py-4 flex items-center justify-between cursor-pointer transition-transform active:scale-[0.98]"
            >
              <div className="text-start">
                <div className="text-sm font-bold">
                  {isAr ? 'ضد البوت (٢ – ٨ لاعيبة)' : 'vs Bot (2–8 Players)'}
                </div>
                <div className="text-[11px] text-black/55 mt-0.5">
                  {isAr ? 'شغال أوفلاين ١٠٠٪' : 'Works 100% offline'}
                </div>
              </div>
              <Users className="w-4 h-4 text-black/70" />
            </button>

            <button
              type="button"
              onClick={() => {
                setPlayType('online');
                setOnlineErr('');
                setScreen('online_home');
              }}
              className="w-full rounded-2xl border border-white/15 bg-white/[0.03] hover:bg-white/[0.07] px-5 py-4 flex items-center justify-between cursor-pointer transition-all active:scale-[0.98]"
            >
              <div className="text-start">
                <div className="text-sm font-bold text-white">
                  {isAr ? 'أونلاين (٢ – ٨ لاعيبة)' : 'Play Online (2–8 Players)'}
                </div>
                <div className="text-[11px] text-white/45 mt-0.5">
                  {isAr
                    ? 'كود غرفة ٤ أرقام · QR · دعوة صحابك + بوتات'
                    : '4-digit code · QR · Friends + optional bots'}
                </div>
              </div>
              <Wifi className="w-4 h-4 text-white/65" />
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SCREEN 2: OFFLINE BOT SETUP (2..8 PLAYERS)                           */}
      {/* ==================================================================== */}
      {screen === 'bot_setup' && (
        <div className="w-full max-w-[380px] mx-auto px-5 my-auto py-5 flex flex-col gap-5 q-fade">
          <div className="text-center">
            <h3 className="text-lg font-bold">
              {isAr ? 'إعداد الماتش' : 'Match Setup'}
            </h3>
            <p className="text-[11px] text-white/45 mt-0.5">
              {boardBadgeForCount(botPlayerCount)}
            </p>
          </div>

          {/* 2..8 Player Count Selector */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
              {isAr ? 'عدد اللاعيبة' : 'Players'}
            </label>
            <div className="grid grid-cols-7 gap-1.5">
              {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setBotPlayerCount(n)}
                  className={`h-11 rounded-xl border text-sm font-bold cursor-pointer transition-all ${
                    botPlayerCount === n
                      ? 'bg-white text-black border-white'
                      : 'border-white/12 bg-white/[0.03] text-white/70 hover:border-white/35'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>

            {/* Pigment preview dots for selected count */}
            <div className="flex items-center justify-center gap-2 pt-1.5">
              {getBoardSpec(botPlayerCount).seatWings.map((w, idx) => (
                <span
                  key={idx}
                  className="w-3 h-3 rounded-full border border-black ring-1 ring-white/20"
                  style={{ backgroundColor: LUDO_PALETTE[w]?.hex }}
                  title={LUDO_PALETTE[w]?.nameEn}
                />
              ))}
            </div>
          </div>

          {/* Difficulty */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
              {isAr ? 'مستوى البوت' : 'Bot Difficulty'}
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'easy', en: 'Easy', ar: 'سهل' },
                { id: 'medium', en: 'Medium', ar: 'متوسط' },
                { id: 'hard', en: 'Hard', ar: 'صعب' },
              ].map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDifficulty(d.id)}
                  className={`py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    difficulty === d.id
                      ? 'bg-white text-black border-white'
                      : 'border-white/12 bg-white/[0.02] text-white/60 hover:text-white'
                  }`}
                >
                  {isAr ? d.ar : d.en}
                </button>
              ))}
            </div>
          </div>

          {/* Mode */}
          <div className="flex flex-col gap-2">
            <label className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
              {isAr ? 'نظام اللعب' : 'Mode'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'classic', en: 'Classic (4 home)', ar: 'كلاسيك (٤ قطع)' },
                { id: 'quick', en: 'Quick (2 home)', ar: 'سريع (قطعتين)' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setGameMode(m.id)}
                  className={`py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    gameMode === m.id
                      ? 'bg-white text-black border-white'
                      : 'border-white/12 bg-white/[0.02] text-white/60 hover:text-white'
                  }`}
                >
                  {isAr ? m.ar : m.en}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={startBotMatch}
            className="q-pill-btn w-full mt-1"
          >
            {isAr ? 'ابدأ اللعب' : 'Start Match'}
          </button>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SCREEN 3: ONLINE LOBBY (CREATE OR JOIN 2..8 PLAYER ROOM)             */}
      {/* ==================================================================== */}
      {screen === 'online_home' && (
        <div className="w-full max-w-[380px] mx-auto px-5 my-auto py-5 flex flex-col gap-5 q-fade">
          {!isSignedIn && (
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] uppercase tracking-[0.14em] text-white/45 font-semibold">
                {isAr ? 'اسمك في الجيم' : 'Your Display Name'}
              </label>
              <input
                type="text"
                value={guest.name}
                onChange={(e) => saveGuestName(e.target.value)}
                maxLength={18}
                placeholder={isAr ? 'اسمك' : 'Your name'}
                className="w-full rounded-xl bg-white/[0.04] border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-white"
              />
            </div>
          )}

          {onlineErr && (
            <div className="rounded-xl border border-white/25 bg-white/[0.05] px-3.5 py-2.5 text-xs text-white/85 text-center">
              {onlineErr}
            </div>
          )}

          {/* Join by 4-digit code or QR */}
          <div className="rounded-2xl border border-white/12 bg-white/[0.025] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80">
                {isAr ? 'دخول غرفة بكود' : 'Join with 4-Digit Code'}
              </span>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="inline-flex items-center gap-1.5 text-[11px] text-white/65 hover:text-white cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{isAr ? 'مسح QR' : 'Scan QR'}</span>
              </button>
            </div>

            {scannerOpen ? (
              <div className="rounded-xl overflow-hidden border border-white/15">
                <LocalQrScanner
                  onScan={handleQrScan}
                  onCancel={() => setScannerOpen(false)}
                />
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={4}
                  value={joinCodeInput}
                  onChange={(e) => {
                    setOnlineErr('');
                    setJoinCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  placeholder="0000"
                  className="flex-1 bg-black border border-white/20 rounded-xl px-3 py-2.5 text-center font-mono text-xl font-bold tracking-[0.28em] text-white focus:outline-none focus:border-white"
                />
                <button
                  type="button"
                  disabled={joinCodeInput.length !== 4 || onlineBusy}
                  onClick={() => handleJoinByCode(joinCodeInput)}
                  className="h-[46px] px-5 rounded-xl bg-white text-black text-xs font-bold disabled:opacity-35 cursor-pointer"
                >
                  {isAr ? 'دخول' : 'Join'}
                </button>
              </div>
            )}
          </div>

          {/* Create 2–8 Player Room */}
          <div className="rounded-2xl border border-white/12 bg-white/[0.025] p-4 flex flex-col gap-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80">
                {isAr ? 'إنشاء غرفة جديدة (٢ – ٨ لاعيبة)' : 'Create Room (2–8 Players)'}
              </span>
              <span className="text-[10px] font-mono text-white/40">MAX 8</span>
            </div>

            {isSignedIn && friends.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] text-white/45">
                  {isAr ? 'دعوة أصدقاء (اختياري):' : 'Invite friends (optional):'}
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {friends.map((fr) => {
                    const picked = selectedFriends.includes(fr.username);
                    return (
                      <button
                        key={fr.id}
                        type="button"
                        onClick={() =>
                          setSelectedFriends((prev) =>
                            picked
                              ? prev.filter((u) => u !== fr.username)
                              : prev.length < 7
                                ? [...prev, fr.username]
                                : prev
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
                          picked
                            ? 'bg-white text-black border-white font-semibold'
                            : 'border-white/15 text-white/65 hover:text-white'
                        }`}
                      >
                        {fr.name || `@${fr.username}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={onlineBusy}
              onClick={handleCreateOnlineRoom}
              className="q-pill-btn w-full"
            >
              {onlineBusy
                ? '…'
                : isAr
                  ? 'إنشاء غرفة'
                  : 'Create Room'}
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SCREEN 4: ONLINE WAITING ROOM (UP TO 8 SEATS + BOTS)                 */}
      {/* ==================================================================== */}
      {screen === 'online_waiting' && onlineState && (
        <div className="w-full max-w-[400px] mx-auto px-5 my-auto py-4 flex flex-col gap-4 q-fade">
          <div className="rounded-2xl border border-white/15 bg-white/[0.03] p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-white/45 font-semibold">
                {isAr ? 'كود الغرفة' : 'Room Code'}
              </div>
              <div className="font-mono text-3xl font-bold tracking-[0.22em] mt-0.5">
                {onlineState.joinCode}
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(onlineState.joinCode);
                  setCopiedCode(true);
                  setTimeout(() => setCopiedCode(false), 1500);
                }}
                className="mt-1.5 inline-flex items-center gap-1.5 text-[11px] text-white/60 hover:text-white cursor-pointer"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ الكود' : 'Copy code'}</span>
              </button>
            </div>

            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="Room QR"
                className="w-24 h-24 rounded-xl border border-white/15 p-1 bg-black shrink-0"
              />
            )}
          </div>

          {/* Live 2..8 Seat Roster */}
          <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-3.5 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80">
                {isAr
                  ? `اللاعيبة (${onlineState.players.length} / 8)`
                  : `Players (${onlineState.players.length} / 8)`}
              </span>
              <span className="text-[11px] text-white/45">
                {boardBadgeForCount(Math.max(2, onlineState.players.length))}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {onlineState.players.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-white/10 bg-black/60 px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.colorHex }}
                    />
                    <span className="text-xs font-medium truncate">
                      {p.name}
                      {p.id === onlineState.myId ? (isAr ? ' (أنت)' : ' (You)') : ''}
                    </span>
                  </div>
                  {p.isBot && onlineState.hostId === onlineState.myId && (
                    <button
                      type="button"
                      onClick={() =>
                        ludoApi({
                          action: 'remove_bot',
                          roomId: onlineState.id,
                          botId: p.id,
                        }).then(({ ok, data }) => ok && data?.state && setOnlineState(data.state))
                      }
                      className="text-white/40 hover:text-white cursor-pointer"
                      aria-label="Remove bot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Host Controls: Add Bot up to 8 seats + Classic/Quick toggle */}
            {onlineState.hostId === onlineState.myId && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={onlineState.players.length >= 8}
                  onClick={() =>
                    ludoApi({
                      action: 'add_bot',
                      roomId: onlineState.id,
                      difficulty: 'medium',
                    }).then(({ ok, data }) => ok && data?.state && setOnlineState(data.state))
                  }
                  className="h-8 px-3 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/10 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-35 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{isAr ? 'إضافة بوت' : 'Add Bot'}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    ludoApi({
                      action: 'set_mode',
                      roomId: onlineState.id,
                      mode: onlineState.mode === 'quick' ? 'classic' : 'quick',
                    }).then(({ ok, data }) => ok && data?.state && setOnlineState(data.state))
                  }
                  className="h-8 px-3 rounded-full border border-white/15 text-[11px] text-white/75 hover:text-white cursor-pointer"
                >
                  {onlineState.mode === 'quick'
                    ? isAr
                      ? 'النظام: سريع (٢)'
                      : 'Mode: Quick (2)'
                    : isAr
                      ? 'النظام: كلاسيك (٤)'
                      : 'Mode: Classic (4)'}
                </button>
              </div>
            )}
          </div>

          {onlineState.hostId === onlineState.myId ? (
            <button
              type="button"
              disabled={onlineState.players.length < 2 || onlineBusy}
              onClick={async () => {
                setOnlineBusy(true);
                try {
                  const { ok, data } = await ludoApi({
                    action: 'start',
                    roomId: onlineState.id,
                  });
                  if (ok && data?.state) {
                    setOnlineState(data.state);
                    setScreen('game');
                  }
                } finally {
                  setOnlineBusy(false);
                }
              }}
              className="q-pill-btn w-full"
            >
              {onlineState.players.length < 2
                ? isAr
                  ? 'مستني لاعب تاني أو ضيف بوت…'
                  : 'Waiting for 2nd player (or Add Bot)…'
                : isAr
                  ? `ابدأ الماتش (${onlineState.players.length} لاعيبة)`
                  : `Start Match (${onlineState.players.length} Players)`}
            </button>
          ) : (
            <div className="text-center text-xs text-white/50 py-2">
              {isAr ? 'في انتظار الهوست يبدأ الجيم…' : 'Waiting for host to start the match…'}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SCREEN 5: ACTIVE LUDO BOARD (2..8 PLAYERS · OFFLINE OR ONLINE)       */}
      {/* ==================================================================== */}
      {screen === 'game' && (
        <div className="w-full max-w-[460px] mx-auto px-3.5 flex-1 flex flex-col justify-between gap-2 pb-[max(0.9rem,calc(env(safe-area-inset-bottom)+0.45rem))] q-fade">
          {/* Compact 2..8 Player Roster Pills */}
          <div
            className={`grid gap-1.5 ${
              playersView.length <= 2
                ? 'grid-cols-2'
                : playersView.length === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-4'
            }`}
          >
            {playersView.map((p, idx) => {
              const isTurn = !isFinished && idx === activeTurnIndex;
              return (
                <div
                  key={p.id || idx}
                  className={`rounded-xl px-2.5 py-1.5 border flex items-center justify-between gap-1.5 transition-colors ${
                    isTurn
                      ? 'bg-white/[0.09] border-white/55'
                      : 'bg-white/[0.02] border-white/10 opacity-70'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: p.colorHex }}
                    />
                    <span className="text-[11px] font-semibold truncate">
                      {p.name}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-white/55 shrink-0">
                    {p.finished}/{goalNeeded}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Adaptive 4 / 6 / 8 Wing Geometric Board */}
          <div className="my-auto py-1">
            <LudoBoardSvg
              playerCount={activeCount}
              tokens={activeTokens}
              playersMeta={playersView}
              turnIndex={activeTurnIndex}
              mySeat={mySeat}
              legalMoves={activeLegalMoves}
              onSelectToken={(tokenIdx) => {
                if (isOnlineGame) {
                  ludoApi({
                    action: 'move',
                    roomId: onlineState.id,
                    tokenIdx,
                  }).then(({ ok, data }) => ok && data?.state && setOnlineState(data.state));
                } else {
                  handleLocalHumanMove(tokenIdx);
                }
              }}
            />
          </div>

          {/* Bottom Tactile Die & Action Dock */}
          <div className="flex flex-col items-center gap-2.5 shrink-0">
            <div
              id="ludo-status"
              className={`text-xs font-semibold tracking-tight text-center min-h-[18px] ${
                isMyTurn ? 'text-white' : 'text-white/55'
              }`}
            >
              {deriveStatusLine()}
            </div>

            {isFinished ? (
              <div className="flex items-center gap-2.5 w-full max-w-[300px]">
                <button
                  type="button"
                  onClick={() => {
                    if (isOnlineGame) {
                      ludoApi({ action: 'rematch', roomId: onlineState.id }).then(
                        ({ ok, data }) => ok && data?.state && setOnlineState(data.state)
                      );
                    } else {
                      startBotMatch();
                    }
                  }}
                  className="q-pill-btn flex-1"
                >
                  {isAr ? 'جيم تاني' : 'Play Again'}
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={!canRollNow}
                  onClick={() => {
                    if (isOnlineGame) {
                      setRollingAnim(true);
                      ludoApi({ action: 'roll', roomId: onlineState.id })
                        .then(({ ok, data }) => ok && data?.state && setOnlineState(data.state))
                        .finally(() => setTimeout(() => setRollingAnim(false), 180));
                    } else {
                      handleLocalHumanRoll();
                    }
                  }}
                  className={`h-14 px-5 rounded-2xl border flex items-center gap-3 transition-all ${
                    canRollNow
                      ? 'bg-white text-black border-white cursor-pointer active:scale-95'
                      : 'bg-white/[0.03] text-white/55 border-white/12 cursor-default'
                  }`}
                >
                  <DieFace
                    value={activeDie}
                    rolling={rollingAnim}
                    accentHex={canRollNow ? '#FFFFFF' : turnAccentHex}
                    size={36}
                  />
                  <span className="text-xs font-bold tracking-tight">
                    {canRollNow
                      ? isAr
                        ? 'ارمي الزهر'
                        : 'Roll Die'
                      : canMoveNow
                        ? isAr
                          ? `حرّك (${activeDie})`
                          : `Move (${activeDie})`
                        : activeDie
                          ? `${turnPlayerMeta?.name || ''} · ${activeDie}`
                          : isAr
                            ? 'انتظر…'
                            : 'Waiting…'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* LEAVE MATCH CONFIRMATION SHEET                                       */}
      {/* ==================================================================== */}
      {confirmExit && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-5"
          onClick={() => setConfirmExit(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[300px] rounded-3xl bg-[#0a0a0a] border border-white/15 p-5 flex flex-col gap-4 text-center q-fade"
          >
            <div className="text-sm font-bold">
              {isAr ? 'تخرج من الماتش؟' : 'Leave match?'}
            </div>
            <p className="text-xs text-white/55">
              {isAr
                ? 'لو خرجت دلوقتي الجيم الحالي هيروح.'
                : 'Your current Ludo progress will be lost.'}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="py-2.5 rounded-full border border-white/15 text-xs font-semibold text-white/80 hover:text-white cursor-pointer"
              >
                {isAr ? 'كمّل لعب' : 'Stay'}
              </button>
              <button
                type="button"
                onClick={confirmLeaveNow}
                className="py-2.5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
              >
                {isAr ? 'خروج' : 'Leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* RULES MODAL                                                          */}
      {/* ==================================================================== */}
      {showRules && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-5"
          onClick={() => setShowRules(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[340px] rounded-3xl bg-[#0a0a0a] border border-white/15 p-5 flex flex-col gap-3.5 q-fade"
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">
                {isAr ? 'قوانين اللودو (٢ – ٨ لاعيبة)' : 'Ludo Rules (2–8 Players)'}
              </span>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="q-icon-btn !w-7 !h-7"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <ul className="text-xs text-white/70 space-y-2 leading-relaxed">
              <li>
                {isAr
                  ? '• اللوحة بتتكيف تلقائياً: ٤ أجنحة (٢–٤ لاعيبة)، نجمة سداسية (٥–٦)، ونجمة ثمانية (٧–٨).'
                  : '• Adaptive board: 4-Wing Cross (2–4P), 6-Wing Hex Star (5–6P), and 8-Wing Octa Star (7–8P).'}
              </li>
              <li>
                {isAr
                  ? '• لازم تجيب ٦ عشان تخرّج قطعة من القاعدة لبداية مسارك.'
                  : '• Roll a 6 to deploy a piece from your yard onto your colored Start square.'}
              </li>
              <li>
                {isAr
                  ? '• ليك رول إضافي لما تجيب ٦، أو تاكل قطعة خصم، أو تدخّل قطعة للبيت في النص (٣ ستات ورا بعض بتلغي الدور).'
                  : '• Earn a bonus roll on a 6, capturing an opponent, or reaching the center crown (three 6s in a row skips your turn).'}
              </li>
              <li>
                {isAr
                  ? '• مربعات البداية ومربعات النجمة (✦) أمان ضد الأكل. قطعتين لنفس الخصم على مربع عادي بيعملوا سد يمنع المرور.'
                  : '• Colored Start squares and Star (✦) squares are safe. Two opponent pieces on a normal square form a blockade.'}
              </li>
              <li>
                {isAr
                  ? '• في المود الكلاسيك الفوز بتوصيل الـ ٤ قطع؛ وفي المود السريع بتبدأ بقطعة جاهزة والفوز بتوصيل قطعتين.'
                  : '• Classic wins with all 4 pieces home; Quick starts with 1 piece deployed and wins with 2 pieces home.'}
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
