import { Changa } from 'next/font/google';
import './globals.css';
import SwRegister from '@/components/SwRegister';

const changa = Changa({
  subsets: ['arabic', 'latin'],
  weight: ['500', '600', '700', '800'],
  variable: '--font-changa',
  display: 'swap',
});

export const metadata = {
  title: '3shra — عشرة | Classic Monochrome Tabletop Games',
  description:
    'Minimal pure black & white web app for classic games: Skrew, Dominoes, Tawla, Basra, Chess, Checkers, and XO Infinity.',
  applicationName: '3shra',
  formatDetection: {
    telephone: false,
  },
  appleWebApp: {
    capable: true,
    title: '3shra',
    statusBarStyle: 'black-translucent',
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#000000',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`dark bg-black text-white ${changa.variable}`}>
      <body className="bg-black text-white antialiased min-h-dvh selection:bg-white selection:text-black">
        {children}
        <SwRegister />
      </body>
    </html>
  );
}
