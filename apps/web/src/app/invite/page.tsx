'use client';

import { useEffect, useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import Image from 'next/image';
import { ArrowRight, ArrowUpRight, ChevronDown, CircleCheck, LoaderCircle, LogOut, UserRound } from 'lucide-react';
import styles from './invite.module.css';
import { setBetaClientStatus } from '@/lib/beta-client';
import { betaReturnPathFromLocation } from '@/lib/beta-return-path';
import { inviteCodeFromInput } from '@/lib/invite-code-input';
import { hasCompletedFirstRun } from '@/lib/first-run-onboarding';
import { useAccountRecovery } from '@/hooks/use-account-recovery';
import { useStore } from '@/lib/store';
import { captureReferral, pendingReferral } from '@/lib/rewards-client';
import { POLYMARKET_ACCOUNT_URL, POLYMARKET_PERPS_URL } from '@/lib/polymarket-onboarding';

type State = 'loading' | 'signed_out' | 'needs_invite' | 'active' | 'recovery' | 'error';
type InviteSource = 'kol' | 'rewards' | 'invite' | null;
type KolLinkStatus = 'checking' | 'verified' | 'ineligible' | 'invalid' | 'temporarily_unavailable' | 'unverified';
type Invitation = { inviter: string; eligible: boolean; firstTouchInviter?: string | null; firstTouchDiffers?: boolean };
const MESSAGES: Record<string, string> = {
  invite_invalid: 'That invite code is not valid. Check the code and try again.',
  invite_expired: 'That invite has expired. Ask the person who sent it for a current code.',
  invite_disabled: 'That invite has been disabled. Ask the PerpsX team for help.',
  invite_exhausted: 'That invite has reached its use limit. Ask for another code.',
  invite_busy: 'This invite is being redeemed right now. Wait a moment and try again.',
  rewards_referral_not_beta: 'That is a Rewards referral link. It tracks Rewards enrollment but does not grant private-beta access. Ask for a single-use beta invite link.',
  kol_tracking_code_not_beta_invite: 'That is a KOL tracking link, not a backup beta code. Open the link and finish sign-in in the same browser for priority access, or enter a one-time backup beta code here.',
  access_revoked: 'This PerpsX account has been revoked. You can still withdraw funds and reduce open positions.',
  beta_unavailable: 'Beta access could not be checked. Try again shortly.',
  rate_limited: 'Too many attempts. Wait a few minutes before trying again.',
};

function Nav({ onSignIn }: { onSignIn: () => void }) {
  return (
    <header className={styles.nav}>
      <a className={styles.brand} href="#top" aria-label="PerpsX invite home">
        <Image src="/brand/perpsx-invite-logo.webp" alt="" width={40} height={40} priority className={styles.logo} />
        <span className={styles.brandName}>Perps<span>X</span></span>
        <span className={styles.betaTag}>BETA</span>
      </a>
      <button className={styles.navButton + ' ' + styles.ui} onClick={onSignIn} type="button">Sign in</button>
    </header>
  );
}

function Hero() {
  return (
    <section className={styles.hero + ' ' + styles.rise}>
      <div className={styles.heroPill}><span className={styles.pulse + ' ' + styles.breathe} />PRIVATE BETA · INVITE ACCESS</div>
      <h1><span>Perps on Polymarket.</span><br /><em>One terminal.</em></h1>
      <p>Crypto, stocks, indices and commodities. All in one place.</p>
    </section>
  );
}

type PassPanelProps = { source: InviteSource; invitation: Invitation | null; rewardsCode: string | null; code: string; linkStatus: KolLinkStatus };
function PassPanel({ source, invitation, rewardsCode, code, linkStatus }: PassPanelProps) {
  let inviterMessage: string | null = null;
  if (source === 'kol' && invitation) {
    if (invitation.firstTouchDiffers) {
      inviterMessage = 'This link is from ' + invitation.inviter + ', but this browser’s original signup credit is with ' + (invitation.firstTouchInviter || 'an earlier invite') + ' and will not be replaced. ' + (invitation.eligible
        ? 'Eligible new accounts receive beta access after sign-in.'
        : 'Beta access follows the original invite; you can still use a current backup beta code.');
    } else {
      inviterMessage = invitation.eligible
        ? invitation.inviter + ' invited you to PerpsX. Eligible new accounts receive beta access after sign-in.'
        : invitation.inviter + ' shared a PerpsX link, but this invite is no longer eligible for automatic beta access. You can still use a current backup beta code.';
    }
  } else if (source === 'kol' && linkStatus === 'invalid') {
    inviterMessage = 'This invite link format is not valid. Check the link or ask the creator for a current one.';
  } else if (source === 'kol' && linkStatus === 'ineligible') {
    inviterMessage = 'This creator link is paused or outside its campaign dates, so it cannot grant automatic beta access. Ask the creator for a current link or backup beta code.';
  } else if (source === 'kol' && linkStatus === 'temporarily_unavailable') {
    inviterMessage = 'We could not verify this creator link right now. Try again, or sign in and use a backup beta code if you have one.';
  } else if (source === 'kol' && linkStatus === 'unverified') {
    inviterMessage = 'This page does not have a verified creator link. Open the original invite URL in this browser, then sign in.';
  } else if (source === 'kol') {
    inviterMessage = 'You opened a PerpsX creator link. Its signed attribution is being checked; sign in in this same browser so the invite can be matched.';
  } else if (source === 'rewards' && rewardsCode) {
    inviterMessage = 'Rewards referral ' + rewardsCode + ' will be kept for your first Rewards enrollment. It does not grant private-beta access.';
  } else if (source === 'invite' && code) {
    inviterMessage = 'A beta code is separate from KOL attribution and Rewards referrals. It does not confirm that a Polymarket account was created.';
  }
  return (
    <section className={styles.passPanel} aria-label="PerpsX beta pass">
      <div className={styles.passShine + ' ' + styles.shine} aria-hidden="true" />
      <div className={styles.passWatermark} aria-hidden="true"><Image src="/brand/perpsx-invite-logo.webp" alt="" width={260} height={260} /></div>
      <div className={styles.passTop}>
        <p className={styles.passEyebrow}>PERPSX · BETA PASS</p>
        <h2>You&apos;re<br />invited.</h2>
        {source === 'kol' && invitation && <div className={styles.invitedBy}><span>INVITED BY</span><strong>{invitation.inviter}</strong></div>}
        {source === 'kol' && !invitation && <div className={styles.invitedBy}><span>INVITE LINK</span><strong>{linkStatus === 'checking' ? 'Checking link' : linkStatus === 'temporarily_unavailable' ? 'Verification delayed' : linkStatus === 'invalid' ? 'Invalid link' : linkStatus === 'ineligible' ? 'Not active' : 'Not verified'}</strong></div>}
        {source === 'rewards' && rewardsCode && <div className={styles.invitedBy}><span>REWARDS REFERRAL</span><strong>{rewardsCode}</strong></div>}
      </div>
      <div className={styles.passBottom}>
        <div><span className={styles.passLabel}>ACCESS</span><strong>Invite only</strong></div>
        <div><span className={styles.passLabel}>VENUE</span><strong>Polymarket Perps</strong></div>
      </div>
      {inviterMessage && <p className={styles.passMessage}>{inviterMessage}</p>}
    </section>
  );
}

type ActionPanelProps = {
  state: State; message: string; code: string; setCode: (code: string) => void; busy: boolean;
  onConnect: () => void; onRedeem: () => void; authenticated: boolean; appToken: string | null;
  onSwitchWallet: () => void; onLogout: () => void; onDisconnect: () => void;
  guideOpen: boolean; onGuideToggle: () => void; onRetryKolLink: () => void; linkStatus: KolLinkStatus;
};
function ActionPanel({ state, message, code, setCode, busy, onConnect, onRedeem, authenticated, appToken, onSwitchWallet, onLogout, onDisconnect, guideOpen, onGuideToggle, onRetryKolLink, linkStatus }: ActionPanelProps) {
  return (
    <section className={styles.actionPanel} aria-labelledby="invite-action-title">
      <div>
        <h2 id="invite-action-title">Accept your invite</h2>
        <p className={styles.actionSub}>Connect your wallet to get in.</p>
      </div>
      {state === 'signed_out' && <button className={styles.connectButton + ' ' + styles.ui} type="button" onClick={onConnect}>Connect wallet <ArrowRight size={17} aria-hidden="true" /></button>}
      {state === 'loading' && <div role="status" className={styles.statusBox}><LoaderCircle className={styles.spinner} size={18} aria-hidden="true" /><span>Checking your access…</span></div>}
      {state === 'needs_invite' && <form className={styles.codeForm} onSubmit={(event) => { event.preventDefault(); onRedeem(); }}>
        <label htmlFor="px-invite-code">Invite code</label>
        <div className={styles.codeRow}>
          <input id="px-invite-code" className={styles.codeInput + ' ' + styles.ui} autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Enter code" maxLength={500} />
          <button className={styles.redeemButton + ' ' + styles.ui} type="submit" disabled={busy}>{busy ? <LoaderCircle className={styles.spinner} size={16} aria-hidden="true" /> : 'Redeem'}</button>
        </div>
        <span className={styles.inputHint}>Invite links apply automatically when you connect.</span>
      </form>}
      {state === 'recovery' && <a className={styles.secondaryButton + ' ' + styles.ui} href="/beta/recovery">Open account recovery <ArrowRight size={15} aria-hidden="true" /></a>}
      {state === 'error' && <button className={styles.secondaryButton + ' ' + styles.ui} type="button" onClick={() => window.location.reload()}>Check again <ArrowRight size={15} aria-hidden="true" /></button>}
      {sourceKolNeedsRetry(linkStatus) && <button className={styles.secondaryButton + ' ' + styles.ui} type="button" onClick={onRetryKolLink}>Retry invite verification <ArrowRight size={15} aria-hidden="true" /></button>}
      {state === 'active' && <div role="status" className={styles.statusBox}><CircleCheck size={18} aria-hidden="true" /><span>Access confirmed. Opening PerpsX…</span></div>}
      {message && <p role="status" aria-live="polite" className={styles.message + ((state === 'error' || state === 'recovery') ? ' ' + styles.messageWarn : '')}>{message}</p>}
      <PolymarketGuide open={guideOpen} onToggle={onGuideToggle} />
      {(authenticated || appToken) && <div className={styles.recoveryBox}>
        <strong>Wallet &amp; account recovery</strong>
        <p>If access checking or sign-in is stuck, switch accounts or sign out here. This does not revoke a Polymarket trading key.</p>
        <div className={styles.recoveryActions}>
          <button type="button" onClick={onSwitchWallet}><UserRound size={14} aria-hidden="true" />Switch wallet</button>
          <button type="button" onClick={onLogout}><LogOut size={14} aria-hidden="true" />Log out</button>
          <button type="button" onClick={onDisconnect}><LogOut size={14} aria-hidden="true" />Disconnect wallet</button>
        </div>
        <small>Revoke trading authorization separately in Settings → Privacy.</small>
      </div>}
    </section>
  );
}

function sourceKolNeedsRetry(status: KolLinkStatus) {
  return status === 'temporarily_unavailable';
}

type InviteCardProps = PassPanelProps & ActionPanelProps;
function InviteCard(props: InviteCardProps) {
  const { source, invitation, rewardsCode, code, linkStatus, ...actionProps } = props;
  return <div className={styles.inviteCard + ' ' + styles.rise}>
    <div className={styles.beam} aria-hidden="true" />
    <div className={styles.cardInner}>
      <PassPanel source={source} invitation={invitation} rewardsCode={rewardsCode} code={code} linkStatus={linkStatus} />
      <ActionPanel {...actionProps} code={code} linkStatus={linkStatus} />
    </div>
  </div>;
}

function PolymarketGuide({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <section className={styles.guide}>
      <button className={styles.guideToggle + ' ' + styles.ui} type="button" aria-expanded={open} aria-controls="px-guide-content" onClick={onToggle}>
        <span><strong>New to Polymarket Perps?</strong><small>Set it up first. It takes 3 steps.</small></span>
        <span className={styles.guideChevron + (open ? ' ' + styles.guideChevronOpen : '')}><ChevronDown size={16} aria-hidden="true" /></span>
      </button>
      <div id="px-guide-content" className={styles.guideContent} hidden={!open}>
        <ol>
          <li><span className={styles.stepNumber}>01</span><span className={styles.stepCopy}><strong>Create a Polymarket account</strong><small>Opens in a new tab.</small></span><a className={styles.openLink + ' ' + styles.ui} href={POLYMARKET_ACCOUNT_URL} target="_blank" rel="noopener noreferrer">Open <ArrowUpRight size={13} aria-hidden="true" /></a></li>
          <li><span className={styles.stepNumber}>02</span><span className={styles.stepCopy}><strong>Activate Perps</strong><small>Open any market and follow the prompts.</small></span><a className={styles.openLink + ' ' + styles.ui} href={POLYMARKET_PERPS_URL} target="_blank" rel="noopener noreferrer">Open <ArrowUpRight size={13} aria-hidden="true" /></a></li>
          <li><span className={styles.stepNumber}>03</span><span className={styles.stepCopy}><strong>Come back and connect</strong><small>Use the same browser.</small></span></li>
        </ol>
        <p>PerpsX can&apos;t check your Polymarket setup. Nothing here signs, moves funds or trades.</p>
      </div>
    </section>
  );
}

function AssetMarquee() {
  const labels = ['CRYPTO', 'EQUITIES', 'INDICES', 'COMMODITIES', 'ONE TERMINAL', 'POLYMARKET PERPS'];
  return <div className={styles.marquee} aria-label="Crypto, equities, indices, commodities. One terminal. Polymarket Perps.">
    <div className={styles.marqueeTrack} aria-hidden="true">{[0, 1].map((copy) => <div className={styles.marqueeGroup} key={copy}>{labels.map((label, index) => <span className={styles.marqueeItem} key={label}><span>{label}</span>{index < labels.length - 1 && <i />}</span>)}</div>)}</div>
  </div>;
}

export default function InvitePage() {
  const { authenticated, ready, login } = usePrivy();
  const { logoutOfPerpsX, disconnectWallet, switchWallet } = useAccountRecovery();
  const appToken = useStore((store) => store.token);
  const [state, setState] = useState<State>('loading');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<InviteSource>(null);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [rewardsCode, setRewardsCode] = useState<string | null>(null);
  const [linkStatus, setLinkStatus] = useState<KolLinkStatus>('checking');
  const [retryLink, setRetryLink] = useState<string | null>(null);
  const [inviteQueryReady, setInviteQueryReady] = useState(false);
  const [kolLookupAllowed, setKolLookupAllowed] = useState(true);
  const [retryVerification, setRetryVerification] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setCode(params.get('code') ?? '');
    setSource(params.get('source') === 'kol' ? 'kol' : params.get('source') === 'rewards' || params.has('ref') ? 'rewards' : 'invite');
    const initialStatus = params.get('status');
    setLinkStatus(initialStatus === 'invalid' ? 'invalid' : initialStatus === 'ineligible' ? 'ineligible' : initialStatus === 'temporarily_unavailable' || initialStatus === 'unavailable' ? 'temporarily_unavailable' : 'checking');
    setKolLookupAllowed(initialStatus !== 'invalid' && initialStatus !== 'ineligible');
    const retry = params.get('retryLink');
    setRetryLink(retry && /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/i.test(retry) ? retry : null);
    captureReferral(window.location.search);
    setRewardsCode(pendingReferral());
    setInviteQueryReady(true);
  }, []);

  useEffect(() => {
    if (!inviteQueryReady || source !== 'kol' || !kolLookupAllowed) return;
    const controller = new AbortController();
    void fetch('/api/kol/invitation', { credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error('verification_unavailable')))
      .then((data) => {
        if (controller.signal.aborted) return;
        setInvitation(data?.invitation ?? null);
        setLinkStatus(data?.unavailable ? 'temporarily_unavailable' : data?.invitation ? (data.invitation.eligible ? 'verified' : 'ineligible') : 'unverified');
      })
      .catch(() => { if (!controller.signal.aborted) { setInvitation(null); setLinkStatus('temporarily_unavailable'); } });
    return () => controller.abort();
  }, [inviteQueryReady, source, kolLookupAllowed, retryVerification]);

  useEffect(() => {
    if (ready) return;
    const timer = window.setTimeout(() => {
      setState((current) => current === 'loading' ? 'error' : current);
      setMessage(MESSAGES.beta_unavailable);
    }, 12_000);
    return () => window.clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    if (!authenticated) {
      setState('signed_out');
      setBetaClientStatus('invite_required');
      return;
    }
    let live = true;
    const check = async () => {
      try {
        let response: Response | null = null;
        let data: { error?: string; entitled?: boolean; recoveryOnly?: boolean; inviteRequired?: boolean; revoked?: boolean; referral?: { allowance: number; used: number; remaining: number; code: string | null } } = {};
        for (let attempt = 0; attempt < 10; attempt += 1) {
          response = await fetch('/api/beta/me', { credentials: 'same-origin', cache: 'no-store' });
          data = await response.json().catch(() => ({}));
          if (response.status !== 401 || !live) break;
          await new Promise((resolve) => window.setTimeout(resolve, 500));
        }
        if (!live || !response) return;
        if (response.status === 401) throw new Error('beta_unavailable');
        if (!response.ok) throw new Error(data.error ?? 'beta_unavailable');
        if (data.entitled) {
          setBetaClientStatus('active');
          setState('active');
          setMessage('Your PerpsX beta access is active.');
        } else if (data.inviteRequired && !data.revoked) {
          setBetaClientStatus('recovery_only');
          setState('needs_invite');
          setMessage('Your account is in recovery mode until an invite is redeemed. You can still withdraw funds and reduce existing exposure.');
        } else if (data.recoveryOnly) {
          setBetaClientStatus('recovery_only');
          setState('recovery');
          setMessage(MESSAGES.access_revoked);
        } else {
          setBetaClientStatus('invite_required');
          setState('needs_invite');
        }
      } catch (error) {
        if (!live) return;
        setBetaClientStatus('error');
        setState('error');
        setMessage(MESSAGES[error instanceof Error ? error.message : ''] ?? 'Beta access could not be checked. Try again shortly.');
      }
    };
    void check();
    return () => { live = false; };
  }, [authenticated, ready]);

  useEffect(() => {
    const queryError = new URLSearchParams(window.location.search).get('error');
    if (queryError === 'beta_unavailable') setMessage(MESSAGES.beta_unavailable);
  }, []);

  useEffect(() => {
    if (state !== 'active' || !appToken) return;
    const destination = betaReturnPathFromLocation();
    let completed = false;
    try { completed = hasCompletedFirstRun(appToken, window.localStorage); } catch { /* Continue into onboarding if browser storage is unavailable. */ }
    if (completed) {
      window.location.assign(destination);
      return;
    }
    const onboardingUrl = new URL('/onboarding', window.location.origin);
    onboardingUrl.searchParams.set('next', destination);
    window.location.assign(`${onboardingUrl.pathname}${onboardingUrl.search}`);
  }, [state, appToken]);

  const redeem = async () => {
    const rawInput = code.trim();
    try {
      const pastedUrl = new URL(rawInput, window.location.origin);
      if (pastedUrl.searchParams.has('ref') && !pastedUrl.searchParams.has('code')) {
        setMessage(MESSAGES.rewards_referral_not_beta);
        return;
      }
      const route = pastedUrl.pathname.match(/^\/r\/([a-z0-9_-]+)\/?$/i);
      if (route) {
        const destination = new URL(`/r/${encodeURIComponent(route[1])}`, window.location.origin);
        const invite = pastedUrl.searchParams.get('invite');
        if (invite && /^[A-Za-z0-9-]{12,64}$/.test(invite)) destination.searchParams.set('invite', invite);
        window.location.assign(`${destination.pathname}${destination.search}`);
        return;
      }
    } catch { /* Treat non-URL input as a code below. */ }
    const redeemableCode = inviteCodeFromInput(code);
    if (!redeemableCode) { setMessage('Enter the invite code or paste the invite link you received.'); return; }
    if (/^[A-HJ-NP-Z2-9]{7}$/i.test(redeemableCode)) { setMessage(MESSAGES.rewards_referral_not_beta); return; }
    setBusy(true); setMessage('');
    try {
      const response = await fetch('/api/beta/redeem', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: redeemableCode }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? 'beta_unavailable');
      setBetaClientStatus('active');
      setState('active');
      setMessage('Invite accepted. Opening PerpsX…');
    } catch (error) {
      const key = error instanceof Error ? error.message : '';
      setMessage(MESSAGES[key] ?? 'Could not redeem this invite. Try again.');
    } finally { setBusy(false); }
  };

  return (
    <main id="top" className={styles.page}>
      <div aria-hidden="true" className={styles.atmosphere} />
      <div aria-hidden="true" className={styles.dotField} />
      <Nav onSignIn={() => void login()} />
      <Hero />
      <section id="access" className={styles.access} aria-label="Invite access">
        <div aria-hidden="true" className={styles.horizon} />
        <div aria-hidden="true" className={styles.glow + ' ' + styles.breathe} />
        <InviteCard
          source={source}
          invitation={invitation}
          rewardsCode={rewardsCode}
          code={code}
          linkStatus={linkStatus}
          state={state}
          message={message}
          setCode={setCode}
          busy={busy}
          onConnect={() => void login()}
          onRedeem={() => void redeem()}
          authenticated={authenticated}
          appToken={appToken}
          onSwitchWallet={() => void switchWallet()}
          onLogout={() => void logoutOfPerpsX()}
          onDisconnect={() => void disconnectWallet()}
          guideOpen={guideOpen}
          onGuideToggle={() => setGuideOpen((current) => !current)}
          onRetryKolLink={() => {
            if (retryLink) window.location.assign(`/r/${encodeURIComponent(retryLink)}`);
            else {
              setInvitation(null);
              setLinkStatus('checking');
              setRetryVerification((attempt) => attempt + 1);
            }
          }}
        />
        <AssetMarquee />
        <p className={styles.footer}>Private beta. Invite only. Trades run on Polymarket Perps.</p>
      </section>
    </main>
  );
}
