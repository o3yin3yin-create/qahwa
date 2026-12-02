'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, ChevronLeft, Crown, Globe, RotateCcw, X } from 'lucide-react';
import { triggerFeedback } from '@/lib/sound';
import { useOnlineRoom } from '@/lib/useOnlineRoom';
import OnlineRoomLobby from '@/components/OnlineRoomLobby';

// Classic 8x8 Checkers / Dama — Bot + Real-Time Online (No Same Device)

function createBoard() {
  const b = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 1) b[r][c] = 'b';
  for (let r = 5; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 1) b[r][c] = 'w';
  return b;
}

function createOnlineState() {
  return { board: createBoard(), turn: 'w', forcedPiece: null };
}

function ownerOf(p) { return p ? p.toLowerCase() : null; }
function isKing(p) { return p === 'W' || p === 'B'; }
function getDirs(p) {
  if (isKing(p)) return [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  return ownerOf(p) === 'w' ? [[-1, -1], [-1, 1]] : [[1, -1], [1, 1]];
}

function getJumpsForPiece(board, r, c) {
  const p = board[r][c];
  if (!p) return [];
  const opp = ownerOf(p) === 'w' ? 'b' : 'w';
  const jumps = [];
  for (const [dr, dc] of getDirs(p)) {
    const mr = r + dr, mc = c + dc, tr = r + dr * 2, tc = c + dc * 2;
    if (tr >= 0 && tr < 8 && tc >= 0 && tc < 8 && ownerOf(board[mr][mc]) === opp && !board[tr][tc]) {
      jumps.push({ fr: r, fc: c, tr, tc, capR: mr, capC: mc });
    }
  }
  return jumps;
}

function getSimpleMovesForPiece(board, r, c) {
  const p = board[r][c];
  if (!p) return [];
  const moves = [];
  for (const [dr, dc] of getDirs(p)) {
    const tr = r + dr, tc = c + dc;
    if (tr >= 0 && tr < 8 && tc >= 0 && tc < 8 && !board[tr][tc]) moves.push({ fr: r, fc: c, tr, tc });
  }
  return moves;
}

function getAllValidMoves(board, turn, forcedPiece = null) {
  if (forcedPiece) return getJumpsForPiece(board, forcedPiece[0], forcedPiece[1]);
  const jumps = [], simple = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (ownerOf(board[r][c]) !== turn) continue;
      jumps.push(...getJumpsForPiece(board, r, c));
      simple.push(...getSimpleMovesForPiece(board, r, c));
    }
  }
  return jumps.length > 0 ? jumps : simple;
}

function applyCheckersMove(board, mv) {
  const next = board.map((row) => row.slice());
  let p = next[mv.fr][mv.fc];
  next[mv.fr][mv.fc] = null;
  if (mv.capR !== undefined) next[mv.capR][mv.capC] = null;
  let crowned = false;
  if (p === 'w' && mv.tr === 0) { p = 'W'; crowned = true; }
  else if (p === 'b' && mv.tr === 7) { p = 'B'; crowned = true; }
  next[mv.tr][mv.tc] = p;
  return { board: next, crowned };
}

function evalBoard(board) {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const val = (isKing(p) ? 50 : 25 + (ownerOf(p) === 'b' ? r * 2 : (7 - r) * 2)) + (c === 0 || c === 7 ? 3 : 0);
      score += ownerOf(p) === 'b' ? val : -val;
    }
  }
  return score;
}

function minimaxCheckers(board, turn, depth, alpha, beta, forcedPiece = null) {
  const moves = getAllValidMoves(board, turn, forcedPiece);
  if (moves.length === 0) return turn === 'b' ? -9999 - depth : 9999 + depth;
  if (depth === 0) return evalBoard(board);
  const max = turn === 'b';
  let best = max ? -Infinity : Infinity;
  for (const mv of moves) {
    const { board: nextB, crowned } = applyCheckersMove(board, mv);
    const more = mv.capR !== undefined && !crowned ? getJumpsForPiece(nextB, mv.tr, mv.tc) : [];
    const val = minimaxCheckers(nextB, more.length ? turn : turn === 'w' ? 'b' : 'w', depth - 1, alpha, beta, more.length ? [mv.tr, mv.tc] : null);
    if (max) { if (val > best) best = val; if (best > alpha) alpha = best; }
    else { if (val < best) best = val; if (best < beta) beta = best; }
    if (beta <= alpha) break;
  }
  return best;
}

