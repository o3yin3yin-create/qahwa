'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Hash, User, WifiOff, X } from 'lucide-react';
import DominoesModal from '@/components/DominoesModal';
import TawlaModal from '@/components/TawlaModal';
import BasraModal from '@/components/BasraModal';
import ChessModal from '@/components/ChessModal';
import CheckersModal from '@/components/CheckersModal';
import XoModal from '@/components/XoModal';
import SkrewModal from '@/components/SkrewModal';
import LudoModal from '@/components/LudoModal';
import AccountModal from '@/components/AccountModal';

function LudoIcon() {
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6" fill="none">
      <circle cx="8.5" cy="8.5" r="3.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="19.5" cy="8.5" r="3.5" fill="currentColor" fillOpacity="0.88" />
      <circle cx="8.5" cy="19.5" r="3.5" fill="currentColor" fillOpacity="0.4" />
      <circle cx="19.5" cy="19.5" r="3.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M14 11.2 L14.9 13.1 L16.8 14 L14.9 14.9 L14 16.8 L13.1 14.9 L11.2 14 L13.1 13.1 Z" fill="currentColor" />
    </svg>
  );
}

function SkrewIcon() {
  return (
    <svg viewBox="0 0 28 32" className="w-6 h-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 9c0-3.2 3.2-5.5 7.5-5.5s7.5 2.3 7.5 5.5h-15Z" fill="currentColor" fillOpacity="0.16" />
      <line x1="14" y1="3.5" x2="14" y2="7.2" strokeWidth="1.8" />
      <path d="M11.2 9v15.5L14 29l2.8-4.5V9" />
      <line x1="10" y1="13" x2="18" y2="11.6" />
      <line x1="10" y1="17" x2="18" y2="15.6" />
      <line x1="10" y1="21" x2="18" y2="19.6" />
    </svg>
  );
}

// Ultra-minimal 1.5px monochrome icons
function DominoIcon() {
  return (
    <svg viewBox="0 0 36 22" className="w-8 h-5" fill="none">
      <rect x="1" y="1" width="34" height="20" rx="4.5" stroke="currentColor" strokeWidth="1.5" />
      <line x1="18" y1="1.5" x2="18" y2="20.5" stroke="currentColor" strokeWidth="1.3" />
      <circle cx="6.5" cy="7" r="1.4" fill="currentColor" />
      <circle cx="12.5" cy="15" r="1.4" fill="currentColor" />
      <circle cx="23.5" cy="7" r="1.4" fill="currentColor" />
      <circle cx="29.5" cy="7" r="1.4" fill="currentColor" />
      <circle cx="23.5" cy="15" r="1.4" fill="currentColor" />
      <circle cx="29.5" cy="15" r="1.4" fill="currentColor" />
    </svg>
  );
}

