/**
 * Pure helpers for the Polymarket Bridge API (docs: trading/bridge/*).
 *
 * Assets are identified by chain id + token address, never by symbol: the live
 * /supported-assets list repeats symbols on one chain (two WETH on Polygon, two
 * USDC on BNB Chain), and lists some native assets twice — once with the
 * 0xEeee… sentinel and once in the chain's own format (Solana `111…1`).
 */
import { formatUnits, isAddress, parseUnits, sha256 } from 'viem';

export type AddressFamily = 'evm' | 'svm' | 'btc' | 'tron';

export interface BridgeAsset {
  /** Stable identity: `${chainId}:${normalisedAddress}`. */
  key: string;
  chainId: string;
  chainName: string;
  symbol: string;
  name: string;
  address: string;
  decimals: number;
  /** Bridge minimum in USD (`minCheckoutUsd`), separate from the 10 pUSD Perps minimum. */
  minUsd: number;
}

export interface BridgeChain {
  chainId: string;
  chainName: string;
  /** Which `/deposit` address to use. Null when the API documents no address family for this chain. */
  family: AddressFamily | null;
  assets: BridgeAsset[];
}

/** Chains whose address family is documented (docs: trading/bridge/deposit, "Address Types"). */
const NON_EVM_FAMILIES: Record<string, AddressFamily | null> = {
  '1151111081099710': 'svm', // Solana
  '8253038': 'btc', // Bitcoin
  '728126428': 'tron', // Tron
  // Listed by /supported-assets but not covered by any documented address type.
  '29780': null, // Lightning
};

export const POLYGON_CHAIN_ID = '137';
/** pUSD collateral token on Polygon (docs: perps/fund-your-account). */
export const PUSD_ADDRESS = '0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB';
/** Polygon USDC.e, which may appear as an intermediate bridge output. */
export const USDC_E_ADDRESS = '0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174';
export const PUSD_DECIMALS = 6;

/** Whether this explicitly supported source route can expose USDC.e as an intermediate status output. */
export function bridgeMayDeliverUsdcE(source: Pick<BridgeAsset, 'chainId' | 'address'>): boolean {
  const route = `${source.chainId}:${source.address.toLowerCase()}`;
  return route === '8453:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913'
    || route === '42161:0xaf88d065e77c8cc2239327c5edb3a432268e5831';
}

/** Polymarket's documented destination asset is pUSD; never infer from symbol. */
export function bridgeDestinationToken(_source: Pick<BridgeAsset, 'chainId' | 'address'>): string {
  return PUSD_ADDRESS;
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const NATIVE_SENTINEL = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const ZERO = '0x0000000000000000000000000000000000000000';
/** POL on Polygon is listed by its 0x…1010 system contract. */
const POLYGON_POL = '0x0000000000000000000000000000000000001010';

function normaliseAddress(address: string): string {
  return EVM_ADDRESS.test(address) ? address.toLowerCase() : address;
}

export function assetKey(chainId: string, address: string): string {
  return `${chainId}:${normaliseAddress(address)}`;
}

/** Whether a listed EVM asset is the chain's gas token (sent as value, not via ERC-20 transfer). */
export function isNativeEvmAsset(asset: Pick<BridgeAsset, 'chainId' | 'address'>): boolean {
  const a = asset.address.toLowerCase();
  return a === NATIVE_SENTINEL || a === ZERO || (asset.chainId === POLYGON_CHAIN_ID && a === POLYGON_POL);
}

export class BridgeDataError extends Error {}

/** Require a live supported-assets snapshot before showing or sending funds. */
export function requireRevalidatedAsset(assets: BridgeAsset[] | null, key: string): BridgeAsset {
  if (!assets) throw new BridgeDataError('Could not refresh Polymarket bridge support. No transfer was started; retry after the asset list loads.');
  const asset = revalidateAsset(assets, key);
  if (!asset) throw new BridgeDataError('This token and network are no longer listed by the Polymarket bridge. No transfer was started.');
  return asset;
}

/**
 * Validate the /supported-assets payload. Entries missing an id, address,
 * integer decimals or a numeric minimum are dropped rather than guessed.
 */
export function parseSupportedAssets(json: unknown): BridgeAsset[] {
  const list = (json as { supportedAssets?: unknown })?.supportedAssets;
  if (!Array.isArray(list)) throw new BridgeDataError('Supported assets response is missing `supportedAssets`');
  const out: BridgeAsset[] = [];
  const seen = new Set<string>();
  for (const raw of list as Record<string, unknown>[]) {
    const token = raw?.token as Record<string, unknown> | undefined;
    const chainId = typeof raw?.chainId === 'string' ? raw.chainId : typeof raw?.chainId === 'number' ? String(raw.chainId) : '';
    const address = typeof token?.address === 'string' ? token.address.trim() : '';
    const decimals = token?.decimals;
    const minUsd = raw?.minCheckoutUsd;
    if (!/^\d+$/.test(chainId) || !address || !Number.isInteger(decimals) || (decimals as number) < 0 || (decimals as number) > 36) continue;
    if (typeof minUsd !== 'number' || !Number.isFinite(minUsd) || minUsd < 0) continue;
    const key = assetKey(chainId, address);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      chainId,
      chainName: typeof raw.chainName === 'string' && raw.chainName ? raw.chainName : `Chain ${chainId}`,
      symbol: typeof token?.symbol === 'string' ? token.symbol : '?',
      name: typeof token?.name === 'string' ? token.name : '',
      address,
      decimals: decimals as number,
      minUsd,
    });
  }
  return out;
}

