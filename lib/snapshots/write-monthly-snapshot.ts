import "server-only";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { TAGS, invalidate } from "@/lib/cache/tags";
import { db, schema } from "@/lib/db";
import { aggregateMonth } from "@/lib/finance/aggregate";
import { sumNumeric, type MonthRef } from "@/lib/finance/month";
import { buildMonthlySnapshot, isSnapshotFinal, snapshotStatus } from "@/lib/finance/snapshots";
import { loadFreshDataset, toAggregateInputs } from "@/lib/queries/month";
import { getPreviousSnapshot, getSnapshot } from "@/lib/queries/snapshots";

/**
 * Builds and stores the snapshot of `reference` for an explicit user. Shared
 * by the manual Server Action and the cron route, which has no session.
 *
 * SECURITY: trusts `userId`, so callers must authenticate first. Never export
 * this from a "use server" file — that would expose it as a public endpoint.
 *
 * Reads bypass the data cache: a stale row here would be frozen for good.
 */
export async function writeMonthlySnapshot(userId: string, reference: MonthRef): Promise<void> {
  const [dataset, liquidRows, fixedRows, previous] = await Promise.all([
    loadFreshDataset(userId),
    db
      .select({ latestYield: schema.liquidSavings.latestYield })
      .from(schema.liquidSavings)
      .where(and(eq(schema.liquidSavings.userId, userId), eq(schema.liquidSavings.isActive, true))),
    db
      .select({ latestYield: schema.fixedIncome.latestYield })
      .from(schema.fixedIncome)
      .where(and(eq(schema.fixedIncome.userId, userId), eq(schema.fixedIncome.isActive, true))),
    getPreviousSnapshot(userId, `${reference}-01`),
  ]);

  const now = new Date();
  const values = {
    ...buildMonthlySnapshot({
      aggregate: aggregateMonth(toAggregateInputs(dataset), reference),
      liquidSavingsTotal: sumNumeric(liquidRows.map((r) => r.latestYield)),
      fixedIncomeTotal: sumNumeric(fixedRows.map((r) => r.latestYield)),
      previousTotalSave: previous?.totalSave ?? "0.00",
    }),
    status: snapshotStatus(reference, now),
    generatedAt: now,
  };

  await db
    .insert(schema.monthlySnapshots)
    .values({ userId, ...values })
    .onConflictDoUpdate({
      target: [schema.monthlySnapshots.userId, schema.monthlySnapshots.referenceMonth],
      set: values,
    });

  invalidate(TAGS.snapshots);
  revalidatePath("/snapshots");
  revalidatePath(`/month/${reference}`);
}

/**
 * Unattended variant for the cron: leaves final snapshots untouched
 * (ADR-005 — only an explicit user action may recompute those).
 */
export async function writeMonthlySnapshotUnlessFinal(
  userId: string,
  reference: MonthRef,
): Promise<"written" | "skipped"> {
  const existing = await getSnapshot(userId, `${reference}-01`);
  if (existing && isSnapshotFinal(reference, existing)) return "skipped";
  await writeMonthlySnapshot(userId, reference);
  return "written";
}

/** Every expense requires a card, so card owners are the users with data to close. */
export async function listSnapshotUserIds(): Promise<string[]> {
  const rows = await db.selectDistinct({ userId: schema.cards.userId }).from(schema.cards);
  return rows.map((r) => r.userId);
}
