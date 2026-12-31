// Local midnight, including for travellers. No server clock or user data.
export function midnightState(now: Date) {
  if (now < new Date(2026, 11, 24) || now >= new Date(2027, 0, 3)) return null;
  const seconds = Math.ceil((new Date(2027, 0, 1).getTime() - now.getTime()) / 1000);
  if (seconds <= 0) return 'Happy New Year';
  const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
  return (seconds >= 86400 ? Math.floor(seconds / 86400) + 'd ' : '') + time;
}
