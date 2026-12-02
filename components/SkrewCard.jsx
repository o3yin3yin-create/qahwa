'use client';

import React from 'react';
import { SKREW_THEMES, normalizeVariant } from '@/lib/skrewDeck';

export function CardGlyph({ name, size = 'md', cardBg = '#000000' }) {
  const dim = size === 'xs' ? 18 : size === 'sm' ? 24 : size === 'lg' ? 36 : 30;
  const tallW = size === 'xs' ? 20 : size === 'sm' ? 28 : size === 'lg' ? 44 : 36;
  const tallH = size === 'xs' ? 28 : size === 'sm' ? 38 : size === 'lg' ? 60 : 50;

  if (name === 'screwFull') {
    return (
      <svg viewBox="0 0 36 52" width={tallW} height={tallH} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 13c0-4.8 4.4-8.2 10-8.2s10 3.4 10 8.2H8Z" fill="currentColor" fillOpacity="0.18" />
        <line x1="18" y1="4.8" x2="18" y2="10.2" strokeWidth="2.1" />
        <path d="M14.2 13v27l3.8 7 3.8-7V13" />
        <line x1="12.5" y1="18.5" x2="23.5" y2="16.5" />
        <line x1="12.5" y1="24" x2="23.5" y2="22" />
        <line x1="12.5" y1="29.5" x2="23.5" y2="27.5" />
        <line x1="12.5" y1="35" x2="23.5" y2="33" />
        <line x1="13.8" y1="39.5" x2="22.2" y2="38" />
      </svg>
    );
  }

  if (name === 'screwBack') {
    const bw = size === 'xs' ? 14 : size === 'sm' ? 20 : 26;
    const bh = size === 'xs' ? 20 : size === 'sm' ? 28 : 36;
    return (
      <svg viewBox="0 0 36 52" width={bw} height={bh} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M8 13c0-4.8 4.4-8.2 10-8.2s10 3.4 10 8.2H8Z" fill="currentColor" fillOpacity="0.16" />
        <line x1="18" y1="4.8" x2="18" y2="10.2" strokeWidth="2.2" />
        <path d="M14.2 13v26.5l3.8 7 3.8-7V13" />
        <line x1="12.5" y1="19" x2="23.5" y2="17" />
        <line x1="12.5" y1="25" x2="23.5" y2="23" />
        <line x1="12.5" y1="31" x2="23.5" y2="29" />
        <line x1="13.5" y1="37" x2="22.5" y2="35" />
      </svg>
    );
  }

  if (name === 'screwdriver') {
    return (
      <svg viewBox="0 0 36 52" width={tallW} height={tallH} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <rect x="12.5" y="4" width="11" height="19" rx="5" fill="currentColor" fillOpacity="0.18" />
        <line x1="16" y1="8.5" x2="16" y2="18.5" strokeOpacity="0.55" strokeWidth="1.3" />
        <line x1="20" y1="8.5" x2="20" y2="18.5" strokeOpacity="0.55" strokeWidth="1.3" />
        <path d="M14.8 23h6.4l-1.1 3.8h-4.2L14.8 23Z" />
        <line x1="18" y1="26.8" x2="18" y2="41" strokeWidth="2" />
        <path d="M15.8 41h4.4l1.1 6h-6.6l1.1-6Z" fill="currentColor" fillOpacity="0.22" />
      </svg>
    );
  }

  if (name === 'eyeSelf') {
    return (
      <svg viewBox="0 0 28 28" width={dim} height={dim} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 14s4.2-6.5 11-6.5S25 14 25 14s-4.2 6.5-11 6.5S3 14 3 14Z" />
        <circle cx="14" cy="14" r="2.8" fill="currentColor" />
      </svg>
    );
  }

  if (name === 'eyeOpp') {
    return (
      <svg viewBox="0 0 28 28" width={dim} height={dim} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 14s4.2-6.5 11-6.5S25 14 25 14s-4.2 6.5-11 6.5S3 14 3 14Z" />
        <circle cx="14" cy="14" r="3" />
        <path d="M21 5l2.5 2.5M23.5 5L21 7.5" strokeWidth="1.5" />
      </svg>
    );
  }

  if (name === 'swap') {
    return (
      <svg viewBox="0 0 28 28" width={dim} height={dim} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 10h16m0 0-4-4m4 4-4 4" />
        <path d="M22 18H6m0 0 4-4m-4 4 4 4" />
      </svg>
    );
  }

  if (name === 'around') {
    return (
      <svg viewBox="0 0 28 28" width={dim} height={dim} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M21.5 14a7.5 7.5 0 1 1-2.2-5.3" />
        <path d="M19.5 4.5v4.3h-4.3" />
        <circle cx="14" cy="14" r="2" fill="currentColor" />
      </svg>
    );
  }

  if (name === 'basra') {
    return (
      <svg viewBox="0 0 28 28" width={dim} height={dim} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15.5 4 7.5 15h6l-1 9 8-11h-6l1-9Z" />
      </svg>
    );
  }

  /* === SAHEB SAHBO === */
  if (name === 'giveOnly') {
    return (
      <svg viewBox="0 0 32 32" width={dim + 2} height={dim + 2} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="7" width="12" height="17" rx="2.5" fill="currentColor" fillOpacity="0.1" />
        <path d="M16 15.5h12m0 0-4.2-4.2m4.2 4.2-4.2 4.2" />
      </svg>
    );
  }

  if (name === 'seeSwap') {
    return (
      <svg viewBox="0 0 32 32" width={dim + 2} height={dim + 2} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 11s3.8-5 10-5 10 5 10 5-3.8 5-10 5-10-5-10-5Z" />
        <circle cx="16" cy="11" r="2.2" fill="currentColor" />
        <path d="M8 22h16m0 0-3-3m3 3-3 3" />
        <path d="M24 26H8m0 0 3-3m-3 3 3 3" strokeOpacity="0.6" />
      </svg>
    );
  }

  if (name === 'wildcard') {
    return (
      <svg viewBox="0 0 32 32" width={dim + 2} height={dim + 2} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="16" cy="16" r="11" strokeOpacity="0.3" strokeDasharray="2.5 3" />
        <path d="M16 5.5 18.7 13.3 26.5 16 18.7 18.7 16 26.5 13.3 18.7 5.5 16 13.3 13.3Z" fill="currentColor" fillOpacity="0.14" />
      </svg>
    );
  }

  if (name === 'ping') {
    return (
      <svg viewBox="0 0 32 32" width={dim + 2} height={dim + 2} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="13" cy="13" r="7.5" fill="currentColor" fillOpacity="0.12" />
        <line x1="18.3" y1="18.3" x2="24" y2="24" strokeWidth="2.6" />
        <circle cx="24.5" cy="9.5" r="2.4" fill="currentColor" />
        <path d="M19 7c1.8-.6 3.5-.3 5 .7" strokeOpacity="0.45" strokeWidth="1.3" />
      </svg>
    );
  }

  if (name === 'pong') {
    return (
      <svg viewBox="0 0 32 32" width={dim + 2} height={dim + 2} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="19" cy="13" r="7.5" fill="currentColor" fillOpacity="0.12" />
        <line x1="13.7" y1="18.3" x2="8" y2="24" strokeWidth="2.6" />
        <circle cx="7.5" cy="9.5" r="2.4" fill="currentColor" />
        <path d="M13 7c-1.8-.6-3.5-.3-5 .7" strokeOpacity="0.45" strokeWidth="1.3" />
      </svg>
    );
  }

  /* === EL MESAHARATY (RAMADAN) === */
  if (name === 'cannon') {
    return (
      <svg viewBox="0 0 40 36" width={dim + 6} height={dim + 2} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 23 21.5 14l2.8 4.8L9.2 26.8A2.8 2.8 0 0 1 6 23Z" fill="currentColor" fillOpacity="0.14" />
        <circle cx="13" cy="25" r="4.8" fill={cardBg} />
        <circle cx="13" cy="25" r="1.4" fill="currentColor" />
        <line x1="13" y1="20.2" x2="13" y2="29.8" strokeOpacity="0.5" />
        <line x1="8.2" y1="25" x2="17.8" y2="25" strokeOpacity="0.5" />
        <line x1="4" y1="29.8" x2="22" y2="29.8" strokeOpacity="0.35" />
        <line x1="25.5" y1="14.2" x2="28.2" y2="12.6" strokeOpacity="0.5" strokeWidth="1.4" />
        <circle cx="33.5" cy="9.5" r="2.7" fill="currentColor" />
      </svg>
    );
  }

  if (name === 'khoshaf') {
    return (
      <svg viewBox="0 0 36 38" width={dim + 2} height={dim + 4} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <line x1="22.5" y1="5" x2="19.5" y2="12" strokeWidth="1.7" />
        <path d="M10.5 12h15l-2 20a2 2 0 0 1-2 1.8h-7a2 2 0 0 1-2-1.8l-2-20Z" fill="currentColor" fillOpacity="0.12" />
        <path d="M11.3 17.5c2.2 1.2 4.5-1.2 6.7 0s4.5-1.2 6.7 0" strokeOpacity="0.65" strokeWidth="1.3" />
        <ellipse cx="15.5" cy="23.5" rx="2.1" ry="1.3" transform="rotate(-25 15.5 23.5)" fill="currentColor" fillOpacity="0.8" stroke="none" />
        <circle cx="20.8" cy="22.2" r="1.5" fill="currentColor" fillOpacity="0.7" stroke="none" />
        <ellipse cx="18.2" cy="28" rx="2" ry="1.3" transform="rotate(15 18.2 28)" fill="currentColor" fillOpacity="0.85" stroke="none" />
        <circle cx="14.6" cy="28.8" r="1.2" fill="currentColor" fillOpacity="0.55" stroke="none" />
      </svg>
    );
  }

  if (name === 'mesaharatyDrum') {
    return (
      <svg viewBox="0 0 36 36" width={dim + 4} height={dim + 4} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="18" cy="14" rx="10.5" ry="3.8" fill="currentColor" fillOpacity="0.16" />
        <path d="M7.5 14v11.5c0 2.1 4.7 3.8 10.5 3.8s10.5-1.7 10.5-3.8V14" />
        <path d="M10 17l4 9.8 4-9.3 4 9.3 4-9.8" strokeOpacity="0.55" strokeWidth="1.35" />
        <line x1="26.5" y1="6.5" x2="17" y2="13.5" strokeWidth="2" />
        <circle cx="27.5" cy="5.7" r="1.8" fill="currentColor" />
      </svg>
    );
  }

  /* === OSCAR === */
  if (name === 'boom') {
    return (
      <svg viewBox="0 0 36 36" width={dim + 3} height={dim + 3} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="16.5" cy="20.5" r="8.5" fill="currentColor" fillOpacity="0.14" />
        <path d="M19 12.2l1.8-2.7h3.2" strokeWidth="1.6" />
        <path d="M26 7.5l2.5-2.5M28.5 10.5h3.2M25.5 13l2 2" strokeWidth="1.6" />
        <path d="M23.5 5.2v2.4" strokeWidth="1.6" />
        <path d="M13 18.5a4 4 0 0 1 3.5-2" strokeOpacity="0.55" strokeWidth="1.4" />
      </svg>
    );
  }

  if (name === 'lifeJacket') {
    return (
      <svg viewBox="0 0 36 36" width={dim + 3} height={dim + 3} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 6h4l2 5 2-5h4l4 6v16a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V12l4-6Z" fill="currentColor" fillOpacity="0.13" />
        <line x1="18" y1="11" x2="18" y2="30" />
        <line x1="8" y1="18" x2="28" y2="18" strokeWidth="1.5" />
        <line x1="8" y1="24" x2="28" y2="24" strokeWidth="1.5" />
        <rect x="15.5" y="16.2" width="5" height="3.6" rx="1" fill={cardBg} />
        <rect x="15.5" y="22.2" width="5" height="3.6" rx="1" fill={cardBg} />
      </svg>
    );
  }

  if (name === 'oscarRoar') {
    return (
      <svg viewBox="0 0 38 38" width={dim + 4} height={dim + 4} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="19" cy="19" r="3.4" fill="currentColor" />
        <path d="M12 12a10 10 0 0 1 14 0M26 26a10 10 0 0 1-14 0" strokeWidth="1.8" />
        <path d="M12 26a10 10 0 0 1 0-14M26 12a10 10 0 0 1 0 14" strokeOpacity="0.45" strokeWidth="1.4" />
        <path d="M7.5 11.5a14.5 14.5 0 0 1 23 0" strokeOpacity="0.7" strokeWidth="1.5" />
        <path d="M30.5 26.5a14.5 14.5 0 0 1-23 0" strokeOpacity="0.7" strokeWidth="1.5" />
        <line x1="6.5" y1="6.5" x2="10" y2="10" strokeOpacity="0.55" strokeWidth="1.5" />
        <line x1="31.5" y1="6.5" x2="28" y2="10" strokeOpacity="0.55" strokeWidth="1.5" />
        <line x1="6.5" y1="31.5" x2="10" y2="28" strokeOpacity="0.55" strokeWidth="1.5" />
        <line x1="31.5" y1="31.5" x2="28" y2="28" strokeOpacity="0.55" strokeWidth="1.5" />
      </svg>
    );
  }

  return null;
}

