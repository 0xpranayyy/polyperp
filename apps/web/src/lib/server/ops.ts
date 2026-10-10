import 'server-only';

/**
 * Operational switches, read at request time from server environment
 * variables so an operator can pause risky surfaces during an incident
 * without a code change (set the variable, redeploy). See docs/RUNBOOK.md.
 */
export interface OpsFlags {
  /** Block new and position-increasing orders. Closing and reduce-only stay open. */
  tradingPaused: boolean;
  /** Block Polymarket wallet creation and relayer-signed funding. */
  walletSetupPaused: boolean;
  /** Optional message shown to every visitor. */
  notice: string | null;
}

const on = (v: string | undefined) => /^(1|true|yes|on)$/i.test(v?.trim() ?? '');

export function readOpsFlags(): OpsFlags {
  const notice = process.env.OPS_NOTICE?.trim();
  return {
    tradingPaused: on(process.env.OPS_PAUSE_TRADING),
    walletSetupPaused: on(process.env.OPS_PAUSE_WALLET_SETUP),
    notice: notice ? notice.slice(0, 280) : null,
  };
}
