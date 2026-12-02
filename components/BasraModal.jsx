'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Check, ChevronLeft, Globe, RotateCcw, X } from 'lucide-react';
import { triggerFeedback } from '@/lib/sound';
import { useOnlineRoom } from '@/lib/useOnlineRoom';
import OnlineRoomLobby from '@/components/OnlineRoomLobby';

// Egyptian Basra (البصرة — كوتشينة) — Bot + Authoritative Real-Time Online

const SUITS = [
  { id: 'S', glyph: '♠', hollow: false },
  { id: 'H', glyph: '♡', hollow: true },
  { id: 'D', glyph: '♢', hollow: true },
  { id: 'C', glyph: '♣', hollow: false },
];

const RANKS = [
  { label: 'A', val: 1 },
  { label: '2', val: 2 },
  { label: '3', val: 3 },
  { label: '4', val: 4 },
  { label: '5', val: 5 },
  { label: '6', val: 6 },
  { label: '7', val: 7 },
  { label: '8', val: 8 },
  { label: '9', val: 9 },
  { label: '10', val: 10 },
  { label: 'J', val: 11 },
  { label: 'Q', val: 12 },
  { label: 'K', val: 13 },
];

function createDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (const r of RANKS) {
      deck.push({ id: `${r.label}${s.id}`, rank: r.label, val: r.val, suit: s.id, glyph: s.glyph, hollow: s.hollow });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function isKomy(card) {
  return card.rank === '7' && card.suit === 'D';
}
function isSweeper(card) {
  return card.rank === 'J' || isKomy(card);
}

function findBestCaptureIndices(card, table) {
  if (table.length === 0) return { indices: [], isBasra: false, basraPts: 0 };
  if (isSweeper(card)) {
    const allIdx = table.map((_, i) => i);
    if (isKomy(card)) return { indices: allIdx, isBasra: true, basraPts: 10 };
    if (card.rank === 'J' && table.every((c) => c.rank === 'J')) {
      return { indices: allIdx, isBasra: true, basraPts: 20 };
    }
    return { indices: allIdx, isBasra: false, basraPts: 0 };
  }
  if (card.val > 10) {
    const matches = [];
    table.forEach((c, i) => { if (c.rank === card.rank) matches.push(i); });
    const isBasra = matches.length > 0 && matches.length === table.length;
    return { indices: matches, isBasra, basraPts: isBasra ? 10 : 0 };
  }

  const exactMatches = [];
  const candidates = [];
  table.forEach((c, i) => {
    if (c.val === card.val) exactMatches.push(i);
    else if (c.val < card.val) candidates.push({ idx: i, val: c.val });
  });

  const validSubsets = [];
  const n = candidates.length;
  function gen(start, sum, mask, count) {
    if (sum === card.val) { validSubsets.push({ mask, count }); return; }
    if (sum > card.val || start >= n) return;
    for (let i = start; i < n; i++) gen(i + 1, sum + candidates[i].val, mask | (1 << i), count + 1);
  }
  gen(0, 0, 0, 0);

  let bestMask = 0, bestCount = 0;
  function pack(pos, usedMask, totalCards) {
    if (totalCards > bestCount) { bestCount = totalCards; bestMask = usedMask; }
    for (let i = pos; i < validSubsets.length; i++) {
      const s = validSubsets[i];
      if ((usedMask & s.mask) === 0) pack(i + 1, usedMask | s.mask, totalCards + s.count);
    }
  }
  pack(0, 0, 0);

  const subsetIndices = [];
  for (let i = 0; i < n; i++) if ((bestMask & (1 << i)) !== 0) subsetIndices.push(candidates[i].idx);
  const allCaptured = [...exactMatches, ...subsetIndices];
  const isBasra = allCaptured.length > 0 && allCaptured.length === table.length;
  return { indices: allCaptured, isBasra, basraPts: isBasra ? 10 : 0 };
}

function dealInitialRound() {
  const deck = createDeck();
  const table = [];
  const deferred = [];
  while (table.length < 4 && deck.length > 0) {
    const c = deck.pop();
    if (isSweeper(c)) deferred.push(c);
    else table.push(c);
  }
  for (const d of deferred) deck.splice(Math.floor(Math.random() * (deck.length + 1)), 0, d);
  return {
    deck,
    table,
    playerHand: deck.splice(0, 4),
    botHand: deck.splice(0, 4),
    playerCaptured: 0,
    botCaptured: 0,
    playerBasraPts: 0,
    botBasraPts: 0,
    lastCapturer: null,
    turn: 'p',
    over: false,
  };
}

function pickBotCard(hand, table, difficulty) {
  if (difficulty === 'easy') return Math.floor(Math.random() * hand.length);
  let bestIdx = 0, bestScore = -Infinity;
  hand.forEach((card, idx) => {
    const res = findBestCaptureIndices(card, table);
    let sc = 0;
    if (res.indices.length > 0) {
      sc += res.indices.length * 10;
      if (res.isBasra) sc += 55 + res.basraPts;
      if (isSweeper(card) && !res.isBasra && table.length <= 2 && hand.length > 1) sc -= 28;
      if (isKomy(card) && table.length >= 3) sc += 25;
    } else {
      sc -= 5;
      if (isSweeper(card)) sc -= 45;
      if (difficulty === 'hard') {
        const newSum = table.reduce((acc, c) => acc + (c.val <= 10 ? c.val : 99), 0) + (card.val <= 10 ? card.val : 99);
        if (table.length === 0 && card.val > 10) sc += 6;
        else if (table.length > 0 && newSum <= 10) sc -= 14;
      }
    }
    if (sc > bestScore) { bestScore = sc; bestIdx = idx; }
  });
  return bestIdx;
}

function PlayingCard({ card, small = false, playable = false, onClick }) {
  const komy = isKomy(card);
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`relative rounded-xl border bg-black text-white flex flex-col justify-between transition-all duration-150 select-none shrink-0 ${
        small ? 'w-[54px] h-[78px] p-1.5' : 'w-[68px] h-[98px] sm:w-[76px] sm:h-[110px] p-2'
      } ${komy ? 'border-white shadow-[0_0_18px_rgba(255,255,255,0.28)]' : 'border-white/85'} ${
        playable
          ? 'cursor-pointer hover:-translate-y-1.5 active:scale-95 shadow-[0_4px_14px_rgba(255,255,255,0.12)]'
          : 'cursor-default'
      }`}
    >
      <div className="flex flex-col items-center leading-none self-start">
        <span className={`font-bold tracking-tight ${small ? 'text-xs' : 'text-sm'}`}>{card.rank}</span>
        <span className={small ? 'text-[11px]' : 'text-xs'}>{card.glyph}</span>
      </div>
      <div className={`absolute inset-0 flex items-center justify-center pointer-events-none ${small ? 'text-xl' : 'text-3xl'}`}>
        {card.glyph}
      </div>
      {komy && <span className="absolute top-1 right-1.5 text-[8px] font-bold text-white/75">★</span>}
      <div className="flex flex-col items-center leading-none self-end rotate-180">
        <span className={`font-bold tracking-tight ${small ? 'text-xs' : 'text-sm'}`}>{card.rank}</span>
        <span className={small ? 'text-[11px]' : 'text-xs'}>{card.glyph}</span>
      </div>
    </button>
  );
}

