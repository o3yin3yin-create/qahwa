'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Check, ChevronLeft, Globe, RotateCcw, Undo2, X } from 'lucide-react';
import { triggerFeedback } from '@/lib/sound';
import { useOnlineRoom } from '@/lib/useOnlineRoom';
import OnlineRoomLobby from '@/components/OnlineRoomLobby';

// Minimalist Monochrome Chess — Bot + Real-Time Online (No Same Device)

const INIT_ROWS = [
  'rnbqkbnr',
  'pppppppp',
  '........',
  '........',
  '........',
  '........',
  'PPPPPPPP',
  'RNBQKBNR',
];

const PIECE_VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
const CENTER_BONUS = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 4, 4, 4, 4, 4, 4, 0],
  [0, 4, 10, 14, 14, 10, 4, 0],
  [0, 6, 14, 22, 22, 14, 6, 0],
  [0, 6, 14, 22, 22, 14, 6, 0],
  [0, 4, 10, 14, 14, 10, 4, 0],
  [0, 4, 4, 4, 4, 4, 4, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

function createInitialState() {
  return {
    board: INIT_ROWS.map((row) => row.split('').map((c) => (c === '.' ? null : c))),
    turn: 'w',
    castling: { K: true, Q: true, k: true, q: true },
    ep: null,
    lastMove: null,
    captured: { w: [], b: [] },
  };
}

function isWhitePiece(p) { return Boolean(p && p === p.toUpperCase()); }
function pieceColor(p) { return p ? (isWhitePiece(p) ? 'w' : 'b') : null; }
function inBounds(r, c) { return r >= 0 && r < 8 && c >= 0 && c < 8; }

function isSquareAttacked(board, r, c, byColor) {
  const pawnDir = byColor === 'w' ? 1 : -1;
  const enemyPawn = byColor === 'w' ? 'P' : 'p';
  for (const dc of [-1, 1]) {
    if (inBounds(r + pawnDir, c + dc) && board[r + pawnDir][c + dc] === enemyPawn) return true;
  }
  const enemyKnight = byColor === 'w' ? 'N' : 'n';
  for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
    if (inBounds(r + dr, c + dc) && board[r + dr][c + dc] === enemyKnight) return true;
  }
  const enemyKing = byColor === 'w' ? 'K' : 'k';
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if ((dr || dc) && inBounds(r + dr, c + dc) && board[r + dr][c + dc] === enemyKing) return true;
    }
  }
  const enemyRook = byColor === 'w' ? 'R' : 'r', enemyQueen = byColor === 'w' ? 'Q' : 'q';
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) { if (p === enemyRook || p === enemyQueen) return true; break; }
      nr += dr; nc += dc;
    }
  }
  const enemyBishop = byColor === 'w' ? 'B' : 'b';
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = r + dr, nc = c + dc;
    while (inBounds(nr, nc)) {
      const p = board[nr][nc];
      if (p) { if (p === enemyBishop || p === enemyQueen) return true; break; }
      nr += dr; nc += dc;
    }
  }
  return false;
}

function findKing(board, color) {
  const target = color === 'w' ? 'K' : 'k';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (board[r][c] === target) return [r, c];
  return null;
}

function isInCheck(board, color) {
  const pos = findKing(board, color);
  return pos ? isSquareAttacked(board, pos[0], pos[1], color === 'w' ? 'b' : 'w') : false;
}

