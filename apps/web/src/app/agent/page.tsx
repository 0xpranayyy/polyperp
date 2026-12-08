'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw, ShieldOff } from 'lucide-react';
import { useStore } from '@/lib/store';
import { useTradingSession } from '@/hooks/use-trading-session';
import { getActiveSession } from '@/lib/polymarket/session';
import {
  approveBuilderFee,
  formatFeeRate,
  refreshBuilderApproval,
  refreshBuilderFeeSettings,
  useBuilderFee,
} from '@/lib/polymarket/builder-fee';
import {
  AgentMintError,
  listAgentKeys,
  mintAgentToken,
  revokeAgentKeys,
  type MintedAgentToken,
} from '@/lib/polymarket/agent-session';
import type { TradingSessionKey } from '@/lib/polymarket/session';
import { logAudit } from '@/lib/audit-log';
import { pushToast } from '@/lib/toast-store';
import { Button, Card, PageHeader, SectionHeading } from '@/components/ui';
import { WalletConnectButton } from '@/components/wallet-connect-button';

/**
 * Connect an agent: hand a delegated Polymarket Perps key to an MCP server
 * running on the user's own machine.
 *
 * The key is shown once, as a token the user pastes into a terminal. It never
 * goes to a PerpsX server — see the reasoning in `lib/polymarket/agent-token.ts`
 * — so this page is the only place it exists, and only until it is closed.
 */

/**
 * Flip to true once the CLI is published to npm. Until then the page shows the
 * command that actually works from a checkout, because printing an `npx` line
 * for a package that 404s is worse than printing nothing.
 */
const CLI_PUBLISHED = false;
const CLI_PACKAGE = 'perpsx-mcp';

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const DAY_MS = 24 * 60 * 60 * 1000;

function expiresIn(at: number): string {
  const ms = at - Date.now();
  if (ms <= 0) return 'expired';
  if (ms >= DAY_MS) return `${Math.floor(ms / DAY_MS)}d ${Math.floor((ms % DAY_MS) / 3_600_000)}h`;
  return `${Math.max(1, Math.floor(ms / 3_600_000))}h`;
}