function CardBackArt({ theme, size, cardBg, accentSoft }) {
  if (theme === 'mesaharaty') {
    return (
      <div
        className="w-full h-full rounded-[7px] sm:rounded-[9px] border flex items-center justify-center overflow-hidden"
        style={{ borderColor: accentSoft }}
      >
        <svg viewBox="0 0 96 146" width="100%" height="100%" fill="none" stroke="currentColor">
          <line x1="48" y1="4" x2="48" y2="19" strokeOpacity="0.32" strokeWidth="1" />
          <path d="M48 19l1.5 3.2 3.2 1.5-3.2 1.5L48 28.4l-1.5-3.2-3.2-1.5 3.2-1.5Z" fill="currentColor" fillOpacity="0.7" stroke="none" />
          <g transform="translate(48 73)">
            <rect x="-22" y="-22" width="44" height="44" rx="2" strokeOpacity="0.5" strokeWidth="1.2" />
            <rect x="-22" y="-22" width="44" height="44" rx="2" transform="rotate(45)" strokeOpacity="0.5" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="16" fill={cardBg} strokeOpacity="0.85" strokeWidth="1.4" />
            <path d="M3.5-8a8.5 8.5 0 1 0 5.5 13.6A7 7 0 1 1 3.5-8Z" fill="currentColor" stroke="none" />
            <circle cx="5.5" cy="-1.5" r="1.4" fill="currentColor" stroke="none" />
          </g>
          <line x1="48" y1="142" x2="48" y2="127" strokeOpacity="0.32" strokeWidth="1" />
          <path d="M48 117.6l1.5 3.2 3.2 1.5-3.2 1.5-1.5 3.2-1.5-3.2-3.2-1.5 3.2-1.5Z" fill="currentColor" fillOpacity="0.7" stroke="none" />
          <path d="M6 16Q16 16 16 6M90 16Q80 16 80 6M6 130Q16 130 16 140M90 130Q80 130 80 140" strokeOpacity="0.36" strokeWidth="1.1" />
        </svg>
      </div>
    );
  }

  if (theme === 'oscar') {
    return (
      <div
        className="w-full h-full rounded-[7px] sm:rounded-[9px] border flex items-center justify-center overflow-hidden"
        style={{ borderColor: accentSoft }}
      >
        <svg viewBox="0 0 96 146" width="100%" height="100%" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 20V12h8M84 20V12h-8M12 126v8h8M84 126v8h-8" strokeOpacity="0.3" strokeWidth="1.2" />
          <circle cx="48" cy="73" r="32" strokeOpacity="0.2" strokeWidth="1.1" strokeDasharray="2 5" />
          <g transform="rotate(34 48 73)">
            <path
              d="M48 31c6.8 0 11 5.5 10 15.5l-4.2 38c-.4 4.2-.6 12-.6 18.5 0 3.2-2.2 5.2-5.2 5.2s-5.2-2-5.2-5.2c0-6.5-.2-14.3-.6-18.5l-4.2-38C37 36.5 41.2 31 48 31Z"
              fill="currentColor"
              fillOpacity="0.16"
              strokeWidth="1.8"
            />
            <line x1="43.3" y1="90" x2="52.7" y2="87.5" strokeOpacity="0.7" strokeWidth="1.4" />
            <line x1="43.3" y1="95.5" x2="52.7" y2="93" strokeOpacity="0.7" strokeWidth="1.4" />
            <line x1="43.5" y1="101" x2="52.5" y2="98.5" strokeOpacity="0.7" strokeWidth="1.4" />
            <ellipse cx="47" cy="48" rx="2.6" ry="4.5" strokeOpacity="0.65" strokeWidth="1.3" />
            <path d="M53.5 44c1.2 4.5.8 10-.5 15" strokeOpacity="0.4" strokeWidth="1.2" />
            <path d="M43 58c.6 5 1 11 1.3 17" strokeOpacity="0.35" strokeWidth="1.1" />
            <path d="M58 43l3.6-1.2" strokeWidth="1.8" />
            <path d="M38.2 52l-3.4-1" strokeWidth="1.8" />
          </g>
          <path d="M44 21l4-4 4 4M44 125l4 4 4-4" strokeOpacity="0.32" strokeWidth="1.2" />
        </svg>
      </div>
    );
  }

  if (theme === 'saheb') {
    return (
      <div
        className="w-full h-full rounded-[7px] sm:rounded-[9px] border flex items-center justify-center overflow-hidden"
        style={{ borderColor: accentSoft }}
      >
        <svg viewBox="0 0 96 146" width="100%" height="100%" fill="none" stroke="currentColor">
          <line x1="48" y1="10" x2="48" y2="34" strokeOpacity="0.24" strokeWidth="1.1" />
          <line x1="48" y1="112" x2="48" y2="136" strokeOpacity="0.24" strokeWidth="1.1" />
          <g transform="translate(48 73)">
            <circle cx="0" cy="0" r="30" strokeOpacity="0.22" strokeDasharray="2 4" strokeWidth="1.2" />
            <circle cx="-9" cy="0" r="14" fill={cardBg} strokeWidth="1.7" />
            <circle cx="9" cy="0" r="14" fill={cardBg} fillOpacity="0.5" strokeWidth="1.7" />
            <circle cx="0" cy="0" r="3" fill="currentColor" stroke="none" />
          </g>
        </svg>
      </div>
    );
  }

  /* Classic unified back: regular threaded Screw ("مسمار عادي") */
  return (
    <div
      className="w-full h-full rounded-[7px] sm:rounded-[9px] border flex items-center justify-center overflow-hidden"
      style={{
        borderColor: accentSoft,
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.2) 1px, transparent 1px)',
        backgroundSize: size === 'xs' ? '6px 6px' : '8px 8px',
      }}
    >
      <div
        className={`${
          size === 'xs' ? 'w-6 h-6' : size === 'sm' ? 'w-9 h-9' : 'w-11 h-11'
        } rounded-full flex items-center justify-center`}
        style={{ background: cardBg, border: `1.5px solid ${accentSoft}` }}
      >
        <CardGlyph name="screwBack" size={size} cardBg={cardBg} />
      </div>
    </div>
  );
}