/**
 * The address family for a chain. Documented non-EVM chains map explicitly;
 * any other chain is treated as EVM only when every listed token address is a
 * real EVM address. Hypercore, for example, lists 32-hex "addresses" and so
 * gets no family — the UI shows it as unavailable instead of guessing.
 */
export function familyForChain(chainId: string, assets: Pick<BridgeAsset, 'address'>[]): AddressFamily | null {
  if (chainId in NON_EVM_FAMILIES) return NON_EVM_FAMILIES[chainId];
  if (!assets.length) return null;
  return assets.every((a) => EVM_ADDRESS.test(a.address)) ? 'evm' : null;
}

export function groupByChain(assets: BridgeAsset[]): BridgeChain[] {
  const map = new Map<string, BridgeAsset[]>();
  for (const a of assets) map.set(a.chainId, [...(map.get(a.chainId) ?? []), a]);
  return [...map.entries()]
    .map(([chainId, list]) => ({
      chainId,
      chainName: list[0].chainName,
      family: familyForChain(chainId, list),
      assets: [...list].sort((a, b) => a.symbol.localeCompare(b.symbol) || a.address.localeCompare(b.address)),
    }))
    .sort((a, b) => a.chainName.localeCompare(b.chainName));
}

/** Case-insensitive match on chain name / id or token symbol / name / address. */
export function searchAssets(chains: BridgeChain[], query: string): BridgeChain[] {
  const q = query.trim().toLowerCase();
  if (!q) return chains;
  return chains
    .map((c) => {
      const chainHit = c.chainName.toLowerCase().includes(q) || c.chainId === q;
      const assets = chainHit ? c.assets : c.assets.filter((a) =>
        a.symbol.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.address.toLowerCase() === q);
      return { ...c, assets };
    })
    .filter((c) => c.assets.length > 0);
}

/** Re-find an asset in a fresh list by identity; null when it is no longer supported. */
export function revalidateAsset(assets: BridgeAsset[], key: string): BridgeAsset | null {
  return assets.find((a) => a.key === key) ?? null;
}

// ---------- Amounts ----------

const DECIMAL_INPUT = /^\d+(\.\d+)?$/;

/** Exact decimal string → base units. Throws on malformed input or more decimals than the token has. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const s = amount.trim();
  if (!DECIMAL_INPUT.test(s)) throw new BridgeDataError('Enter a valid amount');
  const frac = s.split('.')[1] ?? '';
  if (frac.length > decimals) throw new BridgeDataError(`This token supports at most ${decimals} decimal places`);
  return parseUnits(s, decimals);
}

export function fromBaseUnits(value: bigint | string, decimals: number): string {
  return formatUnits(typeof value === 'string' ? BigInt(value) : value, decimals);
}

// ---------- Bridge addresses ----------

export interface BridgeAddresses { evm?: string; svm?: string; btc?: string; tron?: string }

/** Validate a /deposit or /withdraw response; every returned address must match its family. */
export function parseBridgeAddresses(json: unknown): BridgeAddresses {
  const addr = (json as { address?: Record<string, unknown> })?.address;
  if (!addr || typeof addr !== 'object') throw new BridgeDataError('Bridge response is missing `address`');
  const out: BridgeAddresses = {};
  for (const fam of ['evm', 'svm', 'btc', 'tron'] as const) {
    const v = addr[fam];
    if (typeof v !== 'string' || !v) continue;
    if (!isValidAddressForFamily(fam, v)) throw new BridgeDataError(`Bridge returned an invalid ${fam} address`);
    out[fam] = v;
  }
  if (!out.evm && !out.svm && !out.btc && !out.tron) throw new BridgeDataError('Bridge returned no addresses');
  return out;
}

