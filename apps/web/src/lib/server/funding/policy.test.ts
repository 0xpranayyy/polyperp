import { describe, expect, it } from 'vitest';
import { encodeFunctionData, erc20Abi, parseAbi } from 'viem';
import { production } from '@polymarket/client';
import {
  APPROVAL_SPENDERS, checkRelayerRequest, CONDITIONAL_TOKENS, DEPOSIT_WALLET_FACTORY, isRecoveryRelayerRequest, PERPS_DEPOSIT, POSITION_MANAGER, PUSD,
} from './policy';

const ME = '0x56687bf447db6ffa42ffe2204a05edaa20f55839';
const OTHER = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045';
const wallet = (calls: { target: string; data: string; value?: string }[], from = ME) => ({
  method: 'POST', path: '/submit',
  body: JSON.stringify({ type: 'WALLET', from, to: DEPOSIT_WALLET_FACTORY, nonce: '1', signature: '0x00', depositWalletParams: { depositWallet: OTHER, deadline: '9', calls: calls.map((c) => ({ value: '0', ...c })) } }),
});
const approve = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [PERPS_DEPOSIT, BigInt(2) ** BigInt(255)] });
const transfer = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [OTHER, BigInt(1_000_000)] });
const MAX = BigInt(2) ** BigInt(256) - BigInt(1);
const setApprovalForAll = (operator: string) => encodeFunctionData({
  abi: parseAbi(['function setApprovalForAll(address operator, bool approved)']), functionName: 'setApprovalForAll', args: [operator as `0x${string}`, true],
});
const deposit = encodeFunctionData({ abi: parseAbi(['function deposit(address token, uint256 amount, address to)']), functionName: 'deposit', args: [PUSD, BigInt(10_000_000), ME] });

