import { describe, expect, it } from 'vitest';
import { encodeFunctionData, erc20Abi, parseAbi } from 'viem';
import { checkRelayerRequest, DEPOSIT_WALLET_FACTORY, PERPS_DEPOSIT, PUSD } from './policy';

const ME = '0x56687bf447db6ffa42ffe2204a05edaa20f55839';
const OTHER = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045';
const wallet = (calls: { target: string; data: string; value?: string }[], from = ME) => ({
  method: 'POST', path: '/submit',
  body: JSON.stringify({ type: 'WALLET', from, to: DEPOSIT_WALLET_FACTORY, nonce: '1', signature: '0x00', depositWalletParams: { depositWallet: OTHER, deadline: '9', calls: calls.map((c) => ({ value: '0', ...c })) } }),
});
const approve = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [PERPS_DEPOSIT, BigInt(2) ** BigInt(255)] });
const transfer = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [OTHER, BigInt(1_000_000)] });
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

  it('allows approvals, pUSD transfers and Perps deposits in a WALLET batch', () => {
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: approve }, { target: PERPS_DEPOSIT, data: deposit }]), ME).ok).toBe(true);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: transfer }]), ME).ok).toBe(true);
  });

  it('refuses other calls, native value, other targets and other signers', () => {
    expect(checkRelayerRequest(wallet([{ target: OTHER, data: transfer }]), ME).ok).toBe(false); // transfer of another token
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: transfer, value: '1' }]), ME).ok).toBe(false);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: '0xdeadbeef' }]), ME).ok).toBe(false);
    expect(checkRelayerRequest(wallet([{ target: PUSD, data: approve }], OTHER), ME).ok).toBe(false);
  });
});
