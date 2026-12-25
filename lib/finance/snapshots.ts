/**
 * Pure snapshot construction. Takes a MonthAggregate, the active investment
 * balances, and the cumulative total_save up to the previous month, and
 * returns a monthly_snapshots row.
 *
 * total_save is the running cumulative balance — sum of all monthly
 * balances up to and including this month. It does NOT include investment
 * balances; those are stored separately as totalLiquidSavings/totalFixedIncome.
 *
 * Tests live in __tests__/snapshots.test.ts.
 */

import type { MonthAggregate } from "./aggregate";
import { formatMonthLong, shiftMonth, type MonthRef } from "./month";

export type SnapshotInputs = {
  aggregate: MonthAggregate;
  /** Sum of latest_yield for active liquid_savings rows. */
  liquidSavingsTotal: string;
  /** Sum of latest_yield for active fixed_income rows. */
  fixedIncomeTotal: string;
  /**
   * Cumulative balance up to (but not including) the snapshot month. Pass
   * "0.00" when generating the first snapshot.
   */
  previousTotalSave: string;
};

export type SnapshotPayload = {
  monthLabel: string;
  referenceMonth: string;
  totalIncomes: string;
  totalExpenses: string;
  totalSave: string;
  totalLiquidSavings: string;
  totalFixedIncome: string;
};

export function buildMonthlySnapshot(inputs: SnapshotInputs): SnapshotPayload {
  const { aggregate, liquidSavingsTotal, fixedIncomeTotal, previousTotalSave } = inputs;
  const totalSave = (Number(previousTotalSave) + Number(aggregate.balance)).toFixed(2);

  return {
    monthLabel: formatMonthLong(aggregate.reference),
    referenceMonth: `${aggregate.reference}-01`,
    totalIncomes: aggregate.totalIncomes,
    totalExpenses: aggregate.totalExpenses,
    totalSave,
    totalLiquidSavings: liquidSavingsTotal,
    totalFixedIncome: fixedIncomeTotal,
  };
}

/**
 * Day of the following month on which a snapshot becomes final. The days
 * before it are a grace period for entries logged late. Keep in sync with the
 * cron schedule in vercel.json, which runs on day 1 (draft) and on this day.
 */
export const SNAPSHOT_CLOSING_DAY = 5;

/** `locked` from the closing day (São Paulo time) onwards, `draft` before it. */
export function snapshotStatus(reference: MonthRef, now: Date): "draft" | "locked" {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(now);
  const closingDate = `${shiftMonth(reference, 1)}-${String(SNAPSHOT_CLOSING_DAY).padStart(2, "0")}`;
  return today >= closingDate ? "locked" : "draft";
}

/**
 * Whether a stored snapshot must not be recomputed automatically. The status
 * alone is not enough: rows written before the draft status was in use are
 * `locked` even when generated before the month was actually closed.
 */
export function isSnapshotFinal(
  reference: MonthRef,
  snapshot: { status: "draft" | "locked"; generatedAt: Date },
): boolean {
  return (
    snapshot.status === "locked" && snapshotStatus(reference, snapshot.generatedAt) === "locked"
  );
}

/** Returns the month immediately preceding `now`, e.g. on 2026-04-12 → "2026-03". */
export function previousMonthRef(now?: Date): MonthRef {
  if (!now) {
    const dateStr = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
      new Date(),
    );
    const [y, m] = dateStr.split("-").map(Number);
    const prevYear = m === 1 ? y - 1 : y;
    const prevMonth = m === 1 ? 12 : m - 1;
    return `${prevYear}-${String(prevMonth).padStart(2, "0")}`;
  }
  const y = now.getFullYear();
  const m = now.getMonth(); // 0-based; previous month is m-1, but for January wrap
  const prevYear = m === 0 ? y - 1 : y;
  const prevMonth = m === 0 ? 12 : m;
  return `${prevYear}-${String(prevMonth).padStart(2, "0")}`;
}
