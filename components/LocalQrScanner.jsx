'use client';

import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

export default function LocalQrScanner({ onScan, onCancel }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const onScanRef = useRef(onScan);
  const [camError, setCamError] = useState('');

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let active = true;
    let stream = null;
    let timer = null;

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }

        let nativeDetector = null;
        if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
          try {
            nativeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
          } catch (_) {
            nativeDetector = null;
          }
        }

        const scanOnce = async () => {
          if (!active) return;
          const v = videoRef.current;
          const c = canvasRef.current;

          if (v && v.readyState >= v.HAVE_CURRENT_DATA && v.videoWidth > 0) {
            // Fast native hardware-accelerated path (Android Chrome / Desktop Chrome)
            if (nativeDetector) {
              try {
                const hits = await nativeDetector.detect(v);
                const val = hits?.[0]?.rawValue;
                if (val && active) {
                  active = false;
                  stream?.getTracks().forEach((t) => t.stop());
                  onScanRef.current?.(val);
                  return;
                }
              } catch (_) {
                nativeDetector = null;
              }
            }

            // Downscaled jsQR fallback (capped at 640px wide so 4K mobile cameras stay smooth)
            if (c) {
              const scale = Math.min(1, 640 / v.videoWidth);
              const w = Math.max(1, Math.round(v.videoWidth * scale));
              const h = Math.max(1, Math.round(v.videoHeight * scale));
              if (c.width !== w) c.width = w;
              if (c.height !== h) c.height = h;
              const ctx = c.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const code = jsQR(imgData.data, w, h, {
                  inversionAttempts: 'attemptBoth',
                });
                if (code?.data && active) {
                  active = false;
                  stream?.getTracks().forEach((t) => t.stop());
                  onScanRef.current?.(code.data);
                  return;
                }
              }
            }
          }

          if (active) {
            timer = setTimeout(scanOnce, 120);
          }
        };

        timer = setTimeout(scanOnce, 180);
      } catch (err) {
        if (active) {
          setCamError('Camera unavailable — paste the code below instead.');
        }
      }
    };

    start();

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      {camError ? (
        <p className="text-xs text-white/60 text-center py-2">{camError}</p>
      ) : (
        <div className="relative w-56 h-56 rounded-2xl overflow-hidden border border-white/20 bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-4 rounded-xl border-2 border-white/45 pointer-events-none" />
        </div>
      )}
      <canvas ref={canvasRef} className="hidden" />
      <button
        type="button"
        className="d2-btn plain !h-9 !text-xs"
        onClick={onCancel}
      >
        Cancel scan
      </button>
    </div>
  );
}
