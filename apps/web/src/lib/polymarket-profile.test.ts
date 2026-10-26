import { describe, expect, it } from 'vitest';
import { resolvePolymarketProfileImage, resolvePolymarketUsername } from './polymarket-profile';

describe('resolvePolymarketProfileImage', () => {
  it('uses Polymarket optimized image metadata for the expected mapped account', () => {
    expect(resolvePolymarketProfileImage({
      proxyWallet: '0xabc',
      profileImage: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/original.png',
      profileImageOptimized: { imageUrlOptimized: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/optimized.webp' },
    }, '0xAbC')).toBe('https://polymarket-upload.s3.us-east-2.amazonaws.com/optimized.webp');
  });

  it('falls back to the source image when no optimized image exists', () => {
    expect(resolvePolymarketProfileImage({
      proxyWallet: '0xabc',
      profileImage: 'https://polymarket-upload.s3.us-east-2.amazonaws.com/profile.png',
    }, '0xabc')).toBe('https://polymarket-upload.s3.us-east-2.amazonaws.com/profile.png');
  });

  it('rejects an image when Gamma returns a different proxy wallet', () => {
    expect(resolvePolymarketProfileImage({
      proxyWallet: '0xother',
      profileImage: 'https://example.com/avatar.png',
    }, '0xabc')).toBeNull();
  });

  it('rejects non-HTTPS or malformed image URLs', () => {
    expect(resolvePolymarketProfileImage({ profileImage: 'javascript:alert(1)' })).toBeNull();
    expect(resolvePolymarketProfileImage({ profileImage: 'not-a-url' })).toBeNull();
  });

  it('uses the default avatar when the profile has no image', () => {
    expect(resolvePolymarketProfileImage({ proxyWallet: '0xabc', profileImage: null }, '0xabc')).toBeNull();
  });
});

describe('resolvePolymarketUsername', () => {
  it('uses the public Polymarket pseudonym only for the exact mapped account', () => {
    expect(resolvePolymarketUsername({ proxyWallet: '0xabc', pseudonym: 'market-maker', displayUsernamePublic: true }, '0xAbC'))
      .toBe('@market-maker');
  });

  it('does not expose private, mismatched, malformed, or user-entered names', () => {
    expect(resolvePolymarketUsername({ proxyWallet: '0xabc', pseudonym: 'market-maker', displayUsernamePublic: false }, '0xabc')).toBeNull();
    expect(resolvePolymarketUsername({ proxyWallet: '0xother', pseudonym: 'market-maker', displayUsernamePublic: true }, '0xabc')).toBeNull();
    expect(resolvePolymarketUsername({ proxyWallet: '0xabc', pseudonym: '<script>', displayUsernamePublic: true }, '0xabc')).toBeNull();
    expect(resolvePolymarketUsername({ proxyWallet: '0xabc', pseudonym: 'market-maker' }, '0xabc')).toBeNull();
  });
});
