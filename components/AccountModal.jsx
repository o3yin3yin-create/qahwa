'use client';

import React, { useState } from 'react';
import { Check, Loader2, LogOut, Trash2, User, UserPlus, X } from 'lucide-react';

export default function AccountModal({
  open,
  onClose,
  lang = 'ar',
  auth,
  onRefreshAuth,
}) {
  const isAr = lang === 'ar';
  const { user, friends = [], incoming = [], outgoing = [] } = auth || {};

  const [tab, setTab] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [friendInput, setFriendInput] = useState('');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendMsg, setFriendMsg] = useState('');

  if (!open) return null;

  const translateErr = (code) => {
    const map = {
      invalid_credentials: isAr ? 'اسم المستخدم أو كلمة السر غلط' : 'Invalid username or password',
      username_taken: isAr ? 'اسم المستخدم مستخدم بالفعل' : 'Username is already taken',
      username_too_short: isAr ? 'اسم المستخدم لازم 3 حروف على الأقل' : 'Username must be at least 3 characters',
      password_too_short: isAr ? 'كلمة السر لازم 4 حروف على الأقل' : 'Password must be at least 4 characters',
      user_not_found: isAr ? 'مفيش حساب بالاسم ده' : 'User not found',
      cannot_add_self: isAr ? 'مينفعش تضيف نفسك' : 'Cannot add yourself',
      already_friends: isAr ? 'أنتوا أصحاب بالفعل' : 'Already friends',
      request_already_sent: isAr ? 'الطلب مبعوت بالفعل' : 'Request already sent',
    };
    return map[code] || (isAr ? 'حصل خطأ، حاول تاني' : 'Something went wrong');
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const endpoint = tab === 'register' ? '/api/auth/register' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          ...(tab === 'register' ? { name } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(translateErr(data?.error));
        return;
      }
      setPassword('');
      setName('');
      setUsername('');
      await onRefreshAuth?.();
    } catch {
      setError(isAr ? 'مشكلة في الاتصال' : 'Connection error');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      await onRefreshAuth?.();
    } finally {
      setBusy(false);
    }
  };

  const handleAddFriend = async (e) => {
    e.preventDefault();
    if (!friendInput.trim() || friendBusy) return;
    setFriendBusy(true);
    setFriendMsg('');
    try {
      const res = await fetch('/api/friends', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add', username: friendInput }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFriendMsg(translateErr(data?.error));
        return;
      }
      setFriendInput('');
      setFriendMsg(
        data?.status === 'accepted'
          ? isAr
            ? 'بقيتوا أصحاب!'
            : 'You are now friends!'
          : isAr
            ? 'تم إرسال طلب الصداقة'
            : 'Friend request sent'
      );
      await onRefreshAuth?.();
    } finally {
      setFriendBusy(false);
    }
  };

  const handleFriendAction = async (action, friendshipId) => {
    try {
      await fetch('/api/friends', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, friendshipId }),
      });
      await onRefreshAuth?.();
    } catch {}
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-5"
      onClick={onClose}
    >
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[360px] max-h-[85dvh] overflow-y-auto rounded-3xl bg-[#080808] border border-white/15 p-5 flex flex-col gap-4 q-fade"
      >
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-white">
            {user
              ? isAr
                ? 'حسابك'
                : 'Account'
              : tab === 'login'
                ? isAr
                  ? 'تسجيل الدخول'
                  : 'Sign In'
                : isAr
                  ? 'حساب جديد'
                  : 'Create Account'}
          </span>
          <button type="button" onClick={onClose} className="q-icon-btn !w-8 !h-8" aria-label="Close">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {!user ? (
          <>
            <div className="q-seg">
              <button
                type="button"
                className={`q-seg-btn ${tab === 'login' ? 'active' : ''}`}
                onClick={() => { setTab('login'); setError(''); }}
              >
                {isAr ? 'دخول' : 'Sign In'}
              </button>
              <button
                type="button"
                className={`q-seg-btn ${tab === 'register' ? 'active' : ''}`}
                onClick={() => { setTab('register'); setError(''); }}
              >
                {isAr ? 'حساب جديد' : 'Sign Up'}
              </button>
            </div>

            {error && (
              <p className="text-xs text-white/80 underline underline-offset-4 text-center">{error}</p>
            )}

            <form onSubmit={handleAuthSubmit} className="flex flex-col gap-2.5">
              {tab === 'register' && (
                <input
                  type="text"
                  maxLength={24}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isAr ? 'الاسم (مثال: عمر)' : 'Display name'}
                  className="w-full bg-black border border-white/15 rounded-2xl px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/50"
                />
              )}

              <input
                type="text"
                maxLength={20}
                required
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={isAr ? 'اسم المستخدم (@username)' : 'Username'}
                className="w-full bg-black border border-white/15 rounded-2xl px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/50"
              />

              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isAr ? 'كلمة السر' : 'Password'}
                className="w-full bg-black border border-white/15 rounded-2xl px-4 py-2.5 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/50"
              />

              <button type="submit" disabled={busy} className="q-pill-btn w-full mt-1">
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : tab === 'register' ? (
                  isAr ? 'إنشاء الحساب' : 'Create Account'
                ) : isAr ? (
                  'تسجيل الدخول'
                ) : (
                  'Sign In'
                )}
              </button>
            </form>
          </>
        ) : (
          <>
            {/* Profile Card */}
            <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-white text-black font-bold flex items-center justify-center shrink-0">
                  {(user.name || user.username || '?')[0].toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{user.name}</div>
                  <div className="text-xs text-white/45 truncate" dir="ltr">
                    @{user.username}
                  </div>
                </div>
              </div>
              <div className="text-end shrink-0 tabular-nums">
                <div className="text-xs font-semibold text-white">
                  {user.stats?.wins || 0}W · {user.stats?.losses || 0}L
                </div>
                <div className="text-[10px] text-white/40">
                  {user.stats?.games || 0} {isAr ? 'ماتش' : 'games'}
                </div>
              </div>
            </div>

            {/* Add Friend */}
            <form onSubmit={handleAddFriend} className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={20}
                  dir="ltr"
                  value={friendInput}
                  onChange={(e) => { setFriendInput(e.target.value); setFriendMsg(''); }}
                  placeholder={isAr ? 'أضف صديق بـ @username' : 'Add friend by @username'}
                  className="flex-1 min-w-0 bg-black border border-white/15 rounded-xl px-3.5 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-white/50"
                />
                <button
                  type="submit"
                  disabled={!friendInput.trim() || friendBusy}
                  className="h-9 px-3.5 rounded-xl bg-white text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-35"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إضافة' : 'Add'}</span>
                </button>
              </div>
              {friendMsg && <p className="text-[11px] text-white/65 px-1">{friendMsg}</p>}
            </form>

            {/* Incoming Friend Requests */}
            {incoming.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] uppercase tracking-[0.18em] text-white/45">
                  {isAr ? 'طلبات صداقة' : 'Friend Requests'}
                </span>
                {incoming.map((req) => (
                  <div
                    key={req.friendshipId}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.05] border border-white/15"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">{req.user.name}</div>
                      <div className="text-[10px] text-white/40" dir="ltr">@{req.user.username}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleFriendAction('accept', req.friendshipId)}
                        className="w-7 h-7 rounded-full bg-white text-black flex items-center justify-center cursor-pointer"
                        aria-label="Accept"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleFriendAction('decline', req.friendshipId)}
                        className="w-7 h-7 rounded-full border border-white/20 text-white/70 flex items-center justify-center cursor-pointer"
                        aria-label="Decline"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Accepted Friends List */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] uppercase tracking-[0.18em] text-white/45">
                {isAr ? `الأصدقاء (${friends.length})` : `Friends (${friends.length})`}
              </span>
              {friends.length === 0 ? (
                <p className="text-xs text-white/35 py-2">
                  {isAr ? 'لسه مفيش أصدقاء — ضيف صحابك بالـ username.' : 'No friends yet — add friends by username.'}
                </p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-[160px] overflow-y-auto">
                  {friends.map((f) => (
                    <div
                      key={f.friendshipId}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <User className="w-3.5 h-3.5 text-white/50 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{f.user.name}</div>
                          <div className="text-[10px] text-white/40" dir="ltr">@{f.user.username}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleFriendAction('remove', f.friendshipId)}
                        className="text-white/35 hover:text-white cursor-pointer p-1"
                        aria-label="Remove friend"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {outgoing.length > 0 && (
                <p className="text-[10px] text-white/35 pt-1">
                  {isAr
                    ? `طلبات مرسلة: ${outgoing.map((o) => `@${o.user.username}`).join(', ')}`
                    : `Pending: ${outgoing.map((o) => `@${o.user.username}`).join(', ')}`}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleLogout}
              className="q-pill-btn ghost !h-10 !text-xs w-full mt-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
