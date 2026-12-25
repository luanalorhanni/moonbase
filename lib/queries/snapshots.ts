import "server-only";

import { and, desc, eq, lt } from "drizzle-orm";

import { TAGS } from "@/lib/cache/tags";
import { cachedQuery } from "@/lib/cache/with-cache";
import { db, schema } from "@/lib/db";

export type SnapshotRow = typeof schema.monthlySnapshots.$inferSelect;

export const listSnapshots = cachedQuery(
  "listSnapshots",
  [TAGS.snapshots],
  (userId): Promise<SnapshotRow[]> =>
    db
      .select()
      .from(schema.monthlySnapshots)
      .where(eq(schema.monthlySnapshots.userId, userId))
      .orderBy(desc(schema.monthlySnapshots.referenceMonth)),
);

/**
 * Single-row reads are intentionally uncached: they run immediately before a
 * snapshot write, where stale data would corrupt the cumulative `total_save`
 * calculation. They take an explicit `userId` because the cron has no session.
 */
export async function getSnapshot(
  userId: string,
  referenceMonth: string,
): Promise<SnapshotRow | null> {
  const rows = await db
    .select()
    .from(schema.monthlySnapshots)
    .where(
      and(
        eq(schema.monthlySnapshots.userId, userId),
        eq(schema.monthlySnapshots.referenceMonth, referenceMonth),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function getPreviousSnapshot(
  userId: string,
  referenceMonth: string,
): Promise<SnapshotRow | null> {
  const rows = await db
    .select()
    .from(schema.monthlySnapshots)
    .where(
      and(
        eq(schema.monthlySnapshots.userId, userId),
        lt(schema.monthlySnapshots.referenceMonth, referenceMonth),
      ),
    )
    .orderBy(desc(schema.monthlySnapshots.referenceMonth))
    .limit(1);
  return rows[0] ?? null;
}
