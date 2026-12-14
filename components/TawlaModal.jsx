'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, ChevronLeft, Globe, RotateCcw, Undo2, X } from 'lucide-react';
import { triggerFeedback } from '@/lib/sound';
import { useOnlineRoom } from '@/lib/useOnlineRoom';
import OnlineRoomLobby from '@/components/OnlineRoomLobby';

// Classic Backgammon (Tawla - العادة) — Bot + Real-Time Online (No Same Device)

const PIP_GRID = [
  [],
  [4],
  [0, 8],
  [0, 4, 8],
  [0, 2, 6, 8],
  [0, 2, 4, 6, 8],
  [0, 2, 3, 5, 6, 8],
];

function DieFace({ value, used = false, rolling = false, inverted = false }) {
  const pips = PIP_GRID[value] || [];
  return (
    <div
      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[7px] border flex items-center justify-center transition-all duration-200 shrink-0 ${
        used
          ? 'border-white/15 bg-white/[0.03] opacity-25 scale-90'
          : inverted
            ? 'border-white bg-white text-black shadow-[0_2px_10px_rgba(255,255,255,0.18)]'
            : 'border-white/85 bg-black text-white'
      } ${rolling ? 'animate-pulse scale-95' : ''}`}
    >
      <div className="grid grid-cols-3 grid-rows-3 w-[18px] h-[18px] sm:w-[20px] sm:h-[20px] gap-[1px]">
        {Array.from({ length: 9 }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-center">
            {pips.includes(idx) && (
              <span
                className={`w-[3.5px] h-[3.5px] sm:w-[4px] sm:h-[4px] rounded-full block ${
                  inverted && !used ? 'bg-black' : 'bg-white'
                }`}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function createInitialBoard() {
  const pts = Array(24).fill(0);
  pts[23] = 2;
  pts[12] = 5;
  pts[7] = 3;
  pts[5] = 5;
  pts[0] = -2;
  pts[11] = -5;
  pts[16] = -3;
  pts[18] = -5;
  return {
    points: pts,
    bar: { w: 0, b: 0 },
    off: { w: 0, b: 0 },
  };
}

function createInitialOnlineState(matchTarget = 3, scores = { w: 0, b: 0 }) {
  return {
    board: createInitialBoard(),
    turn: 'w',
    phase: 'roll',
    rolledDice: [3, 5],
    remDice: [],
    scores,
    matchTarget,
    lastWinText: '',
  };
}

function cloneState(s) {
  return {
    points: s.points.slice(),
    bar: { ...s.bar },
    off: { ...s.off },
  };
}

function canBearOff(state, player) {
  if (player === 'w') {
    if (state.bar.w > 0) return false;
    for (let i = 6; i < 24; i++) if (state.points[i] > 0) return false;
    return true;
  } else {
    if (state.bar.b > 0) return false;
    for (let i = 0; i < 18; i++) if (state.points[i] < 0) return false;
    return true;
  }
}

function getSingleDieMoves(state, player, die) {
  const moves = [];
  const dir = player === 'w' ? -1 : 1;
  const sign = player === 'w' ? 1 : -1;

  if (state.bar[player] > 0) {
    const dest = player === 'w' ? 24 - die : die - 1;
    const targetVal = state.points[dest];
    if (targetVal * sign >= -1) {
      moves.push({ from: 'bar', to: dest, die, hit: targetVal * sign === -1 });
    }
    return moves;
  }

  const bearAllowed = canBearOff(state, player);
  let furthestHome = -1;
  if (bearAllowed) {
    if (player === 'w') {
      for (let i = 5; i >= 0; i--) {
        if (state.points[i] > 0) {
          furthestHome = i;
          break;
        }
      }
    } else {
      for (let i = 18; i < 24; i++) {
        if (state.points[i] < 0) {
          furthestHome = i;
          break;
        }
      }
    }
  }

  for (let i = 0; i < 24; i++) {
    if (state.points[i] * sign <= 0) continue;
    const dest = i + dir * die;

    if (dest >= 0 && dest < 24) {
      const targetVal = state.points[dest];
      if (targetVal * sign >= -1) {
        moves.push({ from: i, to: dest, die, hit: targetVal * sign === -1 });
      }
    } else if (bearAllowed) {
      const exact = player === 'w' ? dest === -1 : dest === 24;
      const overshoot =
        player === 'w' ? dest < -1 && i === furthestHome : dest > 24 && i === furthestHome;
      if (exact || overshoot) {
        moves.push({ from: i, to: 'off', die, hit: false });
      }
    }
  }
  return moves;
}

function applySingleMove(state, player, move) {
  const next = cloneState(state);
  const sign = player === 'w' ? 1 : -1;
  const opp = player === 'w' ? 'b' : 'w';

  if (move.from === 'bar') next.bar[player] -= 1;
  else next.points[move.from] -= sign;

  if (move.to === 'off') {
    next.off[player] += 1;
  } else {
    if (next.points[move.to] * sign === -1) {
      next.points[move.to] = 0;
      next.bar[opp] += 1;
    }
    next.points[move.to] += sign;
  }
  return next;
}

function getLegalTurnSequences(state, player, dice) {
  const results = [];
  const seenStates = new Set();

  function dfs(curState, remDice, path) {
    if (remDice.length === 0) {
      results.push({ path, finalState: curState });
      return;
    }
    const triedDice = new Set();
    let anyMoved = false;
    for (let dIdx = 0; dIdx < remDice.length; dIdx++) {
      const die = remDice[dIdx];
      if (triedDice.has(die)) continue;
      triedDice.add(die);
      const moves = getSingleDieMoves(curState, player, die);
      for (const mv of moves) {
        anyMoved = true;
        const nextState = applySingleMove(curState, player, mv);
        const nextRem = remDice.slice();
        nextRem.splice(dIdx, 1);
        const key = `${nextRem.join(',')}|${nextState.bar.w},${nextState.bar.b},${nextState.off.w},${nextState.off.b}|${nextState.points.join(',')}`;
        if (!seenStates.has(key)) {
          seenStates.add(key);
          dfs(nextState, nextRem, [...path, mv]);
        }
      }
    }
    if (!anyMoved) results.push({ path, finalState: curState });
  }

  dfs(state, dice, []);
  if (results.length === 0) return [];
  const maxLen = Math.max(...results.map((r) => r.path.length));
  let best = results.filter((r) => r.path.length === maxLen);

  if (maxLen === 1 && dice.length === 2 && dice[0] !== dice[1]) {
    const maxDieUsed = Math.max(...best.map((r) => r.path[0].die));
    best = best.filter((r) => r.path[0].die === maxDieUsed);
  }
  return best;
}

function getAllowedFirstMoves(state, player, remDice) {
  const seqs = getLegalTurnSequences(state, player, remDice);
  const map = new Map();
  for (const s of seqs) {
    if (s.path.length === 0) continue;
    const mv = s.path[0];
    const key = `${mv.from}->${mv.to}`;
    if (!map.has(key) || mv.die < map.get(key).die) map.set(key, mv);
  }
  return Array.from(map.values());
}

function calcPips(state, player) {
  let total = 0;
  if (player === 'w') {
    total += state.bar.w * 25;
    for (let i = 0; i < 24; i++) if (state.points[i] > 0) total += state.points[i] * (i + 1);
  } else {
    total += state.bar.b * 25;
    for (let i = 0; i < 24; i++) if (state.points[i] < 0) total += -state.points[i] * (24 - i);
  }
  return total;
}

function evaluateBoardForBlack(state, difficulty) {
  const bPips = calcPips(state, 'b');
  const wPips = calcPips(state, 'w');
  let score = (wPips - bPips) * 1.1;
  score += state.off.b * 26 + state.bar.w * 34 - state.bar.b * 38;

  let primeStreak = 0;
  for (let i = 0; i < 24; i++) {
    const v = state.points[i];
    if (v <= -2) {
      score += i >= 18 ? 14 : i >= 12 ? 9 : 6;
      primeStreak += 1;
      if (primeStreak >= 3) score += primeStreak * 4;
    } else {
      primeStreak = 0;
      if (v === -1) {
        let danger = state.bar.w > 0;
        for (let j = i + 1; j < 24 && !danger; j++) if (state.points[j] > 0) danger = true;
        score -= danger ? (i >= 18 ? 22 : 16) : 3;
      }
    }
  }
  if (difficulty === 'medium') score += (Math.random() - 0.5) * 14;
  return score;
}

function rollPair() {
  return [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
}

function QuadrantSpikes({ isTop, indices, validDests, selectedFrom }) {
  return (
    <svg
      viewBox="0 0 600 200"
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-none"
    >
      {indices.map((ptIdx, col) => {
        const x0 = col * 100;
        const xm = x0 + 50;
        const x1 = x0 + 100;
        const isSolid = col % 2 === (isTop ? 0 : 1);
        const isDest = validDests.has(ptIdx);
        const isSel = selectedFrom === ptIdx;
        const points = isTop
          ? `${x0 + 3},0 ${x1 - 3},0 ${xm},176`
          : `${x0 + 3},200 ${x1 - 3},200 ${xm},24`;

        return (
          <polygon
            key={ptIdx}
            points={points}
            fill={
              isDest
                ? 'rgba(255,255,255,0.22)'
                : isSel
                  ? 'rgba(255,255,255,0.13)'
                  : isSolid
                    ? 'rgba(255,255,255,0.095)'
                    : 'rgba(255,255,255,0.02)'
            }
            stroke={
              isDest
                ? 'rgba(255,255,255,0.9)'
                : isSolid
                  ? 'none'
                  : 'rgba(255,255,255,0.13)'
            }
            strokeWidth={isDest ? '2.5' : '1.2'}
          />
        );
      })}
    </svg>
  );
}

function CheckerDisc({ isWhite, count = 0, selected = false, playable = false }) {
  return (
    <div
      className={`relative w-[82%] max-w-[38px] aspect-square rounded-full flex items-center justify-center transition-transform duration-150 shrink-0 ${
        isWhite
          ? 'bg-white text-black shadow-[0_2px_6px_rgba(0,0,0,0.65)]'
          : 'bg-[#080808] text-white border-[1.75px] border-white shadow-[0_2px_6px_rgba(0,0,0,0.8)]'
      } ${
        selected
          ? 'scale-110 z-30 ring-2 ring-white ring-offset-2 ring-offset-black'
          : playable
            ? 'ring-1 ring-white/50'
            : ''
      }`}
    >
      <span
        className={`w-[64%] h-[64%] rounded-full border flex items-center justify-center ${
          isWhite ? 'border-black/15' : 'border-white/25'
        }`}
      >
        {count > 5 ? (
          <span className="text-[10px] sm:text-[11px] font-bold leading-none tabular-nums">
            {count}
          </span>
        ) : (
          <span
            className={`w-[34%] h-[34%] rounded-full ${
              isWhite ? 'bg-black/[0.06]' : 'bg-white/[0.08]'
            }`}
          />
        )}
      </span>
    </div>
  );
}

export default function TawlaModal({
  open,
  onClose,
  lang = 'ar',
  isSignedIn = false,
  friends = [],
  initialRoomId = null,
  initialJoinCode = null,
}) {
  const isAr = lang === 'ar';

  const [screen, setScreen] = useState(initialRoomId || initialJoinCode ? 'online_lobby' : 'menu');
  const [mode, setMode] = useState(initialRoomId || initialJoinCode ? 'online' : 'bot'); // 'bot' | 'online'
  const [difficulty, setDifficulty] = useState('medium');
  const [matchTarget, setMatchTarget] = useState(3);

  const [scores, setScores] = useState({ w: 0, b: 0 });
  const [board, setBoard] = useState(createInitialBoard);
  const [turn, setTurn] = useState('w');
  const [phase, setPhase] = useState('roll');
  const [rolledDice, setRolledDice] = useState([3, 5]);
  const [remDice, setRemDice] = useState([]);
  const [rolling, setRolling] = useState(false);
  const [selectedFrom, setSelectedFrom] = useState(null);
  const [turnHistory, setTurnHistory] = useState([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [exitPrompt, setExitPrompt] = useState(false);

  const botTimerRef = useRef(null);
  const passTimerRef = useRef(null);
  const lastVersionRef = useRef(0);
  const boardRef = useRef(board);
  const phaseRef = useRef(phase);
  const difficultyRef = useRef(difficulty);
  const isArRef = useRef(isAr);
  boardRef.current = board;
  phaseRef.current = phase;
  difficultyRef.current = difficulty;
  isArRef.current = isAr;

  const online = useOnlineRoom({
    gameType: 'tawla',
    open,
    active: mode === 'online',
    initialRoomId,
    initialJoinCode,
    onRoomUpdate: (r) => {
      if (r.status === 'playing' || r.status === 'ended') {
        setScreen('game');
      }
      if (r.state && r.version !== lastVersionRef.current) {
        lastVersionRef.current = r.version;
        const st = r.state;
        setBoard(st.board || createInitialBoard());
        setTurn(st.turn || 'w');
        setPhase(st.phase || 'roll');
        setRolledDice(st.rolledDice || [3, 5]);
        setRemDice(st.remDice || []);
        setScores(st.scores || { w: 0, b: 0 });
        if (st.matchTarget) setMatchTarget(st.matchTarget);
        const myColor = r.mySeat === 0 ? 'w' : 'b';
        if (st.phase === 'over') {
          setStatusMsg(st.lastWinText || (isAr ? 'انتهت الجولة' : 'Round over'));
        } else if (st.turn === myColor) {
          setStatusMsg(
            st.phase === 'roll'
              ? isAr
                ? 'دورك — ارمي الزهر'
                : 'Your turn — roll'
              : isAr
                ? 'اختار قطعة وحركها'
                : 'Select a checker'
          );
        } else {
          setStatusMsg(
            isAr
              ? `دور ${r.opponent?.name || 'الخصم'}…`
              : `${r.opponent?.name || 'Opponent'}’s turn…`
          );
        }
      }
    },
  });

  const myColor = mode === 'online' ? (online.room?.mySeat === 0 ? 'w' : 'b') : 'w';
  const isMyTurn =
    phase !== 'over' &&
    (mode === 'bot' ? turn === 'w' : online.room?.status === 'playing' && turn === myColor);

  const startBotRound = useCallback(
    (resetMatch = false) => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      if (passTimerRef.current) clearTimeout(passTimerRef.current);
      if (resetMatch) setScores({ w: 0, b: 0 });
      setBoard(createInitialBoard());
      setTurn('w');
      setPhase('roll');
      setRemDice([]);
      setSelectedFrom(null);
      setTurnHistory([]);
      setStatusMsg(isAr ? 'دورك — ارمي الزهر' : 'Your turn — roll');
    },
    [isAr]
  );

  useEffect(() => {
    if (!open) {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      if (passTimerRef.current) clearTimeout(passTimerRef.current);
      lastVersionRef.current = 0;
      setScreen('menu');
      setExitPrompt(false);
    } else if (initialRoomId || initialJoinCode) {
      setMode('online');
      setScreen('online_lobby');
    }
  }, [open, initialRoomId, initialJoinCode]);

  const allowedMoves = useMemo(() => {
    if (phase !== 'move' || remDice.length === 0 || !isMyTurn) return [];
    return getAllowedFirstMoves(board, turn, remDice);
  }, [board, turn, phase, remDice, isMyTurn]);

  const validSources = useMemo(() => {
    const set = new Set();
    allowedMoves.forEach((m) => set.add(m.from));
    return set;
  }, [allowedMoves]);

  const validDestsForSelected = useMemo(() => {
    if (selectedFrom === null) return new Map();
    const map = new Map();
    allowedMoves.filter((m) => m.from === selectedFrom).forEach((m) => map.set(m.to, m));
    return map;
  }, [allowedMoves, selectedFrom]);

  const displayedDice = useMemo(() => {
    const [d1, d2] = rolledDice;
    const total = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
    const pool = remDice.slice();
    return total.map((val, idx) => {
      const found = pool.indexOf(val);
      let used = true;
      if (phase === 'roll') used = false;
      else if (found !== -1) {
        pool.splice(found, 1);
        used = false;
      }
      return { val, used, key: `${idx}-${val}` };
    });
  }, [rolledDice, remDice, phase]);

  const pushOnlineState = useCallback(
    (nextStateObj, { nextTurnSeat, winnerSeat = null, status = 'playing' } = {}) => {
      online.sendMove({
        state: nextStateObj,
        nextTurnSeat,
        winnerSeat,
        status,
        recordWin: status === 'ended' && (nextStateObj.scores.w >= matchTarget || nextStateObj.scores.b >= matchTarget),
      });
    },
    [online, matchTarget]
  );

  const finishTurn = useCallback(
    (nextBoard, currentPlayer) => {
      const nextPlayer = currentPlayer === 'w' ? 'b' : 'w';
      setSelectedFrom(null);
      setTurnHistory([]);
      setRemDice([]);
      setTurn(nextPlayer);
      setPhase('roll');
      setBoard(nextBoard);

      if (mode === 'online') {
        const nextSeat = nextPlayer === 'w' ? 0 : 1;
        pushOnlineState(
          {
            board: nextBoard,
            turn: nextPlayer,
            phase: 'roll',
            rolledDice,
            remDice: [],
            scores,
            matchTarget,
            lastWinText: '',
          },
          { nextTurnSeat: nextSeat, status: 'playing' }
        );
        return;
      }

      setStatusMsg(
        nextPlayer === 'w'
          ? isAr
            ? 'دورك — ارمي الزهر'
            : 'Your turn — roll'
          : isAr
            ? 'دور البوت…'
            : 'Bot’s turn…'
      );
      if (nextPlayer === 'w') triggerFeedback(16, 'turn');
    },
    [mode, isAr, pushOnlineState, rolledDice, scores, matchTarget]
  );

  const checkWin = useCallback(
    (nextBoard, player) => {
      if (nextBoard.off[player] < 15) return false;
      const opp = player === 'w' ? 'b' : 'w';
      const isMars = nextBoard.off[opp] === 0;
      const pts = isMars ? 2 : 1;
      const nextScores = { ...scores, [player]: scores[player] + pts };
      const winText =
        player === myColor
          ? isAr
            ? isMars
              ? 'مكسب مارس! (+2)'
              : 'كسبت الجولة (+1)'
            : isMars
              ? 'Gammon! You win (+2)'
              : 'You win (+1)'
          : isAr
            ? isMars
              ? 'خسرت مارس (+2)'
              : 'الخصم كسب الجولة (+1)'
            : isMars
              ? 'Opponent wins gammon (+2)'
              : 'Opponent wins (+1)';

      setBoard(nextBoard);
      setPhase('over');
      setRemDice([]);
      setSelectedFrom(null);
      setTurnHistory([]);
      setScores(nextScores);
      setStatusMsg(winText);
      triggerFeedback([50, 40, 80], player === myColor ? 'win' : 'lose');

      if (mode === 'online') {
        const winSeat = player === 'w' ? 0 : 1;
        pushOnlineState(
          {
            board: nextBoard,
            turn: player,
            phase: 'over',
            rolledDice,
            remDice: [],
            scores: nextScores,
            matchTarget,
            lastWinText: winText,
          },
          { winnerSeat: winSeat, status: 'ended' }
        );
      }
      return true;
    },
    [scores, myColor, isAr, mode, pushOnlineState, rolledDice, matchTarget]
  );

  const handleRoll = useCallback(() => {
    if (phase !== 'roll' || rolling || !isMyTurn) return;

    setRolling(true);
    triggerFeedback(18, 'dice');

    setTimeout(() => {
      const [d1, d2] = rollPair();
      const diceList = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
      setRolledDice([d1, d2]);
      setRolling(false);

      const firstMoves = getAllowedFirstMoves(board, turn, diceList);
      if (firstMoves.length === 0) {
        setRemDice([]);
        setStatusMsg(isAr ? 'محبوس — الدور بيتنقل' : 'No legal moves — passing');
        if (mode === 'online') {
          const mySeat = turn === 'w' ? 0 : 1;
          pushOnlineState(
            { board, turn, phase: 'move', rolledDice: [d1, d2], remDice: [], scores, matchTarget, lastWinText: '' },
            { nextTurnSeat: mySeat }
          );
        }
        passTimerRef.current = setTimeout(() => {
          finishTurn(board, turn);
        }, 1000);
      } else {
        setRemDice(diceList);
        setPhase('move');
        setTurnHistory([]);
        if (board.bar[turn] > 0) setSelectedFrom('bar');
        else setSelectedFrom(null);
        setStatusMsg(isAr ? 'اختار قطعة وحركها' : 'Select a checker to move');
        if (mode === 'online') {
          const mySeat = turn === 'w' ? 0 : 1;
          pushOnlineState(
            { board, turn, phase: 'move', rolledDice: [d1, d2], remDice: diceList, scores, matchTarget, lastWinText: '' },
            { nextTurnSeat: mySeat }
          );
        }
      }
    }, 220);
  }, [phase, rolling, isMyTurn, board, turn, isAr, mode, pushOnlineState, scores, matchTarget, finishTurn]);

  const executeMove = useCallback(
    (move) => {
      if (phase !== 'move' || !isMyTurn) return;
      const snapshot = { board: cloneState(board), remDice: remDice.slice() };
      const nextBoard = applySingleMove(board, turn, move);
      const nextRem = remDice.slice();
      const dIdx = nextRem.indexOf(move.die);
      if (dIdx !== -1) nextRem.splice(dIdx, 1);

      triggerFeedback(move.hit ? 22 : 12, move.hit ? 'capture' : 'move');

      if (checkWin(nextBoard, turn)) return;

      setBoard(nextBoard);
      setRemDice(nextRem);
      setTurnHistory((prev) => [...prev, snapshot]);

      if (nextRem.length === 0) {
        finishTurn(nextBoard, turn);
        return;
      }

      const nextAllowed = getAllowedFirstMoves(nextBoard, turn, nextRem);
      if (nextAllowed.length === 0) {
        setSelectedFrom(null);
        setStatusMsg(isAr ? 'مفيش نقلات تانية' : 'No more moves');
        passTimerRef.current = setTimeout(() => {
          finishTurn(nextBoard, turn);
        }, 850);
      } else {
        if (nextBoard.bar[turn] > 0) setSelectedFrom('bar');
        else setSelectedFrom(null);
        if (mode === 'online') {
          const mySeat = turn === 'w' ? 0 : 1;
          pushOnlineState(
            { board: nextBoard, turn, phase: 'move', rolledDice, remDice: nextRem, scores, matchTarget, lastWinText: '' },
            { nextTurnSeat: mySeat }
          );
        }
      }
    },
    [phase, isMyTurn, board, remDice, turn, checkWin, finishTurn, isAr, mode, pushOnlineState, rolledDice, scores, matchTarget]
  );

  const handleUndo = () => {
    if (turnHistory.length === 0 || phase !== 'move' || !isMyTurn) return;
    const last = turnHistory[turnHistory.length - 1];
    setBoard(last.board);
    setRemDice(last.remDice);
    setTurnHistory((prev) => prev.slice(0, -1));
    setSelectedFrom(last.board.bar[turn] > 0 ? 'bar' : null);
    triggerFeedback(10, 'tap');
    if (mode === 'online') {
      const mySeat = turn === 'w' ? 0 : 1;
      pushOnlineState(
        { board: last.board, turn, phase: 'move', rolledDice, remDice: last.remDice, scores, matchTarget, lastWinText: '' },
        { nextTurnSeat: mySeat }
      );
    }
  };

  const handlePointClick = (idx) => {
    if (phase !== 'move' || !isMyTurn) return;
    if (selectedFrom !== null && validDestsForSelected.has(idx)) {
      executeMove(validDestsForSelected.get(idx));
      return;
    }
    if (validSources.has(idx)) {
      if (selectedFrom === idx) {
        const opts = Array.from(validDestsForSelected.values());
        if (opts.length > 0) {
          opts.sort((a, b) => b.die - a.die);
          executeMove(opts[0]);
        } else setSelectedFrom(null);
      } else {
        setSelectedFrom(idx);
        triggerFeedback(8, 'tap');
      }
    } else {
      setSelectedFrom(null);
    }
  };

  const finishTurnRef = useRef(finishTurn);
  const checkWinRef = useRef(checkWin);
  finishTurnRef.current = finishTurn;
  checkWinRef.current = checkWin;

  // Bot turn runner — depends only on [open, screen, mode, turn] so internal
  // setPhase('move') / setBoard() calls NEVER trigger cleanup and kill playStep timers!
  useEffect(() => {
    if (!open || screen !== 'game' || mode !== 'bot' || turn !== 'b') return;
    if (phaseRef.current === 'over') return;

    let cancelled = false;
    const schedule = (fn, ms) => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      botTimerRef.current = setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
    };

    schedule(() => {
      setRolling(true);
      triggerFeedback(12, 'dice');

      schedule(() => {
        const curBoard = boardRef.current;
        const [d1, d2] = rollPair();
        const diceList = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
        setRolledDice([d1, d2]);
        setRolling(false);

        const seqs = getLegalTurnSequences(curBoard, 'b', diceList);
        if (!seqs.length || seqs[0].path.length === 0) {
          setStatusMsg(isArRef.current ? 'البوت محبوس' : 'Bot blocked');
          schedule(() => finishTurnRef.current(curBoard, 'b'), 900);
          return;
        }

        const curDiff = difficultyRef.current;
        let chosen;
        if (curDiff === 'easy') {
          chosen = seqs[Math.floor(Math.random() * seqs.length)];
        } else {
          let bestScore = -Infinity;
          chosen = seqs[0];
          for (const seq of seqs) {
            const sc = evaluateBoardForBlack(seq.finalState, curDiff);
            if (sc > bestScore) {
              bestScore = sc;
              chosen = seq;
            }
          }
        }

        setPhase('move');
        setRemDice(diceList);
        setStatusMsg(isArRef.current ? 'البوت بيلعب…' : 'Bot moving…');

        let stepState = cloneState(curBoard);
        let stepDice = diceList.slice();
        const playStep = (idx) => {
          if (cancelled) return;
          if (idx >= chosen.path.length) {
            if (!checkWinRef.current(stepState, 'b')) {
              finishTurnRef.current(stepState, 'b');
            }
            return;
          }
          schedule(() => {
            const mv = chosen.path[idx];
            stepState = applySingleMove(stepState, 'b', mv);
            const di = stepDice.indexOf(mv.die);
            if (di !== -1) stepDice.splice(di, 1);
            setBoard(cloneState(stepState));
            setRemDice(stepDice.slice());
            triggerFeedback(mv.hit ? 18 : 10, mv.hit ? 'capture' : 'move');
            if (checkWinRef.current(stepState, 'b')) return;
            playStep(idx + 1);
          }, 420);
        };
        playStep(0);
      }, 300);
    }, 550);

    return () => {
      cancelled = true;
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
  }, [open, screen, mode, turn]);

  if (!open) return null;

  const wPips = calcPips(board, 'w');
  const bPips = calcPips(board, 'b');
  const isMatchOver = scores.w >= matchTarget || scores.b >= matchTarget;
  const canHumanRoll = phase === 'roll' && isMyTurn;

  const whiteLabel =
    mode === 'online'
      ? online.room?.mySeat === 0
        ? isAr
          ? 'أنت (أبيض)'
          : 'You (White)'
        : online.room?.opponent?.name || (isAr ? 'أبيض' : 'White')
      : isAr
        ? 'أنت'
        : 'You';

  const blackLabel =
    mode === 'online'
      ? online.room?.mySeat === 1
        ? isAr
          ? 'أنت (أسود)'
          : 'You (Black)'
        : online.room?.opponent?.name || (isAr ? 'أسود' : 'Black')
      : isAr
        ? 'البوت'
        : 'Bot';

  const renderHalfColumn = (indices, isTop) => (
    <div className="relative flex-1 h-full flex">
      <QuadrantSpikes
        isTop={isTop}
        indices={indices}
        validDests={validDestsForSelected}
        selectedFrom={selectedFrom}
      />
      {indices.map((ptIdx) => {
        const val = board.points[ptIdx];
        const count = Math.abs(val);
        const isWhite = val > 0;
        const isSource = validSources.has(ptIdx);
        const isSelected = selectedFrom === ptIdx;
        const isDest = validDestsForSelected.has(ptIdx);
        const visibleCount = Math.min(count, 5);
        const overlap =
          visibleCount >= 5
            ? '-my-[5px] sm:-my-[4px]'
            : visibleCount === 4
              ? '-my-[2px]'
              : 'my-[0.5px]';

        return (
          <button
            key={ptIdx}
            type="button"
            onClick={() => handlePointClick(ptIdx)}
            aria-label={`Point ${ptIdx + 1}`}
            className={`relative z-10 flex-1 h-full flex ${
              isTop ? 'flex-col justify-start pt-1.5' : 'flex-col-reverse justify-start pb-1.5'
            } items-center cursor-pointer focus:outline-none`}
          >
            {isSource && selectedFrom === null && (
              <span
                className={`absolute ${
                  isTop ? 'top-0' : 'bottom-0'
                } inset-x-[22%] h-[2px] rounded-full bg-white/80 pointer-events-none`}
              />
            )}
            {Array.from({ length: visibleCount }).map((_, ci) => {
              const isTopChecker = ci === visibleCount - 1;
              return (
                <div key={ci} className={`w-full flex justify-center ${ci > 0 ? overlap : ''}`}>
                  <CheckerDisc
                    isWhite={isWhite}
                    count={isTopChecker ? count : 0}
                    selected={isSelected && isTopChecker}
                    playable={isSource && selectedFrom === null && isTopChecker}
                  />
                </div>
              );
            })}
            {isDest && (
              <div className="w-full flex justify-center mt-1 mb-1">
                <span className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full bg-white q-pulse-ring block" />
              </div>
            )}
          </button>
        );
      })}
    </div>
  );

  const rulesSelector = (
    <div className="w-full">
      <div className="q-seg">
        <button
          type="button"
          className={`q-seg-btn ${matchTarget === 1 ? 'active' : ''}`}
          onClick={() => setMatchTarget(1)}
        >
          {isAr ? 'جولة واحدة' : '1 Game'}
        </button>
        <button
          type="button"
          className={`q-seg-btn ${matchTarget === 3 ? 'active' : ''}`}
          onClick={() => setMatchTarget(3)}
        >
          {isAr ? 'عشرة من 3' : 'Match to 3'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="q-modal" role="dialog" aria-modal="true" aria-label="Tawla">
      {/* Top Bar */}
      <div className="relative flex items-center justify-between px-4 h-12 shrink-0">
        {screen === 'bot_setup' || screen === 'online_lobby' ? (
          <button
            type="button"
            className="q-icon-btn"
            onClick={() => {
              if (screen === 'online_lobby') online.leaveRoom();
              setScreen('menu');
            }}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : screen === 'game' ? (
          <button
            type="button"
            className="q-icon-btn"
            onClick={handleUndo}
            disabled={turnHistory.length === 0 || phase !== 'move' || !isMyTurn}
            style={{ opacity: turnHistory.length === 0 || phase !== 'move' || !isMyTurn ? 0.22 : 1 }}
            aria-label="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
        ) : (
          <div className="w-9" />
        )}

        {screen === 'game' && (
          <div className="text-xs text-white/55 font-medium tracking-tight tabular-nums">
            <span className={turn === 'w' ? 'text-white font-semibold' : ''}>
              {whiteLabel} {scores.w}
            </span>
            <span className="mx-2 opacity-30">·</span>
            <span className={turn === 'b' ? 'text-white font-semibold' : ''}>
              {blackLabel} {scores.b}
            </span>
            <span className="mx-2 opacity-30">·</span>
            <span className="opacity-55">
              {isAr ? `إلى ${matchTarget}` : `to ${matchTarget}`}
            </span>
          </div>
        )}

        <button
          type="button"
          className="q-icon-btn"
          onClick={() => (screen === 'game' ? setExitPrompt(true) : onClose())}
          aria-label="Close Tawla"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Menu (Bot or Online ONLY — No Same Device) */}
      {screen === 'menu' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-3 text-center q-fade">
            <div className="mb-3">
              <div className="text-3xl font-bold tracking-tight">
                {isAr ? 'الطاولة' : 'Tawla'}
              </div>
              <p className="text-xs text-white/45 mt-1">
                {isAr ? 'طاولة عادة' : 'Classic Backgammon'}
              </p>
            </div>

            <button
              type="button"
              className="q-card-btn"
              onClick={() => {
                setMode('bot');
                setScreen('bot_setup');
              }}
            >
              <div className="flex items-center gap-3.5 text-left">
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                  <Bot className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-semibold">{isAr ? 'ضد البوت' : 'vs Bot'}</div>
                  <div className="text-xs text-white/45">
                    {isAr ? 'أوفلاين · سهل، متوسط أو صعب' : 'Offline · Easy, Medium or Hard'}
                  </div>
                </div>
              </div>
              <span className="text-white/35 text-sm">→</span>
            </button>

            <button
              type="button"
              className="q-card-btn"
              onClick={() => {
                setMode('online');
                setScreen('online_lobby');
              }}
            >
              <div className="flex items-center gap-3.5 text-left">
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm font-semibold">{isAr ? 'أونلاين مع صاحبك' : 'Play Online'}</div>
                  <div className="text-xs text-white/45">
                    {isAr ? 'دعوة صديق أو كود غرفة و QR' : 'Friend invite or 4-digit code & QR'}
                  </div>
                </div>
              </div>
              <span className="text-white/35 text-sm">→</span>
            </button>
          </div>
        </div>
      )}

      {/* Bot Difficulty */}
      {screen === 'bot_setup' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-2.5 text-center q-fade">
            <div className="mb-2">
              <div className="text-xl font-bold">{isAr ? 'مستوى البوت' : 'Difficulty'}</div>
            </div>
            {[
              { id: 'easy', en: 'Easy', ar: 'سهل', descEn: 'Casual play', descAr: 'لعب خفيف' },
              { id: 'medium', en: 'Medium', ar: 'متوسط', descEn: 'Balanced', descAr: 'متوازن' },
              { id: 'hard', en: 'Hard', ar: 'صعب', descEn: 'Strategic', descAr: 'استراتيجي' },
            ].map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                className={`q-card-btn ${difficulty === lvl.id ? 'selected' : ''}`}
                onClick={() => setDifficulty(lvl.id)}
              >
                <div className="text-left">
                  <div className="text-sm font-semibold">{isAr ? lvl.ar : lvl.en}</div>
                  <div className="text-xs text-white/45">{isAr ? lvl.descAr : lvl.descEn}</div>
                </div>
                {difficulty === lvl.id && <Check className="w-4 h-4" />}
              </button>
            ))}

            <div className="mt-1">{rulesSelector}</div>

            <button
              type="button"
              className="q-pill-btn w-full mt-2"
              onClick={() => {
                startBotRound(true);
                setScreen('game');
              }}
            >
              {isAr ? 'ابدأ اللعب' : 'Start Match'}
            </button>
          </div>
        </div>
      )}

      {/* Online Lobby */}
      {screen === 'online_lobby' && (
        <OnlineRoomLobby
          gameType="tawla"
          title={isAr ? 'الطاولة' : 'Tawla'}
          lang={lang}
          isSignedIn={isSignedIn}
          friends={friends}
          online={online}
          rulesBar={rulesSelector}
          onCreateRoom={(inviteUsername) =>
            online.createRoom({
              options: { matchTarget },
              initialState: createInitialOnlineState(matchTarget),
              inviteUsername,
            })
          }
        />
      )}

      {/* Active Game Board */}
      {screen === 'game' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-3 sm:px-6 pb-5 min-h-0">
          {/* Top Pip Bar */}
          <div className="w-full max-w-[740px] flex items-center justify-between text-[11px] text-white/45 px-1">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-black border border-white inline-block" />
              <span className={turn === 'b' && phase !== 'over' ? 'text-white font-semibold' : ''}>
                {blackLabel}
              </span>
            </div>
            <span className="tabular-nums opacity-60">{bPips} pips</span>
          </div>

          {/* Sculpted Monochrome Case Frame */}
          <div
            dir="ltr"
            className="w-full max-w-[740px] aspect-[1.3/1] sm:aspect-[1.36/1] max-h-[58dvh] sm:max-h-[62dvh] rounded-[20px] sm:rounded-[22px] border border-white/25 bg-[#050505] p-1.5 sm:p-2.5 shadow-[0_24px_80px_rgba(0,0,0,0.9)] flex"
          >
            <div className="flex-1 rounded-[13px] sm:rounded-[14px] border border-white/15 bg-black flex overflow-hidden relative">
              <div className="flex-1 flex flex-col relative">
                <div className="flex-1 flex">{renderHalfColumn([12, 13, 14, 15, 16, 17], true)}</div>
                <div className="flex-1 flex">{renderHalfColumn([11, 10, 9, 8, 7, 6], false)}</div>
              </div>

              <button
                type="button"
                onClick={() => handlePointClick('bar')}
                aria-label="Center Bar"
                className={`w-7 sm:w-10 border-x border-white/18 bg-[#080808] flex flex-col items-center justify-between py-3 relative cursor-pointer transition-colors ${
                  selectedFrom === 'bar' ? 'bg-white/12' : ''
                }`}
              >
                <span className="w-2.5 sm:w-3 h-[2px] rounded-full bg-white/25" />
                <div className="flex flex-col items-center justify-center gap-2.5 my-auto">
                  {board.bar.b > 0 && (
                    <div
                      className={`w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-black border-2 border-white text-[9px] sm:text-[10px] font-bold flex items-center justify-center ${
                        turn === 'b' && validSources.has('bar') ? 'q-pulse-ring' : ''
                      }`}
                    >
                      {board.bar.b}
                    </div>
                  )}
                  {board.bar.w > 0 && (
                    <div
                      className={`w-5 h-5 sm:w-7 sm:h-7 rounded-full bg-white text-black text-[9px] sm:text-[10px] font-bold flex items-center justify-center ${
                        turn === 'w' && validSources.has('bar') ? 'q-pulse-ring' : ''
                      }`}
                    >
                      {board.bar.w}
                    </div>
                  )}
                </div>
                <span className="w-2.5 sm:w-3 h-[2px] rounded-full bg-white/25" />
              </button>

              <div className="flex-1 flex flex-col relative">
                <div className="flex-1 flex">{renderHalfColumn([18, 19, 20, 21, 22, 23], true)}</div>
                <div className="flex-1 flex">{renderHalfColumn([5, 4, 3, 2, 1, 0], false)}</div>
              </div>

              <div className="w-8 sm:w-10 border-l border-white/15 bg-[#060606] flex flex-col">
                <button
                  type="button"
                  onClick={() => {
                    if (turn === 'b' && validDestsForSelected.has('off')) {
                      executeMove(validDestsForSelected.get('off'));
                    }
                  }}
                  className={`flex-1 flex flex-col items-center justify-start p-1.5 gap-[3px] transition-colors ${
                    turn === 'b' && validDestsForSelected.has('off') ? 'bg-white/20 cursor-pointer' : ''
                  }`}
                >
                  <span className="text-[9px] font-mono text-white/35 mb-0.5 tabular-nums">
                    {board.off.b}
                  </span>
                  {Array.from({ length: board.off.b }).map((_, i) => (
                    <span key={i} className="w-full h-[4px] rounded-[2px] border border-white/80 bg-black" />
                  ))}
                </button>
                <div className="h-px bg-white/12 w-full" />
                <button
                  type="button"
                  onClick={() => {
                    if (turn === 'w' && validDestsForSelected.has('off')) {
                      executeMove(validDestsForSelected.get('off'));
                    }
                  }}
                  className={`flex-1 flex flex-col-reverse items-center justify-start p-1.5 gap-[3px] transition-colors ${
                    turn === 'w' && validDestsForSelected.has('off') ? 'bg-white/20 cursor-pointer' : ''
                  }`}
                >
                  <span className="text-[9px] font-mono text-white/35 mt-0.5 tabular-nums">
                    {board.off.w}
                  </span>
                  {Array.from({ length: board.off.w }).map((_, i) => (
                    <span key={i} className="w-full h-[4px] rounded-[2px] bg-white" />
                  ))}
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Pip Bar */}
          <div className="w-full max-w-[740px] flex items-center justify-between text-[11px] text-white/45 px-1">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-white inline-block" />
              <span className={turn === 'w' && phase !== 'over' ? 'text-white font-semibold' : ''}>
                {whiteLabel}
              </span>
            </div>
            <span className="tabular-nums opacity-60">{wPips} pips</span>
          </div>

          {/* External Compact Responsive Dice & Controls Bar */}
          <div className="w-full max-w-[740px] flex flex-col items-center gap-2 pt-1 min-h-[64px] justify-center">
            <div className="text-[11px] sm:text-xs font-medium text-white/60 text-center">
              {online.room?.status === 'cancelled'
                ? isAr
                  ? 'الخصم غادر الغرفة'
                  : 'Opponent left the match'
                : statusMsg}
            </div>

            <div className="flex items-center justify-center gap-2 min-h-[38px]">
              {online.room?.status === 'cancelled' ? (
                <button
                  type="button"
                  className="q-pill-btn ghost !h-9 !px-5 !text-xs"
                  onClick={() => {
                    online.leaveRoom();
                    setScreen('menu');
                  }}
                >
                  {isAr ? 'القائمة' : 'Back to Menu'}
                </button>
              ) : phase === 'over' ? (
                <button
                  type="button"
                  className="q-pill-btn !h-9 !px-5 !text-xs"
                  onClick={() => {
                    if (mode === 'online') {
                      online.rematch({
                        initialState: createInitialOnlineState(
                          matchTarget,
                          isMatchOver ? { w: 0, b: 0 } : scores
                        ),
                        startSeat: 0,
                      });
                    } else {
                      startBotRound(isMatchOver);
                    }
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {isMatchOver
                      ? isAr
                        ? 'ماتش جديد'
                        : 'New Match'
                      : isAr
                        ? 'الجولة الجاية'
                        : 'Next Round'}
                  </span>
                </button>
              ) : canHumanRoll ? (
                <button
                  type="button"
                  onClick={handleRoll}
                  disabled={rolling}
                  className="q-pill-btn !h-9 !px-5 !text-xs"
                >
                  {isAr ? 'ارمي الزهر' : 'Roll Dice'}
                </button>
              ) : (
                <div
                  dir="ltr"
                  className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 py-1.5 rounded-2xl border border-white/12 bg-white/[0.03]"
                >
                  {displayedDice.map((d) => (
                    <DieFace
                      key={d.key}
                      value={d.val}
                      used={d.used}
                      rolling={rolling}
                      inverted={turn === 'w'}
                    />
                  ))}
                </div>
              )}
            </div>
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
            <div className="text-sm font-semibold mb-1">
              {isAr ? 'تطلع من الدور؟' : 'Leave match?'}
            </div>
            {mode === 'bot' && (
              <button
                type="button"
                className="q-pill-btn !h-10 !text-sm"
                onClick={() => {
                  setExitPrompt(false);
                  startBotRound(true);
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
                if (mode === 'online') online.leaveRoom();
                setScreen('menu');
              }}
            >
              {isAr ? 'القائمة' : 'Back to Menu'}
            </button>
            <button
              type="button"
              className="q-pill-btn ghost !h-10 !text-sm !border-transparent text-white/75"
              onClick={() => {
                setExitPrompt(false);
                if (mode === 'online') online.leaveRoom();
                onClose();
              }}
            >
              {isAr ? 'خروج' : 'Exit Game'}
            </button>
            <button
              type="button"
              className="text-xs text-white/45 py-1.5 cursor-pointer"
              onClick={() => setExitPrompt(false)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
