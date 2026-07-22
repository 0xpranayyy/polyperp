import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Web3Providers } from '@/components/providers';
import { Header } from '@/components/header';
import { WebSocketProvider } from '@/components/ws-provider';
import { MobileNav } from '@/components/mobile-nav';
import { ToastHost } from '@/components/toast-host';
import { StagingBanner } from '@/components/staging-banner';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'PerpsX — Perpetual Futures',
  description: 'Trade perpetual futures on Polymarket mainnet. Crypto, equities, indices, and commodities.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className={inter.className}>
        <Web3Providers>
          <WebSocketProvider>
            <StagingBanner />
            <Header />
            <main className="min-h-[calc(100vh-3.5rem)] pb-16 md:pb-0">{children}</main>
            <MobileNav />
            <ToastHost />
          </WebSocketProvider>
        </Web3Providers>
      </body>
    </html>
  );
}