function CardBack() {
  return (
    <div className="w-[34px] h-[50px] rounded-lg bg-white text-black border border-white flex items-center justify-center relative overflow-hidden">
      <div
        className="absolute inset-1 rounded border border-black/25"
        style={{
          backgroundImage:
            'repeating-linear-gradient(45deg, rgba(0,0,0,0.08) 0, rgba(0,0,0,0.08) 2px, transparent 2px, transparent 5px)',
        }}
      />
    </div>
  );
}

export default function BasraModal({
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
  const [targetScore, setTargetScore] = useState(101);
  const [matchScore, setMatchScore] = useState({ p: 0, b: 0 });

  const [G, setG] = useState(dealInitialRound);
  const [statusMsg, setStatusMsg] = useState('');
  const [basraFlash, setBasraFlash] = useState(null);
  const [roundSummary, setRoundSummary] = useState(null);
  const [exitPrompt, setExitPrompt] = useState(false);

  const timerRef = useRef(null);
  const lastBasraIdRef = useRef(null);

  const triggerBasraBanner = useCallback((who, pts) => {
    setBasraFlash({ label: 'BASRA', sub: `${who} · +${pts}` });
    setTimeout(() => setBasraFlash(null), 1500);
  }, []);

  const online = useOnlineRoom({
    gameType: 'basra',
    open,
    active: mode === 'online',
    initialRoomId,
    initialJoinCode,
    onRoomUpdate: (r) => {
      if (r.status === 'playing' || r.status === 'ended') setScreen('game');
      const ev = r.state?.lastBasraEvent;
      if (ev?.id && ev.id !== lastBasraIdRef.current) {
        lastBasraIdRef.current = ev.id;
        triggerFeedback([45, 35, 70], ev.isMine ? 'win' : 'turn');
        triggerBasraBanner(
          ev.isMine ? (isAr ? 'أنت' : 'You') : r.opponent?.name || (isAr ? 'الخصم' : 'Opponent'),
          ev.pts
        );
      }
    },
  });

  const startBotRound = useCallback(
    (resetMatch = false) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (resetMatch) setMatchScore({ p: 0, b: 0 });
      setG(dealInitialRound());
      setRoundSummary(null);
      setBasraFlash(null);
      setStatusMsg(isAr ? 'دورك — العب ورقة' : 'Your turn — play a card');
    },
    [isAr]
  );

  useEffect(() => {
    if (!open) {
      if (timerRef.current) clearTimeout(timerRef.current);
      lastBasraIdRef.current = null;
      setScreen('menu');
      setExitPrompt(false);
    } else if (initialRoomId || initialJoinCode) {
      setMode('online');
      setScreen('online_lobby');
    }
  }, [open, initialRoomId, initialJoinCode]);

  const finalizeBotRound = useCallback(
    (state) => {
      let pCap = state.playerCaptured;
      let bCap = state.botCaptured;
      if (state.table.length > 0 && state.lastCapturer) {
        if (state.lastCapturer === 'p') pCap += state.table.length;
        else bCap += state.table.length;
      }
      const pPts = (pCap > bCap ? 30 : 0) + state.playerBasraPts;
      const bPts = (bCap > pCap ? 30 : 0) + state.botBasraPts;

      setMatchScore((prev) => ({ p: prev.p + pPts, b: prev.b + bPts }));
      setRoundSummary({ myCap: pCap, oppCap: bCap, myBasra: state.playerBasraPts, oppBasra: state.botBasraPts, myPts: pPts, oppPts: bPts });
      triggerFeedback([50, 40, 80], pPts >= bPts ? 'win' : 'lose');
      setStatusMsg(
        pPts > bPts
          ? isAr ? `كسبت الجولة! +${pPts}` : `You win the round · +${pPts}`
          : bPts > pPts
            ? isAr ? `البوت كسب الجولة · +${bPts}` : `Bot wins the round · +${bPts}`
            : isAr ? 'تعادل!' : 'Round tied!'
      );
      return { ...state, table: [], playerCaptured: pCap, botCaptured: bCap, over: true };
    },
    [isAr]
  );

  const playBotModeCard = useCallback(
    (who, cardIndex) => {
      setG((prev) => {
        if (prev.over || prev.turn !== who) return prev;
        const hand = who === 'p' ? prev.playerHand.slice() : prev.botHand.slice();
        if (cardIndex < 0 || cardIndex >= hand.length) return prev;
        const card = hand.splice(cardIndex, 1)[0];

        const { indices, isBasra, basraPts } = findBestCaptureIndices(card, prev.table);
        let nextTable = prev.table.slice();
        let pCap = prev.playerCaptured, bCap = prev.botCaptured;
        let pBasra = prev.playerBasraPts, bBasra = prev.botBasraPts;
        let lastCapturer = prev.lastCapturer;

        if (indices.length > 0) {
          const capSet = new Set(indices);
          nextTable = prev.table.filter((_, i) => !capSet.has(i));
          if (who === 'p') { pCap += indices.length + 1; if (isBasra) pBasra += basraPts; }
          else { bCap += indices.length + 1; if (isBasra) bBasra += basraPts; }
          lastCapturer = who;
          if (isBasra) {
            triggerFeedback([45, 35, 70], 'win');
            triggerBasraBanner(who === 'p' ? (isAr ? 'أنت' : 'You') : isAr ? 'البوت' : 'Bot', basraPts);
          } else triggerFeedback(16, 'capture');
        } else {
          nextTable.push(card);
          triggerFeedback(10, 'move');
        }

        let nextPlayerHand = who === 'p' ? hand : prev.playerHand;
        let nextBotHand = who === 'b' ? hand : prev.botHand;
        let nextDeck = prev.deck.slice();

        if (nextPlayerHand.length === 0 && nextBotHand.length === 0) {
          if (nextDeck.length >= 8) {
            nextPlayerHand = nextDeck.splice(0, 4);
            nextBotHand = nextDeck.splice(0, 4);
          } else {
            return finalizeBotRound({
              ...prev, deck: nextDeck, table: nextTable, playerHand: nextPlayerHand, botHand: nextBotHand,
              playerCaptured: pCap, botCaptured: bCap, playerBasraPts: pBasra, botBasraPts: bBasra, lastCapturer,
            });
          }
        }

        const nextTurn = who === 'p' ? 'b' : 'p';
        setStatusMsg(nextTurn === 'p' ? (isAr ? 'دورك — العب ورقة' : 'Your turn') : isAr ? 'دور البوت…' : 'Bot’s turn…');
        return {
          ...prev, deck: nextDeck, table: nextTable, playerHand: nextPlayerHand, botHand: nextBotHand,
          playerCaptured: pCap, botCaptured: bCap, playerBasraPts: pBasra, botBasraPts: bBasra, lastCapturer, turn: nextTurn,
        };
      });
    },
    [isAr, triggerBasraBanner, finalizeBotRound]
  );

  useEffect(() => {
    if (!open || screen !== 'game' || mode !== 'bot' || G.over || G.turn !== 'b') return;
    timerRef.current = setTimeout(() => {
      playBotModeCard('b', pickBotCard(G.botHand, G.table, difficulty));
    }, 820);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [open, screen, mode, G.over, G.turn, G.botHand, G.table, difficulty, playBotModeCard]);

  if (!open) return null;

  // Unified view values for Bot & Online
  const oState = mode === 'online' ? online.room?.state : null;
  const oppName = mode === 'online' ? online.room?.opponent?.name || (isAr ? 'الخصم' : 'Opponent') : isAr ? 'البوت' : 'Bot';
  const myScoreDisplay = mode === 'online' ? oState?.myMatchScore || 0 : matchScore.p;
  const oppScoreDisplay = mode === 'online' ? oState?.oppMatchScore || 0 : matchScore.b;
  const activeTarget = mode === 'online' ? oState?.targetScore || 101 : targetScore;
  const oppCardCount = mode === 'online' ? oState?.oppHandCount || 0 : G.botHand.length;
  const deckCount = mode === 'online' ? oState?.deckCount || 0 : G.deck.length;
  const tableCards = mode === 'online' ? oState?.table || [] : G.table;
  const myHandCards = mode === 'online' ? oState?.myHand || [] : G.playerHand;
  const myCaptured = mode === 'online' ? oState?.myCaptured || 0 : G.playerCaptured;
  const oppCaptured = mode === 'online' ? oState?.oppCaptured || 0 : G.botCaptured;
  const myBasra = mode === 'online' ? oState?.myBasraPts || 0 : G.playerBasraPts;
  const oppBasra = mode === 'online' ? oState?.oppBasraPts || 0 : G.botBasraPts;
  const isRoundOver = mode === 'online' ? Boolean(oState?.roundOver) : G.over;
  const isMatchOver =
    mode === 'online'
      ? Boolean(oState?.matchOver)
      : targetScore === 1 || matchScore.p >= targetScore || matchScore.b >= targetScore;
  const activeSummary = mode === 'online' ? oState?.roundSummary : roundSummary;
  const isMyTurn = mode === 'online' ? Boolean(oState?.isMyTurn) && online.room?.status === 'playing' : !G.over && G.turn === 'p';

  const activeStatusText =
    mode === 'online'
      ? online.room?.status === 'cancelled'
        ? isAr ? 'الخصم غادر الغرفة' : 'Opponent left'
        : isRoundOver && activeSummary
          ? activeSummary.myPts > activeSummary.oppPts
            ? isAr ? `كسبت الجولة! +${activeSummary.myPts}` : `You win · +${activeSummary.myPts}`
            : activeSummary.oppPts > activeSummary.myPts
              ? isAr ? `${oppName} كسب الجولة · +${activeSummary.oppPts}` : `${oppName} wins · +${activeSummary.oppPts}`
              : isAr ? 'تعادل!' : 'Tied!'
          : isMyTurn
            ? isAr ? 'دورك — العب ورقة' : 'Your turn'
            : isAr ? `دور ${oppName}…` : `${oppName}’s turn…`
      : statusMsg;

  const rulesSelector = (
    <div className="q-seg w-full">
      <button
        type="button"
        className={`q-seg-btn ${targetScore === 101 ? 'active' : ''}`}
        onClick={() => setTargetScore(101)}
      >
        {isAr ? 'عشرة 101' : '101 pts'}
      </button>
      <button
        type="button"
        className={`q-seg-btn ${targetScore === 1 ? 'active' : ''}`}
        onClick={() => setTargetScore(1)}
      >
        {isAr ? 'دور واحد' : 'Single Round'}
      </button>
    </div>
  );

  return (
    <div className="q-modal" role="dialog" aria-modal="true" aria-label="Basra">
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
        ) : (
          <div className="w-9" />
        )}

        {screen === 'game' && (
          <div className="text-xs text-white/60 font-medium text-center">
            {isAr ? 'أنت' : 'You'} {myScoreDisplay}
            <span className="mx-2 opacity-35">·</span>
            {oppName} {oppScoreDisplay}
            {activeTarget > 1 && (
              <>
                <span className="mx-2 opacity-35">·</span>
                <span className="opacity-65">{isAr ? `إلى ${activeTarget}` : `to ${activeTarget}`}</span>
              </>
            )}
          </div>
        )}

        <button
          type="button"
          className="q-icon-btn"
          onClick={() => (screen === 'game' ? setExitPrompt(true) : onClose())}
          aria-label="Close Basra"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Menu */}
      {screen === 'menu' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-3 text-center q-fade">
            <div className="mb-3">
              <div className="text-3xl font-bold tracking-tight">{isAr ? 'البصرة' : 'Basra'}</div>
              <p className="text-xs text-white/45 mt-1">
                {isAr ? 'كوتشينة مصرية · الولد و 7 الديمن (الكومي)' : 'Egyptian Cards · Jack & 7♢ Komy'}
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

      {/* Bot Setup */}
      {screen === 'bot_setup' && (
        <div className="flex-1 flex items-center justify-center px-5">
          <div className="w-full max-w-[350px] flex flex-col gap-2.5 text-center q-fade">
            <div className="mb-2">
              <div className="text-xl font-bold">{isAr ? 'مستوى البوت' : 'Difficulty'}</div>
            </div>
            {[
              { id: 'easy', en: 'Easy', ar: 'سهل', descEn: 'Casual play', descAr: 'لعب خفيف' },
              { id: 'medium', en: 'Medium', ar: 'متوسط', descEn: 'Smart captures & Basra hunts', descAr: 'تجميع ذكي' },
              { id: 'hard', en: 'Hard', ar: 'صعب', descEn: 'Saves Komy & guards table', descAr: 'حساب الكومي والبصرة' },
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
          gameType="basra"
          title={isAr ? 'البصرة' : 'Basra'}
          lang={lang}
          isSignedIn={isSignedIn}
          friends={friends}
          online={online}
          rulesBar={rulesSelector}
          onCreateRoom={(inviteUsername) =>
            online.createRoom({ options: { targetScore }, inviteUsername })
          }
        />
      )}

      {/* Active Game */}
      {screen === 'game' && (
        <div className="flex-1 flex flex-col justify-between px-4 pb-5 min-h-0 relative">
          <div className="flex flex-col items-center gap-2 pt-1">
            <div className="flex items-center gap-1.5 min-h-[50px]">
              {Array.from({ length: oppCardCount }).map((_, idx) => (
                <CardBack key={idx} />
              ))}
            </div>
            <div className="flex items-center gap-4 text-[11px] text-white/45">
              <span>{oppName}: {oppCaptured}{oppBasra > 0 ? ` (+${oppBasra})` : ''}</span>
              <span>·</span>
              <span>{isAr ? 'الباقي' : 'Deck'}: {deckCount}</span>
              <span>·</span>
              <span>{isAr ? 'أنت' : 'You'}: {myCaptured}{myBasra > 0 ? ` (+${myBasra})` : ''}</span>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center relative my-2 min-h-0">
            {online.room?.status === 'cancelled' ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <p className="text-sm text-white/75">{activeStatusText}</p>
                <button
                  type="button"
                  className="q-pill-btn ghost !h-9 !text-xs"
                  onClick={() => {
                    online.leaveRoom();
                    setScreen('menu');
                  }}
                >
                  {isAr ? 'القائمة' : 'Back to Menu'}
                </button>
              </div>
            ) : isRoundOver && activeSummary ? (
              <div className="w-full max-w-[330px] rounded-2xl border border-white/15 bg-white/[0.04] p-5 text-center flex flex-col gap-3 q-fade">
                <div className="text-base font-bold">{activeStatusText}</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                    <div className="text-white/50 mb-1">{isAr ? 'أنت' : 'You'}</div>
                    <div className="text-lg font-bold">+{activeSummary.myPts}</div>
                    <div className="text-[11px] text-white/45 mt-1">
                      {activeSummary.myCap} {isAr ? 'ورقة' : 'cards'}
                      {activeSummary.myBasra > 0 ? ` · +${activeSummary.myBasra}` : ''}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3">
                    <div className="text-white/50 mb-1">{oppName}</div>
                    <div className="text-lg font-bold">+{activeSummary.oppPts}</div>
                    <div className="text-[11px] text-white/45 mt-1">
                      {activeSummary.oppCap} {isAr ? 'ورقة' : 'cards'}
                      {activeSummary.oppBasra > 0 ? ` · +${activeSummary.oppBasra}` : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="q-pill-btn w-full mt-1"
                  onClick={() => {
                    if (mode === 'online') online.rematch({ resetScores: isMatchOver });
                    else startBotRound(isMatchOver);
                  }}
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>
                    {isMatchOver
                      ? isAr ? 'ماتش جديد' : 'New Match'
                      : isAr ? 'الجولة الجاية' : 'Next Round'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="w-full max-w-[520px] min-h-[150px] rounded-3xl border border-white/10 bg-white/[0.02] p-4 flex flex-wrap items-center justify-center gap-2.5">
                {tableCards.length === 0 ? (
                  <span className="text-xs text-white/25 tracking-wide uppercase">
                    {isAr ? 'الأرض فاضية' : 'Empty Table'}
                  </span>
                ) : (
                  tableCards.map((card) => <PlayingCard key={card.id} card={card} small />)
                )}
              </div>
            )}

            {basraFlash && (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-30 bg-black/55 backdrop-blur-[3px] q-fade">
                <div className="text-5xl font-black tracking-[0.18em] text-white">{basraFlash.label}</div>
                <div className="text-xs uppercase tracking-[0.2em] text-white/70 mt-2">{basraFlash.sub}</div>
              </div>
            )}
          </div>

          <div className="flex flex-col items-center gap-3">
            <div className={`text-xs font-medium min-h-[18px] ${isMyTurn ? 'text-white' : 'text-white/45'}`}>
              {!isRoundOver && activeStatusText}
            </div>

            <div
              className={`flex items-center justify-center gap-2 sm:gap-3 min-h-[104px] transition-all duration-200 ${
                !isRoundOver && !isMyTurn ? 'opacity-30 pointer-events-none translate-y-1' : 'opacity-100'
              }`}
            >
              {myHandCards.map((card, idx) => (
                <PlayingCard
                  key={card.id}
                  card={card}
                  playable={isMyTurn}
                  onClick={() => {
                    if (!isMyTurn) return;
                    if (mode === 'online') {
                      triggerFeedback(12, 'move');
                      online.sendMove({ cardIndex: idx });
                    } else {
                      playBotModeCard('p', idx);
                    }
                  }}
                />
              ))}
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
            <div className="text-sm font-semibold mb-1">{isAr ? 'تطلع من الدور؟' : 'Leave match?'}</div>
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
