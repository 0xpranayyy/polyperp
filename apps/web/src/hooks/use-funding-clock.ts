'use client';

import { useEffect, useState } from 'react';

/** Shared 1s clock for funding countdowns — one timer per page. */
export function useFundingClock() {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  return now;
}
