export default function manifest() {
  return {
    name: 'Qahwa — قهوة',
    short_name: 'Qahwa',
    description:
      'Minimal pure black & white web app for classic games: Skrew, Dominoes, Tawla, Basra, Chess, Checkers, and XO Infinity.',
    start_url: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any maskable',
      },
      {
        src: '/apple-icon',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  };
}
