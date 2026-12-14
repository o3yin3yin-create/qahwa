'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, ChevronLeft, Globe, Infinity as InfinityIcon, RotateCcw, X } from 'lucide-react';
import { triggerFeedback } from '@/lib/sound';
import { useOnlineRoom } from '@/lib/useOnlineRoom';
import OnlineRoomLobby from '@/components/OnlineRoomLobby';

// XO & XO Infinity — Bot + Real-Time Online (No Same Device)

const WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function checkWinner(board) {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return { winner: board[a], line };
  }
  return null;
}

function buildBoardFromQueues(xQueue, oQueue) {
  const b = Array(9).fill(null);
  xQueue.forEach((idx) => { b[idx] = 'X'; });
  oQueue.forEach((idx) => { b[idx] = 'O'; });
  return b;
}

function createOnlineXoState(variant = 'infinity', scores = { X: 0, O: 0 }) {
  return { xQueue: [], oQueue: [], turn: 'X', variant, scores, result: null };
}

function pickBotXoMove(xQueue, oQueue, isInfinity, difficulty) {
  const board = buildBoardFromQueues(xQueue, oQueue);
  const empty = [];
  for (let i = 0; i < 9; i++) if (!board[i]) empty.push(i);
  if (!empty.length) return null;
  if (difficulty === 'easy') return empty[Math.floor(Math.random() * empty.length)];

  const simulate = (xq, oq, turn, idx) => {
    const nx = xq.slice(), no = oq.slice();
    if (turn === 'X') { if (isInfinity && nx.length >= 3) nx.shift(); nx.push(idx); }
    else { if (isInfinity && no.length >= 3) no.shift(); no.push(idx); }
    return [nx, no];
  };

  for (const idx of empty) {
    const [nx, no] = simulate(xQueue, oQueue, 'O', idx);
    if (checkWinner(buildBoardFromQueues(nx, no))?.winner === 'O') return idx;
  }
  for (const idx of empty) {
    const [nx, no] = simulate(xQueue, oQueue, 'X', idx);
    if (checkWinner(buildBoardFromQueues(nx, no))?.winner === 'X') return idx;
  }
  if (difficulty === 'medium') return !board[4] ? 4 : empty[Math.floor(Math.random() * empty.length)];

  const maxDepth = isInfinity ? 5 : 9;
  function mm(xq, oq, turn, depth, alpha, beta) {
    const b = buildBoardFromQueues(xq, oq);
    const w = checkWinner(b);
    if (w) return w.winner === 'O' ? 100 - depth : depth - 100;
    const emp = [];
    for (let i = 0; i < 9; i++) if (!b[i]) emp.push(i);
    if (!emp.length || depth >= maxDepth) return 0;
    if (turn === 'O') {
      let best = -Infinity;
      for (const idx of emp) {
        const [nx, no] = simulate(xq, oq, 'O', idx);
        const val = mm(nx, no, 'X', depth + 1, alpha, beta);
        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (const idx of emp) {
        const [nx, no] = simulate(xq, oq, 'X', idx);
        const val = mm(nx, no, 'O', depth + 1, alpha, beta);
        if (val < best) best = val;
        if (best < beta) beta = best;
        if (beta <= alpha) break;
      }
      return best;
    }
  }

  let bestIdx = empty[0], bestScore = -Infinity;
  for (const idx of empty) {
    const [nx, no] = simulate(xQueue, oQueue, 'O', idx);
    const sc = mm(nx, no, 'X', 0, -Infinity, Infinity);
    if (sc > bestScore) { bestScore = sc; bestIdx = idx; }
  }
  return bestIdx;
}

export default function XoModal({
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
  const [mode, setMode] = useState(initialRoomId || initialJoinCode ? 'online' : 'bot');
  const [variant, setVariant] = useState('infinity');
  const [difficulty, setDifficulty] = useState('hard');

  const [xQueue, setXQueue] = useState([]);
  const [oQueue, setOQueue] = useState([]);
  const [turn, setTurn] = useState('X');
  const [scores, setScores] = useState({ X: 0, O: 0 });
  const [result, setResult] = useState(null);
  const [confirmExit, setConfirmExit] = useState(null); // null | 'back' | 'close'

  const botTimerRef = useRef(null);
  const lastVersionRef = useRef(0);

  const online = useOnlineRoom({
    gameType: 'xo',
    open,
    active: mode === 'online',
    initialRoomId,
    initialJoinCode,
    onRoomUpdate: (r) => {
      if (r.status === 'playing' || r.status === 'ended') setScreen('game');
      if (r.state && r.version !== lastVersionRef.current) {
        lastVersionRef.current = r.version;
        setXQueue(r.state.xQueue || []);
        setOQueue(r.state.oQueue || []);
        setTurn(r.state.turn || 'X');
        if (r.state.variant) setVariant(r.state.variant);
        setScores(r.state.scores || { X: 0, O: 0 });
        setResult(r.state.result || null);
      }
    },
  });

  const resetBotRound = useCallback((resetScores = false) => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    setXQueue([]);
    setOQueue([]);
    setTurn('X');
    setResult(null);
    if (resetScores) setScores({ X: 0, O: 0 });
  }, []);

  useEffect(() => {
    if (!open) {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      lastVersionRef.current = 0;
      setConfirmExit(null);
      setScreen('menu');
    } else if (initialRoomId || initialJoinCode) {
      setMode('online');
      setScreen('online_lobby');
    }
  }, [open, initialRoomId, initialJoinCode]);

  const myMark = mode === 'online' ? (online.room?.mySeat === 0 ? 'X' : 'O') : 'X';
  const isMyTurn = !result && (mode === 'bot' ? turn === 'X' : online.room?.status === 'playing' && turn === myMark);
  const board = buildBoardFromQueues(xQueue, oQueue);
  const isInfinity = variant === 'infinity';

  const expiringIdx =
    !result && isInfinity
      ? turn === 'X' && xQueue.length >= 3
        ? xQueue[0]
        : turn === 'O' && oQueue.length >= 3
          ? oQueue[0]
          : -1
      : -1;

  const playCell = useCallback(
    (idx, who, fromBot = false) => {
      if (result) return;
      const curBoard = buildBoardFromQueues(xQueue, oQueue);
      if (curBoard[idx]) return;

      const nx = xQueue.slice(), no = oQueue.slice();
      if (who === 'X') { if (isInfinity && nx.length >= 3) nx.shift(); nx.push(idx); }
      else { if (isInfinity && no.length >= 3) no.shift(); no.push(idx); }

      const nextBoard = buildBoardFromQueues(nx, no);
      const win = checkWinner(nextBoard);
      let nextResult = null;
      let nextScores = { ...scores };
      let nextTurn = who === 'X' ? 'O' : 'X';

      if (win) {
        nextResult = win;
        nextScores[win.winner] = (nextScores[win.winner] || 0) + 1;
        triggerFeedback([45, 35, 70], win.winner === myMark ? 'win' : 'lose');
      } else if (!isInfinity && nx.length + no.length >= 9) {
        nextResult = { draw: true };
        triggerFeedback(20, 'turn');
      } else {
        triggerFeedback(10, 'move');
      }

      setXQueue(nx);
      setOQueue(no);
      setScores(nextScores);
      setResult(nextResult);
      if (!nextResult) setTurn(nextTurn);

      if (mode === 'online' && !fromBot) {
        online.sendMove({
          state: { xQueue: nx, oQueue: no, turn: nextTurn, variant, scores: nextScores, result: nextResult },
          nextTurnSeat: nextTurn === 'X' ? 0 : 1,
          winnerSeat: win ? (win.winner === 'X' ? 0 : 1) : null,
          status: nextResult ? 'ended' : 'playing',
        });
      }
    },
    [result, xQueue, oQueue, isInfinity, scores, myMark, mode, online, variant]
  );

  useEffect(() => {
    if (!open || screen !== 'game' || mode !== 'bot' || result || turn !== 'O') return;
    botTimerRef.current = setTimeout(() => {
      const idx = pickBotXoMove(xQueue, oQueue, isInfinity, difficulty);
      if (idx !== null) playCell(idx, 'O', true);
    }, 420);
    return () => { if (botTimerRef.current) clearTimeout(botTimerRef.current); };
  }, [open, screen, mode, result, turn, xQueue, oQueue, isInfinity, difficulty, playCell]);

  if (!open) return null;

  const oppName = mode === 'online' ? online.room?.opponent?.name || (isAr ? 'الخصم' : 'Opponent') : isAr ? 'البوت' : 'Bot';
  const hasMatchProgress =
    screen === 'game' &&
    (xQueue.length > 0 ||
      oQueue.length > 0 ||
      scores.X > 0 ||
      scores.O > 0 ||
      (mode === 'online' && online.room?.status === 'playing'));

  const diffLabel =
    difficulty === 'easy'
      ? isAr
        ? 'سهل'
        : 'Easy'
      : difficulty === 'medium'
        ? isAr
          ? 'متوسط'
          : 'Medium'
        : isAr
          ? 'صعب'
          : 'Hard';

  const requestExit = (target) => {
    if (hasMatchProgress) {
      setConfirmExit(target);
      return;
    }
    if (mode === 'online') online.leaveRoom();
    if (target === 'close') onClose();
    else setScreen('menu');
  };

  const variantSeg = (
    <div className="q-seg w-full">
      <button
        type="button"
        className={`q-seg-btn flex items-center justify-center gap-1.5 ${variant === 'infinity' ? 'active' : ''}`}
        onClick={() => setVariant('infinity')}
      >
        <InfinityIcon className="w-3.5 h-3.5" />
        <span>{isAr ? 'لا نهائي (3)' : 'Infinity (3)'}</span>
      </button>
      <button
        type="button"
        className={`q-seg-btn ${variant === 'classic' ? 'active' : ''}`}
        onClick={() => setVariant('classic')}
      >
        {isAr ? 'كلاسيك' : 'Classic'}
      </button>
    </div>
  );

  return (
    <div className="q-modal" role="dialog" aria-modal="true" aria-label="XO">
      <div className="relative flex items-center justify-between px-4 h-12 shrink-0">
        {screen === 'online_lobby' || screen === 'game' ? (
          <button
            type="button"
            className="q-icon-btn"
            onClick={() => requestExit('back')}
            aria-label="Back"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        ) : (
          <div className="w-9" />
        )}

        {screen === 'game' && (
          <div className="text-xs text-white/60 font-medium">
            X {scores.X}
            <span className="mx-2 opacity-35">·</span>
            O {scores.O}
            {isInfinity && (
              <>
                <span className="mx-2 opacity-35">·</span>
                <span className="opacity-70">{isAr ? 'لا نهائي' : 'Infinity'}</span>
              </>
            )}
            {mode === 'bot' && (
              <>
                <span className="mx-2 opacity-35">·</span>
                <span className="opacity-70">{diffLabel}</span>
              </>
            )}
          </div>
        )}

        <button
          type="button"
          className="q-icon-btn"
          onClick={() => requestExit('close')}
          aria-label="Close XO"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Menu (Bot or Online ONLY) */}
      {screen === 'menu' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-3 text-center q-fade">
            <div className="mb-2">
              <div className="text-3xl font-bold tracking-tight">{isAr ? 'إكس أو' : 'XO'}</div>
              <p className="text-xs text-white/45 mt-1">
                {isAr ? 'كلاسيك أو الوضع اللانهائي بـ 3 علامات' : 'Classic or 3-mark Infinity mode'}
              </p>
            </div>

            {variantSeg}

            <div className="q-seg !grid-cols-3 w-full" role="group" aria-label="Bot difficulty">
              {['easy', 'medium', 'hard'].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setDifficulty(lvl)}
                  className={`q-seg-btn ${difficulty === lvl ? 'active' : ''}`}
                >
                  {lvl === 'easy'
                    ? isAr
                      ? 'سهل'
                      : 'Easy'
                    : lvl === 'medium'
                      ? isAr
                        ? 'متوسط'
                        : 'Medium'
                      : isAr
                        ? 'صعب'
                        : 'Hard'}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="q-card-btn"
              onClick={() => {
                setMode('bot');
                resetBotRound(true);
                setScreen('game');
              }}
            >
              <div className="flex items-center gap-3.5 text-left">
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center"><Bot className="w-5 h-5" /></div>
                <div>
                  <div className="text-sm font-semibold">{isAr ? 'ضد البوت' : 'vs Bot'}</div>
                  <div className="text-xs text-white/45">{isAr ? 'أوفلاين · ذكاء اصطناعي' : 'Offline · Minimax AI'}</div>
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
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center"><Globe className="w-5 h-5" /></div>
                <div>
                  <div className="text-sm font-semibold">{isAr ? 'أونلاين مع صاحبك' : 'Play Online'}</div>
                  <div className="text-xs text-white/45">{isAr ? 'دعوة صديق أو كود غرفة و QR' : 'Friend invite or 4-digit code & QR'}</div>
                </div>
              </div>
              <span className="text-white/35 text-sm">→</span>
            </button>
          </div>
        </div>
      )}

      {/* Online Lobby */}
      {screen === 'online_lobby' && (
        <OnlineRoomLobby
          gameType="xo"
          title={isAr ? 'إكس أو' : 'XO'}
          lang={lang}
          isSignedIn={isSignedIn}
          friends={friends}
          online={online}
          rulesBar={variantSeg}
          onCreateRoom={(inviteUsername) =>
            online.createRoom({
              options: { variant },
              initialState: createOnlineXoState(variant),
              inviteUsername,
            })
          }
        />
      )}

      {/* Active Board */}
      {screen === 'game' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-7 px-5 pb-6">
          <div dir="ltr" className="w-full max-w-[310px] aspect-square grid grid-cols-3 grid-rows-3 gap-2.5">
            {board.map((cell, idx) => {
              const isWinCell = result?.line?.includes(idx);
              const isExpiring = idx === expiringIdx;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => { if (isMyTurn) playCell(idx, turn); }}
                  className={`rounded-2xl border flex items-center justify-center cursor-pointer transition-all duration-150 ${
                    isWinCell
                      ? 'bg-white text-black border-white scale-[1.03]'
                      : 'bg-white/[0.04] border-white/15 hover:bg-white/[0.08] active:scale-95'
                  }`}
                >
                  {cell === 'X' && (
                    <svg viewBox="0 0 48 48" className={`w-12 h-12 transition-opacity ${isExpiring ? 'opacity-25 animate-pulse' : 'opacity-100'}`}>
                      <line x1="12" y1="12" x2="36" y2="36" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
                      <line x1="36" y1="12" x2="12" y2="36" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
                    </svg>
                  )}
                  {cell === 'O' && (
                    <svg viewBox="0 0 48 48" className={`w-12 h-12 transition-opacity ${isExpiring ? 'opacity-25 animate-pulse' : 'opacity-100'}`}>
                      <circle cx="24" cy="24" r="13" fill="none" stroke="currentColor" strokeWidth="4.5" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-center gap-3 min-h-[76px]">
            <div className="text-xs font-medium text-white/80">
              {online.room?.status === 'cancelled'
                ? isAr ? 'الخصم غادر الغرفة' : 'Opponent left'
                : result?.draw
                  ? isAr ? 'تعادل!' : 'Draw!'
                  : result?.winner
                    ? result.winner === myMark
                      ? isAr ? 'أنت كسبت!' : 'You win!'
                      : isAr ? `${oppName} كسب` : `${oppName} wins`
                    : isMyTurn
                      ? isAr ? `دورك (${myMark})` : `Your turn (${myMark})`
                      : isAr ? `دور ${oppName}…` : `${oppName}’s turn…`}
            </div>

            {online.room?.status === 'cancelled' ? (
              <button type="button" className="q-pill-btn ghost !h-9 !text-xs" onClick={() => { online.leaveRoom(); setScreen('menu'); }}>
                {isAr ? 'القائمة' : 'Back to Menu'}
              </button>
            ) : result ? (
              <button
                type="button"
                className="q-pill-btn !h-10 !text-sm"
                onClick={() => {
                  if (mode === 'online') {
                    online.rematch({
                      initialState: createOnlineXoState(variant, scores),
                      startSeat: 0,
                    });
                  } else {
                    resetBotRound(false);
                  }
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'دور جديد' : 'Next Round'}</span>
              </button>
            ) : null}
          </div>
        </div>
      )}
      {/* Leave Match Confirmation Sheet */}
      {confirmExit && (
        <div
          className="fixed inset-0 z-[20050] bg-black/80 flex items-center justify-center p-6"
          onClick={() => setConfirmExit(null)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-[#0e0e0e] border border-white/15 p-5 flex flex-col gap-2.5 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold text-white">
              {isAr ? 'الخروج من الماتش؟' : 'Leave match?'}
            </div>
            <p className="text-xs text-white/45 mb-1">
              {isAr
                ? 'لو خرجت دلوقتي النتيجة واللوحة الحالية هتتصفّر.'
                : 'Leaving now will reset the current board and score.'}
            </p>
            {confirmExit === 'close' ? (
              <>
                <button
                  type="button"
                  className="q-pill-btn !h-10 !text-sm"
                  onClick={() => {
                    setConfirmExit(null);
                    if (mode === 'online') online.leaveRoom();
                    onClose();
                  }}
                >
                  {isAr ? 'خروج من اللعبة' : 'Exit Game'}
                </button>
                <button
                  type="button"
                  className="q-pill-btn ghost !h-10 !text-sm"
                  onClick={() => {
                    setConfirmExit(null);
                    if (mode === 'online') online.leaveRoom();
                    setScreen('menu');
                  }}
                >
                  {isAr ? 'الرجوع للقائمة' : 'Back to Menu'}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="q-pill-btn !h-10 !text-sm"
                onClick={() => {
                  setConfirmExit(null);
                  if (mode === 'online') online.leaveRoom();
                  setScreen('menu');
                }}
              >
                {isAr ? 'الرجوع للقائمة' : 'Back to Menu'}
              </button>
            )}
            <button
              type="button"
              className="q-pill-btn ghost !h-9 !text-xs !border-transparent !text-white/60"
              onClick={() => setConfirmExit(null)}
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
