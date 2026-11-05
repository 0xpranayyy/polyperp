#!/usr/bin/env tsx
/** Separate process: no trading keys, no signatures, no orders, no fund transfers. */
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { connectPostgres } from "../apps/web/src/lib/server/rewards/postgres-client";
import { migrateAffiliates } from "../apps/web/src/lib/server/affiliates/schema";
import {
  ingestEvent,
  importReceipts,
  processEvents,
  reconcile,
  reconcileSettlement,
  detectAnomalies,
  type SourceEvent,
} from "../apps/web/src/lib/server/affiliates/pipeline";
import { calculateRewards } from "../apps/web/src/lib/server/affiliates/accounting";

async function main() {
  const command = process.argv[2];
  if (!["migrate", "once", "worker", "import-finance"].includes(command))
    throw new Error(
      "Usage: npm run affiliates -- migrate|once|worker|import-finance <file> --confirm-authoritative",
    );
  const url = process.env.AFFILIATE_DATABASE_URL?.trim();
  if (!url || url.startsWith("pglite:"))
    throw new Error(
      "AFFILIATE_DATABASE_URL must identify the explicitly reviewed persistent PostgreSQL target.",
    );
  const { db, end } = connectPostgres(url, {
    idleTimeout: command === "worker" ? 0 : 20,
  });
  let stopped = false;
  const stop = () => {
    stopped = true;
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    if (command === "migrate") {
      const [v] = await db.query<{ version: number }>(
        "select max(version)::int as version from schema_migrations",
      );
      if (!v || v.version < 14)
        throw new Error(
          "Apply and verify existing Rewards migration 14 before the explicit affiliate migration.",
        );
      await migrateAffiliates(db);
      console.info(
        JSON.stringify({ event: "affiliate_schema_ready", version: 1 }),
      );
      return;
    }
    const [schema] = await db.query(
      "select version from affiliate_schema where version=1",
    );
    if (!schema) throw new Error("Apply affiliate migration first.");
    if (command === "import-finance") {
      if (!process.argv.includes("--confirm-authoritative") || !process.argv[3])
        throw new Error(
          "A trusted, finalized source export and --confirm-authoritative are required.",
        );
      const bytes = await readFile(process.argv[3]);
      if (bytes.length > 10_000_000)
        throw new Error(
          "Import exceeds 10 MB; split at source record boundaries.",
        );
      const file = JSON.parse(bytes.toString()) as {
        source: string;
        coverageStart: string;
        coverageEnd: string;
        events: SourceEvent[];
      };
      if (
        !/^finance:[a-z0-9_-]{1,50}$/.test(file.source) ||
        !Array.isArray(file.events) ||
        file.events.length > 5000 ||
        !Number.isFinite(Date.parse(file.coverageStart)) ||
        !Number.isFinite(Date.parse(file.coverageEnd)) ||
        file.coverageStart >= file.coverageEnd
      )
        throw new Error("Invalid financial export envelope.");
      const digest = createHash("sha256").update(bytes).digest("hex");
      await db.tx(async (tx) => {
        for (const e of file.events) {
          if (
            !["deposit", "withdrawal"].includes(e.kind) ||
            e.source !== file.source.slice(8) ||
            Date.parse(e.occurredAt) < Date.parse(file.coverageStart) ||
            Date.parse(e.occurredAt) >= Date.parse(file.coverageEnd)
          )
            throw new Error(
              "Financial record outside source/kind/coverage boundary.",
            );
          await ingestEvent(tx, e);
        }
        await tx.query(
          `insert into affiliate_source_health(source,last_success_at,coverage_start,coverage_end) values($1,now(),$2,$3)
      on conflict(source) do update set last_success_at=now(),coverage_start=excluded.coverage_start,coverage_end=excluded.coverage_end,last_error=null,updated_at=now()`,
          [file.source, file.coverageStart, file.coverageEnd],
        );
        await tx.query(
          "insert into affiliate_audit(actor,action,detail) values('trusted_import','financial_export_imported',$1::jsonb)",
          [
            JSON.stringify({
              source: file.source,
              digest,
              rows: file.events.length,
            }),
          ],
        );
      });
      console.info(
        JSON.stringify({
          event: "affiliate_financial_export_ingested",
          rows: file.events.length,
          digest,
        }),
      );
      return;
    }
    // Row locks support multiple workers. Keep polling and failures outside HTTP execution paths.
    do {
      try {
        await db.query(
          "delete from affiliate_challenges where expires_at<now()-interval '1 day'",
        );
        const imported = await importReceipts(db, 1000),
          processed = await processEvents(db, 1000);
        await detectAnomalies(db);
        const reconciliation = await reconcile(db);
        const settlement = await reconcileSettlement(db);
        const rewards = await calculateRewards(db);
        await db.query(`insert into affiliate_source_health(source,last_success_at) values('worker',now()) on conflict(source)
      do update set last_success_at=now(),last_error=null,updated_at=now()`);
        console.info(
          JSON.stringify({
            event: "affiliate_worker_tick",
            imported,
            ...processed,
            reconciliation,
            settlement,
            rewards,
          }),
        );
        if (
          command === "once" &&
          (!reconciliation.clean || !settlement.ready || processed.failed)
        )
          process.exitCode = 1;
      } catch {
        console.error(
          JSON.stringify({
            event: "affiliate_worker_failed",
            error: "worker_tick_failed",
          }),
        );
        await db
          .query(
            `insert into affiliate_source_health(source,last_error) values('worker','worker_tick_failed') on conflict(source) do update set last_error='worker_tick_failed',updated_at=now()`,
          )
          .catch(() => {});
        if (command === "once")
          throw new Error(
            "Affiliate worker failed. Inspect database/source availability and retry; source records are retained.",
          );
      }
      if (command !== "worker" || stopped) break;
      // Short interruptible delay, bounded even when the database is unavailable.
      for (let i = 0; i < 10 && !stopped; i++)
        await new Promise((r) => setTimeout(r, 1000));
    } while (!stopped);
  } finally {
    await end();
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : "Affiliate operation failed");
  process.exitCode = 1;
});
