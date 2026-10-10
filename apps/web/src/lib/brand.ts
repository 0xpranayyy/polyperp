/** PerpsX brand tokens — keep in sync with public manifest theme_color */
export const BRAND = {
  name: 'PerpsX',
  tagline: 'Perpetual Futures',
  description: 'Trade perpetual futures. Crypto, equities, indices, and commodities.',
  colors: {
    lime: '#C9FF33',
    black: '#000000',
    white: '#FFFFFF',
  },
  assets: {
    icon: '/brand/icon-512.png',
    icon192: '/brand/icon-192.png',
    appleTouchIcon: '/apple-touch-icon.png',
  },
} as const;

export const APP_URL =
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ?? 'https://www.perpsxdex.xyz';
