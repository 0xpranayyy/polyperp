'use client';

import { useStore } from '@/lib/store';
import FundingPanel from '@/components/funding/funding-panel';

export default function WalletPage() {
  const token = useStore(s => s.token);
  return <FundingPanel key={token} />;
}
