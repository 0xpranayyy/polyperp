'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Market } from '@polyperp/shared';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Command,
  Layers3,
  Radio,
  ShieldCheck,
  Wallet,
  Zap,
} from 'lucide-react';
import {
  fmtFundingRate,
  fmtPct,
  fmtUsd,
  fundingCountdown,
} from '@/lib/format-market';
import { useNavMode } from '@/hooks/use-nav-mode';
import {
  HOME_FAQ,
  homePrice as price,
  knownChange,
  knownFunding,
  demo,
  geometry,
  riskOf,
  venueStats,
  type Observation,
} from './model';
import { useHomeFeed } from './use-home-feed';
import s from './home-v3.module.css';
import { PageBackground, HeroBackground } from './background';
import { DEFAULT_TRADE_HREF } from '@/lib/config';

const categories = [
  { label: 'Crypto', value: 'crypto' },
  { label: 'Stocks', value: 'equity' },
  { label: 'Indices', value: 'index' },
  { label: 'Commodities', value: 'commodity' },
] as const;
const tours = [
  {
    number: '01',
    title: 'Size it. See it. Send it.',
    text: 'The order ticket puts margin, notional and estimated liquidation in view before you commit.',
    label: 'Order sizing',
  },
  {
    number: '02',
    title: 'Know where you stand.',
    text: 'See your exposure and the distance to liquidation. Keep risk in view while the market moves.',
    label: 'Position risk',
  },
  {
    number: '03',
    title: 'Keep your hands on the keys.',
    text: 'Move around the terminal with shortcuts. Less clicking between your next decision and the ticket.',
    label: 'Keyboard shortcuts',
  },
];
function Actions() {
  return (
    <div className={s.actions}>
      <Link prefetch={false} className={s.primary} href={DEFAULT_TRADE_HREF}>
        Start trading{' '}
        <span>
          <ArrowRight size={20} />
        </span>
      </Link>
      <Link prefetch={false} className={s.secondary} href="/markets">
        Browse markets
      </Link>
    </div>
  );
}
function Heading({
  eyebrow,
  children,
  description,
}: {
  eyebrow: string;
  children: React.ReactNode;
  description?: string;
}) {
  return (
    <div className={s.heading}>
      <span className={s.eyebrow}>{eyebrow}</span>
      <h2>{children}</h2>
      {description && <p>{description}</p>}
    </div>
  );
}