/** Copy to clipboard with a brief confirmation, falling back to a toast. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      onClick={() => {
        void navigator.clipboard.writeText(value).then(
          () => { setCopied(true); setTimeout(() => setCopied(false), 2000); },
          () => pushToast('Could not reach the clipboard. Select the text and copy it manually.', 'error'),
        );
      }}
    >
      {copied ? <Check aria-hidden="true" size={14} /> : <Copy aria-hidden="true" size={14} />}
      {copied ? 'Copied' : label}
    </Button>
  );
}

/** The fee approval an agent's orders need. Opening exposure fails closed without it. */
function FeeApproval() {
  const { settings, approved, approvedRate: cap, busy } = useBuilderFee();
  const [error, setError] = useState<string | null>(null);

  if (!settings) {
    return (
      <p className="text-sm text-text-muted" aria-live="polite">
        Checking the PerpsX fee. An agent cannot open or increase a position until this loads and you have approved it.
      </p>
    );
  }
  const rate = formatFeeRate(settings.feeRate);

  const approve = async () => {
    const session = getActiveSession();
    if (!session) { setError('Open your trading session first.'); return; }
    setError(null);
    try {
      await approveBuilderFee(session);
      logAudit('builder_fee', `Approved the PerpsX fee (${rate}) for agent trading`, { ok: true });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(/reject|denied|cancel/i.test(msg)
        ? 'Wallet approval was cancelled. No fee was charged, and an agent cannot open positions yet.'
        : 'Wallet approval could not be completed. No fee was charged.');
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-text-muted">
        Every PerpsX order carries builder attribution, and opening or increasing a position also needs your
        approval of the {rate} fee. This is the same approval the website asks for, and one approval covers both.
        Without it an agent can still read your account and close positions, but every opening order is refused.
        See the <Link href="/legal/fees" className="underline underline-offset-2 hover:text-white">Fees page</Link>.
      </p>
      <p className="text-sm text-white/85" aria-live="polite">
        {approved === true
          ? `Approved up to ${formatFeeRate(cap ?? Number(settings.feeRate))}. An agent can open positions.`
          : approved === false
            ? 'Not approved. An agent will be refused on any order that opens or increases a position.'
            : 'Checking your approval…'}
      </p>
      {error && <p role="alert" className="text-sm text-red">{error}</p>}
      {approved === false && (
        <Button size="sm" variant="secondary" loading={busy} disabled={busy} onClick={() => void approve()}>
          Approve in wallet
        </Button>
      )}
    </div>
  );
}

/** The token, shown once, masked until revealed. */
function TokenPanel({ minted, onDone }: { minted: MintedAgentToken; onDone: () => void }) {
  const [revealed, setRevealed] = useState(false);
  const command = CLI_PUBLISHED
    ? `npx ${CLI_PACKAGE} login ${minted.token}`
    : `npm run login -w @polyperp/mcp -- ${minted.token}`;

  return (
    <Card className="border-accent/30 bg-accent/[0.04]">
      <SectionHeading
        title="Your agent key, shown once"
        description="Polymarket hands back a delegated key a single time. Copy it now — closing or reloading this page loses it, and you would need to generate another."
      />
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-dim">Token</p>
          <p className="break-all rounded-[var(--radius-control)] border border-border bg-bg-raised p-3 font-data text-xs leading-relaxed text-text-muted">
            {revealed ? minted.token : `${minted.token.slice(0, 12)}${'•'.repeat(48)}`}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton value={minted.token} label="Copy token" />
            <Button size="sm" variant="ghost" onClick={() => setRevealed((v) => !v)}>
              {revealed ? <EyeOff aria-hidden="true" size={14} /> : <Eye aria-hidden="true" size={14} />}
              {revealed ? 'Hide' : 'Reveal'}
            </Button>
          </div>
        </div>

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-dim">Then run this on the machine the agent runs on</p>
          <p className="break-all rounded-[var(--radius-control)] border border-border bg-bg-raised p-3 font-data text-xs leading-relaxed text-text-muted">
            {CLI_PUBLISHED ? `npx ${CLI_PACKAGE} login ‹token›` : 'npm run login -w @polyperp/mcp -- ‹token›'}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <CopyButton value={command} label="Copy command with token" />
          </div>
          {!CLI_PUBLISHED && (
            <p className="mt-2 text-xs leading-relaxed text-text-dim">
              The CLI is not on npm yet, so this runs from a checkout of the repository. Prefix the command with a
              space so the token stays out of your shell history.
            </p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs">
          <div>
            <dt className="text-text-dim">Key</dt>
            <dd className="font-data text-text-muted">{shortAddr(minted.proxy)}</dd>
          </div>
          <div>
            <dt className="text-text-dim">Expires</dt>
            <dd className="text-text-muted">in {expiresIn(minted.expiresAt)}</dd>
          </div>
        </dl>

        <Button size="sm" variant="secondary" onClick={onDone}>I have copied it</Button>
      </div>
    </Card>
  );
}

export default function AgentPage() {
  const token = useStore((s) => s.token);
  const { connected } = useTradingSession();
  const [keys, setKeys] = useState<TradingSessionKey[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [minted, setMinted] = useState<MintedAgentToken | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try { setKeys(await listAgentKeys()); }
    catch { setLoadFailed(true); }
  }, []);

  useEffect(() => { if (connected) void load(); else setKeys(null); }, [connected, load]);

  // The fee approval is the gate an agent hits first; read it on arrival so the
  // page can say plainly whether opening orders will work. The settings are
  // loaded explicitly rather than relied on: a user who lands here directly,
  // rather than by trading first, would otherwise sit on "checking" forever.
  useEffect(() => {
    if (!connected) return;
    void (async () => {
      await refreshBuilderFeeSettings();
      const session = getActiveSession();
      if (session) await refreshBuilderApproval(session);
    })();
  }, [connected]);

  const generate = async () => {
    setError(null);
    setStage('Preparing');
    try {
      const result = await mintAgentToken((s) => setStage(
        s === 'revoking' ? 'Clearing your previous agent key'
          : s === 'authorising' ? 'Approve in your wallet'
            : 'Checking the new key',
      ));
      setMinted(result);
      logAudit('agent.grant', 'Generated an agent trading key', { ok: true });
      await load();
    } catch (e) {
      setError(e instanceof AgentMintError || e instanceof Error
        ? e.message
        : 'The agent key could not be created.');
    } finally {
      setStage(null);
    }
  };

  const revoke = async () => {
    setError(null);
    setStage('Approve in your wallet');
    try {
      const { revoked, failed } = await revokeAgentKeys((done, total) => setStage(`Approve in your wallet (${done} of ${total})`));
      pushToast(
        failed
          ? `Revoked ${revoked} of ${revoked + failed} agent keys. Try again for the rest.`
          : `Revoked ${revoked} agent key${revoked === 1 ? '' : 's'}. Agents can no longer trade.`,
        failed ? 'error' : 'success',
      );
      logAudit('agent.revoke', 'Revoked agent trading keys', { ok: !failed });
      setMinted(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The agent key could not be revoked.');
    } finally {
      setStage(null);
      setConfirmRevoke(false);
    }
  };

  return (
    <div className="mx-auto max-w-[960px] px-4 pb-8 pt-6 sm:px-6 sm:pt-9">
      <PageHeader
        eyebrow="Agent access"
        title="Connect an agent"
        description="Let an AI agent on your own machine read your PerpsX account and trade it, under limits that agent enforces locally. One wallet signature, and a key that expires on its own within 7 days."
      />

      {!token || !connected ? (
        <Card>
          <SectionHeading
            title="Connect your wallet first"
            description="An agent key is delegated from your Polymarket account, so your wallet has to be connected and your trading session open before one can be created."
          />
          <WalletConnectButton />
        </Card>
      ) : (
        <div className="space-y-5">
          <Card>
            <SectionHeading title="What this gives the agent" />
            <ul className="space-y-2 text-sm leading-relaxed text-text-muted">
              <li>
                <span className="text-white">It can trade.</span> The key signs orders on your account — opening,
                closing, cancelling — at whatever size your balance and the agent&apos;s own local limits allow.
              </li>
              <li>
                <span className="text-white">It cannot move your money.</span> Deposits and withdrawals need your
                wallet, which the agent never has. The worst it can do is trade badly.
              </li>
              <li>
                <span className="text-white">It expires within 7 days</span> and you can revoke it here at any
                moment. Polymarket caps a delegated key at 7 days and will not extend one.
              </li>
              <li>
                <span className="text-red/90">The token also carries API credentials that do not expire.</span>{' '}
                Opening a session without your wallet present needs them, so revoking the key above stops Perps
                trading but leaves those credentials valid. Treat the token like a password: anyone who has it can
                trade your account until you revoke. Never paste it into a chat, an issue, or a web page.
              </li>
            </ul>
          </Card>

          <Card>
            <SectionHeading title="Fee approval" />
            <FeeApproval />
          </Card>

          {minted ? (
            <TokenPanel minted={minted} onDone={() => setMinted(null)} />
          ) : (
            <Card>
              <SectionHeading
                title="Generate an agent key"
                description="This replaces any key an agent already holds, so a previous agent stops working. You will approve one signature to revoke the old key, if there is one, and one to create the new one."
              />
              {error && <p role="alert" className="mb-3 text-sm text-red">{error}</p>}
              <Button size="sm" loading={!!stage} disabled={!!stage} onClick={() => void generate()}>
                <KeyRound aria-hidden="true" size={14} />Generate agent key
              </Button>
              {stage && <p className="mt-3 text-xs text-text-muted" aria-live="polite">{stage}…</p>}
            </Card>
          )}

          <Card>
            <SectionHeading
              title="Keys an agent holds"
              action={(
                <Button size="sm" variant="ghost" disabled={!!stage} onClick={() => void load()} aria-label="Refresh agent keys">
                  <RefreshCw aria-hidden="true" size={14} />
                </Button>
              )}
            />
            {loadFailed && <p className="text-xs text-red">Could not read your keys from Polymarket.</p>}
            {keys && keys.length === 0 && (
              <p className="text-sm text-text-muted">No agent holds a key for this account.</p>
            )}
            {keys && keys.length > 0 && (
              <>
                <ul className="divide-y divide-border rounded-[var(--radius-control)] border border-border text-xs">
                  {keys.map((k) => (
                    <li key={k.proxy} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="font-data text-text-muted">{shortAddr(k.proxy)}</span>
                      <span className="text-text-dim">expires in {expiresIn(k.expiresAt)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-3">
                  <Button size="sm" variant="secondary" disabled={!!stage} onClick={() => setConfirmRevoke(true)}>
                    <ShieldOff aria-hidden="true" size={14} />Revoke agent access
                  </Button>
                </div>
              </>
            )}
            {confirmRevoke && (
              <div role="group" aria-label="Confirm agent revocation" className="mt-3 rounded-[var(--radius-control)] border border-red/25 bg-red/[0.06] p-3">
                <p className="text-xs leading-relaxed text-text-muted">
                  This ends the key at Polymarket immediately. Any agent using it stops being able to trade, including
                  closing positions it has open — close those first if you want them closed. Your positions and funds
                  are not affected.
                </p>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" variant="danger" loading={!!stage} disabled={!!stage} onClick={() => void revoke()}>
                    Revoke access
                  </Button>
                  <Button size="sm" variant="ghost" disabled={!!stage} onClick={() => setConfirmRevoke(false)}>
                    Keep it
                  </Button>
                </div>
              </div>
            )}
            <p className="mt-3 text-xs leading-relaxed text-text-dim">
              Signing out other sessions in{' '}
              <Link href="/settings" className="underline underline-offset-2 hover:text-white">Settings</Link>{' '}
              also revokes agent keys.
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}
