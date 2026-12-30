// Local-only React integration test. Run from apps/web with node e2e/session/browser.mjs.
import { build } from 'esbuild';
import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const stubs = {
  '@privy-io/react-auth': `
    const getAccessToken=async()=>'fixture';
    export const usePrivy=()=>({ready:true,authenticated:!!window.owner,user:window.owner?{id:window.owner,wallet:{address:window.owner}}:null,getAccessToken});
    export const useWallets=()=>({ready:true,wallets:window.owner?[{address:window.owner,chainId:'eip155:137',getEthereumProvider:async()=>({request:async()=> '0x89'})}]:[]});
  `,
  'next/navigation':
    'const router={push:()=>{},replace:()=>{}};export const useRouter=()=>router,usePathname=()=>location.pathname;',
  '@polymarket/client/viem': 'export const signerFrom=w=>w.account;',
  '@polymarket/client': `
    export const WalletType={},createPublicClient=()=>({});
    export async function createSecureClient({wallet,signer,credentials}) {
      if (!credentials) window.count('clob');
      return {account:{signer:signer.address,wallet},credentials:credentials||{key:'fixture',secret:'test-private-value',passphrase:'fixture'},
        async openPerpsSession({credentials,builderAttribution}) {
          if (!credentials) window.count('create');
          const key=credentials||{proxy:signer.address,secret:'test-private-value',privateKey:'test-private-value',expiresAt:Date.now()+86400000};
          if(key.proxy!==signer.address)throw Error('wrong signer');
          return {credentials:key,connect:async()=>{},close:async()=>{},async *[Symbol.asyncIterator](){},
            builderAttribution:{builderAddress:builderAttribution,feeRate:'0.0003'},
            fetchBuilderApprovals:async()=>[{builder:builderAttribution,maxFeeRate:'0.0003'}],
            placeOrder:()=>{if(builderAttribution!==window.builder)throw Error('missing builder');window.count('orders')}
          };
        }
      };
    }
  `,
  './api': 'export const api={getMarkets:async()=>[],getBalance:async()=>null,getPositions:async()=>[]};',
  '@/lib/observability': 'export const captureException=()=>{};',
  '@/lib/accounts': 'export const displayNameFor=String,upsertAccount=()=>{};',
  '@/lib/activity-client': 'export const trackActivity=()=>{};',
  './activity-client': 'export const trackFills=()=>{};',
  '@/lib/audit-log': 'export const logAudit=()=>{};',
  '@/lib/toast-store': 'export const pushToast=()=>{};',
};
const output = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
  import {createRoot} from 'react-dom/client';
  import {WalletAuthSync} from '@/components/wallet-auth-sync';
  import {TradingSessionContext,useRootTradingSession} from '@/hooks/use-trading-session';
  import {SessionIndicator} from '@/components/session-indicator';
  import {WalletClientContext,useRootWalletClient} from '@/hooks/use-polymarket-wallet-client';
  import {ensureBuilderAttributedSession} from '@/lib/polymarket/session';
  import {builderFeeOrderGate,useBuilderFee} from '@/lib/polymarket/builder-fee';
  window.owner??='0x'+'1'.repeat(40);
  window.builder='0x'+'b'.repeat(40);
  window.count=k=>localStorage[k]=String(Number(localStorage[k]||0)+1);
  window.fetch=async(url,options)=> {
    const proxy=options?.headers?.['POLYMARKET-PROXY'];
    if(proxy && !navigator.onLine)throw new TypeError('Failed to fetch');
    if(proxy && window.failure)return new Response('{}',{status:window.failure});
    return Response.json(proxy?{address:proxy,keys:[{proxy,label:'polyperp-web',expiry:Date.now()+(window.expired?-1:86400000)}]}:
      {registered:true,entitled:true,perpsFee:{builderAddress:window.builder,feeRate:'0.0003',required:true}});
  };
  window.testOrder=async()=>{const s=await ensureBuilderAttributedSession();if(builderFeeOrderGate(useBuilderFee.getState(),false)!=='allow') throw Error('gate');await s.placeOrder()};
  function Session(){const session=useRootTradingSession();return <TradingSessionContext.Provider value={session}><WalletAuthSync/><SessionIndicator/></TradingSessionContext.Provider>}
  function App(){const client=useRootWalletClient();return <WalletClientContext.Provider value={client}><Session/></WalletClientContext.Provider>}
  const root=createRoot(document.getElementById('root'));
  window.render=()=>root.render(<App/>);
  window.render();
