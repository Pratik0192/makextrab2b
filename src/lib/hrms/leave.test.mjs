import test from "node:test";
import assert from "node:assert/strict";
import { calculateLeaveContributions, canComplementHalfDayOverlap, leaveAllocationPeriodStart, leaveBalanceHundredths, leavePeriodStarts, leaveQuantityFromHundredths, parseLeaveDate } from "./leave.ts";

test("inclusive leave dates skip configured weekly offs and holidays by default", () => {
  const days = calculateLeaveContributions({ startDate: "2026-12-04", endDate: "2026-12-07", weeklyOffDates: new Set(["2026-12-06"]), publicHolidayDates: new Set(["2026-12-05"]) });
  assert.deepEqual(days, [{ date: "2026-12-04", days: 1 }, { date: "2026-12-07", days: 1 }]);
});

test("half-day and cross-month contributions remain attached to their dates", () => {
  const days = calculateLeaveContributions({ startDate: "2026-12-31", endDate: "2027-01-01", halfDayDate: "2026-12-31" });
  assert.deepEqual([...leavePeriodStarts(days, "CALENDAR_MONTH")], [["2026-12-01", 0.5], ["2027-01-01", 1]]);
  assert.equal(leaveAllocationPeriodStart("2027-02-01", "FINANCIAL_YEAR"), "2026-04-01");
});

test("leave balance uses hundredths and ledger direction without floating point", () => {
  const balance = leaveBalanceHundredths([{ amount: "10.50", direction: "CREDIT" }, { amount: "1.25", direction: "DEBIT" }, { amount: "0.50", direction: "CREDIT" }]);
  assert.equal(balance, 975);
  assert.equal(leaveQuantityFromHundredths(balance), "9.75");
});

test("only explicitly enabled complementary half-day overlaps are permitted", () => {
  const base = { enabled: true, startDate: "2026-12-08", endDate: "2026-12-08", halfDayDate: "2026-12-08", halfDaySession: "MORNING", existingStartDate: "2026-12-08", existingEndDate: "2026-12-08", existingHalfDayDate: "2026-12-08", existingHalfDaySession: "AFTERNOON" };
  assert.equal(canComplementHalfDayOverlap(base), true);
  assert.equal(canComplementHalfDayOverlap({ ...base, enabled: false }), false);
});

test("date validation rejects invalid dates and non-ISO input", () => {
  assert.equal(parseLeaveDate("2026-02-29"), null);
  assert.equal(parseLeaveDate("2028-02-29"), "2028-02-29");
  assert.equal(parseLeaveDate("2026-2-1"), null);
});
