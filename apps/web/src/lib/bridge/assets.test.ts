import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import live from './__fixtures__/supported-assets.live-2026-10-09.json';
import {
  assetKey,
  depositDisplay,
  familyForChain,
  fromBaseUnits,
  groupByChain,
  isNativeEvmAsset,
  isDirectPolymarketPusd,
  isValidAddressForFamily,
  parseBridgeAddresses,
  parseSupportedAssets,
  revalidateAsset,
  searchAssets,
  toBaseUnits,
} from './assets';

const assets = parseSupportedAssets(live);
const chains = groupByChain(assets);
const chain = (id: string) => chains.find((c) => c.chainId === id)!;

describe('supported assets (live fixture, 2026-10-09)', () => {
  it('keeps every valid entry and identifies assets by chain + address', () => {
    expect(assets.length).toBe(live.supportedAssets.length);
    const polygonWeth = assets.filter((a) => a.chainId === '137' && a.symbol === 'WETH');
    expect(polygonWeth).toHaveLength(2);
    expect(new Set(polygonWeth.map((a) => a.key)).size).toBe(2);
  });

  it('keeps decimals and the USD minimum from the response', () => {
    const usdcBase = assets.find((a) => a.chainId === '8453' && a.symbol === 'USDC')!;
    expect(usdcBase.decimals).toBe(6);
    expect(usdcBase.minUsd).toBe(2);
    const sol = assets.find((a) => a.chainId === '1151111081099710' && a.address === '11111111111111111111111111111111')!;
    expect(sol.decimals).toBe(9);
  });

  it('drops malformed entries instead of guessing', () => {
    const parsed = parseSupportedAssets({ supportedAssets: [
      { chainId: '1', chainName: 'Ethereum', token: { symbol: 'X', address: '0x' + '1'.repeat(40), decimals: 1.5 }, minCheckoutUsd: 3 },
      { chainId: '1', chainName: 'Ethereum', token: { symbol: 'Y', address: '', decimals: 6 }, minCheckoutUsd: 3 },
      { chainId: 'abc', chainName: 'Bad', token: { symbol: 'Z', address: '0x' + '2'.repeat(40), decimals: 6 }, minCheckoutUsd: 3 },
      { chainId: '1', chainName: 'Ethereum', token: { symbol: 'OK', address: '0x' + '3'.repeat(40), decimals: 6 } },
    ] });
    expect(parsed).toHaveLength(0);
  });

  it('maps chains to the documented address families', () => {
    expect(chain('137').family).toBe('evm');
    expect(chain('8453').family).toBe('evm');
    expect(chain('1151111081099710').family).toBe('svm');
    expect(chain('8253038').family).toBe('btc');
    expect(chain('728126428').family).toBe('tron');
  });

  it('does not invent a family for undocumented chains', () => {
    expect(chain('29780').family).toBeNull(); // Lightning
    expect(chain('1337').family).toBeNull(); // Hypercore: 32-hex token addresses
    expect(familyForChain('999999', [])).toBeNull();
  });

  it('treats sentinel and POL system addresses as native gas tokens', () => {
    expect(isNativeEvmAsset({ chainId: '8453', address: '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE' })).toBe(true);
    expect(isNativeEvmAsset({ chainId: '137', address: '0x0000000000000000000000000000000000001010' })).toBe(true);
    expect(isNativeEvmAsset({ chainId: '8453', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' })).toBe(false);
  });

  it('routes only the official Polygon pUSD contract directly to the Polymarket wallet', () => {
    const pusd = assets.find((a) => a.chainId === '137' && a.symbol === 'pUSD')!;
    const usdc = assets.find((a) => a.chainId === '137' && a.symbol === 'USDC')!;
    expect(isDirectPolymarketPusd(pusd)).toBe(true);
    expect(isDirectPolymarketPusd({ ...pusd, chainId: '8453' })).toBe(false);
    expect(isDirectPolymarketPusd(usdc)).toBe(false);
  });

  it('searches by chain, symbol or exact address', () => {
    expect(searchAssets(chains, 'solana').map((c) => c.chainId)).toEqual(['1151111081099710']);
    const usdc = searchAssets(chains, 'usdc');
    expect(usdc.every((c) => c.assets.every((a) => /usdc/i.test(a.symbol) || /usdc/i.test(a.name)))).toBe(true);
  });

  it('revalidates a selection by identity against a fresh list', () => {
    const k = assetKey('8453', '0x833589FCD6EDB6E08F4C7C32D4F71B54BDA02913');
    expect(revalidateAsset(assets, k)?.symbol).toBe('USDC');
    expect(revalidateAsset(assets.filter((a) => a.key !== k), k)).toBeNull();
  });
});

describe('amounts', () => {
  it('converts exact decimal strings using the token decimals', () => {
    expect(toBaseUnits('10', 6)).toBe(BigInt(10_000_000));
    expect(toBaseUnits('0.000001', 6)).toBe(BigInt(1));
    expect(toBaseUnits('1.5', 18)).toBe(BigInt('1500000000000000000'));
    expect(toBaseUnits('0.00000001', 8)).toBe(BigInt(1));
    expect(fromBaseUnits('9998226', 6)).toBe('9.998226');
  });

  it('rejects malformed input and excess precision', () => {
    expect(() => toBaseUnits('1e3', 6)).toThrow();
    expect(() => toBaseUnits('-1', 6)).toThrow();
    expect(() => toBaseUnits('1.0000001', 6)).toThrow(/at most 6 decimal places/);
  });
});

describe('address validation by destination family', () => {
  it('EVM (checksum enforced on mixed case)', () => {
    expect(isValidAddressForFamily('evm', '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(true);
    expect(isValidAddressForFamily('evm', '0xd8da6bf26964af9d7eed9e03e53415d37aa96045')).toBe(true);
    expect(isValidAddressForFamily('evm', '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96046')).toBe(false);
    expect(isValidAddressForFamily('evm', 'CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb')).toBe(false);
  });

  it('Solana (32-byte base58)', () => {
    expect(isValidAddressForFamily('svm', 'So11111111111111111111111111111111111111112')).toBe(true);
    expect(isValidAddressForFamily('svm', 'CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb')).toBe(true);
    expect(isValidAddressForFamily('svm', '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe(false);
    expect(isValidAddressForFamily('svm', 'So1111111111111111111111111111111111111111O')).toBe(false); // 'O' is not base58
  });

  it('Bitcoin (bech32, bech32m, base58check)', () => {
    expect(isValidAddressForFamily('btc', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toBe(true);
    expect(isValidAddressForFamily('btc', 'bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297')).toBe(true);
    expect(isValidAddressForFamily('btc', '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2')).toBe(true);
    expect(isValidAddressForFamily('btc', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy')).toBe(true);
    expect(isValidAddressForFamily('btc', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdr')).toBe(false); // bad checksum
    expect(isValidAddressForFamily('btc', '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN3')).toBe(false);
    expect(isValidAddressForFamily('btc', 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx')).toBe(false); // testnet
  });

  it('Tron (base58check, 0x41 prefix)', () => {
    expect(isValidAddressForFamily('tron', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')).toBe(true);
    expect(isValidAddressForFamily('tron', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u')).toBe(false);
    expect(isValidAddressForFamily('tron', '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2')).toBe(false);
  });
});

describe('bridge address responses', () => {
  const docExample = { address: { evm: '0x23566f8b2E82aDfCf01846E54899d110e97AC053', svm: 'CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb', btc: 'bc1q8eau83qffxcj8ht4hsjdza3lha9r3egfqysj3g' } };

  it('parses the documented response and rejects an address in the wrong family', () => {
    expect(parseBridgeAddresses(docExample).svm).toBe('CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb');
    expect(() => parseBridgeAddresses({ address: { evm: 'not-an-address' } })).toThrow(/invalid evm/);
    expect(() => parseBridgeAddresses({})).toThrow();
  });

  it('displays, copies and encodes exactly the same full address', () => {
    const shown = depositDisplay(parseBridgeAddresses(docExample), 'svm')!;
    expect(shown.address).toBe('CrvTBvzryYxBHbWu2TiQpcqD5M7Le7iBKzVmEj3f36Jb');
    expect(shown.copy).toBe(shown.address);
    expect(shown.qr).toBe(shown.address);
    // Read the QR model back: its payload is the full address, byte for byte.
    const model = QRCode.create(shown.qr, { errorCorrectionLevel: 'M' });
    const payload = model.segments.map((s: { data: Uint8Array | string }) =>
      typeof s.data === 'string' ? s.data : new TextDecoder().decode(s.data)).join('');
    expect(payload).toBe(shown.address);
  });

  it('selects the address for the chain family, never another family', () => {
    const addrs = parseBridgeAddresses(docExample);
    expect(depositDisplay(addrs, 'evm')!.address).toBe(addrs.evm);
    expect(depositDisplay(addrs, 'btc')!.address).toBe(addrs.btc);
    expect(depositDisplay(addrs, 'tron')).toBeNull(); // not returned → nothing shown
  });
});
