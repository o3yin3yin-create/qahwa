'use client';

import React, { useEffect, useState } from 'react';
import { Check, Copy, Loader2, QrCode, Send, User } from 'lucide-react';
import QRCode from 'qrcode';
import LocalQrScanner from '@/components/LocalQrScanner';

function extractCode(raw) {
  const str = String(raw || '').trim();
  const m = str.match(/code=(\d{4})/i);
  if (m) return m[1];
  const digits = str.replace(/\D/g, '');
  return digits.length === 4 ? digits : '';
}

export default function OnlineRoomLobby({
  gameType,
  title,
  lang = 'ar',
  isSignedIn = false,
  friends = [],
  online,
  onCreateRoom,
  rulesBar = null,
}) {
  const isAr = lang === 'ar';
  const [codeInput, setCodeInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);

  const { room, busy, error, setError, guestName, setGuestName, joinByCode, leaveRoom } = online;

  useEffect(() => {
    const code = room?.joinCode;
    if (!code || room?.status !== 'waiting') {
      setQrUrl('');
      return;
    }
    let cancelled = false;
    const link =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?joinGame=${encodeURIComponent(gameType)}&code=${code}`
        : code;
    QRCode.toDataURL(link, {
      width: 210,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((u) => {
        if (!cancelled) setQrUrl(u);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [room?.joinCode, room?.status, gameType]);

  const copyCode = async () => {
    if (!room?.joinCode) return;
    try {
      await navigator.clipboard.writeText(room.joinCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  };

  // Waiting Room View
  if (room?.status === 'waiting') {
    return (
      <div className="flex-1 flex items-center justify-center px-5 overflow-y-auto">
        <div className="w-full max-w-[340px] flex flex-col items-center gap-4 text-center py-4 q-fade">
          <div className="flex flex-col items-center gap-1.5">
            <span className="text-[11px] uppercase tracking-[0.2em] text-white/45 font-semibold">
              {isAr ? 'كود الغرفة' : 'Room Code'}
            </span>
            <button
              type="button"
              onClick={copyCode}
              dir="ltr"
              className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-2xl bg-white/[0.06] border border-white/20 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span className="text-3xl font-bold font-mono tracking-[0.28em] text-white pl-1">
                {room.joinCode}
              </span>
              {copied ? (
                <Check className="w-4 h-4 text-white" />
              ) : (
                <Copy className="w-4 h-4 text-white/55" />
              )}
            </button>
          </div>

          {qrUrl && (
            <div className="p-2.5 rounded-2xl bg-white">
              <img src={qrUrl} alt="Room QR" className="w-40 h-40 block" />
            </div>
          )}

          <div className="flex items-center gap-2 text-xs text-white/55">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>
              {isAr ? 'في انتظار اللاعب التاني…' : 'Waiting for opponent to join…'}
            </span>
          </div>

          <button
            type="button"
            className="q-pill-btn ghost !h-9 !text-xs mt-1"
            onClick={() => leaveRoom()}
          >
            {isAr ? 'إلغاء الغرفة' : 'Cancel'}
          </button>
        </div>
      </div>
    );
  }

  // Room Cancelled View
  if (room?.status === 'cancelled') {
    return (
      <div className="flex-1 flex items-center justify-center px-5">
        <div className="w-full max-w-[320px] flex flex-col items-center gap-4 text-center q-fade">
          <p className="text-sm text-white/75">
            {isAr ? 'الغرفة اتقفلت.' : 'Room was closed.'}
          </p>
          <button
            type="button"
            className="q-pill-btn ghost !h-10 !text-sm"
            onClick={() => leaveRoom()}
          >
            {isAr ? 'رجوع' : 'Back'}
          </button>
        </div>
      </div>
    );
  }

  // Create / Join / Invite Lobby View
  return (
    <div className="flex-1 flex items-center justify-center px-5 overflow-y-auto">
      <div className="w-full max-w-[350px] flex flex-col items-center gap-3 py-4 text-center q-fade">
        <div className="mb-1">
          <div className="text-xl font-bold text-white">
            {title} · {isAr ? 'أونلاين' : 'Online'}
          </div>
          <p className="text-xs text-white/45 mt-1">
            {isAr ? 'ادعي صاحبك أو العب بكود غرفة من 4 أرقام' : 'Invite a friend or share a 4-digit code'}
          </p>
        </div>

        {error && (
          <p className="text-xs text-white/80 underline underline-offset-4">{error}</p>
        )}

        {!isSignedIn && !scanning && (
          <input
            type="text"
            maxLength={16}
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder={isAr ? 'اسمك (اختياري)' : 'Your name (optional)'}
            className="w-full bg-white/[0.04] border border-white/15 rounded-2xl px-4 py-2.5 text-sm text-white text-center placeholder:text-white/30 focus:outline-none focus:border-white/45"
          />
        )}

        {scanning ? (
          <LocalQrScanner
            onScan={(raw) => {
              const extracted = extractCode(raw);
              setScanning(false);
              if (extracted) joinByCode(extracted);
              else setError(isAr ? 'الكود مش صالح' : 'Invalid QR code');
            }}
            onCancel={() => setScanning(false)}
          />
        ) : (
          <>
            {/* Signed-in Friends 1-tap Invite */}
            {isSignedIn && friends.length > 0 && (
              <div className="w-full flex flex-col gap-1.5 text-start">
                <span className="text-[10px] uppercase tracking-[0.18em] text-white/40 px-1">
                  {isAr ? 'دعوة صديق' : 'Invite a Friend'}
                </span>
                <div className="flex flex-col gap-1.5 max-h-[150px] overflow-y-auto">
                  {friends.map((f) => {
                    const u = f?.user;
                    if (!u?.username) return null;
                    return (
                      <button
                        key={f.friendshipId || u.username}
                        type="button"
                        disabled={busy}
                        onClick={() => onCreateRoom(u.username)}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-white/[0.04] border border-white/10 hover:bg-white/[0.09] hover:border-white/25 cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                            <User className="w-3.5 h-3.5 text-white/75" />
                          </div>
                          <div className="min-w-0 text-start">
                            <div className="text-xs font-semibold text-white truncate">
                              {u.name || u.username}
                            </div>
                            <div className="text-[10px] text-white/40 truncate">@{u.username}</div>
                          </div>
                        </div>
                        <Send className="w-3.5 h-3.5 text-white/60 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Join by 4-Digit Code */}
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
                  onChange={(e) => {
                    setError('');
                    setCodeInput(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && codeInput.length === 4) joinByCode(codeInput);
                  }}
                  placeholder="0000"
                  className="flex-1 min-w-0 bg-black border border-white/20 rounded-xl px-3 py-2 text-center font-mono text-2xl font-bold tracking-[0.28em] text-white placeholder:text-white/20 focus:outline-none focus:border-white/55"
                />
                <button
                  type="button"
                  disabled={codeInput.length !== 4 || busy}
                  onClick={() => joinByCode(codeInput)}
                  className="q-pill-btn !h-11 !px-5 !text-xs"
                >
                  {busy ? '…' : isAr ? 'دخول' : 'Join'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setScanning(true);
                }}
                className="w-full h-8 rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/10 text-[11px] font-medium text-white/75 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{isAr ? 'امسح كود QR' : 'Scan Room QR'}</span>
              </button>
            </div>

            <div className="w-full flex items-center gap-3">
              <div className="flex-1 h-px bg-white/10" />
              <span className="text-[10px] uppercase tracking-widest text-white/30">
                {isAr ? 'أو' : 'or'}
              </span>
              <div className="flex-1 h-px bg-white/10" />
            </div>

            {rulesBar}

            <button
              type="button"
              disabled={busy}
              onClick={() => onCreateRoom(null)}
              className="q-pill-btn w-full"
            >
              {busy
                ? isAr
                  ? 'جاري الإنشاء…'
                  : 'Creating…'
                : isAr
                  ? 'اعمل غرفة جديدة'
                  : 'Create Room'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
