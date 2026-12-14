export default function manifest() {
  return {
    name: 'Ashra — عشرة',
    short_name: 'Ashra',
    description:
      'Minimal pure black & white web app for classic games: Skrew, Dominoes, Tawla, Basra, Chess, Checkers, and XO Infinity.',
    start_url: '/',
    display: 'standalone',
    background_color: '#000000',
    theme_color: '#000000',
    icons: [
      {
        src: '/icon.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/apple-icon.png',
        sizes: '180x180',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  };
}
