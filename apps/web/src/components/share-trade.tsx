'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Share2 } from 'lucide-react';
import type { Market } from '@polyperp/shared';
import { fmtPrice } from '@/lib/format-market';
import { CARD_H, CARD_W, cardModel, drawCard, type CardInput } from '@/lib/pnl-card';
import { shortAddress, useRewardsStore } from '@/lib/rewards-client';
import { pushToast } from '@/lib/toast-store';
import { useStore } from '@/lib/store';
import { usePolymarketProfile } from '@/lib/use-polymarket-profile-image';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/dialog';

const HIDE_KEY = 'px_share_hide_amounts';
const HIDE_IDENTITY_KEY = 'px_share_hide_identity';

let markImage: Promise<HTMLImageElement | null> | null = null;
/** The PerpsX app icon, loaded once; the card is drawn without it if it fails. */
function loadMark(): Promise<HTMLImageElement | null> {
  markImage ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/brand/icon-512.png';
  });
  return markImage;
}

function shareLink(market: Market, referralCode: string | null): string {
  const url = new URL(`/trade/${market.id}`, window.location.origin);
  if (referralCode) url.searchParams.set('ref', referralCode);
  return url.toString();
}

/** Share a position or closed trade as an image card, with the user's referral link. */
export function ShareTradeButton({ market, card, compact = true }: { market: Market; card: CardInput; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [hide, setHide] = useState(false);
  const [hideIdentity, setHideIdentity] = useState(false);
  const [copied, setCopied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const referralCode = useRewardsStore((s) => s.profile?.referralCode ?? null);
  // Rewards may be signed in with a different cookie/session. Share identity
  // must follow the current authenticated PerpsX signer and mapped account.
  const traderAddress = useStore((s) => s.token);
  const polymarketProfile = usePolymarketProfile(traderAddress);
  const dp = market.priceDecimals ?? 2;

  useEffect(() => {
    try {
      setHide(localStorage.getItem(HIDE_KEY) === '1');
      setHideIdentity(localStorage.getItem(HIDE_IDENTITY_KEY) === '1');
    } catch { /* storage unavailable */ }
  }, []);

  const link = useMemo(() => (open ? shareLink(market, referralCode) : ''), [open, market, referralCode]);
  const model = useMemo(() => cardModel(market.displaySymbol ?? market.symbol, card, {
    hideAmounts: hide, fmtPrice: (n) => fmtPrice(n, dp),
    site: new URL(link || window.location.origin).host,
    trader: hideIdentity || !traderAddress ? null : polymarketProfile?.username ?? shortAddress(traderAddress),
    referralCode,
  }), [market, card, hide, hideIdentity, dp, link, traderAddress, polymarketProfile?.username, referralCode]);

  useEffect(() => {
    if (!open) return;
    // The dialog mounts the canvas on the next frame.
    const id = requestAnimationFrame(() => {
      const ctx = canvasRef.current?.getContext('2d');
      if (!ctx) return;
      const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
      void Promise.all([document.fonts?.ready, loadMark()]).then(([, mark]) => drawCard(ctx, model, font, mark));
    });
    return () => cancelAnimationFrame(id);
  }, [open, model]);

  const toBlob = useCallback(() => new Promise<Blob>((resolve, reject) => {
    canvasRef.current?.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png');
  }), []);
  const fileName = `perpsx-${market.symbol.toLowerCase()}-${card.kind}.png`;

  const download = async () => {
    const url = URL.createObjectURL(await toBlob());
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
    a.click();
    URL.revokeObjectURL(url);
  };
  const share = async () => {
    try {
      const file = new File([await toBlob()], fileName, { type: 'image/png' });
      const data = { files: [file], text: `${model.symbol} on PerpsX`, url: link };
      if (navigator.canShare?.(data)) await navigator.share(data);
      else await download();
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) pushToast('Sharing failed; the image was not sent', 'error');
    }
  };
  const copyImage = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob() })]);
      pushToast('Image copied', 'success');
    } catch { pushToast('This browser cannot copy images; use Download instead', 'error'); }
  };
  const copyLink = async () => {
    await navigator.clipboard.writeText(link).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Share ${market.symbol} ${card.kind === 'open' ? 'position' : 'trade'}`}
        className={compact
          ? 'inline-flex h-7 w-7 items-center justify-center rounded-md text-text-dim transition-colors hover:bg-white/[0.06] hover:text-white focus-ring'
          : 'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-text-muted transition-colors hover:text-white focus-ring'}>
        <Share2 aria-hidden="true" size={13} />{!compact && 'Share'}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={card.kind === 'open' ? 'Share position' : 'Share trade'} size="xl">
        <canvas ref={canvasRef} width={CARD_W} height={CARD_H} role="img" aria-label={`${model.symbol} ${model.side} ${model.tags.join(' ')}: ${model.headlineLabel} ${model.headline}`}
          className="aspect-[1200/630] w-full rounded-xl border border-border bg-black" />
        <label className="mt-3 flex min-h-11 items-center gap-2 text-sm text-text-muted md:min-h-0">
          <input type="checkbox" className="h-4 w-4 accent-white" checked={hide}
            onChange={(e) => { setHide(e.target.checked); try { localStorage.setItem(HIDE_KEY, e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ } }} />
          Hide dollar amounts
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm text-text-muted md:min-h-0">
          <input type="checkbox" className="h-4 w-4 accent-white" checked={hideIdentity}
            onChange={(e) => { setHideIdentity(e.target.checked); try { localStorage.setItem(HIDE_IDENTITY_KEY, e.target.checked ? '1' : '0'); } catch { /* storage unavailable */ } }} />
          Hide trader identity
        </label>
        <p className="mt-1 truncate text-xs text-text-dim">{referralCode ? 'Includes your referral link: ' : 'Link: '}{link}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void share()}><Share2 aria-hidden="true" size={14} />Share</Button>
          <Button size="sm" variant="secondary" onClick={() => void download()}><Download aria-hidden="true" size={14} />Download</Button>
          <Button size="sm" variant="secondary" onClick={() => void copyImage()}><Copy aria-hidden="true" size={14} />Copy image</Button>
          <Button size="sm" variant="ghost" onClick={() => void copyLink()}>{copied ? <Check aria-hidden="true" size={14} /> : <Copy aria-hidden="true" size={14} />}Copy link</Button>
        </div>
      </Dialog>
    </>
  );
}
