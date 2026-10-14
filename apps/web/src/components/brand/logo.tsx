import Image from 'next/image';
import Link from 'next/link';
import clsx from 'clsx';
import { BRAND } from '@/lib/brand';

export type BrandSize = 'sm' | 'md' | 'lg' | 'xl';

const ICON_SIZES: Record<BrandSize, string> = {
  sm: 'h-9 w-9 rounded-[22%]',
  md: 'h-10 w-10 rounded-[22%]',
  lg: 'h-14 w-14 rounded-[22%]',
  xl: 'h-[clamp(3.25rem,11vw,5rem)] w-[clamp(3.25rem,11vw,5rem)] rounded-[22%]',
};

const WORD_SIZES: Record<BrandSize, string> = {
  sm: 'text-[1.125rem] tracking-[-0.04em]',
  md: 'text-[1.25rem] tracking-[-0.04em]',
  lg: 'text-[1.75rem] sm:text-[2rem] tracking-[-0.045em]',
  xl: 'text-[clamp(2.25rem,7.5vw,3.75rem)] tracking-[-0.045em]',
};

const GAP_SIZES: Record<BrandSize, string> = {
  sm: 'gap-2.5',
  md: 'gap-3',
  lg: 'gap-3.5',
  xl: 'gap-4 sm:gap-5',
};

type BrandWordmarkProps = {
  size?: BrandSize;
  className?: string;
};

/** Typography lockup: Perps (white) + X (brand lime) */
export function BrandWordmark({ size = 'md', className }: BrandWordmarkProps) {
  return (
    <span
      className={clsx(
        'font-semibold leading-none whitespace-nowrap select-none',
        WORD_SIZES[size],
        className,
      )}
    >
      <span className="text-white">Perps</span>
      <span className="text-brand">X</span>
    </span>
  );
}

function BetaTag() {
  return (
    <span
      aria-label="Beta"
      className="inline-flex shrink-0 items-center rounded border border-brand/25 bg-brand/10 px-1.5 py-0.5 text-[9px] font-bold leading-none tracking-[0.12em] text-brand"
    >
      BETA
    </span>
  );
}

/** Responsive nav lockup — icon only on mobile, icon + wordmark from sm up. */
export function NavBrandMark({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label={`${BRAND.name} Beta home`}
      className={clsx(
        'inline-flex shrink-0 items-center gap-2.5 sm:gap-3 transition-opacity hover:opacity-90',
        className,
      )}
    >
      <Image
        src={BRAND.assets.icon}
        alt=""
        width={512}
        height={512}
        aria-hidden
        className="shrink-0 h-9 w-9 sm:h-10 sm:w-10 rounded-[22%]"
      />
      <span className="inline-flex items-center gap-2">
        <BrandWordmark size="md" className="hidden sm:inline" />{' '}
        <BetaTag />
      </span>
    </Link>
  );
}

type BrandMarkProps = {
  size?: BrandSize;
  href?: string | null;
  className?: string;
  priority?: boolean;
  showWordmark?: boolean;
};

/** Icon + wordmark — primary brand lockup for nav, hero, auth */
export function BrandMark({
  size = 'md',
  href = '/',
  className,
  priority = false,
  showWordmark = true,
}: BrandMarkProps) {
  const content = (
    <>
      <Image
        src={BRAND.assets.icon}
        alt=""
        width={512}
        height={512}
        priority={priority}
        aria-hidden
        className={clsx('shrink-0', ICON_SIZES[size])}
      />
      {showWordmark && <BrandWordmark size={size} />}{' '}
      <BetaTag />
    </>
  );

  const rootClass = clsx(
    'inline-flex shrink-0 items-center',
    GAP_SIZES[size],
    href && 'transition-opacity hover:opacity-90',
    className,
  );

  if (href) {
    return (
      <Link href={href} className={rootClass} aria-label={`${BRAND.name} Beta home`}>
        {content}
      </Link>
    );
  }

  return <span className={rootClass}>{content}</span>;
}

/** Icon-only — favicons, compact mobile contexts */
export function BrandIcon({
  size = 'md',
  className,
  priority = false,
}: {
  size?: BrandSize;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={BRAND.assets.icon}
      alt={BRAND.name}
      width={512}
      height={512}
      priority={priority}
      className={clsx('shrink-0', ICON_SIZES[size], className)}
    />
  );
}
