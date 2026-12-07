'use client';

import type { Market } from '@polyperp/shared';
import { Dialog } from '@/components/ui';
import { TradePanel } from '@/components/trade-panel';

/**
 * The order ticket as a phone sheet.
 *
 * This hosts the real {@link TradePanel} — the same validation, session
 * handling, duplicate-submit guard, fee approval and confirmation step the
 * desktop terminal uses. The sheet only decides when the ticket is on screen
 * and how it is framed; it owns no trading logic of its own.
 *
 * It mounts on open and unmounts on close. That resets the size field between
 * tickets on purpose: a size typed against an earlier market or an earlier
 * price should never be one tap away from submission.
 */
export function MobileOrderSheet({
  market,
  side,
  onClose,
  onPlaced,
}: {
  market: Market;
  /** The side the ticket opens on; null keeps the sheet closed. */
  side: 'buy' | 'sell' | null;
  onClose: () => void;
  onPlaced?: () => void;
}) {
  return (
    <Dialog
      open={side != null}
      onClose={onClose}
      title={`${market.symbol} order ticket`}
      size="md"
    >
      {side != null && (
        <TradePanel
          market={market}
          variant="sheet"
          defaultSide={side}
          onPlaced={onPlaced}
        />
      )}
    </Dialog>
  );
}