function TawlaIcon() {
  return (
    <svg viewBox="0 0 36 22" className="w-8 h-5" fill="none">
      <rect x="1" y="1" width="34" height="20" rx="3.5" stroke="currentColor" strokeWidth="1.5" />
      <line x1="18" y1="1" x2="18" y2="21" stroke="currentColor" strokeWidth="1.3" />
      <polygon points="5,1.5 11,1.5 8,10" fill="currentColor" fillOpacity="0.3" />
      <polygon points="11,20.5 17,20.5 14,12" stroke="currentColor" strokeWidth="1" />
      <polygon points="19,1.5 25,1.5 22,10" stroke="currentColor" strokeWidth="1" />
      <polygon points="25,20.5 31,20.5 28,12" fill="currentColor" fillOpacity="0.3" />
      <circle cx="8" cy="16.5" r="2.2" fill="currentColor" />
      <circle cx="28" cy="5.5" r="2.2" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function BasraIcon() {
  return (
    <svg viewBox="0 0 36 24" className="w-8 h-5" fill="none">
      <rect x="6" y="3" width="14" height="19" rx="2.5" transform="rotate(-9 13 12)" stroke="currentColor" strokeWidth="1.3" strokeOpacity="0.45" />
      <rect x="15" y="2" width="14" height="19" rx="2.5" transform="rotate(6 22 11)" fill="#000" stroke="currentColor" strokeWidth="1.5" />
      <polygon points="22,8.5 25,12 22,15.5 19,12" transform="rotate(6 22 11)" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function ChessIcon() {
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6" fill="none">
      <path d="M8 23h12M9.5 20.5c.5-4.5 4.5-4 4-9.5-1.5 1.5-3.5 2-4.5 1-.8-.8.2-3 2-5l2-2c1 0 1.8.8 2 1.8 3.2.8 5 3.6 4.8 13.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12.5" cy="9.5" r="0.9" fill="currentColor" />
    </svg>
  );
}

function CheckersIcon() {
  return (
    <svg viewBox="0 0 34 22" className="w-8 h-5" fill="none">
      <circle cx="12" cy="11" r="7.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="12" cy="11" r="4" stroke="currentColor" strokeWidth="1" strokeOpacity="0.4" />
      <circle cx="22" cy="11" r="7.5" fill="currentColor" stroke="#000" strokeWidth="1.2" />
    </svg>
  );
}

function XoIcon() {
  return (
    <svg viewBox="0 0 34 22" className="w-8 h-5" fill="none">
      <line x1="6" y1="6" x2="14" y2="16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <line x1="14" y1="6" x2="6" y2="16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <circle cx="24" cy="11" r="5.2" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

const GAMES = [
  { id: 'skrew', titleAr: 'سكرو', titleEn: 'Skrew', subAr: '2–6 · بوت · أونلاين', subEn: '2–6 · Bot · Online', Icon: SkrewIcon, wide: true, badge: '2–6' },
  { id: 'ludo', titleAr: 'لودو', titleEn: 'Ludo', subAr: '2–8 · بوت · أونلاين', subEn: '2–8 · Bot · Online', Icon: LudoIcon, wide: true, badge: '2–8' },
  { id: 'domino', titleAr: 'الدومنة', titleEn: 'Dominoes', subAr: 'بوت · أونلاين', subEn: 'Bot · Online', Icon: DominoIcon },
  { id: 'tawla', titleAr: 'الطاولة', titleEn: 'Tawla', subAr: 'بوت · أونلاين', subEn: 'Bot · Online', Icon: TawlaIcon },
  { id: 'basra', titleAr: 'البصرة', titleEn: 'Basra', subAr: 'بوت · أونلاين', subEn: 'Bot · Online', Icon: BasraIcon },
  { id: 'chess', titleAr: 'الشطرنج', titleEn: 'Chess', subAr: 'بوت · أونلاين', subEn: 'Bot · Online', Icon: ChessIcon },
  { id: 'checkers', titleAr: 'الداما', titleEn: 'Checkers', subAr: 'بوت · أونلاين', subEn: 'Bot · Online', Icon: CheckersIcon },
  { id: 'xo', titleAr: 'إكس أو', titleEn: 'XO', subAr: 'بوت · أونلاين', subEn: 'Bot · Online', Icon: XoIcon },
];

const GAME_NAMES = {
  skrew: { ar: 'سكرو', en: 'Skrew' },
  ludo: { ar: 'لودو', en: 'Ludo' },
  domino: { ar: 'دومنة', en: 'Dominoes' },
  tawla: { ar: 'طاولة', en: 'Tawla' },
  basra: { ar: 'بصرة', en: 'Basra' },
  chess: { ar: 'شطرنج', en: 'Chess' },
  checkers: { ar: 'داما', en: 'Checkers' },
  xo: { ar: 'إكس أو', en: 'XO' },
};

export default function QahwaHomePage() {
  const [lang, setLang] = useState('en');
  const [activeGame, setActiveGame] = useState(null);
  const [launchRoomId, setLaunchRoomId] = useState(null);
  const [launchJoinCode, setLaunchJoinCode] = useState(null);

  const [quickJoinOpen, setQuickJoinOpen] = useState(false);
  const [quickCodeInput, setQuickCodeInput] = useState('');
  const [quickJoinErr, setQuickJoinErr] = useState('');
  const [quickJoinBusy, setQuickJoinBusy] = useState(false);

  const [accountOpen, setAccountOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [auth, setAuth] = useState({ user: null, friends: [], incoming: [], outgoing: [], invites: [] });

  const fetchAuth = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
      const res = await fetch('/api/auth/me', { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setAuth(data);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncOnline = () => {
      const offline = navigator.onLine === false;
      setIsOffline(offline);
      if (!offline) fetchAuth();
    };
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, [fetchAuth]);

  // Load lang, auth, and QR deep links (/?dominoCode=XXXX or /?joinGame=tawla&code=XXXX)
  useEffect(() => {
    try {
      const saved = localStorage.getItem('qahwa_lang');
      if (saved === 'en' || saved === 'ar') setLang(saved);
    } catch {}

    fetchAuth();

    const params = new URLSearchParams(window.location.search);
    const dominoCode = params.get('dominoCode')?.replace(/\D/g, '').slice(0, 4);
    const joinGame = params.get('joinGame');
    const code = params.get('code')?.replace(/\D/g, '').slice(0, 4);

    if (dominoCode?.length === 4) {
      window.history.replaceState({}, '', window.location.pathname);
      setLaunchJoinCode(dominoCode);
      setLaunchRoomId(null);
      setActiveGame('domino');
    } else if (joinGame && code?.length === 4 && GAME_NAMES[joinGame]) {
      window.history.replaceState({}, '', window.location.pathname);
      setLaunchJoinCode(code);
      setLaunchRoomId(null);
      setActiveGame(joinGame);
    }
  }, [fetchAuth]);

  // Poll invites & incoming friend requests quietly when signed in & online
  useEffect(() => {
    if (!auth.user || isOffline) return;
    const t = setInterval(fetchAuth, 4500);
    return () => clearInterval(t);
  }, [auth.user, isOffline, fetchAuth]);

  const toggleLang = () => {
    const next = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    try {
      localStorage.setItem('qahwa_lang', next);
    } catch {}
  };

  const isAr = lang === 'ar';
  const isSignedIn = Boolean(auth.user);
  const hasNotif = (auth.incoming?.length || 0) > 0;

  const openGameClean = (gameId) => {
    setLaunchRoomId(null);
    setLaunchJoinCode(null);
    setActiveGame(gameId);
  };

  const closeActiveGame = () => {
    setActiveGame(null);
    setLaunchRoomId(null);
    setLaunchJoinCode(null);
    fetchAuth();
  };

  const handleQuickJoinSubmit = async (e) => {
    e.preventDefault();
    const clean = quickCodeInput.replace(/\D/g, '').slice(0, 4);
    if (clean.length !== 4 || quickJoinBusy) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setQuickJoinErr(isAr ? 'أنت أوفلاين — اللعب ضد البوت شغال أوفلاين' : 'You are offline — vs Bot works offline');
      return;
    }
    setQuickJoinBusy(true);
    setQuickJoinErr('');
    try {
      const res = await fetch(`/api/online?lookupCode=${encodeURIComponent(clean)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.gameType) {
        if (res.status === 429 || data?.error === 'too_many_attempts') {
          const wait = data?.retryAfterSec || 10;
          setQuickJoinErr(
            isAr
              ? `محاولات غلط كتير — استنى ${wait} ثانية وجرب تاني`
              : `Too many wrong codes — wait ${wait}s and try again`
          );
        } else if (data?.retryAfterSec > 0) {
          setQuickJoinErr(
            isAr
              ? `كود غلط — استنى ${data.retryAfterSec} ثانية قبل المحاولة الجاية`
              : `Room not found — wait ${data.retryAfterSec}s before trying again`
          );
        } else {
          setQuickJoinErr(isAr ? 'مفيش غرفة بالكود ده' : 'Room code not found');
        }
        return;
      }
      setQuickJoinOpen(false);
      setQuickCodeInput('');
      setLaunchRoomId(null);
      setLaunchJoinCode(clean);
      setActiveGame(data.gameType);
    } catch {
      setQuickJoinErr(isAr ? 'مشكلة في الاتصال' : 'Connection error');
    } finally {
      setQuickJoinBusy(false);
    }
  };

  const acceptInvite = async (inv) => {
    try {
      await fetch('/api/auth/me', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dismiss_invite', inviteId: inv.id }),
      });
    } catch {}
    setAuth((prev) => ({ ...prev, invites: (prev.invites || []).filter((i) => i.id !== inv.id) }));
    setLaunchJoinCode(null);
    setLaunchRoomId(inv.roomId);
    setActiveGame(inv.gameType);
  };

  const dismissInvite = async (inviteId) => {
    setAuth((prev) => ({ ...prev, invites: (prev.invites || []).filter((i) => i.id !== inviteId) }));
    try {
      await fetch('/api/auth/me', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dismiss_invite', inviteId }),
      });
    } catch {}
  };

  const latestInvite = auth.invites?.[0] || null;

  return (
    <main
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-dvh bg-black text-white flex flex-col items-center justify-center px-5 pt-[max(2.5rem,calc(env(safe-area-inset-top)+1rem))] pb-[max(2.5rem,calc(env(safe-area-inset-bottom)+1rem))]"
    >
      <div className="w-full max-w-[400px] flex flex-col gap-9">
        {/* Whisper-quiet top bar */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight">
              {isAr ? 'عشرة' : '3shra'}
            </h1>
            {isOffline && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-white/15 bg-white/[0.05] text-[10px] font-semibold text-white/60">
                <WifiOff className="w-2.5 h-2.5" />
                <span>{isAr ? 'أوفلاين' : 'Offline'}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Account button */}
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              className={`relative w-9 h-9 rounded-full border inline-flex items-center justify-center cursor-pointer transition-colors ${
                isSignedIn
                  ? 'border-white/35 bg-white text-black font-bold text-xs'
                  : 'border-white/12 bg-transparent hover:bg-white/10 text-white/70 hover:text-white'
              }`}
              aria-label={isAr ? 'الحساب' : 'Account'}
              title={isSignedIn ? `@${auth.user.username}` : isAr ? 'تسجيل الدخول' : 'Sign In'}
            >
              {isSignedIn ? (
                (auth.user.name || auth.user.username)[0].toUpperCase()
              ) : (
                <User className="w-4 h-4" />
              )}
              {hasNotif && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-white ring-2 ring-black" />
              )}
            </button>

            {/* Universal 4-digit Room Code join */}
            <button
              type="button"
              onClick={() => { setQuickJoinErr(''); setQuickJoinOpen(true); }}
              className="w-9 h-9 rounded-full border border-white/12 bg-transparent hover:bg-white/10 text-white/70 hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
              aria-label={isAr ? 'دخول بكود غرفة' : 'Join room code'}
              title={isAr ? 'دخول بكود غرفة' : 'Join room code'}
            >
              <Hash className="w-4 h-4" />
            </button>

            {/* Language toggle */}
            <button
              type="button"
              onClick={toggleLang}
              className="w-9 h-9 rounded-full border border-white/12 bg-transparent hover:bg-white/10 text-[11px] font-semibold text-white/70 hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
              aria-label="Switch language"
            >
              {isAr ? 'EN' : 'ع'}
            </button>
          </div>
        </header>

        {/* Live Friend Game Invite Pill (only shown when invited) */}
        {latestInvite && (
          <div className="rounded-2xl border border-white/25 bg-white/[0.06] px-4 py-3 flex items-center justify-between gap-3 q-fade">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                {latestInvite.fromName}{' '}
                <span className="text-white/55 font-normal">
                  {isAr
                    ? `دعاك لدور ${GAME_NAMES[latestInvite.gameType]?.ar || latestInvite.gameType}`
                    : `invited you to ${GAME_NAMES[latestInvite.gameType]?.en || latestInvite.gameType}`}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => acceptInvite(latestInvite)}
                className="h-7 px-3 rounded-full bg-white text-black text-[11px] font-semibold cursor-pointer"
              >
                {isAr ? 'قبول' : 'Join'}
              </button>
              <button
                type="button"
                onClick={() => dismissInvite(latestInvite.id)}
                className="w-7 h-7 rounded-full border border-white/15 text-white/60 flex items-center justify-center cursor-pointer"
                aria-label="Dismiss"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Ultra-minimal monochrome grid */}
        <section className="grid grid-cols-2 gap-3">
          {GAMES.map((game) => {
            const Icon = game.Icon;
            return (
              <button
                key={game.id}
                type="button"
                onClick={() => openGameClean(game.id)}
                className={`group rounded-[22px] border border-white/[0.11] bg-white/[0.025] hover:bg-white hover:text-black hover:border-white p-5 flex text-start cursor-pointer transition-all duration-200 active:scale-[0.97] ${
                  game.wide
                    ? 'col-span-2 flex-row items-center justify-between h-[82px]'
                    : 'aspect-[1.22/1] flex-col items-start justify-between'
                }`}
              >
                {game.wide ? (
                  <>
                    <div className="flex items-center gap-3.5">
                      <div className="text-white/85 group-hover:text-black transition-colors">
                        <Icon />
                      </div>
                      <div>
                        <div className="text-[16px] font-semibold tracking-tight leading-tight">
                          {isAr ? game.titleAr : game.titleEn}
                        </div>
                        <div className="text-[11px] text-white/35 group-hover:text-black/50 mt-0.5 transition-colors">
                          {isAr ? game.subAr : game.subEn}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-white/30 group-hover:text-black/50 font-mono transition-colors">
                      {game.badge || '2–6'}
                    </span>
                  </>
                ) : (
                  <>
                    <div className="text-white/85 group-hover:text-black transition-colors">
                      <Icon />
                    </div>

                    <div>
                      <div className="text-[15px] font-semibold tracking-tight leading-tight">
                        {isAr ? game.titleAr : game.titleEn}
                      </div>
                      <div className="text-[11px] text-white/35 group-hover:text-black/50 mt-1 transition-colors">
                        {isAr ? game.subAr : game.subEn}
                      </div>
                    </div>
                  </>
                )}
              </button>
            );
          })}
        </section>
      </div>

      {/* Universal 4-Digit Room Code Modal (works for ALL 6 games) */}
      {quickJoinOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-5"
          onClick={() => setQuickJoinOpen(false)}
        >
          <form
            onSubmit={handleQuickJoinSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[300px] rounded-3xl bg-[#0a0a0a] border border-white/15 p-5 flex flex-col gap-4 text-center q-fade"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-[0.18em] text-white/45 font-semibold">
                {isAr ? 'كود الغرفة' : 'Room Code'}
              </span>
              <button
                type="button"
                onClick={() => setQuickJoinOpen(false)}
                className="q-icon-btn !w-7 !h-7"
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {quickJoinErr && (
              <p className="text-xs text-white/80 underline underline-offset-4">{quickJoinErr}</p>
            )}

            <input
              type="text"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              value={quickCodeInput}
              onChange={(e) => {
                setQuickJoinErr('');
                setQuickCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4));
              }}
              placeholder="0000"
              dir="ltr"
              className="w-full bg-black border border-white/25 rounded-2xl px-4 py-3 text-center font-mono text-3xl font-bold tracking-[0.32em] text-white placeholder:text-white/20 focus:outline-none focus:border-white"
            />

            <button
              type="submit"
              disabled={quickCodeInput.length !== 4 || quickJoinBusy}
              className="q-pill-btn w-full"
            >
              {quickJoinBusy ? '…' : isAr ? 'دخول' : 'Join'}
            </button>
          </form>
        </div>
      )}

      {/* Account & Friends Modal */}
      <AccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        lang={lang}
        auth={auth}
        onRefreshAuth={fetchAuth}
      />

      {/* Game Modals */}
      <SkrewModal
        open={activeGame === 'skrew'}
        onClose={closeActiveGame}
        lang={lang}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'skrew' ? launchRoomId : null}
        initialJoinCode={activeGame === 'skrew' ? launchJoinCode : null}
      />

      <LudoModal
        open={activeGame === 'ludo'}
        onClose={closeActiveGame}
        lang={lang}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'ludo' ? launchRoomId : null}
        initialJoinCode={activeGame === 'ludo' ? launchJoinCode : null}
      />

      <DominoesModal
        open={activeGame === 'domino'}
        onClose={closeActiveGame}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'domino' ? launchRoomId : null}
        initialJoinCode={activeGame === 'domino' ? launchJoinCode : null}
      />

      <TawlaModal
        open={activeGame === 'tawla'}
        onClose={closeActiveGame}
        lang={lang}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'tawla' ? launchRoomId : null}
        initialJoinCode={activeGame === 'tawla' ? launchJoinCode : null}
      />

      <BasraModal
        open={activeGame === 'basra'}
        onClose={closeActiveGame}
        lang={lang}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'basra' ? launchRoomId : null}
        initialJoinCode={activeGame === 'basra' ? launchJoinCode : null}
      />

      <ChessModal
        open={activeGame === 'chess'}
        onClose={closeActiveGame}
        lang={lang}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'chess' ? launchRoomId : null}
        initialJoinCode={activeGame === 'chess' ? launchJoinCode : null}
      />

      <CheckersModal
        open={activeGame === 'checkers'}
        onClose={closeActiveGame}
        lang={lang}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'checkers' ? launchRoomId : null}
        initialJoinCode={activeGame === 'checkers' ? launchJoinCode : null}
      />

      <XoModal
        open={activeGame === 'xo'}
        onClose={closeActiveGame}
        lang={lang}
        isSignedIn={isSignedIn}
        friends={auth.friends}
        initialRoomId={activeGame === 'xo' ? launchRoomId : null}
        initialJoinCode={activeGame === 'xo' ? launchJoinCode : null}
      />
    </main>
  );
}