function LiveChart({
  points,
  liquidation,
  now,
}: {
  points: Observation[];
  liquidation?: number;
  now: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const chart = geometry(points, 1000, 360);
  const selected =
    chart && hover != null
      ? chart.coords[Math.round(hover * (chart.coords.length - 1))]
      : null;
  return (
    <div
      className={s.chart}
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        setHover(
          Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
        );
      }}
      onPointerLeave={() => setHover(null)}
    >
      <svg
        viewBox="0 0 1000 360"
        preserveAspectRatio="none"
        role="img"
        aria-label={
          chart
            ? 'Observed BTC mark snapshots during this visit. Dashed line is the illustrative long liquidation estimate, pinned to the edge when outside the price range.'
            : 'Collecting live BTC mark-price observations. No historical prices are simulated.'
        }
      >
        <defs>
          <linearGradient id="home-v3-fill" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="currentColor" stopOpacity=".24" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        {chart && (
          <>
            <path
              d={`${chart.path} L1000,360 L0,360 Z`}
              fill="url(#home-v3-fill)"
            />
            <path
              d={chart.path}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
            {liquidation != null && (
              <line
                x1="0"
                x2="1000"
                y1={Math.min(355, Math.max(5, chart.y(liquidation)))}
                y2={Math.min(355, Math.max(5, chart.y(liquidation)))}
                stroke="#f5b83d"
                strokeDasharray="5 5"
                strokeOpacity=".5"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {selected && (
              <>
                <line
                  x1={selected.x}
                  x2={selected.x}
                  y1="0"
                  y2="360"
                  stroke="#aaa"
                  strokeDasharray="3 5"
                />
                <circle
                  cx={selected.x}
                  cy={selected.y}
                  r="3"
                  fill="currentColor"
                />
              </>
            )}
          </>
        )}
      </svg>
      <span className={selected ? s.chartCaption : s.srOnly}>
        {selected
          ? `${price(selected.price)} · observed ${Math.max(0, Math.floor((now - selected.time) / 1000))}s ago`
          : chart
            ? 'BTC mark · observations since opening this page'
            : 'Collecting live BTC mark observations'}
      </span>
    </div>
  );
}
function Leverage({
  btc,
  leverage,
  setLeverage,
}: {
  btc?: Market;
  leverage: number;
  setLeverage: (n: number) => void;
}) {
  const result = demo(btc, leverage),
    max = Math.max(1, Math.floor(btc?.maxLeverage ?? 1));
  return (
    <div
      className={s.leverage}
      data-risk={result ? riskOf(result.distance) : undefined}
    >
      <div className={s.cardTop}>
        <label htmlFor="home-v3-leverage">
          Drag to set leverage · $1,000 margin
        </label>
        <output
          htmlFor="home-v3-leverage"
          className={
            result && result.distance < 3
              ? s.down
              : result && result.distance < 8
                ? s.amber
                : ''
          }
        >
          {btc ? leverage : '—'}
          <small>×</small>
        </output>
      </div>
      <div className={s.leverageTrack}>
        <div className={s.ticks} aria-hidden="true">
          {Array.from({ length: Math.min(max, 100) }, (_, index) => {
            const value =
              max > 100 ? Math.round(1 + (index / 99) * (max - 1)) : index + 1;
            return (
              <i
                key={index}
                data-major={[1, 5, 10, 20, 25, 30, 40, max].includes(value)}
                data-medium={value % 5 === 0}
                data-lit={value <= leverage}
              />
            );
          })}
        </div>
        <input
          id="home-v3-leverage"
          type="range"
          min="1"
          max={max}
          value={Math.min(leverage, max)}
          disabled={!btc}
          onChange={(e) => setLeverage(Number(e.target.value))}
          aria-describedby="home-v3-demo-note"
        />
      </div>
      <div className={s.ruler} aria-hidden="true">
        {Array.from(
          new Set([1, ...[10, 20, 30, 40].filter((n) => n < max), max]),
        ).map((value) => (
          <span
            key={value}
            style={{ left: `${((value - 1) / Math.max(1, max - 1)) * 100}%` }}
          >
            {value}×
          </span>
        ))}
      </div>
      <div className={s.demoStats}>
        <div>
          <span>Notional</span>
          <strong>{result ? price(result.notional) : '—'}</strong>
        </div>
        <div>
          <span>Est. liq. price</span>
          <strong className={s.amber}>{price(result?.liquidation)}</strong>
        </div>
        <div>
          <span>Distance</span>
          <strong>{result ? `${result.distance.toFixed(1)}%` : '—'}</strong>
        </div>
      </div>
      <p id="home-v3-demo-note">
        Illustrative long position. Excludes fees, funding and other positions.{' '}
        {result && `${riskOf(result.distance)} liquidation risk.`} No order is
        submitted.
      </p>
    </div>
  );
}
function Ticker({ markets }: { markets: Market[] }) {
  const rows = [markets.slice(0, 12), markets.slice(12, 24)];
  if (!markets.length) return null;
  return (
    <div className={s.tickers} aria-label="Market prices">
      <span className={s.srOnly}>
        Live prices are available in the market directory below.
      </span>
      {rows
        .filter((row) => row.length)
        .map((row, i) => (
          <div className={s.tickerWindow} key={i} aria-hidden="true">
            <div className={i ? s.tickerReverse : s.tickerTrack}>
              {[0, 1].map((copy) => (
                <div key={copy} className={s.tickerGroup}>
                  {row.map((m) => (
                    <span key={m.id}>
                      {m.symbol.replace('-USD', '')}
                      <small className={m.change24h >= 0 ? s.up : s.down}>
                        {knownChange(m) != null ? fmtPct(m.change24h) : '—'}
                      </small>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
    </div>
  );
}
function SizingPreview({ btc }: { btc?: Market }) {
  return (
    <>
      <div className={s.chips}>
        {[
          'Market & limit',
          'GTC · IOC · FOK',
          'Post-only · Reduce-only',
          'TP / SL at entry',
        ].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className={s.sizingTable}>
        <div>
          <span>Leverage</span>
          <span>Notional</span>
          <span>Size · BTC</span>
          <span>Est. liq.</span>
        </div>
        {[2, 5, 10].map((leverage) => {
          const result = demo(btc, leverage);
          return (
            <div key={leverage}>
              <strong>{leverage}×</strong>
              <span>{result ? price(result.notional) : '—'}</span>
              <span>
                {result && btc
                  ? (result.notional / btc.markPrice).toFixed(4)
                  : '—'}
              </span>
              <span>{price(result?.liquidation)}</span>
            </div>
          );
        })}
      </div>
      <p className={s.previewNote}>
        Illustrative BTC long · $1,000 margin. Estimates exclude fees, funding
        and other positions.
      </p>
    </>
  );
}
function RiskPreview({ btc }: { btc?: Market }) {
  return (
    <>
      <h4>Risk, at a glance.</h4>
      {[2, 5, 10].map((leverage) => {
        const result = demo(btc, leverage);
        return (
          <div className={s.riskBar} key={leverage}>
            <span>
              {leverage}× long{' '}
              <b>
                {result
                  ? `${result.distance.toFixed(1)}% from estimated liquidation`
                  : 'Waiting for BTC data'}
              </b>
            </span>
            <div>
              <i
                style={{
                  width: `${result ? Math.max(0, Math.min(100, result.distance * 2)) : 0}%`,
                }}
              />
            </div>
          </div>
        );
      })}
      <small>Illustrative $1,000 margin · no live position or alert</small>
    </>
  );
}
function Tour({ btc }: { btc?: Market }) {
  const container = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0),
    [pressed, setPressed] = useState('');
  useEffect(() => {
    let frame = 0,
      reset = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = container.current?.getBoundingClientRect();
        if (!rect || innerWidth < 900) return;
        const progress = Math.max(
          0,
          Math.min(0.999, -rect.top / Math.max(1, rect.height - innerHeight)),
        );
        container.current?.style.setProperty(
          '--tour-progress',
          `${progress * 100}%`,
        );
        setActive(Math.floor(progress * 3));
      });
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (target instanceof HTMLElement &&
          (target.matches('input, textarea, select') ||
            target.isContentEditable))
      )
        return;
      const rect = container.current?.getBoundingClientRect();
      if (
        !rect ||
        rect.bottom < 0 ||
        rect.top > innerHeight ||
        !['b', 's', 'm', 'l', '1', '2', '3', '4', 'p', 'o', 'f'].includes(
          event.key.toLowerCase(),
        )
      )
        return;
      setPressed(event.key.toUpperCase());
      window.clearTimeout(reset);
      reset = window.setTimeout(() => setPressed(''), 700);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    window.addEventListener('keydown', onKey);
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('keydown', onKey);
      cancelAnimationFrame(frame);
      clearTimeout(reset);
    };
  }, []);
  return (
    <section className={s.section} id="terminal">
      <Heading eyebrow="BUILT FOR THE MOMENT">
        Every number you need
        <br />
        <em>before the order goes out.</em>
      </Heading>
      <div className={s.tour} ref={container}>
        <div className={s.tourSticky}>
          <div className={s.tourSteps}>
            <div className={s.tourProgress}>
              <i />
            </div>
            {tours.map((step, index) => (
              <div
                key={step.number}
                className={active === index ? s.stepActive : ''}
              >
                <span className={s.eyebrow}>
                  {step.number} / {step.label}
                </span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </div>
            ))}
          </div>
          {tours.map((step, index) => (
            <div
              key={step.number}
              className={`${s.tourPair} ${active === index ? s.tourActive : ''}`}
            >
              <div className={s.tourText}>
                <span className={s.eyebrow}>
                  {step.number} / {step.label}
                </span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
                <Link prefetch={false}
                  href={
                    index === 2
                      ? '/docs/keyboard-shortcuts'
                      : '/docs/terminal-tour'
                  }
                >
                  Explore the terminal <ArrowUpRight size={16} />
                </Link>
              </div>
              <div className={s.tourPanel}>
                <div className={s.panelHeader}>
                  <span>PERPSX TERMINAL</span>
                  <span>Illustrative preview</span>
                </div>
                {index === 0 ? (
                  <SizingPreview btc={btc} />
                ) : index === 1 ? (
                  <RiskPreview btc={btc} />
                ) : (
                  <>
                    <h4>
                      Less mouse.
                      <br />
                      <em>More momentum.</em>
                    </h4>
                    <div className={s.keys}>
                      {[
                        'B',
                        'S',
                        'M',
                        'L',
                        '1',
                        '2',
                        '3',
                        '4',
                        'P',
                        'O',
                        'F',
                        '⌘↵',
                        '⌘K',
                      ].map((key) => (
                        <kbd
                          key={key}
                          className={pressed === key ? s.keyPressed : ''}
                        >
                          {key}
                        </kbd>
                      ))}
                    </div>
                    <p>
                      B / S · Buy or sell
                      <br />M / L · Market or limit
                      <br />
                      1–4 · Order size presets
                    </p>
                    <small>
                      Visual demo only. Shortcuts work in the terminal.
                    </small>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Sparkline({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [points, setPoints] = useState<Observation[] | null>(null);
  useEffect(() => {
    let alive = true,
      started = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (started || !entries.some((e) => e.isIntersecting)) return;
        started = true;
        observer.disconnect();
        void import('@/lib/api')
          .then(({ api }) => api.getCandles(id, '1h'))
          .then((candles) => {
            if (alive)
              setPoints(
                candles
                  .filter(
                    (c) =>
                      Number.isFinite(c.close) &&
                      c.close > 0 &&
                      c.time >= Date.now() - 7 * 86400_000,
                  )
                  .map((c) => ({ time: c.time, price: c.close })),
              );
          })
          .catch(() => {
            if (alive) setPoints([]);
          });
      },
      { rootMargin: '120px' },
    );
    if (ref.current) observer.observe(ref.current);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [id]);
  const chart = points && geometry(points, 120, 32);
  return (
    <div
      ref={ref}
      className={s.spark}
      title="Available hourly candles from the past seven days"
    >
      {chart ? (
        <svg
          viewBox="0 0 120 32"
          role="img"
          aria-label="Past seven days of available hourly closing prices"
        >
          <path
            d={`${chart.path} L120,32 L0,32 Z`}
            fill="currentColor"
            opacity=".08"
          />
          <path
            d={chart.path}
            stroke="currentColor"
            fill="none"
            strokeWidth="1.4"
          />
        </svg>
      ) : (
        <small>{points ? 'Unavailable' : 'Loading chart'}</small>
      )}
    </div>
  );
}
function Markets({ markets }: { markets: Market[] }) {
  const [category, setCategory] = useState<string>('crypto');
  const filtered = markets.filter((m) => m.assetClass === category).slice(0, 4);
  return (
    <section className={s.section} id="markets">
      <div className={s.marketHeading}>
        <Heading eyebrow="ONE VENUE. EVERY ANGLE.">
          Every perp on Polymarket,
          <br />
          <em>one screen.</em>
        </Heading>
        <Link prefetch={false} className={s.secondary} href="/markets">
          {markets.length
            ? `View all ${markets.length} markets`
            : 'View all markets'}{' '}
          <ArrowUpRight size={17} />
        </Link>
      </div>
      <div className={s.categories} role="group" aria-label="Market category">
        {categories.map((c) => (
          <button
            key={c.value}
            onClick={() => setCategory(c.value)}
            aria-pressed={category === c.value}
          >
            {c.label}
            <span>
              {markets.filter((m) => m.assetClass === c.value).length || '—'}
            </span>
          </button>
        ))}
      </div>
      <div className={s.marketTable}>
        <div className={s.marketLabels}>
          <span>Market</span>
          <span>Price</span>
          <span>24h change</span>
          <span>7D candles</span>
          <span />
        </div>
        {filtered.map((m) => (
        <Link prefetch={false} key={m.id} href={`/trade/${m.id}`} className={s.marketRow}>
            <div className={s.marketName}>
              <span className={s.coin}>{m.symbol.slice(0, 1)}</span>
              <div>
                <strong>
                  {m.symbol.replace('-USD', '')} <small>{m.maxLeverage}×</small>
                </strong>
                <span>{m.name}</span>
              </div>
            </div>
            <strong>{price(m.markPrice, m.priceDecimals)}</strong>
            <span className={m.change24h >= 0 ? s.up : s.down}>
              {knownChange(m) != null ? fmtPct(m.change24h) : '—'}
            </span>
            <Sparkline id={m.id} />
            <ArrowUpRight size={18} />
          </Link>
        ))}
        {!filtered.length && (
          <p className={s.empty}>
            {markets.length
              ? 'No markets available in this category.'
              : 'Waiting for venue market data. Browse the market directory for feed status.'}
          </p>
        )}
      </div>
      <p className={s.footnote}>
        Venue market data · leverage and availability vary.{' '}
        <Link prefetch={false} href="/legal/risk">
          Understand the risks <ArrowUpRight size={12} />
        </Link>
      </p>
    </section>
  );
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className={`${s.section} ${s.faq}`} id="faq">
      <Heading eyebrow="A LITTLE CLARITY">
        Good questions.
        <br />
        <em>Answered.</em>
      </Heading>
      <div>
        {HOME_FAQ.map((item, index) => (
          <div className={s.faqItem} key={item.q}>
            <h3>
              <button
                aria-expanded={open === index}
                aria-controls={`home-v3-answer-${index}`}
                id={`home-v3-question-${index}`}
                onClick={() => setOpen(open === index ? null : index)}
              >
                {item.q}
                <ChevronDown size={18} />
              </button>
            </h3>
            <div
              id={`home-v3-answer-${index}`}
              role="region"
              aria-labelledby={`home-v3-question-${index}`}
              hidden={open !== index}
            >
              <p>{item.a}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
function HomeFooter() {
  return (
    <footer className={s.footer}>
      <div className={s.footerIntro}>
        <div>
          <Link prefetch={false} href="/" className={s.footerBrand}>
            Perps<span>X</span>
          </Link>
          <p>A focused terminal. Powered by Polymarket Perps.</p>
        </div>
        <div>
          <Link prefetch={false} href={DEFAULT_TRADE_HREF} className={s.secondary}>
            Start trading <ArrowUpRight size={16} />
          </Link>
          <Link prefetch={false} href="/status" className={s.status}>
            <Radio size={13} /> View system status <ArrowUpRight size={12} />
          </Link>
        </div>
      </div>
      <div className={s.footerLinks}>
        {[
          {
            title: 'Product',
            links: [
              ['Markets', '/markets'],
              ['Terminal', '/trade/6'],
              ['Rewards', '/rewards'],
            ],
          },
          {
            title: 'Learn',
            links: [
              ['Documentation', '/docs'],
              ['Quickstart', '/docs/quickstart'],
              ['Leverage & margin', '/docs/leverage-and-margin'],
              ['Keyboard shortcuts', '/docs/keyboard-shortcuts'],
            ],
          },
          {
            title: 'Resources',
            links: [
              ['Whitepaper', '/whitepaper'],
              ['Blog', '/blog'],
              ['System status', '/status'],
            ],
          },
          {
            title: 'Policies',
            links: [
              ['Terms', '/legal/terms'],
              ['Privacy', '/legal/privacy'],
              ['Cookies', '/legal/cookies'],
              ['Risk disclosure', '/legal/risk'],
              ['Fees', '/legal/fees'],
            ],
          },
        ].map((group) => (
          <div key={group.title}>
            <h3>{group.title}</h3>
            {group.links.map(([label, href]) => (
              <Link prefetch={false} key={href} href={href}>
                {label}
              </Link>
            ))}
          </div>
        ))}
      </div>
      <div className={s.wordmark} aria-hidden="true">
        Perps<span>X</span>
      </div>
      <div className={s.footerBottom}>
        <span>
          © {new Date().getFullYear()} PerpsX. Trading perpetuals involves
          substantial risk of loss.
        </span>
        <a href="#home-v3-top">Back to top ↑</a>
      </div>
    </footer>
  );
}
export function HomeV3() {
  const { markets, points, now, label, direction } = useHomeFeed();
  const btc = markets.find((m) => m.symbol === 'BTC-USD');
  const [requestedLeverage, setLeverage] = useState(10);
  const leverage = Math.min(
    requestedLeverage,
    Math.max(1, Math.floor(btc?.maxLeverage ?? 1)),
  );
  const estimate = demo(btc, leverage),
    stats = venueStats(markets),
    mode = useNavMode();
  return (
    <div
      id="home-v3-top"
      className={s.home}
      data-chrome={mode}
      data-home-v3="true"
    >
      <PageBackground />
      <section
        className={s.hero}
        aria-labelledby="home-v3-title"
        data-demo-tone={
          (btc ? leverage : requestedLeverage) <= 5
            ? 'lime'
            : (btc ? leverage : requestedLeverage) <= 15
              ? 'amber'
              : 'red'
        }
      >
        <HeroBackground />
        <LiveChart
          points={points}
          liquidation={estimate?.liquidation}
          now={now}
        />
        <div className={s.heroTop}>
          <span className={s.badge}>
            <i />
            Perpetuals trading · Powered by Polymarket
          </span>
          <div className={s.quote}>
            <span className={s.eyebrow}>BTC-USD · PERPETUAL</span>
            <strong
              key={btc?.markPrice}
              className={
                direction > 0
                  ? s.priceUp
                  : direction < 0
                    ? s.priceDown
                    : undefined
              }
            >
              {price(btc?.markPrice, btc?.priceDecimals)}
            </strong>
            <div>
              {btc && (
                <span className={btc.change24h >= 0 ? s.up : s.down}>
                  {knownChange(btc) != null ? fmtPct(btc.change24h) : '—'} 24h
                </span>
              )}
              <span>
                Funding{' '}
                <b>
                  {btc && knownFunding(btc) != null
                    ? fmtFundingRate(btc.fundingRate)
                    : '—'}
                </b>
              </span>
              <span>
                in {btc ? fundingCountdown(btc.nextFundingTime, now) : '—'}
              </span>
            </div>
            <small>{label}</small>
          </div>
        </div>
        <h1 id="home-v3-title">
          Trade perps
          <br />
          on <em>Polymarket.</em>
        </h1>
        <div className={s.heroBottom}>
          <div className={s.heroIntro}>
            <p>
              Trade perpetual futures across crypto, stocks, indices and
              commodities. Powered by Polymarket Perps.
            </p>
            <Actions />
          </div>
          <Leverage btc={btc} leverage={leverage} setLeverage={setLeverage} />
        </div>
      </section>
      <Ticker markets={markets} />
      {stats && (
        <section
          className={s.stats}
          aria-label="Polymarket Perps venue statistics"
        >
          {stats.volume != null && (
            <div>
              <span>24H VENUE VOLUME</span>
              <strong>{fmtUsd(stats.volume)}</strong>
            </div>
          )}
          {stats.interest != null && (
            <div>
              <span>VENUE OPEN INTEREST</span>
              <strong>{fmtUsd(stats.interest)}</strong>
            </div>
          )}
          <div>
            <span>AVAILABLE MARKETS</span>
            <strong>{stats.count}</strong>
          </div>
          {process.env.NEXT_PUBLIC_HOME_FEES_CLAIM === 'true' && (
            <div>
              <span>TRADING FEES</span>
              <strong className={s.feeClaim}>Lowest trading fees</strong>
              <Link prefetch={false} href="/legal/fees">View fee schedule</Link>
            </div>
          )}
        </section>
      )}
      <Tour btc={btc} />
      <section
        className={`${s.section} ${s.features}`}
        aria-label="Terminal features"
      >
        {[
          {
            icon: Layers3,
            title: 'Isolated or cross.',
            text: 'Choose isolated or cross margin where supported. See the requirement before you place the order.',
            chips: ['Isolated', 'Cross'],
          },
          {
            icon: Radio,
            title: 'A feed that says how fresh it is.',
            text: 'Streaming, polling or delayed: the terminal makes data freshness visible instead of leaving you guessing.',
            chips: [label, 'Feed status'],
          },
          {
            icon: Check,
            title: 'No guessing on outcomes.',
            text: 'Follow submitted orders through their outcomes. Check orders, fills and positions in the terminal.',
            chips: [
              'Submitted',
              'Acknowledged',
              'Partial fill',
              'Filled / Cancelled',
            ],
          },
        ].map((card) => (
          <article
            className={s.feature}
            key={card.title}
            onPointerMove={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              event.currentTarget.style.setProperty(
                '--mx',
                `${event.clientX - rect.left}px`,
              );
              event.currentTarget.style.setProperty(
                '--my',
                `${event.clientY - rect.top}px`,
              );
            }}
          >
            <card.icon size={26} />
            <div className={s.chips}>
              {card.chips.map((chip) => (
                <span key={chip}>{chip}</span>
              ))}
            </div>
            <h3>{card.title}</h3>
            <p>{card.text}</p>
            <small>Terminal features · illustrative preview</small>
          </article>
        ))}
      </section>
      <Markets markets={markets} />
      <section className={`${s.section} ${s.custody}`}>
        <div>
          <Heading eyebrow="YOUR KEYS. YOUR ACCOUNT.">
            Your keys.
            <br />
            Polymarket’s venue.
            <br />
            <em>Our terminal.</em>
          </Heading>
          <p>
            Your collateral lives in your Polymarket Perps account. PerpsX gives
            you the interface to trade it.
          </p>
          <Link prefetch={false} href="/docs">
            Understand the architecture <ArrowUpRight size={16} />
          </Link>
        </div>
        <div className={s.custodyDiagram}>
          <div>
            <Wallet size={26} />
            <strong>Your wallet</strong>
            <span>You authorize</span>
          </div>
          <i>
            <ArrowRight size={18} />
          </i>
          <div>
            <Zap size={26} />
            <strong>PerpsX</strong>
            <span>Builds orders</span>
          </div>
          <i>
            <ArrowRight size={18} />
          </i>
          <div>
            <ShieldCheck size={26} />
            <strong>Polymarket</strong>
            <span>Margins & settles</span>
          </div>
          <p>
            Wallet keys stay with you. Trading sessions have separate, revocable
            permissions.
          </p>
        </div>
      </section>
      <section className={s.section}>
        <Heading eyebrow="FROM WALLET TO MARKET">
          Three steps to your
          <br />
          <em>first position.</em>
        </Heading>
        <div className={s.onboarding}>
          {[
            {
              icon: Wallet,
              title: 'Connect your wallet.',
              text: 'Connect and review your trading session permissions.',
              link: '/docs/quickstart',
              panel: 'Wallet → Session authorization',
            },
            {
              icon: ArrowDown,
              title: 'Fund your account.',
              text: 'Use the supported funding flow. Check minimums, networks and fees before confirming.',
              link: '/docs/deposits-and-withdrawals',
              panel: 'Supported funding → pUSD collateral',
            },
            {
              icon: Command,
              title: 'Make your first move.',
              text: 'Pick a market, size your position and review risk and fees before submitting.',
              link: '/docs/terminal-tour',
              panel: 'Market → Ticket → Review',
            },
          ].map((step, i) => (
            <article key={step.title}>
              <div className={s.onboardPreview}>
                <step.icon size={28} />
                <span>{step.panel}</span>
                <small>Illustrative flow</small>
              </div>
              <span className={s.eyebrow}>0{i + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
              <Link prefetch={false} href={step.link}>
                Read the guide <ArrowUpRight size={15} />
              </Link>
            </article>
          ))}
        </div>
      </section>
      <Faq />
      <section className={s.closing}>
        <span className={s.eyebrow}>YOUR NEXT MOVE STARTS HERE.</span>
        <h2>
          Ready when <em>you are.</em>
        </h2>
        <Link prefetch={false} href={DEFAULT_TRADE_HREF} className={s.closingBlock}>
          Start trading{' '}
          <span>
            <ArrowUpRight />
          </span>
        </Link>
        <Link prefetch={false} href="/markets" className={s.closingExplore}>
          or explore markets <ArrowRight size={17} />
        </Link>
        <small>
          Leverage amplifies losses. Review the{' '}
          <Link prefetch={false} href="/legal/risk">risk disclosure</Link> before trading.
        </small>
      </section>
      <HomeFooter />
    </div>
  );
}
