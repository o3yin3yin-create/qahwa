'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

function getGuestId() {
  if (typeof window === 'undefined') return 'guest_ssr001';
  try {
    let id = sessionStorage.getItem('qahwa_guest_id');
    if (!id || !/^guest_[a-zA-Z0-9_-]{6,32}$/.test(id)) {
      id = `guest_${Math.random().toString(36).slice(2, 11)}${Date.now().toString(36).slice(-4)}`;
      sessionStorage.setItem('qahwa_guest_id', id);
    }
    return id;
  } catch {
    return `guest_${Math.random().toString(36).slice(2, 14)}`;
  }
}

export function useOnlineRoom({
  gameType,
  open,
  active,
  initialRoomId = null,
  initialJoinCode = null,
  onRoomUpdate,
}) {
  const [room, setRoom] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [guestName, setGuestNameState] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem('qahwa_guest_name') || '';
    } catch {
      return '';
    }
  });

  const guestIdRef = useRef(null);
  if (!guestIdRef.current && typeof window !== 'undefined') {
    guestIdRef.current = getGuestId();
  }

  const sseRef = useRef(null);
  const sseLiveRef = useRef(false);
  const roomIdRef = useRef(null);
  const onUpdateRef = useRef(onRoomUpdate);
  useEffect(() => {
    onUpdateRef.current = onRoomUpdate;
  }, [onRoomUpdate]);

  const setGuestName = useCallback((val) => {
    setGuestNameState(val);
    try {
      localStorage.setItem('qahwa_guest_name', val);
    } catch {}
  }, []);

  const actorPayload = useCallback(() => {
    const gid = guestIdRef.current || getGuestId();
    guestIdRef.current = gid;
    return {
      guestId: gid,
      ...(guestName.trim() ? { guestName: guestName.trim() } : {}),
    };
  }, [guestName]);

  const closeSse = useCallback(() => {
    if (sseRef.current) {
      try {
        sseRef.current.close();
      } catch {}
      sseRef.current = null;
    }
    sseLiveRef.current = false;
  }, []);

  const applyRoom = useCallback((nextRoom) => {
    if (!nextRoom) return;
    roomIdRef.current = nextRoom.roomId;
    setRoom(nextRoom);
    onUpdateRef.current?.(nextRoom);
  }, []);

  const postApi = useCallback(
    async (payload) => {
      const res = await fetch('/api/online', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...actorPayload(), ...payload }),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    },
    [actorPayload]
  );

  const createRoom = useCallback(
    async ({ options = {}, initialState = null, inviteUsername = null } = {}) => {
      setBusy(true);
      setError('');
      try {
        const { ok, data } = await postApi({
          action: 'create',
          gameType,
          options,
          initialState,
          ...(inviteUsername ? { inviteUsername } : {}),
        });
        if (!ok) {
          setError(data?.error || 'Could not create room');
          return null;
        }
        applyRoom(data.room);
        return data.room;
      } catch {
        setError('Connection error');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [postApi, gameType, applyRoom]
  );

  const joinByCode = useCallback(
    async (rawCode) => {
      const clean = String(rawCode || '').replace(/\D/g, '').slice(0, 4);
      if (clean.length !== 4) {
        setError('Enter a 4-digit room code');
        return null;
      }
      setBusy(true);
      setError('');
      try {
        const { ok, data } = await postApi({
          action: 'join_code',
          code: clean,
          gameType,
        });
        if (!ok) {
          const msg =
            data?.error === 'too_many_attempts'
              ? `Too many wrong codes — wait ${data?.retryAfterSec || 10}s`
              : data?.error === 'invalid_code'
                ? data?.retryAfterSec > 0
                  ? `Room not found — wait ${data.retryAfterSec}s before trying again`
                  : 'Room not found'
                : data?.error === 'wrong_game'
                  ? 'That code is for a different game'
                  : data?.error === 'room_full'
                    ? 'Room is full'
                    : data?.error === 'already_started'
                      ? 'Match already started'
                      : 'Could not join room';
          setError(msg);
          return null;
        }
        applyRoom(data.room);
        return data.room;
      } catch {
        setError('Connection error');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [postApi, gameType, applyRoom]
  );

  const joinById = useCallback(
    async (targetRoomId) => {
      if (!targetRoomId) return null;
      setBusy(true);
      setError('');
      try {
        const { ok, data } = await postApi({
          action: 'join_id',
          roomId: targetRoomId,
        });
        if (!ok) {
          setError('This match expired or was closed');
          return null;
        }
        applyRoom(data.room);
        return data.room;
      } catch {
        setError('Connection error');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [postApi, applyRoom]
  );

  const sendMove = useCallback(
    async (payload) => {
      const rid = roomIdRef.current;
      if (!rid) return null;
      try {
        const { ok, data } = await postApi({
          action: 'move',
          roomId: rid,
          ...payload,
        });
        if (ok && data?.room) {
          applyRoom(data.room);
          return data.room;
        }
      } catch {}
      return null;
    },
    [postApi, applyRoom]
  );

  const rematch = useCallback(
    async (payload = {}) => {
      const rid = roomIdRef.current;
      if (!rid) return null;
      try {
        const { ok, data } = await postApi({
          action: 'rematch',
          roomId: rid,
          ...payload,
        });
        if (ok && data?.room) {
          applyRoom(data.room);
          return data.room;
        }
      } catch {}
      return null;
    },
    [postApi, applyRoom]
  );

  const leaveRoom = useCallback(async () => {
    const rid = roomIdRef.current;
    closeSse();
    roomIdRef.current = null;
    setRoom(null);
    setError('');
    if (!rid) return;
    try {
      await postApi({ action: 'leave', roomId: rid });
    } catch {}
  }, [closeSse, postApi]);

  // Auto-join when modal opens with invite/code
  useEffect(() => {
    if (!open || !active) return;
    if (initialRoomId && !roomIdRef.current) {
      joinById(initialRoomId);
    } else if (initialJoinCode && !roomIdRef.current) {
      joinByCode(initialJoinCode);
    }
  }, [open, active, initialRoomId, initialJoinCode, joinById, joinByCode]);

  // Leave room on modal close
  useEffect(() => {
    if (!open) {
      leaveRoom();
    }
  }, [open, leaveRoom]);

  // SSE subscription + fallback polling while room is active
  const currentRoomId = room?.roomId || null;
  useEffect(() => {
    if (!open || !active || !currentRoomId) {
      closeSse();
      return;
    }

    let cancelled = false;
    const gid = guestIdRef.current || getGuestId();
    const url = `/api/online/stream?roomId=${encodeURIComponent(currentRoomId)}&guestId=${encodeURIComponent(gid)}`;

    try {
      const es = new EventSource(url, { withCredentials: true });
      sseRef.current = es;
      es.onopen = () => {
        sseLiveRef.current = true;
      };
      es.onerror = () => {
        sseLiveRef.current = false;
      };
      es.onmessage = (ev) => {
        sseLiveRef.current = true;
        try {
          const parsed = JSON.parse(ev.data);
          if (!cancelled && parsed?.room) applyRoom(parsed.room);
        } catch {}
      };
    } catch {}

    let tick = 0;
    const poll = setInterval(async () => {
      if (cancelled) return;
      tick += 1;
      if (sseLiveRef.current && tick % 5 !== 0) return;
      try {
        const res = await fetch(
          `/api/online?roomId=${encodeURIComponent(currentRoomId)}&guestId=${encodeURIComponent(gid)}`,
          { credentials: 'include' }
        );
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (!cancelled && data?.room) applyRoom(data.room);
        }
      } catch {}
    }, 1200);

    return () => {
      cancelled = true;
      clearInterval(poll);
      closeSse();
    };
  }, [open, active, currentRoomId, closeSse, applyRoom]);

  return {
    room,
    busy,
    error,
    setError,
    guestName,
    setGuestName,
    createRoom,
    joinByCode,
    joinById,
    sendMove,
    rematch,
    leaveRoom,
  };
}
