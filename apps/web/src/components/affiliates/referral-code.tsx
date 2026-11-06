"use client";
import { useState } from "react";
import { Button, Input } from "@/components/ui";

/** Applied before account creation; a partner code never grants beta entitlement. */
export function PartnerReferralCode() {
  const [code, setCode] = useState(""),
    [error, setError] = useState("");
  const apply = () => {
    const value = code.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(value)) {
      setError("Enter the partner code exactly as supplied.");
      return;
    }
    window.location.assign(`/r/${encodeURIComponent(value)}?entry=code`);
  };
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-border p-3">
      <Input
        label="Partner referral code (optional)"
        autoComplete="off"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") apply();
        }}
      />
      <Button size="sm" variant="ghost" onClick={apply}>
        Apply partner code
      </Button>
      <p className="text-xs text-text-muted">
        Apply before connecting. Existing accounts cannot earn new referral
        credit. This code does not grant beta access.
      </p>
      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
