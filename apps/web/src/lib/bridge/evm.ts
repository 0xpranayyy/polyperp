/**
 * Connected-wallet (EVM) transfers to a bridge deposit address, plus read-only
 * balance checks. Only EVM chains are handled here: an EVM wallet connection
 * says nothing about Solana, Bitcoin or Tron signing, so those chains are
 * funded by QR / copied address instead.
 */
import {
  createPublicClient,
  createWalletClient,
  custom,
  decodeEventLog,
  encodeFunctionData,
  erc20Abi,
  http,
  type Chain,
  type EIP1193Provider,
  type PublicClient,
} from 'viem';
import { arbitrum, base, bsc, hyperEvm, ink, mainnet, monad, optimism, polygon, robinhood } from 'viem/chains';
import { isNativeEvmAsset, PUSD_ADDRESS, type BridgeAsset } from './assets';

/** EVM chains the bridge lists that this app can switch a wallet to. */
export const EVM_CHAINS: Chain[] = [mainnet, optimism, bsc, polygon, monad, hyperEvm, robinhood, base, arbitrum, ink];
const byId = new Map(EVM_CHAINS.map((c) => [String(c.id), c]));

export function evmChainFor(chainId: string): Chain | null {
  return byId.get(chainId) ?? null;
}

const POLYGON_RPC = process.env.NEXT_PUBLIC_POLYGON_RPC_URL || undefined;
const clients = new Map<string, PublicClient>();

export function publicClientFor(chain: Chain): PublicClient {
  const key = String(chain.id);
  let c = clients.get(key);
  if (!c) {
    c = createPublicClient({ chain, transport: http(chain.id === polygon.id ? POLYGON_RPC : undefined) }) as PublicClient;
    clients.set(key, c);
  }
  return c;
}

/** pUSD held by the Polymarket wallet on Polygon, in base units (read-only). */
export async function readWalletPusd(polymarketWallet: string): Promise<bigint> {
  return publicClientFor(polygon).readContract({
    address: PUSD_ADDRESS,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [polymarketWallet as `0x${string}`],
  });
}

/**
 * Verify the bridge's Polygon destination transaction against chain data.
 * Aggregate wallet balance is deliberately not used to attribute a deposit.
 */
export async function verifyPusdReceipt(txHash: string, polymarketWallet: string, tokenAddress = PUSD_ADDRESS): Promise<bigint | null> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash) || !/^0x[0-9a-fA-F]{40}$/.test(polymarketWallet) || !/^0x[0-9a-fA-F]{40}$/.test(tokenAddress)) return null;
  const receipt = await publicClientFor(polygon).getTransactionReceipt({ hash: txHash as `0x${string}` });
  if (receipt.status !== 'success') return null;
  let received = BigInt(0);
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== tokenAddress.toLowerCase()) continue;
    try {
      const event = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics });
      if (event.eventName !== 'Transfer') continue;
      const args = event.args as { to: `0x${string}`; value: bigint };
      if (args.to.toLowerCase() === polymarketWallet.toLowerCase()) received += args.value;
    } catch { /* unrelated/non-standard log */ }
  }
  return received > BigInt(0) ? received : null;
}

/** Estimate the Polygon gas for a direct pUSD transfer and read the sender's POL balance. */
export async function preflightPolygonPusdTransfer(owner: string, amount: bigint) {
  const client = publicClientFor(polygon);
  const request = {
    account: owner as `0x${string}`,
    to: PUSD_ADDRESS as `0x${string}`,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: ['0x000000000000000000000000000000000000dEaD', amount] }),
  };
  const [availablePol, gasPrice] = await Promise.all([
    client.getBalance({ address: owner as `0x${string}` }),
    client.getGasPrice(),
  ]);
  let gas: bigint;
  try { gas = await client.estimateGas(request); } catch { gas = BigInt(65_000); }
  return { availablePol, estimatedGas: (gas * gasPrice * BigInt(13)) / BigInt(10) };
}

