'use client';

import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { BookOpen, Download, NotebookPen } from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { api } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { fmtPrice } from '@/lib/format-market';
import { signedUsdPrecise, usd } from '@/lib/format-account';
import { closedTrades, journalStats, loadJournal, parseTags, saveJournalEntry, type ClosedTrade, type Journal } from '@/lib/journal';
import { ShareTradeButton } from '@/components/share-trade';
import { Button, Card, EmptyState, Skeleton, Tabs } from '@/components/ui';

const RANGES = [
  { id: '7d', label: '7D', days: 7 },
  { id: '30d', label: '30D', days: 30 },
  { id: '90d', label: '90D', days: 90 },
] as const;
type RangeId = (typeof RANGES)[number]['id'];
const SUGGESTED_TAGS = ['breakout', 'trend', 'reversal', 'news', 'scalp', 'mistake'];
const PAGE = 30;

const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const tone = (v: number | null | undefined) => (v == null ? '' : v > 0 ? 'text-green' : v < 0 ? 'text-red' : '');

function NoteEditor({ trade, journal, onSave }: { trade: ClosedTrade; journal: Journal; onSave: (j: Journal) => void }) {
  const entry = journal[trade.id];
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(entry?.note ?? '');
  const [tags, setTags] = useState((entry?.tags ?? []).join(', '));
  useEffect(() => { setNote(entry?.note ?? ''); setTags((entry?.tags ?? []).join(', ')); }, [entry]);

  if (!open) {
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        {(entry?.tags ?? []).map((t) => <span key={t} className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-text-muted">#{t}</span>)}
        {entry?.note && <span className="truncate text-xs text-text-muted">{entry.note}</span>}
        <button type="button" onClick={() => setOpen(true)}
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-text-dim transition-colors hover:text-white focus-ring">
          <NotebookPen aria-hidden="true" size={12} />{entry ? 'Edit' : 'Add note'}
        </button>
      </div>
    );
  }
  return (
    <form className="mt-2 grid gap-2" onSubmit={(e) => { e.preventDefault(); onSave(saveJournalEntry(journal, trade.id, { note, tags: parseTags(tags) })); setOpen(false); }}>
      <label className="text-xs text-text-muted">
        Note
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000}
          placeholder="Why you took it, what you would do differently"
          className="mt-1 w-full resize-y rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-text-dim focus:border-brand/50 focus:outline-none" />
      </label>
      <label className="text-xs text-text-muted">
        Tags (comma separated)
        <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="breakout, news"
          className="mt-1 h-9 w-full rounded-[var(--radius-control)] border border-white/[0.09] bg-white/[0.03] px-3 text-sm text-white placeholder:text-text-dim focus:border-brand/50 focus:outline-none" />
      </label>
      <div className="flex flex-wrap gap-1">
        {SUGGESTED_TAGS.map((t) => (
          <button key={t} type="button" onClick={() => setTags((cur) => parseTags(`${cur},${t}`).join(', '))}
            className="rounded-md border border-border px-1.5 py-0.5 text-[11px] text-text-dim transition-colors hover:text-white focus-ring">#{t}</button>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
        <Button type="submit" size="sm">Save</Button>
      </div>
    </form>
  );
}

/** History → Journal: closed trades with notes, tags and performance stats. */
export function TradeJournal({ token, markets }: { token: string; markets: Map<string, Market> }) {
  const [range, setRange] = useState<RangeId>('30d');
  const [trades, setTrades] = useState<ClosedTrade[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [journal, setJournal] = useState<Journal>({});
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const days = RANGES.find((r) => r.id === range)!.days;

  useEffect(() => {
    setJournal(loadJournal());
    const onApplied = (e: Event) => { if ((e as CustomEvent<{ key: string }>).detail?.key === 'journal') setJournal(loadJournal()); };
    window.addEventListener('px:prefs-applied', onApplied);
    return () => window.removeEventListener('px:prefs-applied', onApplied);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setTrades(null);
    setError(null);
    setLimit(PAGE);
    api.getFillsSince(token, days)
      .then((r) => { if (!cancelled) { setTrades(closedTrades(r.fills)); setTruncated(r.truncated); } })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load trades'); });
    return () => { cancelled = true; };
  }, [token, days]);

  const stats = useMemo(() => (trades ? journalStats(trades, journal) : null), [trades, journal]);
  const shown = useMemo(() => (trades ?? []).filter((t) => !tagFilter || journal[t.id]?.tags.includes(tagFilter)), [trades, journal, tagFilter]);
  const sym = (id: string) => markets.get(id)?.symbol ?? `Market ${id}`;

  const exportCsv = () => trades && downloadCsv(
    `perpsx-journal-${range}-${new Date().toISOString().slice(0, 10)}.csv`,
    ['time', 'market', 'closed', 'size', 'price', 'gross_pnl', 'fees', 'net_pnl', 'tags', 'note'],
    trades.map((t) => [new Date(t.timestamp).toISOString(), sym(t.marketId), t.closedSide, String(t.size), String(t.price),
      t.grossPnl.toFixed(2), t.fees.toFixed(4), t.netPnl.toFixed(2), (journal[t.id]?.tags ?? []).join(' '), journal[t.id]?.note ?? '']),
  );

  const cards = [
    { label: 'Net PnL', value: stats ? signedUsdPrecise(stats.net) : null, cls: tone(stats?.net) },
    { label: 'Win rate', value: stats ? pct(stats.winRate) : null, sub: stats ? `${stats.wins} won · ${stats.losses} lost` : undefined },
    { label: 'Avg win / loss', value: stats ? `${stats.avgWin != null ? usd(stats.avgWin) : '—'} / ${stats.avgLoss != null ? usd(Math.abs(stats.avgLoss)) : '—'}` : null },
    { label: 'Profit factor', value: stats ? (stats.profitFactor != null ? stats.profitFactor.toFixed(2) : '—') : null, sub: stats?.expectancy != null ? `${signedUsdPrecise(stats.expectancy)} per trade` : undefined },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-xl text-xs text-text-dim">
          Each closing fill is a trade. PnL is Polymarket&apos;s realized PnL minus all fees. Notes and tags stay on this device and sync if you turn on sync.
        </p>
        <div className="flex items-center gap-2">
          {trades && trades.length > 0 && <Button variant="ghost" size="sm" onClick={exportCsv}><Download aria-hidden="true" size={14} />CSV</Button>}
          <Tabs size="sm" label="Journal range" tabs={RANGES.map((r) => ({ id: r.id, label: r.label }))} active={range} onChange={(id) => setRange(id as RangeId)} />
        </div>
      </div>

      <Card padding={false}>
        <dl className="grid grid-cols-2 md:grid-cols-4 [&>div]:border-border [&>div]:px-4 [&>div]:py-3.5 max-md:[&>div:nth-child(-n+2)]:border-b max-md:[&>div:nth-child(odd)]:border-r md:[&>div:not(:last-child)]:border-r">
          {cards.map((c) => (
            <div key={c.label} className="min-w-0">
              <dt className="truncate text-xs text-text-muted">{c.label}</dt>
              <dd className={clsx('mt-1 truncate font-data text-lg font-semibold tabular-nums', c.cls)}>{c.value ?? (error ? '—' : <Skeleton className="mt-1 h-6 w-20" />)}</dd>
              {c.sub && <dd className="truncate text-[11px] text-text-dim">{c.sub}</dd>}
            </div>
          ))}
        </dl>
      </Card>

      {stats && stats.trades > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {[{ title: 'By market', rows: stats.byMarket.map((b) => ({ ...b, label: sym(b.key) })) },
            { title: 'By tag', rows: stats.byTag.map((b) => ({ ...b, label: `#${b.key}` })) }].map((t) => (
            <Card key={t.title} padding={false}>
              <h3 className="border-b border-border px-4 py-2.5 text-xs font-semibold">{t.title}</h3>
              {t.rows.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-text-dim">Tag your trades to see which setups work.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {t.rows.slice(0, 6).map((b) => (
                    <li key={b.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-4 px-4 py-2 text-sm">
                      {t.title === 'By tag'
                        ? <button type="button" onClick={() => setTagFilter(tagFilter === b.key ? null : b.key)} aria-pressed={tagFilter === b.key}
                            className={clsx('truncate text-left focus-ring rounded', tagFilter === b.key ? 'text-white underline underline-offset-4' : 'text-text-muted hover:text-white')}>{b.label}</button>
                        : <span className="truncate">{b.label}</span>}
                      <span className="text-xs text-text-dim">{b.trades} · {pct(b.winRate)}</span>
                      <span className={clsx('font-data tabular-nums', tone(b.net))}>{signedUsdPrecise(b.net)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}

      <Card padding={false} className="overflow-hidden">
        {error ? (
          <p role="alert" className="px-4 py-10 text-center text-sm text-text-muted">The journal is unavailable right now. {error}</p>
        ) : trades == null ? (
          <div className="space-y-2 p-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
        ) : shown.length === 0 ? (
          <EmptyState icon={BookOpen} title={tagFilter ? `No trades tagged #${tagFilter}` : `No closed trades in the last ${days} days`}
            description={tagFilter ? 'Clear the tag filter to see every trade.' : 'Trades appear here when you close or reduce a position.'}
            action={tagFilter ? <Button variant="secondary" size="sm" onClick={() => setTagFilter(null)}>Clear filter</Button> : undefined} />
        ) : (
          <ul className="divide-y divide-border">
            {shown.slice(0, limit).map((t) => {
              const m = markets.get(t.marketId);
              return (
                <li key={t.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={clsx('rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase', t.closedSide === 'long' ? 'bg-green/10 text-green' : 'bg-red/10 text-red')}>
                        {t.closedSide === 'long' ? 'Long' : 'Short'}
                      </span>
                      <span className="truncate font-medium">{sym(t.marketId)}</span>
                      {t.isLiquidation && <span className="rounded-md bg-red/10 px-1.5 py-0.5 text-[10px] font-semibold text-red">Liquidated</span>}
                      <span className="text-xs text-text-dim">{new Date(t.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-data text-xs text-text-muted tabular-nums">{t.size} @ ${fmtPrice(t.price, m?.priceDecimals ?? 2)}</span>
                      <span className={clsx('font-data font-semibold tabular-nums', tone(t.netPnl))} title={`Gross ${signedUsdPrecise(t.grossPnl)}, fees ${usd(t.fees)}`}>{signedUsdPrecise(t.netPnl)}</span>
                      {m && <ShareTradeButton market={m} card={{ kind: 'closed', side: t.closedSide, entryPrice: t.entryPrice, exitPrice: t.price, size: t.size, pnl: t.netPnl, timestamp: t.timestamp, liquidated: t.isLiquidation }} />}
                    </div>
                  </div>
                  <div className="mt-1.5"><NoteEditor trade={t} journal={journal} onSave={setJournal} /></div>
                </li>
              );
            })}
          </ul>
        )}
        {shown.length > limit && (
          <div className="border-t border-border p-3 text-center"><Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE)}>Show more</Button></div>
        )}
        {truncated && <p className="border-t border-border px-4 py-2 text-[11px] text-text-dim">Showing the most recent fills only; older trades in this range were not loaded.</p>}
      </Card>
    </div>
  );
}
