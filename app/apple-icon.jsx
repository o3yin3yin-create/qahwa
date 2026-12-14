import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180,
};

export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          background: '#000000',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 64 64"
          width="148"
          height="148"
          fill="none"
        >
          <rect x="17" y="9" width="30" height="46" rx="7" fill="#FFFFFF" />
          <line
            x1="21.5"
            y1="32"
            x2="42.5"
            y2="32"
            stroke="#000000"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <circle cx="25.5" cy="16.4" r="2.9" fill="#000000" />
          <circle cx="38.5" cy="24.8" r="2.9" fill="#000000" />
          <circle cx="25.5" cy="39.2" r="2.9" fill="#000000" />
          <circle cx="38.5" cy="39.2" r="2.9" fill="#000000" />
          <circle cx="25.5" cy="48.2" r="2.9" fill="#000000" />
          <circle cx="38.5" cy="48.2" r="2.9" fill="#000000" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
