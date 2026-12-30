'use client';

import { TerminalFunding } from './funding/terminal-funding';

import clsx from 'clsx';
import { useNavMode } from '@/hooks/use-nav-mode';
import { usePathname } from 'next/navigation';
import { isMarketingRoute } from '@/lib/app-shell';
import { MarketingNav } from './marketing-nav';
import { FloatingNav } from './floating-nav';
import { MobileNav } from './mobile-nav';
import { CommandPalette } from './command-palette';
import { ShortcutsOverlay } from './shortcuts-overlay';
import { AppShortcuts } from './app-shortcuts';
import { Footer } from './footer';
import { WalletAuthPrompt } from './wallet-auth-prompt';

export function SiteChrome() {
  const mode = useNavMode();
  const pathname = usePathname();

  if (mode === 'hidden') return null;

  if (mode === 'marketing') {
    return <MarketingNav />;
  }

  return (
    <TerminalFunding key={String(pathname.startsWith('/trade/'))} enabled={pathname.startsWith('/trade/')}>
      <FloatingNav />
      {pathname !== '/studio' && <MobileNav />}
      <CommandPalette />
      <ShortcutsOverlay />
      <AppShortcuts />
    </TerminalFunding>
  );
}

export function MainShell({ children }: { children: React.ReactNode }) {
  const mode = useNavMode();
  const pathname = usePathname();

  return (
    <>
    <WalletAuthPrompt />
    <main
      id="main"
      tabIndex={-1}
      className={clsx(
        'min-h-screen outline-none',
        mode === 'hidden' || mode === 'app' ? 'pt-0' : 'pt-[calc(5rem+20px+env(safe-area-inset-top))]',
        mode === 'app' && pathname !== '/studio' && !pathname.startsWith('/trade/') ? 'pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0' : 'pb-0',
      )}
    >
      {children}
    </main>
    {mode !== 'hidden' && pathname !== '/' && <Footer variant={isMarketingRoute(pathname) ? 'full' : 'minimal'} />}
    </>
  );
}
