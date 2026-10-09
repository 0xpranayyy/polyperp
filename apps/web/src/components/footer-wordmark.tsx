'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BRAND } from '@/lib/brand';
import { useStableMarkets } from '@/hooks/use-stable-markets';

const W = 1200;
const H = 236;

/**
 * The footer wordmark, filled with today's market: one stripe per listed
 * market, sorted from the biggest 24h fall (left) to the biggest rise (right),
 * coloured by direction and shaded by the size of the move. Markets without a
 * 24h reference price are neutral grey. Pointing at a stripe names it.
 */
export function FooterWordmark() {
  const markets = useStableMarkets(5000);
  const [hover, setHover] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setRevealed(true); io.disconnect(); }
    }, { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const stripes = useMemo(() => {
    const known = markets.filter((m) => m.openPrice24h != null && Number.isFinite(m.change24h));
    const unknown = markets.filter((m) => !(m.openPrice24h != null && Number.isFinite(m.change24h)));
    const sorted = [...known].sort((a, b) => a.change24h - b.change24h);
    // Unknown changes sit at zero, between the fallers and the risers.
    const firstUp = sorted.findIndex((m) => m.change24h >= 0);
    const at = firstUp === -1 ? sorted.length : firstUp;
    const all = [...sorted.slice(0, at), ...unknown, ...sorted.slice(at)];
    const maxAbs = Math.max(0.01, ...known.map((m) => Math.abs(m.change24h)));
    return all.map((m) => {
      const hasChange = m.openPrice24h != null && Number.isFinite(m.change24h);
      // sqrt keeps small moves visible next to one outlier.
      const strength = hasChange ? Math.sqrt(Math.abs(m.change24h) / maxAbs) : 0;
      return {
        id: m.id,
        symbol: m.symbol,
        change: hasChange ? m.change24h : null,
        color: !hasChange ? '#3a3a3a' : m.change24h >= 0 ? 'var(--color-green)' : 'var(--color-red)',
        opacity: hasChange ? 0.18 + strength * 0.82 : 0.6,
      };
    });
  }, [markets]);

  const up = stripes.filter((s) => s.change != null && s.change >= 0).length;
  const down = stripes.filter((s) => s.change != null && s.change < 0).length;
  const n = stripes.length;
  const step = n ? W / n : W;
  const active = hover != null ? stripes[hover] : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!n) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width) * n);
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const label = n
    ? `${BRAND.name} wordmark filled with today's market: ${down} markets down and ${up} up over 24 hours.`
    : BRAND.name;

  return (
    <div ref={ref} className="mt-14 sm:mt-20">
      <div className="mb-3 flex min-h-[18px] flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-[12px] text-white/35">
        <span>
          {active
            ? <><span className="text-white/80">{active.symbol}</span>{' '}
                <span className={active.change == null ? '' : active.change >= 0 ? 'text-green' : 'text-red'}>
                  {active.change == null ? 'no 24h reference' : `${active.change >= 0 ? '+' : ''}${active.change.toFixed(2)}%`}
                </span></>
            : n ? 'Filled with today’s market: one stripe per listed market, sorted by 24h change.' : ' '}
        </span>
        {n > 0 && <span className="font-data tabular-nums"><span className="text-red/80">{down} down</span> · <span className="text-green/80">{up} up</span></span>}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full touch-none select-none"
        role="img"
        aria-label={label}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <clipPath id="footer-wordmark-clip">
            <text x="0" y={H + 8} textLength={W} lengthAdjust="spacingAndGlyphs"
              style={{ fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: 300, letterSpacing: '-0.04em' }}>
              {BRAND.name}
            </text>
          </clipPath>
        </defs>

        <g clipPath="url(#footer-wordmark-clip)">
          <rect width={W} height={H} fill="#0f0f0f" />
          <g
            className="motion-safe:transition-transform motion-safe:duration-[1400ms] motion-safe:ease-[cubic-bezier(0.16,1,0.3,1)]"
            style={{ transformBox: 'fill-box', transformOrigin: 'bottom', transform: revealed || !n ? 'scaleY(1)' : 'scaleY(0)' }}
          >
            {stripes.map((s, i) => (
              <rect key={s.id} x={i * step} y={0} width={Math.max(1, step - 1.25)} height={H}
                fill={s.color} opacity={hover == null ? s.opacity : hover === i ? 1 : s.opacity * 0.45} />
            ))}
          </g>
        </g>

      </svg>
    </div>
  );
}