function applyMove(state, move) {
  const board = state.board.map((row) => row.slice());
  const castling = { ...state.castling };
  const captured = { w: state.captured.w.slice(), b: state.captured.b.slice() };
  const { fr, fc, tr, tc, promo, isEp, isCastle } = move;
  const piece = board[fr][fc];
  const color = pieceColor(piece);
  const target = board[tr][tc];

  if (target) captured[color].push(target);
  if (isEp) {
    const capRow = color === 'w' ? tr + 1 : tr - 1;
    if (board[capRow][tc]) captured[color].push(board[capRow][tc]);
    board[capRow][tc] = null;
  }

  board[fr][fc] = null;
  board[tr][tc] = promo ? (color === 'w' ? promo.toUpperCase() : promo.toLowerCase()) : piece;

  if (isCastle === 'K') { board[tr][5] = board[tr][7]; board[tr][7] = null; }
  else if (isCastle === 'Q') { board[tr][3] = board[tr][0]; board[tr][0] = null; }

  if (piece === 'K') { castling.K = false; castling.Q = false; }
  if (piece === 'k') { castling.k = false; castling.q = false; }
  if ((fr === 7 && fc === 7) || (tr === 7 && tc === 7)) castling.K = false;
  if ((fr === 7 && fc === 0) || (tr === 7 && tc === 0)) castling.Q = false;
  if ((fr === 0 && fc === 7) || (tr === 0 && tc === 7)) castling.k = false;
  if ((fr === 0 && fc === 0) || (tr === 0 && tc === 0)) castling.q = false;

  const ep = piece.toLowerCase() === 'p' && Math.abs(tr - fr) === 2 ? [(fr + tr) / 2, fc] : null;
  return { board, turn: color === 'w' ? 'b' : 'w', castling, ep, lastMove: { fr, fc, tr, tc }, captured };
}

function getPseudoMovesForSquare(state, r, c) {
  const { board, castling, ep } = state;
  const piece = board[r][c];
  if (!piece) return [];
  const color = pieceColor(piece), opp = color === 'w' ? 'b' : 'w', type = piece.toLowerCase();
  const moves = [];

  if (type === 'p') {
    const dir = color === 'w' ? -1 : 1, startRow = color === 'w' ? 6 : 1, promoRow = color === 'w' ? 0 : 7;
    const r1 = r + dir;
    if (inBounds(r1, c) && !board[r1][c]) {
      if (r1 === promoRow) moves.push({ fr: r, fc: c, tr: r1, tc: c, promo: 'q' });
      else {
        moves.push({ fr: r, fc: c, tr: r1, tc: c });
        if (r === startRow && !board[r + dir * 2][c]) moves.push({ fr: r, fc: c, tr: r + dir * 2, tc: c });
      }
    }
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (!inBounds(r1, nc)) continue;
      if (board[r1][nc] && pieceColor(board[r1][nc]) === opp) {
        moves.push({ fr: r, fc: c, tr: r1, tc: nc, cap: true, ...(r1 === promoRow ? { promo: 'q' } : {}) });
      } else if (ep && ep[0] === r1 && ep[1] === nc) {
        moves.push({ fr: r, fc: c, tr: r1, tc: nc, isEp: true, cap: true });
      }
    }
  } else if (type === 'n') {
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
      const nr = r + dr, nc = c + dc;
      if (inBounds(nr, nc) && (!board[nr][nc] || pieceColor(board[nr][nc]) === opp)) {
        moves.push({ fr: r, fc: c, tr: nr, tc: nc, cap: Boolean(board[nr][nc]) });
      }
    }
  } else if (type === 'b' || type === 'r' || type === 'q') {
    const dirs = [];
    if (type !== 'r') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (type !== 'b') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr, nc = c + dc;
      while (inBounds(nr, nc)) {
        const t = board[nr][nc];
        if (!t) moves.push({ fr: r, fc: c, tr: nr, tc: nc });
        else { if (pieceColor(t) === opp) moves.push({ fr: r, fc: c, tr: nr, tc: nc, cap: true }); break; }
        nr += dr; nc += dc;
      }
    }
  } else if (type === 'k') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nr = r + dr, nc = c + dc;
        if (inBounds(nr, nc) && (!board[nr][nc] || pieceColor(board[nr][nc]) === opp)) {
          moves.push({ fr: r, fc: c, tr: nr, tc: nc, cap: Boolean(board[nr][nc]) });
        }
      }
    }
    const hr = color === 'w' ? 7 : 0;
    if (r === hr && c === 4 && !isSquareAttacked(board, hr, 4, opp)) {
      if ((color === 'w' ? castling.K : castling.k) && !board[hr][5] && !board[hr][6] && !isSquareAttacked(board, hr, 5, opp) && !isSquareAttacked(board, hr, 6, opp)) {
        moves.push({ fr: hr, fc: 4, tr: hr, tc: 6, isCastle: 'K' });
      }
      if ((color === 'w' ? castling.Q : castling.q) && !board[hr][3] && !board[hr][2] && !board[hr][1] && !isSquareAttacked(board, hr, 3, opp) && !isSquareAttacked(board, hr, 2, opp)) {
        moves.push({ fr: hr, fc: 4, tr: hr, tc: 2, isCastle: 'Q' });
      }
    }
  }
  return moves;
}

