"use client";
import { useEffect } from "react";
import { useCloudSync } from "@/lib/cloud-sync";
import { useBetaClientStatus } from "@/lib/beta-client";

/** Separate HTTP request after authentication. No order/funding/session callback depends on this request. */
export function AffiliateSync() {
  const address = useCloudSync((s) => s.address),
    status = useCloudSync((s) => s.status),
    beta = useBetaClientStatus();
  useEffect(() => {
    if (
      process.env.NEXT_PUBLIC_AFFILIATES_ENABLED !== "true" ||
      status !== "on" ||
      !address ||
      beta !== "active"
    )
      return;
    let done = false;
    const claim = async () => {
      if (done || document.visibilityState === "hidden") return;
      try {
        const r = await fetch("/api/affiliates/claim", {
          method: "POST",
          credentials: "same-origin",
        });
        if (r.ok) {
          const b = await r.json();
          done = b.status !== "no_touch";
        }
      } catch {
        /* Durable evidence is written by the server; transient transport failures retry independently. */
      }
    };
    const first = setTimeout(() => void claim(), 1000),
      retry = setInterval(() => void claim(), 60_000);
    return () => {
      done = true;
      clearTimeout(first);
      clearInterval(retry);
    };
  }, [address, status, beta]);
  return null;
}
