import test from "node:test";
import assert from "node:assert/strict";
import { payrollAttendanceSummaryBlockers, payrollCalculation, payrollDecimal, payrollInputBlockers } from "./payroll-calculation.ts";

const input = (salaryDivisor, paidDays) => ({ monthlySalary: "21000.00", salaryDivisor, paidDays, lateDeduction: "0.00000000", earlyDeduction: "0.00000000", otherEarningsCents: 0n, otherDeductionsCents: 0n });

test("payroll uses the attendance summary's dynamic monthly divisor", () => {
  const result = payrollCalculation(input(27, 1));
  assert.equal(result.dailySalaryRate, "777.77777777");
  assert.equal(result.earnedFixedSalary, "777.77777777");
  assert.equal(result.calculatedNetSalary, "777.78");
});

test("full divisor payable days produce exactly the configured monthly salary for different months", () => {
  for (const divisor of [24, 25, 26, 27, 28]) {
    const result = payrollCalculation(input(divisor, divisor));
    assert.equal(result.earnedFixedSalary, "21000.00000000", `divisor ${divisor}`);
    assert.equal(result.calculatedNetSalary, "21000.00", `divisor ${divisor}`);
  }
});

test("payroll adds approved earnings and applies existing additional deductions once", () => {
  const result = payrollCalculation({ ...input(27, 1), lateDeduction: "14.40329218", earlyDeduction: "0.00000000", otherEarningsCents: 2500n, otherDeductionsCents: 500n });
  assert.equal(result.totalAdditionalEarnings, "25.00");
  assert.equal(result.totalAdditionalDeductions, "19.40329218");
  assert.equal(result.calculatedNetSalary, "783.37");
});

test("Prisma Decimal-like salary snapshots are parsed while zero deductions and zero payable days stay valid", () => {
  const decimal = { toFixed: (places) => places === 8 ? "21000.00000000" : "21000.00" };
  const salary = payrollDecimal(decimal);
  assert.equal(salary, "21000.00000000");
  assert.equal(payrollDecimal(null), null);
  assert.deepEqual(payrollInputBlockers({ monthlySalary: salary, salaryDivisor: 27, paidDays: 0, lateDeduction: "0.00000000", earlyDeduction: "0.00000000" }), []);
  assert.equal(payrollCalculation({ ...input(27, 0), monthlySalary: salary }).calculatedNetSalary, "0.00");
});

test("missing or invalid source fields produce actionable payroll blockers", () => {
  assert.deepEqual(payrollInputBlockers({ monthlySalary: null, salaryDivisor: null, paidDays: null, lateDeduction: null, earlyDeduction: "-1" }), [
    "Attendance summary is missing its fixed monthly salary snapshot.",
    "Attendance summary is missing its monthly working-day divisor snapshot. Recalculate, review, approve and lock the attendance summary.",
    "Attendance summary is missing its payable-day total.",
    "Attendance summary is missing its late-arrival deduction value.",
    "Attendance summary has an invalid early-departure deduction value.",
  ]);
});

test("locked ready attendance source is eligible while unlocked, stale and blocked sources remain blocked", () => {
  assert.deepEqual(payrollAttendanceSummaryBlockers({ status: "LOCKED", approved: true, calculationStatus: "READY", configurationMatches: true, issues: [] }), []);
  assert.match(payrollAttendanceSummaryBlockers({ status: "APPROVED", approved: true, calculationStatus: "READY", configurationMatches: true, issues: [] }).join(" "), /requires an approved and locked summary/);
  assert.match(payrollAttendanceSummaryBlockers({ status: "LOCKED", approved: false, calculationStatus: "READY", configurationMatches: true, issues: [] }).join(" "), /requires an approved and locked summary/);
  assert.match(payrollAttendanceSummaryBlockers({ status: "LOCKED", approved: true, calculationStatus: "READY", configurationMatches: false, issues: [] }).join(" "), /Recalculate attendance/);
  assert.match(payrollAttendanceSummaryBlockers({ status: "LOCKED", approved: true, calculationStatus: "BLOCKED", configurationMatches: true, issues: ["Unresolved attendance exception."] }).join(" "), /Unresolved attendance exception/);
});
