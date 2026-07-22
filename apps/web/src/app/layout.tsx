import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Web3Providers } from '@/components/providers';
import { Header } from '@/components/header';
import { WebSocketProvider } from '@/components/ws-provider';
import { MarketDepthProvider } from '@/components/market-depth-provider';
import { MobileNav } from '@/components/mobile-nav';
import { ToastHost } from '@/components/toast-host';
import { StagingBanner } from '@/components/staging-banner';
import { MarketsBootstrap } from '@/components/markets-bootstrap';
import { APP_URL, BRAND } from '@/lib/brand';

const inter = Inter({ subsets: ['latin'] });

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: BRAND.colors.black },
    { media: '(prefers-color-scheme: light)', color: BRAND.colors.black },
  ],
  colorScheme: 'dark',
};

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    default: `${BRAND.name} — ${BRAND.tagline}`,
    template: `%s | ${BRAND.name}`,
  },
  description: BRAND.description,
  applicationName: BRAND.name,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: [
      { url: '/brand/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/brand/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icon.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: BRAND.name,
  },
  formatDetection: {
    telephone: false,
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: APP_URL,
    siteName: BRAND.name,
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: BRAND.description,
    images: [
      {
        url: BRAND.assets.icon,
        width: 512,
        height: 512,
        alt: BRAND.name,
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: `${BRAND.name} — ${BRAND.tagline}`,
    description: BRAND.description,
    images: [BRAND.assets.icon],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className={inter.className}>
        <Web3Providers>
          <WebSocketProvider>
            <MarketDepthProvider>
            <StagingBanner />
            <MarketsBootstrap />
            <Header />
            <main className="min-h-[calc(100vh-3.5rem)] pb-16 md:pb-0">{children}</main>
            <MobileNav />
            <ToastHost />
            </MarketDepthProvider>
          </WebSocketProvider>
        </Web3Providers>
      </body>
    </html>
  );
}
