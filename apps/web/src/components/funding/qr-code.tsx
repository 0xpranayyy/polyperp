'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/**
 * QR code for a deposit address. The encoded text is exactly `value` — the
 * same string shown and copied — and is exposed as `data-qr-value` so the
 * three can be checked against each other.
 */
export function QrCode({ value, size = 184, label }: { value: string; size?: number; label: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#000000', light: '#ffffff' } })
      .then((s) => { if (!cancelled) setSvg(s); })
      .catch(() => { if (!cancelled) setSvg(null); });
    return () => { cancelled = true; };
  }, [value]);

  return (
    <div
      role="img"
      aria-label={label}
      data-qr-value={value}
      className="overflow-hidden rounded-[12px] bg-white p-2"
      style={{ width: size, height: size }}
    >
      {svg
        ? <div className="h-full w-full [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
        : <div className="h-full w-full animate-pulse rounded bg-black/10" />}
    </div>
  );
}