const SIZE_CLASSES = {
  xs: 'w-[42px] h-[62px] rounded-[9px]',
  sm: 'w-[62px] h-[92px] rounded-[12px]',
  md: 'w-[78px] h-[116px] sm:w-[92px] sm:h-[136px] rounded-[14px]',
  lg: 'w-[96px] h-[142px] sm:w-[108px] sm:h-[160px] rounded-[16px]',
};

const WATERMARK_SIZE = {
  xs: 'text-[66px]',
  sm: 'text-[96px]',
  md: 'text-[126px] sm:text-[148px]',
  lg: 'text-[154px] sm:text-[172px]',
};

export default function SkrewCard({
  card = null,
  faceUp = false,
  size = 'md',
  theme = 'classic',
  highlight = false,
  selected = false,
  dimmed = false,
  invisible = false,
  badge = null,
  onClick = null,
  onInfoClick = null,
}) {
  const sizeCls = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const isInteractive = Boolean(onClick) && !invisible;
  const t = SKREW_THEMES[normalizeVariant(theme)];
  const showInfo = Boolean(faceUp && card && !card.hidden && card.isExpansion && onInfoClick && size !== 'xs');

  const renderWatermark = (val) => (
    <div
      aria-hidden="true"
      dir="ltr"
      className={`pointer-events-none select-none absolute inset-0 flex items-center justify-center font-extrabold leading-[0.85] tracking-[-0.07em] whitespace-nowrap opacity-[0.05] translate-x-[15%] z-0 ${
        WATERMARK_SIZE[size] || WATERMARK_SIZE.md
      }`}
    >
      {val}
    </div>
  );

  const renderFace = () => {
    if (!faceUp || !card || card.hidden) {
      return (
        <div
          className="w-full h-full border-[1.5px] p-[4px] sm:p-[5px] flex"
          style={{
            borderRadius: 'inherit',
            background: t.cardBg,
            color: t.accent,
            borderColor: t.accent,
          }}
        >
          <CardBackArt theme={t.id} size={size} cardBg={t.cardBg} accentSoft={t.accentSoft} />
        </div>
      );
    }

    const cornerSize =
      size === 'xs'
        ? 'text-[8px]'
        : size === 'sm'
          ? card.smallCorner ? 'text-[8.5px]' : 'text-[10px]'
          : card.smallCorner ? 'text-[10px]' : 'text-[12px]';
    const numSize =
      size === 'xs'
        ? 'text-lg'
        : size === 'sm'
          ? 'text-2xl'
          : size === 'lg'
            ? 'text-4xl'
            : 'text-3xl';
    const bigNumSize =
      size === 'xs'
        ? 'text-sm'
        : size === 'sm'
          ? 'text-xl'
          : size === 'lg'
            ? 'text-3xl'
            : 'text-2xl';
    const dotSize = size === 'xs' ? 'w-1 h-1' : 'w-1.5 h-1.5';

    // Green cards (-1 and Screwdriver 0) — pure shape, NO text
    if (card.tier === 'green' || card.tier === 'greenIcon') {
      return (
        <div
          className="w-full h-full bg-[#041108] text-[#22c55e] border-[1.5px] border-[#22c55e] p-[4px] sm:p-[5px] flex shadow-[0_6px_22px_rgba(34,197,94,0.16)]"
          style={{ borderRadius: 'inherit', fontFamily: 'var(--font-changa), sans-serif' }}
        >
          <div className="relative overflow-hidden w-full h-full rounded-[7px] sm:rounded-[9px] border border-[#22c55e]/32 p-1.5 flex flex-col justify-between">
            {renderWatermark(card.corner)}
            <div className="relative z-10 flex items-center justify-between leading-none" dir="ltr">
              <span className={`${cornerSize} font-extrabold`}>{card.corner}</span>
              <span className={`${dotSize} rounded-full bg-[#22c55e]`} />
            </div>
            <div className="relative z-10 flex items-center justify-center my-auto">
              {card.tier === 'green' ? (
                <span className={`${numSize} font-extrabold leading-none tracking-tighter`} dir="ltr">
                  {card.corner}
                </span>
              ) : (
                <CardGlyph name={card.icon} size={size} cardBg="#041108" />
              )}
            </div>
            <div className="relative z-10 flex items-center justify-between leading-none" dir="ltr">
              <span className={`${dotSize} rounded-full bg-[#22c55e]/40`} />
              <span className={`${cornerSize} font-extrabold rotate-180 opacity-65`}>
                {card.corner}
              </span>
            </div>
          </div>
        </div>
      );
    }

    // Red heavy cards (+20 and Red Screw 25) — pure shape, NO text
    if (card.tier === 'red' || card.tier === 'redIcon') {
      return (
        <div
          className="w-full h-full bg-[#120404] text-[#ef4444] border-[1.5px] border-[#ef4444] p-[4px] sm:p-[5px] flex shadow-[0_6px_22px_rgba(239,68,68,0.18)]"
          style={{
            borderRadius: 'inherit',
            fontFamily: 'var(--font-changa), sans-serif',
            backgroundImage:
              'repeating-linear-gradient(-45deg, rgba(239,68,68,0.22) 0px, rgba(239,68,68,0.22) 2px, transparent 2px, transparent 7px)',
          }}
        >
          <div className="relative overflow-hidden w-full h-full rounded-[7px] sm:rounded-[9px] bg-[#0c0303] border border-[#ef4444]/42 p-1.5 flex flex-col justify-between">
            {renderWatermark(card.corner)}
            <div className="relative z-10 flex items-center justify-between leading-none" dir="ltr">
              <span className={`${cornerSize} font-extrabold`}>{card.corner}</span>
              <span className={`${dotSize} rounded-full bg-[#ef4444]`} />
            </div>
            <div className="relative z-10 flex items-center justify-center my-auto">
              {card.tier === 'red' ? (
                <span className={`${bigNumSize} font-extrabold leading-none tracking-tighter`} dir="ltr">
                  {card.corner}
                </span>
              ) : (
                <CardGlyph name={card.icon} size={size} cardBg="#0c0303" />
              )}
            </div>
            <div className="relative z-10 flex items-center justify-between leading-none" dir="ltr">
              <span className={`${dotSize} rounded-full bg-[#ef4444]/40`} />
              <span className={`${cornerSize} font-extrabold rotate-180 opacity-65`}>
                {card.corner}
              </span>
            </div>
          </div>
        </div>
      );
    }

    // Command & Peek & Expansion Cards (Themed OLED + Changa font + 5% cropped watermark)
    if (card.tier === 'command') {
      const lblCls =
        size === 'xs'
          ? 'text-[6px]'
          : size === 'sm'
            ? card.smallLabel
              ? 'text-[6.5px]'
              : 'text-[8.5px]'
            : card.smallLabel
              ? 'text-[7.5px] sm:text-[8.5px] tracking-tight'
              : 'text-[10.5px] sm:text-[12px]';

      return (
        <div
          className="w-full h-full border-[1.5px] p-[3px] sm:p-[5px] flex"
          style={{
            borderRadius: 'inherit',
            fontFamily: 'var(--font-changa), sans-serif',
            background: t.cardBg,
            color: t.accent,
            borderColor: t.accent,
          }}
        >
          <div
            className={`relative overflow-hidden w-full h-full rounded-[7px] sm:rounded-[9px] border px-1 py-1 sm:p-1.5 flex flex-col justify-between ${
              card.frame === 'oscar' ? 'border-dashed' : ''
            }`}
            style={{ borderColor: t.accentSoft }}
          >
            {renderWatermark(card.corner)}
            <div className="relative z-10 flex items-center justify-between leading-none" dir="ltr">
              <span className={`${cornerSize} font-extrabold`}>{card.corner}</span>
              <span className={`${dotSize} rounded-full`} style={{ background: t.accent }} />
            </div>
            <div className="relative z-10 flex items-center justify-center my-auto">
              <CardGlyph name={card.icon} size={size} cardBg={t.cardBg} />
            </div>
            {size !== 'xs' && (
              <div
                className={`relative z-10 text-center font-bold leading-tight whitespace-nowrap ${lblCls}`}
                style={{ color: t.accent }}
              >
                {card.label}
              </div>
            )}
          </div>
        </div>
      );
    }

    // Normal Numbers 1 - 6 (Themed OLED + 5% cropped watermark)
    return (
      <div
        className="relative overflow-hidden w-full h-full border-[1.5px] p-1.5 sm:p-2 flex flex-col justify-between"
        style={{
          borderRadius: 'inherit',
          fontFamily: 'var(--font-changa), sans-serif',
          background: t.cardBg,
          color: t.accent,
          borderColor: t.accent,
        }}
      >
        {renderWatermark(card.corner)}
        <div className="relative z-10 flex items-center justify-between leading-none" dir="ltr">
          <span className={`${cornerSize} font-extrabold`}>{card.corner}</span>
          <span className={`${dotSize} rounded-full opacity-35`} style={{ background: t.accent }} />
        </div>
        <div className="relative z-10 flex items-center justify-center my-auto">
          <span className={`${numSize} font-extrabold leading-none tracking-tight`} dir="ltr">
            {card.corner}
          </span>
        </div>
        <div className="relative z-10 flex items-center justify-end leading-none" dir="ltr">
          <span className={`${cornerSize} font-extrabold rotate-180 opacity-55`}>
            {card.corner}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`relative ${sizeCls} shrink-0 select-none transition-all duration-200 ${
        invisible ? 'opacity-0 pointer-events-none' : dimmed ? 'opacity-35' : 'opacity-100'
      }`}
    >
      <button
        type="button"
        onClick={onClick || undefined}
        disabled={!isInteractive}
        className={`w-full h-full block transition-all duration-200 focus:outline-none ${
          isInteractive ? 'cursor-pointer active:scale-95' : 'cursor-default'
        } ${
          selected
            ? '-translate-y-1.5 ring-2 ring-offset-2 ring-offset-black z-10'
            : highlight
              ? 'ring-1 hover:-translate-y-1'
              : ''
        }`}
        style={{
          borderRadius: 'inherit',
          ...(selected || highlight
            ? {
                '--tw-ring-color': t.accent,
                boxShadow: highlight && !selected ? `0 0 18px ${t.accentSoft}` : undefined,
              }
            : {}),
        }}
      >
        {renderFace()}
      </button>

      {badge && (
        <span
          className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full text-[9px] font-bold whitespace-nowrap shadow z-20"
          style={{ background: t.accent, color: t.cardBg }}
        >
          {badge}
        </span>
      )}

      {showInfo && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInfoClick(card);
          }}
          aria-label="Card info"
          title="شرح الكارت"
          className="absolute -top-2 -right-2 z-30 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold leading-none shadow-md cursor-pointer transition-transform active:scale-90 hover:scale-110"
          style={{
            background: t.accent,
            color: t.cardBg,
            border: `1.5px solid ${t.cardBg}`,
          }}
        >
          i
        </button>
      )}
    </div>
  );
}
