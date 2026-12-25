import { NextResponse, type NextRequest } from "next/server";

import { isMonthRef } from "@/lib/finance/month";
import { previousMonthRef } from "@/lib/finance/snapshots";
import {
  listSnapshotUserIds,
  writeMonthlySnapshotUnlessFinal,
} from "@/lib/snapshots/write-monthly-snapshot";

/**
 * Vercel Cron handler. Configured in vercel.json to run at 03:00 UTC
 * (midnight in São Paulo) on day 1, writing a draft snapshot of the previous
 * month, and on day 5, recomputing it with late entries and locking it.
 * Months that are already final are skipped.
 *
 * Security: Vercel Cron sends an Authorization header containing the
 * project's CRON_SECRET. We refuse the request when the header doesn't
 * match. There is no user session here, so proxy.ts lets this path through
 * and this check is the only gate — local tests can hit the route by setting the same env locally.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    return NextResponse.json(
      { ok: false, error: "CRON_SECRET is not configured." },
      { status: 500 },
    );
  }

  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${expected}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const reference = request.nextUrl.searchParams.get("month") ?? previousMonthRef();
  if (!isMonthRef(reference)) {
    return NextResponse.json({ ok: false, error: "invalid month." }, { status: 400 });
  }

  const userIds = await listSnapshotUserIds();
  let written = 0;
  let skipped = 0;
  let failed = 0;
  for (const userId of userIds) {
    try {
      const outcome = await writeMonthlySnapshotUnlessFinal(userId, reference);
      if (outcome === "written") written++;
      else skipped++;
    } catch (error) {
      failed++;
      console.error(`monthly snapshot failed for ${reference}`, error);
    }
  }

  return NextResponse.json(
    { ok: failed === 0, reference, written, skipped, failed },
    { status: failed === 0 ? 200 : 500 },
  );
}
