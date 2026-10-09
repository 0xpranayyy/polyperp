import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { Web3Providers } from '@/components/providers';
import { SiteChrome, MainShell } from '@/components/site-chrome';
import { WebSocketProvider } from '@/components/ws-provider';
import { MarketDepthProvider } from '@/components/market-depth-provider';
import { ToastHost } from '@/components/toast-host';
import { StagingBanner } from '@/components/staging-banner';
import { StorageNotice } from '@/components/storage-notice';
import { MarketsBootstrap } from '@/components/markets-bootstrap';
import { APP_URL, BRAND } from '@/lib/brand';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-terminal-mono' });

export const viewport: Viewport = {
  themeColor: BRAND.colors.black,
  colorScheme: 'dark',
  // Lets env(safe-area-inset-*) report the notch and home indicator on iOS,
  // so the fixed bottom nav and trade bar clear them.
  viewportFit: 'cover',
  // On-screen keyboards shrink the layout instead of covering inputs.
  interactiveWidget: 'resizes-content',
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
    <html lang="en" className={`dark ${inter.variable} ${mono.variable}`} >
      <body>
        {/*
          Both navs are position:fixed and render before <main>, so without this
          a keyboard user tabs through the entire navigation on every page before
          reaching content.
        */}
        <a href="#main" className="skip-link">Skip to main content</a>
        <Web3Providers>
          <WebSocketProvider>
            <MarketDepthProvider>
            <StagingBanner />
            <MarketsBootstrap />
            <SiteChrome />
            <MainShell>{children}</MainShell>
            <ToastHost />
            <StorageNotice />
            </MarketDepthProvider>
          </WebSocketProvider>
        </Web3Providers>
      </body>
    </html>
  );
}
