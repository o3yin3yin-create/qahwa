'use client';

import { useEffect } from 'react';

function collectLoadedUrls() {
  if (typeof window === 'undefined') return [];
  const urls = new Set(['/', '/manifest.webmanifest', '/icon.png', '/apple-icon.png', '/icon-512.png']);
  try {
    performance.getEntriesByType('resource').forEach((entry) => {
      if (entry?.name && entry.name.startsWith(window.location.origin)) {
        urls.add(entry.name);
      }
    });
    document
      .querySelectorAll('script[src], link[rel="stylesheet"][href], link[rel="preload"][href], link[rel="icon"][href]')
      .forEach((el) => {
        const raw = el.getAttribute('src') || el.getAttribute('href');
        if (raw) urls.add(new URL(raw, window.location.origin).href);
      });
  } catch (_) {}
  return Array.from(urls);
}

export default function SwRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let cancelled = false;
    const syncAssetsToSw = (sw) => {
      if (!sw || cancelled) return;
      const urls = collectLoadedUrls();
      if (urls.length > 0) {
        sw.postMessage({ type: 'PRECACHE_URLS', urls });
      }
    };

    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg.active) syncAssetsToSw(reg.active);
        navigator.serviceWorker.ready.then((readyReg) => {
          syncAssetsToSw(readyReg.active);
        });
      })
      .catch(() => {});

    const onLoad = () => {
      navigator.serviceWorker.ready
        .then((reg) => syncAssetsToSw(reg.active))
        .catch(() => {});
    };
    window.addEventListener('load', onLoad);
    return () => {
      cancelled = true;
      window.removeEventListener('load', onLoad);
    };
  }, []);

  return null;
}
