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
          <path
            d="M24 20.5C23 18 25.5 16.3 24.5 13.5"
            stroke="#FFFFFF"
            strokeOpacity="0.68"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M33 20.5C32 18 34.5 16.3 33.5 13.5"
            stroke="#FFFFFF"
            strokeOpacity="0.68"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M16 27.2C16 26.2 16.8 25.4 17.8 25.4H39.2C40.2 25.4 41 26.2 41 27.2V33.6C41 40.6 35.8 45.2 28.5 45.2C21.2 45.2 16 40.6 16 33.6V27.2Z"
            fill="#FFFFFF"
          />
          <path
            d="M40.5 29.2H43.8C46.9 29.2 49 31.3 49 34.3C49 37.3 46.9 39.4 43.8 39.4H39.6"
            stroke="#FFFFFF"
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M14.5 50.6H42.5"
            stroke="#FFFFFF"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
        </svg>
      </div>
    ),
    { ...size }
  );
}
