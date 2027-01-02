import test from "node:test";
import assert from "node:assert/strict";
import { calculateLeaveContributions, canComplementHalfDayOverlap, leaveAggregateHundredths, leaveAllocationPeriodStart, leaveAvailableBalanceHundredths, leaveBalanceHundredths, leavePeriodStarts, leaveQuantityFromHundredths, leaveQuantityHundredths, parseLeaveDate, planLeaveConsumption, usesContinuousLeaveBalance } from "./leave.ts";
import { formatLeaveBalanceDays, leaveBalanceNumber } from "./leave-balance-display.ts";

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

test("aggregate balance arithmetic accepts zero values and preserves zero balances", () => {
  assert.equal(leaveBalanceHundredths([]), 0);
  assert.equal(leaveAggregateHundredths("0.00"), 0);
  assert.equal(leaveAggregateHundredths("5.00"), 500);
  assert.equal(leaveAggregateHundredths("0.50"), 50);
  assert.equal(leaveAvailableBalanceHundredths(0, 0, 0), 0);
  assert.equal(leaveAvailableBalanceHundredths(500, 0, 0), 500);
  assert.equal(leaveAvailableBalanceHundredths(500, 100, 0), 400);
  assert.equal(leaveAvailableBalanceHundredths(100, 100, 0), 0);
  assert.equal(leaveAvailableBalanceHundredths(500, 0, 50, true), 450);
  assert.equal(leaveAvailableBalanceHundredths(50, 100, 0), -50);
  assert.equal(leaveAvailableBalanceHundredths(500, 100, 50, false), 400);
});

test("transaction quantities stay strictly positive and precise to hundredths", () => {
  assert.equal(leaveQuantityHundredths("5.00"), 500);
  assert.equal(leaveQuantityHundredths("0.50"), 50);
  for (const value of ["0", "0.00", "-1", "1.234", "NaN"]) assert.throws(() => leaveQuantityHundredths(value));
});

test("continuous leave consumption uses oldest available allocation period first", () => {
  const available = leaveAvailableBalanceHundredths(500, 100) + 100;
  assert.equal(available, 500);
  assert.deepEqual(planLeaveConsumption([{ allocationPeriod: "2027-01-01", availableHundredths: 100 }, { allocationPeriod: "2026-12-01", availableHundredths: 400 }], 500), [
    { allocationPeriod: "2026-12-01", amountHundredths: 400 },
    { allocationPeriod: "2027-01-01", amountHundredths: 100 },
  ]);
  assert.throws(() => planLeaveConsumption([{ allocationPeriod: "2026-01-01", availableHundredths: 400 }], 500), /Insufficient/);
});

test("continuous behavior never overrides a configured expiry period", () => {
  assert.equal(usesContinuousLeaveBalance("CONTINUOUS", null), true);
  assert.equal(usesContinuousLeaveBalance("CONTINUOUS", 12), false);
  assert.equal(usesContinuousLeaveBalance("PERIOD_BASED", null), false);
  assert.equal(usesContinuousLeaveBalance(null, null), false);
});

test("serialized balance decimals and zero render correctly; unavailable values stay neutral", () => {
  assert.equal(formatLeaveBalanceDays("5.00"), "5.00");
  assert.equal(formatLeaveBalanceDays("4.00"), "4.00");
  assert.equal(formatLeaveBalanceDays("0.00"), "0.00");
  assert.equal(formatLeaveBalanceDays(0), "0.00");
  assert.equal(formatLeaveBalanceDays("-0.50"), "-0.50");
  for (const value of [null, undefined, "", "NaN", {}, Infinity]) assert.equal(formatLeaveBalanceDays(value), "—");
  assert.equal(leaveBalanceNumber("-0.50"), -0.5);
  assert.equal(leaveBalanceNumber(null), null);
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