`,
  },
  bundle: true,
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  plugins: [
    {
      name: 'fixtures',
      setup(b) {
        b.onResolve({ filter: /.*/ }, (a) =>
          Object.hasOwn(stubs, a.path) ? { path: a.path, namespace: 'fixture' } : undefined,
        );
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, (a) => ({ contents: stubs[a.path] }));
      },
    },
  ],
});
const profile = await mkdtemp(join(tmpdir(), 'px-session-'));
let context;
const errors = [];
async function launch() {
  context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true });
  await context.route('**/*', (r) =>
    r.request().url() === 'http://localhost:3198/app.js'
      ? r.fulfill({ contentType: 'application/javascript', body: output.outputFiles[0].text })
      : r.request().url().startsWith('http://localhost:3198/')
        ? r.fulfill({ contentType: 'text/html', body: '<main id="root"></main><script src="/app.js"></script>' })
        : r.abort(),
  );
  context.on('weberror', (e) => errors.push(e.error().message));
  return context.newPage();
}
const url = 'http://localhost:3198/trade/6';
const ready = (p) => p.getByText(/Session ·/).waitFor({ timeout: 5000 });
const counts = (p) => p.evaluate(() => [+localStorage.clob, +localStorage.create]);
try {
  let p = await launch();
  await p.goto(url);
  await p.getByText('Approve session').click({ timeout: 5000 });
  await ready(p);
  assert.deepEqual(await counts(p), [1, 1]);
  for (let i = 0; i < 10; i++) {
    await p.reload();
    await ready(p);
  }
  await context.close();
  p = await launch();
  await p.goto(url);
  await ready(p);
  const tab = await context.newPage();
  await tab.goto(url);
  await ready(tab);
  for (const route of ['/trade/7', '/portfolio', '/wallet', '/trade/6']) {
    await p.goto('http://localhost:3198' + route);
    await ready(p);
  }
  await p.evaluate(() => window.testOrder());
  assert.equal(await p.evaluate(() => localStorage.orders), '1');
  await p.addInitScript(() => (window.failure = sessionStorage.failure ? Number(sessionStorage.failure) : 0));
  await context.setOffline(true);
  await p.reload();
  await p.getByText('Session unavailable').waitFor({ timeout: 5000 });
  await context.setOffline(false);
  await ready(p);
  assert.deepEqual(await counts(p), [1, 1]);
  console.log('PASS offline reload and reconnect');
  await p.evaluate(() => (sessionStorage.failure = '503'));
  await p.reload();
  await p.getByText('Session unavailable').waitFor({ timeout: 5000 });
  await p.evaluate(() => {
    window.failure = 0;
    dispatchEvent(new Event('online'));
  });
  await ready(p);
  await p.evaluate(() => {
    window.owner = null;
    window.render();
  });
  await p.getByText(/Session ·/).waitFor({ state: 'hidden', timeout: 5000 });
  await p.evaluate(() => {
    window.owner = '0x' + '1'.repeat(40);
    window.render();
  });
  await ready(p);
  assert.deepEqual(await counts(p), [1, 1]);
  assert(!(await p.evaluate(() => JSON.stringify(localStorage).includes('test-private-value'))));
  console.log(
    'PASS refresh x10, restart, second tab, routes, builder-gated fixture order, 503 recovery, login again. Additional authorizations 0, registrations 0.',
  );
  await p.evaluate(() => {
    window.owner = '0x' + '2'.repeat(40);
    window.render();
  });
  await p.getByText('Approve session').waitFor({ timeout: 5000 });
  assert.deepEqual(await counts(p), [1, 1]);
  await p.getByText('Approve session').click();
  await ready(p);
  await p.evaluate(() => {
    window.owner = '0x' + '1'.repeat(40);
    window.render();
  });
  await p.getByText('0x1111…1111').first().waitFor({ timeout: 5000 });
  await ready(p);
  assert.deepEqual(await counts(p), [2, 2]);
  console.log('PASS wallet switch and return');
  await tab.addInitScript(() => (window.expired = true));
  await tab.reload();
  await tab.getByText('Approve session').waitFor({ timeout: 5000 });
  await p.evaluate(() => (sessionStorage.failure = '401'));
  await p.addInitScript(() => {
    window.owner = '0x' + '2'.repeat(40);
  });
  await p.reload();
  await p.getByText('Approve session').waitFor({ timeout: 5000 });
  assert.deepEqual(await counts(p), [2, 2]);
  assert.deepEqual(errors, []);
  console.log('PASS expired and revoked credentials, no automatic re-registration');
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}
