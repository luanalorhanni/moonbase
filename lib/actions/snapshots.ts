"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/auth/session";
import { TAGS, invalidate } from "@/lib/cache/tags";
import { db, schema } from "@/lib/db";
import { isMonthRef, type MonthRef } from "@/lib/finance/month";
import { writeMonthlySnapshot } from "@/lib/snapshots/write-monthly-snapshot";

export type SnapshotActionResult = { ok: true } | { ok: false; error: string };

/**
 * Generates (or recomputes) the monthly snapshot for the given reference
 * month. Overwrites an existing row, which is the intended behaviour when the
 * user explicitly hits "recompute".
 */
export async function upsertMonthlySnapshot(reference: MonthRef): Promise<SnapshotActionResult> {
  if (!isMonthRef(reference)) {
    return { ok: false, error: "invalid month." };
  }
  const user = await requireUser();
  await writeMonthlySnapshot(user.id, reference);
  return { ok: true };
}

export async function deleteMonthlySnapshot(id: string): Promise<SnapshotActionResult> {
  const user = await requireUser();
  await db
    .delete(schema.monthlySnapshots)
    .where(and(eq(schema.monthlySnapshots.id, id), eq(schema.monthlySnapshots.userId, user.id)));
  invalidate(TAGS.snapshots);
  revalidatePath("/snapshots");
  return { ok: true };
}