describe('relayer signing policy', () => {
  it('allows the read-only relayer calls the SDK makes', () => {
    expect(checkRelayerRequest({ method: 'GET', path: `/deployed?address=${OTHER}&type=WALLET` }, ME).ok).toBe(true);
    expect(checkRelayerRequest({ method: 'GET', path: `/v1/account/transactions/params?address=${ME}&type=WALLET` }, ME).ok).toBe(true);
    expect(checkRelayerRequest({ method: 'GET', path: '/v1/account/transactions/abc-123' }, ME).ok).toBe(true);
  });

  it('refuses a nonce lookup for someone else and unknown paths', () => {
    expect(checkRelayerRequest({ method: 'GET', path: `/v1/account/transactions/params?address=${OTHER}` }, ME).ok).toBe(false);
    expect(checkRelayerRequest({ method: 'GET', path: '/v1/account/portfolio' }, ME).ok).toBe(false);
    expect(checkRelayerRequest({ method: 'POST', path: '/v1/session-signers/authorizations', body: '{}' }, ME).ok).toBe(false);
  });

  it('allows creating the signed-in user’s own Deposit Wallet only', () => {
    expect(checkRelayerRequest({ method: 'POST', path: '/submit', body: JSON.stringify({ type: 'WALLET-CREATE', from: ME, to: DEPOSIT_WALLET_FACTORY }) }, ME).ok).toBe(true);
    expect(checkRelayerRequest({ method: 'POST', path: '/submit', body: JSON.stringify({ type: 'WALLET-CREATE', from: OTHER, to: DEPOSIT_WALLET_FACTORY }) }, ME).ok).toBe(false);
    expect(checkRelayerRequest({ method: 'POST', path: '/submit', body: JSON.stringify({ type: 'WALLET-CREATE', from: ME, to: OTHER }) }, ME).ok).toBe(false);
    expect(checkRelayerRequest({ method: 'POST', path: '/submit', body: JSON.stringify({ type: 'SAFE-CREATE', from: ME, to: DEPOSIT_WALLET_FACTORY }) }, ME).ok).toBe(false);
  });

  it('allows approvals and Perps deposits, but requires a withdrawal grant for pUSD transfers', () => {
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: approve }, { target: PERPS_DEPOSIT, data: deposit }]), ME).ok).toBe(true);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: transfer }]), ME).ok).toBe(false);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: transfer }]), ME, { wallet: OTHER, to: OTHER, amount: '1000000' }).ok).toBe(true);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: transfer }]), ME, { wallet: OTHER, to: ME, amount: '1000000' }).ok).toBe(false);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: transfer }]), ME, { wallet: OTHER, to: OTHER, amount: '2' }).ok).toBe(false);
  });

  it('limits revoked recovery signing to read-only lookups and a pUSD transfer', () => {
    expect(isRecoveryRelayerRequest({ method: 'GET', path: '/deployed?address=' + ME })).toBe(true);
    expect(isRecoveryRelayerRequest({ method: 'POST', path: '/submit', body: JSON.stringify({ type: 'WALLET-CREATE', depositWalletParams: { calls: [] } }) })).toBe(false);
    expect(isRecoveryRelayerRequest(wallet([{ target: PUSD, data: transfer }]))).toBe(true);
    expect(isRecoveryRelayerRequest(wallet([{ target: PUSD, data: approve }]))).toBe(false);
    expect(isRecoveryRelayerRequest(wallet([{ target: PUSD, data: transfer }, { target: PUSD, data: transfer }]))).toBe(false);
  });

  it('allows the full approval batch setupTradingApprovals() sends for a new Deposit Wallet', () => {
    // Recorded from SDK 0.12.0 fetchTradingApprovalsState() for an empty wallet.
    // setupTradingApprovals() sends all of these as ONE WALLET batch.
    const CTF = '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045';
    const POSITIONS = '0x006F54F7f9A22e0000CC2AB60031000000ae9fEF';
    const pusdSpenders = [
      '0xE111180000d2663C0091e4f400237545B87B996B', '0xe2222d279d744050d28e00520010520000310F59',
      '0xAdA100Db00Ca00073811820692005400218FcE1f', '0xadA2005600Dec949baf300f4C6120000bDB6eAab',
      '0x12121212006e4CD160D18e3f00711DA5c3372600', '0xe3333700cA9d93003F00f0F71f8515005F6c00Aa',
      '0xDCa4af75705dbB50f62437045afF9921947917d2',
    ];
    const operators: [string, string][] = [
      [CTF, '0xE111180000d2663C0091e4f400237545B87B996B'], [CTF, '0xe2222d279d744050d28e00520010520000310F59'],
      [CTF, '0xAdA100Db00Ca00073811820692005400218FcE1f'], [CTF, '0xadA2005600Dec949baf300f4C6120000bDB6eAab'],
      [CTF, '0xa1200000d0002264C9a1698e001292D00E1b00af'], [CTF, '0x1000008dD9001B968442c1000017eaE6E0dA00Ba'],
      [CTF, '0x200000900045e3B6259600682756002200028933'], [POSITIONS, '0x12121212006e4CD160D18e3f00711DA5c3372600'],
      [POSITIONS, '0xe3333700cA9d93003F00f0F71f8515005F6c00Aa'], [POSITIONS, '0xa1200000d0002264C9a1698e001292D00E1b00af'],
    ];
    const calls = [
      ...pusdSpenders.map((s) => ({ target: PUSD, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [s as `0x${string}`, MAX] }) })),
      ...operators.map(([token, op]) => ({ target: token, data: setApprovalForAll(op) })),
    ];
    expect(calls).toHaveLength(17);
    expect(checkRelayerRequest(wallet(calls), ME)).toEqual({ ok: true });
  });

  it('refuses approvals of other tokens or to spenders outside Polymarket', () => {
    const CTF = '0x4D97DCd97eC945f40cF65F87097ACe5EA0476045';
    const approveTo = (spender: string) => encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender as `0x${string}`, MAX] });
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: approveTo(OTHER) }]), ME).ok).toBe(false); // pUSD to a stranger
    expect(checkRelayerRequest(wallet([{ target: OTHER, data: approveTo(PERPS_DEPOSIT) }]), ME).ok).toBe(false); // another token
    expect(checkRelayerRequest(wallet([{ target: CTF, data: setApprovalForAll(OTHER) }]), ME).ok).toBe(false); // positions to a stranger
    expect(checkRelayerRequest(wallet([{ target: OTHER, data: setApprovalForAll(PERPS_DEPOSIT) }]), ME).ok).toBe(false); // another ERC-1155
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: approve.slice(0, 20) }]), ME).ok).toBe(false); // truncated calldata
  });

  it('matches the SDK contract table, so an upgrade cannot silently break deposits', () => {
    // The table is runtime-only (not in the SDK's public types). If this fails
    // after an upgrade, re-check what setupTradingApprovals() approves.
    const sdk = (production as unknown as { contracts?: Record<string, string> }).contracts;
    expect(sdk, 'SDK no longer exposes its contract table').toBeDefined();
    const l = (k: string) => sdk![k]?.toLowerCase();
    expect(PUSD).toBe(l('collateralToken'));
    expect(CONDITIONAL_TOKENS).toBe(l('conditionalTokens'));
    expect(POSITION_MANAGER).toBe(l('positionManager'));
    for (const [name, address] of Object.entries(APPROVAL_SPENDERS)) expect(address, name).toBe(l(name));
  });

  it('bounds the batch size', () => {
    expect(checkRelayerRequest(wallet(Array.from({ length: 33 }, () => ({ target: PUSD, data: approve }))), ME).ok).toBe(false);
    expect(checkRelayerRequest(wallet([]), ME).ok).toBe(false);
  });

  it('refuses other calls, native value, other targets and other signers', () => {
    expect(checkRelayerRequest(wallet([{ target: OTHER, data: transfer }]), ME).ok).toBe(false); // transfer of another token
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: transfer, value: '1' }]), ME).ok).toBe(false);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: '0xdeadbeef' }]), ME).ok).toBe(false);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: approve }], OTHER), ME).ok).toBe(false);
  });
});