export interface SourceBalances { token: bigint; native: bigint }

export async function readSourceBalances(asset: BridgeAsset, owner: string): Promise<SourceBalances> {
  const chain = evmChainFor(asset.chainId);
  if (!chain) throw new Error(`${asset.chainName} is not available for connected-wallet transfers`);
  const client = publicClientFor(chain);
  const native = await client.getBalance({ address: owner as `0x${string}` });
  const token = isNativeEvmAsset(asset)
    ? native
    : await client.readContract({ address: asset.address as `0x${string}`, abi: erc20Abi, functionName: 'balanceOf', args: [owner as `0x${string}`] });
  return { token, native };
}

export class InsufficientFundsError extends Error {}

/** The minimum a connected wallet needs: the amount plus a gas estimate (with headroom). */
export async function preflightTransfer(asset: BridgeAsset, owner: string, to: string, amount: bigint) {
  const chain = evmChainFor(asset.chainId)!;
  const client = publicClientFor(chain);
  const native = isNativeEvmAsset(asset);
  const balances = await readSourceBalances(asset, owner);
  const request = native
    ? { account: owner as `0x${string}`, to: to as `0x${string}`, value: amount }
    : { account: owner as `0x${string}`, to: asset.address as `0x${string}`, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [to as `0x${string}`, amount] }) };
  if (balances.token < amount) {
    throw new InsufficientFundsError(`Your wallet holds less ${asset.symbol} on ${asset.chainName} than this amount.`);
  }
  let gas: bigint;
  try { gas = await client.estimateGas(request); } catch { gas = native ? BigInt(21_000) : BigInt(65_000); }
  const price = await client.getGasPrice().catch(() => BigInt(0));
  const fee = (gas * price * BigInt(13)) / BigInt(10); // 30% headroom
  const nativeNeeded = native ? amount + fee : fee;
  if (balances.native < nativeNeeded) {
    throw new InsufficientFundsError(`Not enough ${chain.nativeCurrency.symbol} on ${asset.chainName} to pay network fees.`);
  }
  return { balances, fee, chain };
}

export interface ConnectedEvmWallet {
  address: string;
  /** Current chain as an `eip155:<id>` string, from the wallet adapter. */
  chainId: string;
  switchChain(chainId: number): Promise<void>;
  getEthereumProvider(): Promise<EIP1193Provider>;
}

/**
 * Send the source asset from the connected wallet to the bridge address.
 * Switches the wallet to the source chain and always switches back to Polygon
 * afterwards, because the Perps session signer expects Polygon.
 */
export async function sendFromConnectedWallet(wallet: ConnectedEvmWallet, asset: BridgeAsset, to: string, amount: bigint): Promise<`0x${string}`> {
  const chain = evmChainFor(asset.chainId);
  if (!chain) throw new Error(`${asset.chainName} is not available for connected-wallet transfers`);
  try {
    if (wallet.chainId !== `eip155:${chain.id}`) await wallet.switchChain(chain.id);
    const provider = await wallet.getEthereumProvider();
    const client = createWalletClient({ account: wallet.address as `0x${string}`, chain, transport: custom(provider) });
    if (isNativeEvmAsset(asset)) {
      return await client.sendTransaction({ account: wallet.address as `0x${string}`, chain, to: to as `0x${string}`, value: amount });
    }
    return await client.writeContract({
      account: wallet.address as `0x${string}`,
      chain,
      address: asset.address as `0x${string}`,
      abi: erc20Abi,
      functionName: 'transfer',
      args: [to as `0x${string}`, amount],
    });
  } finally {
    if (chain.id !== polygon.id) await wallet.switchChain(polygon.id).catch(() => { /* user can switch back manually */ });
  }
}

export function explorerTx(chainId: string, hash: string): string | null {
  const url = evmChainFor(chainId)?.blockExplorers?.default.url;
  return url ? `${url}/tx/${hash}` : null;
}
