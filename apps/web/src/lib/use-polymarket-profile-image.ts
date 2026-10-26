'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { loadResolvedAccount } from '@/lib/polymarket/credentials';
import { useStore } from '@/lib/store';

const PROFILE_STALE_MS = 10 * 60_000;
const PROFILE_REFRESH_MS = 15 * 60_000;

interface ProfileResponse {
  imageUrl: string | null;
  username: string | null;
}

/** Fetches public Gamma profile fields only for the currently authenticated signer/account pair. */
export function usePolymarketProfile(address?: string | null): ProfileResponse | null {
  const token = useStore((state) => state.token);
  const signer = address?.toLowerCase() ?? null;
  const isCurrentSigner = Boolean(signer && token?.toLowerCase() === signer);
  const [accountMapping, setAccountMapping] = useState<{ signer: string | null; account: string | null }>({ signer: null, account: null });

  useEffect(() => {
    const refreshAccountMapping = () => setAccountMapping({
      signer,
      account: signer ? (loadResolvedAccount(signer) ?? signer).toLowerCase() : null,
    });
    refreshAccountMapping();
    window.addEventListener('perpsx:account', refreshAccountMapping);
    window.addEventListener('storage', refreshAccountMapping);
    return () => {
      window.removeEventListener('perpsx:account', refreshAccountMapping);
      window.removeEventListener('storage', refreshAccountMapping);
    };
  }, [signer]);

  // Don't briefly query with the previous signer's mapped account after a
  // wallet switch; wait for the matching mapping state to hydrate.
  const account = accountMapping.signer === signer ? accountMapping.account : null;

  const query = useQuery({
    queryKey: ['polymarket-profile-image', signer, account],
    enabled: isCurrentSigner && Boolean(signer && account),
    staleTime: PROFILE_STALE_MS,
    refetchInterval: PROFILE_REFRESH_MS,
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async (): Promise<ProfileResponse> => {
      const params = new URLSearchParams({ signer: signer!, account: account! });
      const response = await fetch(`/api/polymarket/profile?${params}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`Profile lookup failed (${response.status})`);
      return response.json() as Promise<ProfileResponse>;
    },
  });

  return isCurrentSigner ? query.data ?? null : null;
}

export function usePolymarketProfileImage(address?: string | null) {
  return usePolymarketProfile(address)?.imageUrl ?? null;
}