export function addressForFamily(addresses: BridgeAddresses, family: AddressFamily): string | null {
  return addresses[family] ?? null;
}

// ---------- Recipient validation ----------

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Decode(s: string): Uint8Array | null {
  if (!s || /[^1-9A-HJ-NP-Za-km-z]/.test(s)) return null;
  let n = BigInt(0);
  for (const ch of s) n = n * BigInt(58) + BigInt(B58.indexOf(ch));
  const bytes: number[] = [];
  while (n > BigInt(0)) { bytes.unshift(Number(n % BigInt(256))); n /= BigInt(256); }
  for (const ch of s) { if (ch === '1') bytes.unshift(0); else break; }
  return Uint8Array.from(bytes);
}

function base58CheckPayload(s: string): Uint8Array | null {
  const raw = base58Decode(s);
  if (!raw || raw.length < 5) return null;
  const payload = raw.slice(0, -4);
  const check = sha256(sha256(payload, 'bytes'), 'bytes').slice(0, 4);
  return check.every((b, i) => b === raw[raw.length - 4 + i]) ? payload : null;
}

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i];
  }
  return chk >>> 0;
}

/** Native SegWit (bech32 v0 / bech32m v1+) mainnet address check, per BIP-173 and BIP-350. */
function isValidSegwit(addr: string): boolean {
  if (addr !== addr.toLowerCase() && addr !== addr.toUpperCase()) return false;
  const a = addr.toLowerCase();
  const pos = a.lastIndexOf('1');
  if (a.slice(0, pos) !== 'bc' || pos + 7 > a.length || a.length > 90) return false;
  const data: number[] = [];
  for (const c of a.slice(pos + 1)) { const v = BECH32_CHARSET.indexOf(c); if (v < 0) return false; data.push(v); }
  const hrpExp = [...'bc'].map((c) => c.charCodeAt(0) >> 5).concat([0], [...'bc'].map((c) => c.charCodeAt(0) & 31));
  const mod = bech32Polymod(hrpExp.concat(data));
  const version = data[0];
  if (version > 16) return false;
  if (version === 0 ? mod !== 1 : mod !== 0x2bc830a3) return false;
  // Program length from 5-bit groups.
  const progBits = (data.length - 7) * 5;
  const progLen = Math.floor(progBits / 8);
  if (progLen < 2 || progLen > 40) return false;
  if (version === 0 && progLen !== 20 && progLen !== 32) return false;
  return true;
}

export function isValidAddressForFamily(family: AddressFamily, address: string): boolean {
  const a = address.trim();
  switch (family) {
    case 'evm':
      return a.toLowerCase() !== ZERO && a.toLowerCase() !== NATIVE_SENTINEL && isAddress(a, { strict: true });
    case 'svm': {
      if (a.length < 32 || a.length > 44) return false;
      const bytes = base58Decode(a);
      return !!bytes && bytes.length === 32;
    }
    case 'btc': {
      if (/^bc1/i.test(a)) return isValidSegwit(a);
      if (!/^[13]/.test(a)) return false;
      const p = base58CheckPayload(a);
      return !!p && p.length === 21 && (p[0] === 0x00 || p[0] === 0x05);
    }
    case 'tron': {
      if (!/^T/.test(a) || a.length !== 34) return false;
      const p = base58CheckPayload(a);
      return !!p && p.length === 21 && p[0] === 0x41;
    }
  }
}

/** One source for the bridge address shown, copied and encoded in the QR code. */
export function depositDisplay(addresses: BridgeAddresses, family: AddressFamily): { address: string; qr: string; copy: string } | null {
  const address = addressForFamily(addresses, family);
  if (!address) return null;
  return { address, qr: address, copy: address };
}