function getAllLegalMoves(state, color = state.turn) {
  const legal = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (pieceColor(state.board[r][c]) !== color) continue;
      for (const mv of getPseudoMovesForSquare(state, r, c)) {
        if (!isInCheck(applyMove(state, mv).board, color)) legal.push(mv);
      }
    }
  }
  return legal;
}

function evaluateChess(state) {
  let score = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p) continue;
      const type = p.toLowerCase();
      const total = (PIECE_VAL[type] || 0) + (type === 'k' ? 0 : CENTER_BONUS[r][c]) + (type === 'p' ? (isWhitePiece(p) ? (6 - r) * 8 : (r - 1) * 8) : 0);
      score += isWhitePiece(p) ? -total : total;
    }
  }
  return score;
}

function minimax(state, depth, alpha, beta, maximizing) {
  const moves = getAllLegalMoves(state, state.turn);
  if (moves.length === 0) return isInCheck(state.board, state.turn) ? (maximizing ? -99999 - depth : 99999 + depth) : 0;
  if (depth === 0) return evaluateChess(state);
  moves.sort((a, b) => (b.cap ? 1 : 0) - (a.cap ? 1 : 0));

  if (maximizing) {
    let best = -Infinity;
    for (const mv of moves) {
      const val = minimax(applyMove(state, mv), depth - 1, alpha, beta, false);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const mv of moves) {
      const val = minimax(applyMove(state, mv), depth - 1, alpha, beta, true);
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function pickBotChessMove(state, difficulty) {
  const moves = getAllLegalMoves(state, 'b');
  if (!moves.length) return null;
  if (difficulty === 'easy') {
    const caps = moves.filter((m) => m.cap);
    if (caps.length && Math.random() < 0.5) return caps[Math.floor(Math.random() * caps.length)];
    return moves[Math.floor(Math.random() * moves.length)];
  }
  const depth = difficulty === 'hard' ? 2 : 1;
  moves.sort((a, b) => (b.cap ? 1 : 0) - (a.cap ? 1 : 0));
  let bestMove = moves[0], bestVal = -Infinity;
  for (const mv of moves) {
    const val = minimax(applyMove(state, mv), depth, -Infinity, Infinity, false) + (difficulty === 'medium' ? (Math.random() - 0.5) * 30 : (Math.random() - 0.5) * 6);
    if (val > bestVal) { bestVal = val; bestMove = mv; }
  }
  return bestMove;
}

function ChessPieceSvg({ piece, size = 'w-[78%] h-[78%]' }) {
  const isW = isWhitePiece(piece);
  const type = piece.toLowerCase();
  const fill = isW ? '#ffffff' : '#000000';
  const stroke = isW ? '#000000' : '#ffffff';
  const sw = isW ? '1.8' : '2.2';

  return (
    <svg viewBox="0 0 45 45" className={`${size} pointer-events-none select-none`}>
      {type === 'p' && (
        <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {type === 'r' && (
        <g fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" />
          <path d="M34 14l-3 3H14l-3-3" />
          <path d="M31 17v12.5H14V17" />
          <path d="M31 29.5l1.5 2.5h-20l1.5-2.5" />
        </g>
      )}
      {type === 'n' && (
        <g fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
          <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c0 0 1 3 1 3" />
          <circle cx="15" cy="15.5" r="1" fill={stroke} />
        </g>
      )}
      {type === 'b' && (
        <g fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z" />
          <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
          <circle cx="22.5" cy="8" r="2.5" />
          <path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5" fill="none" />
        </g>
      )}
      {type === 'q' && (
        <g fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="6" cy="12" r="2.2" />
          <circle cx="14" cy="9" r="2.2" />
          <circle cx="22.5" cy="8" r="2.2" />
          <circle cx="31" cy="9" r="2.2" />
          <circle cx="39" cy="12" r="2.2" />
          <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" />
          <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />
        </g>
      )}
      {type === 'k' && (
        <g fill={fill} stroke={stroke} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <path d="M22.5 11.63V6M20 8h5" fill="none" />
          <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" />
          <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" />
          <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0" fill="none" />
        </g>
      )}
    </svg>
  );
}

export default function ChessModal({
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

  const [game, setGame] = useState(createInitialState);
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(null);
  const [promoPending, setPromoPending] = useState(null);
  const [exitPrompt, setExitPrompt] = useState(false);

  const botTimerRef = useRef(null);
  const lastVersionRef = useRef(0);

  const online = useOnlineRoom({
    gameType: 'chess',
    open,
    active: mode === 'online',
    initialRoomId,
    initialJoinCode,
    onRoomUpdate: (r) => {
      if (r.status === 'playing' || r.status === 'ended') setScreen('game');
      if (r.state && r.version !== lastVersionRef.current) {
        lastVersionRef.current = r.version;
        setGame(r.state);
        setSelected(null);
        setPromoPending(null);
      }
    },
  });

  const resetBotGame = useCallback(() => {
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    setGame(createInitialState());
    setHistory([]);
    setSelected(null);
    setPromoPending(null);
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

  const legalMoves = useMemo(() => getAllLegalMoves(game, game.turn), [game]);
  const inCheck = useMemo(() => isInCheck(game.board, game.turn), [game]);
  const kingPos = useMemo(() => findKing(game.board, game.turn), [game]);

  const gameOverStatus = useMemo(() => {
    if (legalMoves.length === 0) {
      if (inCheck) return { over: true, winner: game.turn === 'w' ? 'b' : 'w', reason: 'checkmate' };
      return { over: true, winner: null, reason: 'stalemate' };
    }
    return { over: false, winner: null, reason: null };
  }, [legalMoves, inCheck, game.turn]);

  const isMyTurn =
    !gameOverStatus.over &&
    (mode === 'bot' ? game.turn === 'w' : online.room?.status === 'playing' && game.turn === myColor);

  const selectedMoves = useMemo(() => {
    if (!selected) return [];
    return legalMoves.filter((m) => m.fr === selected[0] && m.fc === selected[1]);
  }, [legalMoves, selected]);

  const commitMove = useCallback(
    (move, fromBot = false) => {
      if (!fromBot && mode === 'bot') setHistory((prev) => [...prev, game]);
      const next = applyMove(game, move);
      setGame(next);
      setSelected(null);
      setPromoPending(null);

      const nextLegal = getAllLegalMoves(next, next.turn);
      const nextCheck = isInCheck(next.board, next.turn);
      const isEnded = nextLegal.length === 0;

      if (isEnded) triggerFeedback([50, 40, 80], nextCheck ? 'win' : 'turn');
      else if (nextCheck) triggerFeedback(26, 'turn');
      else if (move.cap) triggerFeedback(16, 'capture');
      else triggerFeedback(10, 'move');

      if (mode === 'online' && !fromBot) {
        const winnerSeat = isEnded && nextCheck ? (next.turn === 'w' ? 1 : 0) : null;
        online.sendMove({
          state: next,
          nextTurnSeat: next.turn === 'w' ? 0 : 1,
          winnerSeat,
          status: isEnded ? 'ended' : 'playing',
        });
      }
    },
    [game, mode, online]
  );

  const handleSquareClick = (r, c) => {
    if (!isMyTurn || promoPending) return;
    const match = selectedMoves.find((m) => m.tr === r && m.tc === c);
    if (match) {
      if (match.promo) { setPromoPending(match); return; }
      commitMove(match);
      return;
    }
    const p = game.board[r][c];
    if (p && pieceColor(p) === game.turn) {
      setSelected(selected && selected[0] === r && selected[1] === c ? null : [r, c]);
      triggerFeedback(8, 'tap');
    } else setSelected(null);
  };

  const handleUndo = () => {
    if (mode !== 'bot' || history.length === 0) return;
    if (botTimerRef.current) clearTimeout(botTimerRef.current);
    const stepsBack = game.turn === 'w' && history.length >= 2 ? 2 : 1;
    const targetIdx = Math.max(0, history.length - stepsBack);
    setGame(history[targetIdx]);
    setHistory(history.slice(0, targetIdx));
    setSelected(null);
    setPromoPending(null);
    triggerFeedback(10, 'tap');
  };

  useEffect(() => {
    if (!open || screen !== 'game' || mode !== 'bot' || gameOverStatus.over || game.turn !== 'b') return;
    botTimerRef.current = setTimeout(() => {
      const mv = pickBotChessMove(game, difficulty);
      if (mv) commitMove(mv, true);
    }, 520);
    return () => { if (botTimerRef.current) clearTimeout(botTimerRef.current); };
  }, [open, screen, mode, game, gameOverStatus.over, difficulty, commitMove]);

  if (!open) return null;

  const oppName = mode === 'online' ? online.room?.opponent?.name || (isAr ? 'الخصم' : 'Opponent') : isAr ? 'البوت' : 'Bot';

  const statusText = (() => {
    if (online.room?.status === 'cancelled') return isAr ? 'الخصم غادر الغرفة' : 'Opponent left';
    if (gameOverStatus.over) {
      if (gameOverStatus.reason === 'stalemate') return isAr ? 'تعادل' : 'Draw · Stalemate';
      return gameOverStatus.winner === myColor
        ? isAr ? 'كش مات — أنت كسبت!' : 'Checkmate — You win!'
        : isAr ? `كش مات — ${oppName} كسب` : `Checkmate — ${oppName} wins`;
    }
    const checkTag = inCheck ? (isAr ? ' · كش ملك!' : ' · Check!') : '';
    return (isMyTurn ? (isAr ? 'دورك' : 'Your turn') : isAr ? `دور ${oppName}…` : `${oppName}’s turn…`) + checkTag;
  })();

  const rowOrder = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colOrder = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="q-modal" role="dialog" aria-modal="true" aria-label="Chess">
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
        ) : screen === 'game' && mode === 'bot' ? (
          <button
            type="button"
            className="q-icon-btn"
            onClick={handleUndo}
            disabled={history.length === 0}
            style={{ opacity: history.length === 0 ? 0.25 : 1 }}
            aria-label="Undo"
          >
            <Undo2 className="w-4 h-4" />
          </button>
        ) : (
          <div className="w-9" />
        )}

        {screen === 'game' && (
          <div className="text-xs text-white/60 font-medium">
            {isAr ? 'الشطرنج' : 'Chess'}
            <span className="mx-2 opacity-35">·</span>
            <span>{mode === 'bot' ? difficulty.toUpperCase() : isAr ? 'أونلاين' : 'Online'}</span>
          </div>
        )}

        <button
          type="button"
          className="q-icon-btn"
          onClick={() => (screen === 'game' ? setExitPrompt(true) : onClose())}
          aria-label="Close Chess"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Menu (Bot or Online ONLY) */}
      {screen === 'menu' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-3 text-center q-fade">
            <div className="mb-3">
              <div className="text-3xl font-bold tracking-tight">{isAr ? 'الشطرنج' : 'Chess'}</div>
              <p className="text-xs text-white/45 mt-1">{isAr ? 'اختار طريقة اللعب' : 'Choose mode'}</p>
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

      {/* Bot Setup */}
      {screen === 'bot_setup' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-2.5 text-center q-fade">
            <div className="mb-2"><div className="text-xl font-bold">{isAr ? 'مستوى البوت' : 'Difficulty'}</div></div>
            {[
              { id: 'easy', en: 'Easy', ar: 'سهل', descEn: 'Casual play', descAr: 'لعب خفيف' },
              { id: 'medium', en: 'Medium', ar: 'متوسط', descEn: 'Tactical captures', descAr: 'تكتيك متوازن' },
              { id: 'hard', en: 'Hard', ar: 'صعب', descEn: 'Minimax lookahead', descAr: 'حساب متقدم' },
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

      {/* Online Lobby */}
      {screen === 'online_lobby' && (
        <OnlineRoomLobby
          gameType="chess"
          title={isAr ? 'الشطرنج' : 'Chess'}
          lang={lang}
          isSignedIn={isSignedIn}
          friends={friends}
          online={online}
          onCreateRoom={(inviteUsername) =>
            online.createRoom({ initialState: createInitialState(), inviteUsername })
          }
        />
      )}

      {/* Active Board */}
      {screen === 'game' && (
        <div className="flex-1 flex flex-col items-center justify-between px-4 pb-5 min-h-0">
          <div className="w-full max-w-[440px] flex items-center justify-between min-h-[28px] px-1">
            <span className="text-[11px] text-white/45">{oppName}</span>
            <div className="flex items-center gap-0.5 flex-wrap justify-end">
              {(flipped ? game.captured.w : game.captured.b).map((p, i) => (
                <div key={i} className="w-4 h-4"><ChessPieceSvg piece={p} size="w-full h-full" /></div>
              ))}
            </div>
          </div>

          <div dir="ltr" className="w-full max-w-[440px] aspect-square rounded-2xl border border-white/25 overflow-hidden grid grid-cols-8 grid-rows-8 bg-black relative">
            {rowOrder.map((r) =>
              colOrder.map((c) => {
                const piece = game.board[r][c];
                const isLight = (r + c) % 2 === 0;
                const isSel = selected && selected[0] === r && selected[1] === c;
                const moveOpt = selectedMoves.find((m) => m.tr === r && m.tc === c);
                const isLast = game.lastMove && ((game.lastMove.fr === r && game.lastMove.fc === c) || (game.lastMove.tr === r && game.lastMove.tc === c));
                const isCheckedKing = inCheck && kingPos && kingPos[0] === r && kingPos[1] === c;

                return (
                  <button
                    key={`${r}-${c}`}
                    type="button"
                    onClick={() => handleSquareClick(r, c)}
                    className={`relative flex items-center justify-center cursor-pointer focus:outline-none transition-colors ${
                      isSel ? 'bg-white/30' : isLast ? (isLight ? 'bg-white/[0.22]' : 'bg-white/[0.11]') : isLight ? 'bg-white/[0.14]' : 'bg-white/[0.025]'
                    } ${isCheckedKing ? 'ring-2 ring-inset ring-white' : ''}`}
                  >
                    {piece && <ChessPieceSvg piece={piece} />}
                    {moveOpt && !piece && <span className="w-2.5 h-2.5 rounded-full bg-white/75 pointer-events-none" />}
                    {moveOpt && piece && <span className="absolute inset-1 rounded-full border-2 border-white/80 pointer-events-none" />}
                  </button>
                );
              })
            )}

            {promoPending && (
              <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 z-20 q-fade">
                <span className="text-xs uppercase tracking-widest text-white/60">{isAr ? 'اختر الترقية' : 'Promote'}</span>
                <div className="flex items-center gap-2">
                  {['q', 'r', 'b', 'n'].map((pr) => (
                    <button
                      key={pr}
                      type="button"
                      onClick={() => commitMove({ ...promoPending, promo: pr })}
                      className="w-14 h-14 rounded-2xl border border-white/25 bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
                    >
                      <ChessPieceSvg piece={game.turn === 'w' ? pr.toUpperCase() : pr} size="w-10 h-10" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="w-full max-w-[440px] flex items-center justify-between min-h-[28px] px-1">
            <span className="text-[11px] text-white/45">
              {isAr ? `أنت (${myColor === 'w' ? 'أبيض' : 'أسود'})` : `You (${myColor === 'w' ? 'White' : 'Black'})`}
            </span>
            <div className="flex items-center gap-0.5 flex-wrap justify-end">
              {(flipped ? game.captured.b : game.captured.w).map((p, i) => (
                <div key={i} className="w-4 h-4"><ChessPieceSvg piece={p} size="w-full h-full" /></div>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-center gap-2.5 min-h-[68px] justify-center">
            <div className="text-xs font-medium text-white/80">{statusText}</div>
            {online.room?.status === 'cancelled' ? (
              <button type="button" className="q-pill-btn ghost !h-9 !text-xs" onClick={() => { online.leaveRoom(); setScreen('menu'); }}>
                {isAr ? 'القائمة' : 'Back to Menu'}
              </button>
            ) : gameOverStatus.over ? (
              <button
                type="button"
                className="q-pill-btn !h-10 !text-sm"
                onClick={() => {
                  if (mode === 'online') online.rematch({ initialState: createInitialState(), startSeat: 0 });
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