function pickBotCheckersMove(board, difficulty, forcedPiece) {
  const moves = getAllValidMoves(board, 'b', forcedPiece);
  if (!moves.length) return null;
  if (difficulty === 'easy') return moves[Math.floor(Math.random() * moves.length)];
  const depth = difficulty === 'hard' ? 4 : 2;
  let bestMv = moves[0], bestVal = -Infinity;
  for (const mv of moves) {
    const { board: nextB, crowned } = applyCheckersMove(board, mv);
    const more = mv.capR !== undefined && !crowned ? getJumpsForPiece(nextB, mv.tr, mv.tc) : [];
    const val = minimaxCheckers(nextB, more.length ? 'b' : 'w', depth, -Infinity, Infinity, more.length ? [mv.tr, mv.tc] : null) + (difficulty === 'medium' ? (Math.random() - 0.5) * 12 : (Math.random() - 0.5) * 2);
    if (val > bestVal) { bestVal = val; bestMv = mv; }
  }
  return bestMv;
}

export default function CheckersModal({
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
  const [difficulty, setDifficulty] = useState('medium');

  const [board, setBoard] = useState(createBoard);
  const [turn, setTurn] = useState('w');
  const [selected, setSelected] = useState(null);
  const [forcedPiece, setForcedPiece] = useState(null);
  const [exitPrompt, setExitPrompt] = useState(false);

  const botTimerRef = useRef(null);
  const lastVersionRef = useRef(0);

  const online = useOnlineRoom({
    gameType: 'checkers',
    open,
    active: mode === 'online',
    initialRoomId,
    initialJoinCode,
    onRoomUpdate: (r) => {
      if (r.status === 'playing' || r.status === 'ended') setScreen('game');
      if (r.state && r.version !== lastVersionRef.current) {
        lastVersionRef.current = r.version;
        setBoard(r.state.board || createBoard());
        setTurn(r.state.turn || 'w');
        setForcedPiece(r.state.forcedPiece || null);
        setSelected(r.state.forcedPiece || null);
      }
    },
  });

  const resetBotGame = useCallback(() => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    setBoard(createBoard());
    setTurn('w');
    setSelected(null);
    setForcedPiece(null);
  }, []);

  useEffect(() => {
    if (!open) {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
      lastVersionRef.current = 0;
      setScreen('menu');
      setExitPrompt(false);
    } else if (initialRoomId || initialJoinCode) {
      setMode('online');
      setScreen('online_lobby');
    }
  }, [open, initialRoomId, initialJoinCode]);

  const myColor = mode === 'online' ? (online.room?.mySeat === 0 ? 'w' : 'b') : 'w';
  const flipped = mode === 'online' && myColor === 'b';

  const validMoves = useMemo(() => getAllValidMoves(board, turn, forcedPiece), [board, turn, forcedPiece]);
  const winner = useMemo(() => (validMoves.length === 0 ? (turn === 'w' ? 'b' : 'w') : null), [validMoves, turn]);
  const isMyTurn = !winner && (mode === 'bot' ? turn === 'w' : online.room?.status === 'playing' && turn === myColor);

  const counts = useMemo(() => {
    let w = 0, b = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (ownerOf(board[r][c]) === 'w') w++;
      else if (ownerOf(board[r][c]) === 'b') b++;
    }
    return { w, b };
  }, [board]);

  const selectedMoves = useMemo(() => {
    if (!selected) return [];
    return validMoves.filter((m) => m.fr === selected[0] && m.fc === selected[1]);
  }, [validMoves, selected]);

  const executeMove = useCallback(
    (mv, fromBot = false) => {
      const { board: nextB, crowned } = applyCheckersMove(board, mv);
      const isJump = mv.capR !== undefined;
      triggerFeedback(isJump ? 18 : 10, isJump ? 'capture' : 'move');
      setBoard(nextB);

      if (isJump && !crowned) {
        const more = getJumpsForPiece(nextB, mv.tr, mv.tc);
        if (more.length > 0) {
          setForcedPiece([mv.tr, mv.tc]);
          setSelected([mv.tr, mv.tc]);
          if (mode === 'online' && !fromBot) {
            online.sendMove({
              state: { board: nextB, turn, forcedPiece: [mv.tr, mv.tc] },
              nextTurnSeat: turn === 'w' ? 0 : 1,
              status: 'playing',
            });
          }
          return;
        }
      }

      const nextTurn = turn === 'w' ? 'b' : 'w';
      setForcedPiece(null);
      setSelected(null);
      setTurn(nextTurn);

      const oppMoves = getAllValidMoves(nextB, nextTurn, null);
      const ended = oppMoves.length === 0;
      if (ended) triggerFeedback([50, 40, 80], turn === myColor ? 'win' : 'lose');

      if (mode === 'online' && !fromBot) {
        online.sendMove({
          state: { board: nextB, turn: nextTurn, forcedPiece: null },
          nextTurnSeat: nextTurn === 'w' ? 0 : 1,
          winnerSeat: ended ? (turn === 'w' ? 0 : 1) : null,
          status: ended ? 'ended' : 'playing',
        });
      }
    },
    [board, turn, mode, myColor, online]
  );

  const handleCellClick = (r, c) => {
    if (!isMyTurn) return;
    const hit = selectedMoves.find((m) => m.tr === r && m.tc === c);
    if (hit) { executeMove(hit); return; }
    if (forcedPiece) { setSelected(forcedPiece); return; }
    if (ownerOf(board[r][c]) === turn && validMoves.some((m) => m.fr === r && m.fc === c)) {
      setSelected([r, c]);
      triggerFeedback(8, 'tap');
    } else setSelected(null);
  };

  useEffect(() => {
    if (!open || screen !== 'game' || mode !== 'bot' || winner || turn !== 'b') return;
    botTimerRef.current = setTimeout(() => {
      const mv = pickBotCheckersMove(board, difficulty, forcedPiece);
      if (mv) executeMove(mv, true);
    }, 480);
    return () => { if (botTimerRef.current) clearTimeout(botTimerRef.current); };
  }, [open, screen, mode, winner, turn, board, difficulty, forcedPiece, executeMove]);

  if (!open) return null;

  const oppName = mode === 'online' ? online.room?.opponent?.name || (isAr ? 'الخصم' : 'Opponent') : isAr ? 'البوت' : 'Bot';
  const mustJump = validMoves.length > 0 && validMoves[0].capR !== undefined;
  const rowOrder = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colOrder = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="q-modal" role="dialog" aria-modal="true" aria-label="Checkers">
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
        ) : (
          <div className="w-9" />
        )}

        {screen === 'game' && (
          <div className="text-xs text-white/60 font-medium">
            {isAr ? 'أبيض' : 'White'} {counts.w}
            <span className="mx-2 opacity-35">·</span>
            {isAr ? 'أسود' : 'Black'} {counts.b}
          </div>
        )}

        <button
          type="button"
          className="q-icon-btn"
          onClick={() => (screen === 'game' ? setExitPrompt(true) : onClose())}
          aria-label="Close Checkers"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Menu (Bot or Online ONLY) */}
      {screen === 'menu' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-3 text-center q-fade">
            <div className="mb-3">
              <div className="text-3xl font-bold tracking-tight">{isAr ? 'الداما' : 'Checkers'}</div>
              <p className="text-xs text-white/45 mt-1">{isAr ? 'أكل إجباري + ترقية ملك' : 'Mandatory jumps & Kings'}</p>
            </div>

            <button type="button" className="q-card-btn" onClick={() => { setMode('bot'); setScreen('bot_setup'); }}>
              <div className="flex items-center gap-3.5 text-left">
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center"><Bot className="w-5 h-5" /></div>
                <div>
                  <div className="text-sm font-semibold">{isAr ? 'ضد البوت' : 'vs Bot'}</div>
                  <div className="text-xs text-white/45">{isAr ? 'أوفلاين · سهل، متوسط أو صعب' : 'Offline · Easy, Medium or Hard'}</div>
                </div>
              </div>
              <span className="text-white/35 text-sm">→</span>
            </button>

            <button type="button" className="q-card-btn" onClick={() => { setMode('online'); setScreen('online_lobby'); }}>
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

      {screen === 'bot_setup' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-2.5 text-center q-fade">
            <div className="mb-2"><div className="text-xl font-bold">{isAr ? 'مستوى البوت' : 'Difficulty'}</div></div>
            {[
              { id: 'easy', en: 'Easy', ar: 'سهل', descEn: 'Casual play', descAr: 'لعب خفيف' },
              { id: 'medium', en: 'Medium', ar: 'متوسط', descEn: 'Balanced lookahead', descAr: 'توازن ذكي' },
              { id: 'hard', en: 'Hard', ar: 'صعب', descEn: 'Deep minimax', descAr: 'تفكير عميق' },
            ].map((lvl) => (
              <button key={lvl.id} type="button" className={`q-card-btn ${difficulty === lvl.id ? 'selected' : ''}`} onClick={() => setDifficulty(lvl.id)}>
                <div className="text-left">
                  <div className="text-sm font-semibold">{isAr ? lvl.ar : lvl.en}</div>
                  <div className="text-xs text-white/45">{isAr ? lvl.descAr : lvl.descEn}</div>
                </div>
                {difficulty === lvl.id && <Check className="w-4 h-4" />}
              </button>
            ))}
            <button type="button" className="q-pill-btn w-full mt-3" onClick={() => { resetBotGame(); setScreen('game'); }}>
              {isAr ? 'ابدأ اللعب' : 'Start Match'}
            </button>
          </div>
        </div>
      )}

      {screen === 'online_lobby' && (
        <OnlineRoomLobby
          gameType="checkers"
          title={isAr ? 'الداما' : 'Checkers'}
          lang={lang}
          isSignedIn={isSignedIn}
          friends={friends}
          online={online}
          onCreateRoom={(inviteUsername) =>
            online.createRoom({ initialState: createOnlineState(), inviteUsername })
          }
        />
      )}

      {screen === 'game' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-5 px-4 pb-5">
          <div dir="ltr" className="w-full max-w-[440px] aspect-square rounded-2xl border border-white/25 overflow-hidden grid grid-cols-8 grid-rows-8 bg-black">
            {rowOrder.map((r) =>
              colOrder.map((c) => {
                const p = board[r][c];
                const isDark = (r + c) % 2 === 1;
                const isSel = selected && selected[0] === r && selected[1] === c;
                const isDest = selectedMoves.some((m) => m.tr === r && m.tc === c);
                const isSelectable = isMyTurn && ownerOf(p) === turn && validMoves.some((m) => m.fr === r && m.fc === c);

                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    onClick={() => handleCellClick(r, c)}
                    className={`relative flex items-center justify-center cursor-pointer focus:outline-none ${
                      isSel ? 'bg-white/25' : isDark ? 'bg-white/[0.12]' : 'bg-black'
                    }`}
                  >
                    {p && (
                      <div
                        className={`w-[72%] h-[72%] rounded-full flex items-center justify-center transition-transform duration-150 ${
                          ownerOf(p) === 'w'
                            ? 'bg-white text-black border border-black/25'
                            : 'bg-black text-white border-[2.5px] border-white'
                        } ${isSel ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-black' : isSelectable && mustJump ? 'ring-1 ring-white/80' : ''}`}
                      >
                        {isKing(p) ? (
                          <Crown className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                        ) : (
                          <span className={`w-[46%] h-[46%] rounded-full border ${ownerOf(p) === 'w' ? 'border-black/15' : 'border-white/25'}`} />
                        )}
                      </div>
                    )}
                    {isDest && <span className="w-3 h-3 rounded-full bg-white q-pulse-ring pointer-events-none" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="flex flex-col items-center gap-2.5 min-h-[68px] justify-center">
            <div className="text-xs font-medium text-white/80">
              {online.room?.status === 'cancelled'
                ? isAr ? 'الخصم غادر الغرفة' : 'Opponent left'
                : winner
                  ? winner === myColor
                    ? isAr ? 'أنت كسبت!' : 'You win!'
                    : isAr ? `${oppName} كسب` : `${oppName} wins`
                  : isMyTurn
                    ? mustJump
                      ? isAr ? 'دورك — لازم تاكل!' : 'Your turn — jump required'
                      : isAr ? 'دورك' : 'Your turn'
                    : isAr ? `دور ${oppName}…` : `${oppName}’s turn…`}
            </div>

            {online.room?.status === 'cancelled' ? (
              <button type="button" className="q-pill-btn ghost !h-9 !text-xs" onClick={() => { online.leaveRoom(); setScreen('menu'); }}>
                {isAr ? 'القائمة' : 'Back to Menu'}
              </button>
            ) : winner ? (
              <button
                type="button"
                className="q-pill-btn !h-10 !text-sm"
                onClick={() => {
                  if (mode === 'online') online.rematch({ initialState: createOnlineState(), startSeat: 0 });
                  else resetBotGame();
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'لعب تاني' : 'Play Again'}</span>
              </button>
            ) : null}
          </div>
        </div>
      )}

      {exitPrompt && (
        <div className="fixed inset-0 z-[20050] bg-black/75 backdrop-blur-sm flex items-center justify-center p-6" onClick={() => setExitPrompt(false)}>
          <div className="w-full max-w-xs rounded-3xl bg-[#111] border border-white/15 p-5 flex flex-col gap-2.5 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm font-semibold mb-1">{isAr ? 'تطلع من الدور؟' : 'Leave match?'}</div>
            {mode === 'bot' && (
              <button type="button" className="q-pill-btn !h-10 !text-sm" onClick={() => { setExitPrompt(false); resetBotGame(); }}>
                {isAr ? 'إعادة الدور' : 'Restart Match'}
              </button>
            )}
            <button type="button" className="q-pill-btn ghost !h-10 !text-sm" onClick={() => { setExitPrompt(false); if (mode === 'online') online.leaveRoom(); setScreen('menu'); }}>
              {isAr ? 'القائمة' : 'Back to Menu'}
            </button>
            <button type="button" className="q-pill-btn ghost !h-10 !text-sm !border-transparent text-white/75" onClick={() => { setExitPrompt(false); if (mode === 'online') online.leaveRoom(); onClose(); }}>
              {isAr ? 'خروج' : 'Exit Game'}
            </button>
            <button type="button" className="text-xs text-white/45 py-1.5 cursor-pointer" onClick={() => setExitPrompt(false)}>
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
