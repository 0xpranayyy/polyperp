import { BookOpen, CandlestickChart, Rocket, Trophy, Wallet, type LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = { rocket: Rocket, candles: CandlestickChart, wallet: Wallet, trophy: Trophy, book: BookOpen };

export function DocsIcon({ name, size = 16, className, color }: { name: string; size?: number; className?: string; color?: string }) {
  const Icon = ICONS[name] ?? BookOpen;
  return <Icon aria-hidden="true" size={size} className={className} style={color ? { color } : undefined} />;
}
