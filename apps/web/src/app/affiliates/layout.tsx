import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { PRIVATE_PAGE } from "@/lib/seo";
import { BetaPageGate } from "@/lib/server/beta/page-gate";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  ...PRIVATE_PAGE,
  title: "Affiliate intelligence",
};
export default function Layout({ children }: { children: ReactNode }) {
  if (process.env.AFFILIATES_ENABLED !== "true") notFound();
  return <BetaPageGate allowRecovery>{children}</BetaPageGate>;
}
