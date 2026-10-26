export const EQUITY_RANGES = [
  { id: '7d', label: '7D', days: 7, interval: '1h' as const },
  { id: '30d', label: '30D', days: 30, interval: '4h' as const },
  { id: '90d', label: '90D', days: 90, interval: '1d' as const },
] as const;

export type EquityRange = (typeof EQUITY_RANGES)[number]['id'];
export const rangeToQuery = (range: EquityRange) => {
  const r = EQUITY_RANGES.find((x) => x.id === range) ?? EQUITY_RANGES[0];
  return { days: r.days, interval: r.interval };
};
