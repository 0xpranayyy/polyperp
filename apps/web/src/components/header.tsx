'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useAccount, useDisconnect } from 'wagmi';
import { LayoutGrid, TrendingUp, Wallet, Settings, User, Command, LogOut, ChevronDown, PieChart, History } from 'lucide-react';
import { useStore } from '@/lib/store';
import { DEFAULT_TRADE_HREF } from '@/lib/config';
import { WalletConnectButton } from './wallet-connect-button';
import { CommandPalette } from './command-palette';
import { SessionIndicator } from './session-indicator';

const nav = [
  { href: '/markets', label: 'Markets', icon: LayoutGrid },
  { href: DEFAULT_TRADE_HREF, label: 'Trade', icon: TrendingUp },
  { href: '/portfolio', label: 'Portfolio', icon: PieChart },
  { href: '/history', label: 'History', icon: History },
  { href: '/wallet', label: 'Wallet', icon: Wallet },
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { isConnected } = useAccount();
  const { disconnect } = useDisconnect();
  const { token, user, wallet, logout, setCommandOpen, refreshWallet } = useStore();
  const [menuOpen, setMenuOpen] = useState(false);

  const isAuthPage = pathname.startsWith('/auth') || pathname.startsWith('/onboarding');

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setCommandOpen(true); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [setCommandOpen]);

  useEffect(() => { if (token) refreshWallet(); }, [token, refreshWallet]);

  if (isAuthPage) return null;

  const initials = user?.displayName?.slice(0, 2).toUpperCase() ?? '?';

  const handleLogout = () => {
    logout();
    if (isConnected) disconnect();
    setMenuOpen(false);
    router.push('/');
  };

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-border/80 bg-bg/70 backdrop-blur-2xl">
        <div className="max-w-[1600px] mx-auto px-4 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-8">
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center group-hover:scale-105 transition-transform">
                <span className="text-black text-xs font-bold">X</span>
              </div>
              <span className="font-semibold tracking-tight hidden sm:block">PerpsX</span>
            </Link>
            <nav className="hidden md:flex items-center gap-0.5">
              {nav.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} className={clsx(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm transition-all',
                  pathname === href || (href !== '/' && pathname.startsWith(`/${href.split('/')[1]}`))
                    ? 'text-white bg-surface-2'
                    : 'text-text-muted hover:text-white hover:bg-surface/80',
                )}>
                  <Icon size={14} />{label}
                </Link>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <SessionIndicator />

            <button onClick={() => setCommandOpen(true)} className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full border border-border/80 text-text-muted text-sm hover:border-border-hover hover:text-white transition-all">
              <Command size={14} /><span>Search</span>
              <kbd className="ml-1 px-1.5 py-0.5 rounded-md bg-surface-2 text-[10px] text-text-dim">⌘K</kbd>
            </button>

            {token && wallet && (
              <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-2/80 border border-border/50">
                <span className="text-[10px] text-text-dim uppercase tracking-wider">pUSD</span>
                <span className="text-sm font-medium tabular-nums">${wallet.availableBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
            )}

            <WalletConnectButton />

            {token && (
              <div className="relative">
                <button onClick={() => setMenuOpen(!menuOpen)} className="flex items-center gap-1 pl-1 pr-1 py-1 rounded-full hover:bg-surface-2 transition-colors">
                  <div className="w-7 h-7 rounded-full bg-surface-3 border border-border flex items-center justify-center text-[10px] font-bold">{initials}</div>
                  <ChevronDown size={14} className="text-text-muted" />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-48 py-1 bg-surface-2 border border-border rounded-2xl shadow-2xl animate-fade-in z-50">
                    <div className="px-3 py-2 border-b border-border">
                      <p className="text-sm font-medium truncate">{user?.displayName}</p>
                      <p className="text-xs text-text-dim truncate font-mono">{user?.walletAddress?.slice(0, 10)}...</p>
                    </div>
                    {[
                      { href: '/profile', label: 'Profile', icon: User },
                      { href: '/settings', label: 'Settings', icon: Settings },
                    ].map(({ href, label, icon: Icon }) => (
                      <Link key={href} href={href} onClick={() => setMenuOpen(false)} className="flex items-center gap-2 px-3 py-2 text-sm text-text-muted hover:text-white hover:bg-surface-3 transition-colors">
                        <Icon size={14} />{label}
                      </Link>
                    ))}
                    <button onClick={handleLogout} className="flex items-center gap-2 px-3 py-2 text-sm text-red w-full hover:bg-surface-3 transition-colors">
                      <LogOut size={14} />Disconnect
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      <CommandPalette />
    </>
  );
}
