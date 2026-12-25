import test from "node:test";
import assert from "node:assert/strict";
import { aggregateAttendanceDays, calculateAttendanceDay, chargeableMinutes, formatMoney, getAttendanceCalculationConfig, summaryTransitionError } from "./attendance-calculation.ts";

const config = { monthlyFixedSalary: 21000, salaryDivisor: 26, payableWorkingMinutes: 540, breakMinutes: 0, latePolicy: "NONE", earlyDeparturePolicy: "NONE", earlyDepartureEnabled: true, halfDayMinimumMinutes: 240, fullDayMinimumMinutes: 480, overtimeThresholdMinutes: 0, overtimeRequiresApproval: true, weeklyOffPaid: true, blockers: [] };
function input({ checkIn = "11:00", checkOut = "20:00", date = "2026-12-07", exception = false } = {}) {
  return { date, joiningDate: "2026-01-01", lastWorkingDate: null, weeklyOffDay: "SUNDAY", shift: { startTime: "11:00", endTime: "20:00", gracePeriodMinutes: 0 }, attendance: { checkInAt: checkIn ? new Date(`${date}T${checkIn}:00+05:30`) : null, checkOutAt: checkOut ? new Date(`${date}T${checkOut}:00+05:30`) : null, shiftStartTimeSnapshot: "11:00", shiftEndTimeSnapshot: "20:00", shiftGracePeriodMinutesSnapshot: 0 }, hasBlockingException: exception, hasPendingCorrection: false, nowDate: "2026-12-31" };
}

test("configured salary precision gives ₹14.96 for ten chargeable minutes", () => {
  const day = calculateAttendanceDay(input({ checkIn: "11:10" }), config);
  assert.equal(day.actualLateMinutes, 10);
  assert.equal(day.chargeableLateMinutes, 10);
  assert.equal(day.lateDeduction, "14.95726495");
  assert.equal(formatMoney(day.lateDeduction), "14.96");
});

test("early departure and overtime remain separate from approved overtime", () => {
  const early = calculateAttendanceDay(input({ checkOut: "19:45" }), config);
  assert.equal(early.actualEarlyDepartureMinutes, 15);
  assert.equal(formatMoney(early.earlyDepartureDeduction), "22.44");
  const overtime = calculateAttendanceDay(input({ checkOut: "20:30" }), config);
  assert.equal(overtime.actualEarlyDepartureMinutes, 0);
  assert.equal(overtime.potentialOvertimeMinutes, 30);
  assert.equal(overtime.approvedOvertimeMinutes, 0);
});

test("half-day classification prevents overlapping time deductions", () => {
  const partial = calculateAttendanceDay(input({ checkIn: "11:10", checkOut: "16:00" }), config);
  assert.equal(partial.status, "HALF_DAY");
  assert.equal(partial.paidDayContribution, 0.5);
  assert.equal(partial.lateDeduction, null);
  assert.match(partial.exception, /may overlap/);
  const short = calculateAttendanceDay(input({ checkIn: "11:00", checkOut: "14:00" }), config);
  assert.equal(short.status, "SHORT_ATTENDANCE");
  assert.equal(short.paidDayContribution, 0);
});

test("late grace chargeability policies keep actual and chargeable minutes separate", () => {
  assert.equal(chargeableMinutes(10, 5, "NONE"), 10);
  assert.equal(chargeableMinutes(10, 5, "AFTER_GRACE_EXCESS"), 5);
  assert.equal(chargeableMinutes(4, 5, "AFTER_GRACE_FULL"), 0);
  assert.equal(chargeableMinutes(10, 5, "AFTER_GRACE_FULL"), 10);
});

test("missing checkout and pending exceptions do not receive deductions", () => {
  const missing = calculateAttendanceDay(input({ checkIn: "11:10", checkOut: null }), config);
  assert.equal(missing.status, "MISSING_CHECK_OUT");
  assert.equal(missing.grossWorkedMinutes, null);
  assert.equal(missing.lateDeduction, null);
  const blocked = calculateAttendanceDay(input({ exception: true }), config);
  assert.equal(blocked.status, "EXCEPTION");
  assert.equal(blocked.paidDayContribution, null);
});

test("weekly offs, future dates, and employment dates are not classified absent", () => {
  const sunday = calculateAttendanceDay({ ...input({ date: "2026-12-06", checkIn: null, checkOut: null }), attendance: null }, config);
  assert.equal(sunday.status, "WEEKLY_OFF");
  const future = calculateAttendanceDay({ ...input({ date: "2027-01-02", checkIn: null, checkOut: null }), attendance: null }, config);
  assert.equal(future.status, "FUTURE");
  const beforeJoin = calculateAttendanceDay({ ...input({ date: "2025-12-31", checkIn: null, checkOut: null }), attendance: null }, config);
  assert.equal(beforeJoin.status, "NOT_EMPLOYED");
});

test("configured public holidays are not absences and holiday work needs an explicit policy", () => {
  const holidayConfig = { ...config, publicHolidayDates: ["2026-12-07"], publicHolidayPaid: true };
  const holiday = calculateAttendanceDay({ ...input({ date: "2026-12-07", checkIn: null, checkOut: null }), attendance: null }, holidayConfig);
  assert.equal(holiday.status, "PUBLIC_HOLIDAY");
  assert.equal(holiday.paidDayContribution, 1);
  const workedHoliday = calculateAttendanceDay(input({ date: "2026-12-07" }), holidayConfig);
  assert.equal(workedHoliday.status, "BLOCKED");
});

test("monthly totals retain decimal precision and do not double-charge unpaid days", () => {
  const days = Array.from({ length: 24 }, (_, index) => ({ date: `2026-12-${String(index + 1).padStart(2, "0")}`, status: "PRESENT", paidDayContribution: 1, unpaidDayContribution: 0, netWorkedMinutes: 540, scheduledWorkingMinutes: 540, actualLateMinutes: 0, chargeableLateMinutes: 0, actualEarlyDepartureMinutes: 0, chargeableEarlyDepartureMinutes: 0, potentialOvertimeMinutes: 0, approvedOvertimeMinutes: 0, lateDeduction: "0.00000000", earlyDepartureDeduction: "0.00000000", exception: null }));
  days.push({ ...days[0], date: "2026-12-25", status: "PAID_LEAVE", paidDayContribution: 1 });
  days.push({ ...days[0], date: "2026-12-26", status: "UNPAID_LEAVE", paidDayContribution: 0, unpaidDayContribution: 1 });
  const result = aggregateAttendanceDays(days, config);
  assert.equal(result.totals.paidDays, 25);
  assert.equal(formatMoney(result.salary.estimatedEarnedFixedSalary), "20192.31");
  assert.equal(result.salary.totalAttendanceImpact, "0.00000000");
});

test("approved paid and unpaid leave feed the existing paid-day and leave totals", () => {
  const paid = calculateAttendanceDay({ ...input({ checkIn: null, checkOut: null }), attendance: null, leave: { paidDays: 1, unpaidDays: 0 } }, config);
  const unpaid = calculateAttendanceDay({ ...input({ date: "2026-12-08", checkIn: null, checkOut: null }), attendance: null, leave: { paidDays: 0, unpaidDays: 1 } }, config);
  const half = calculateAttendanceDay({ ...input({ date: "2026-12-09", checkIn: null, checkOut: null }), attendance: null, leave: { paidDays: 0.5, unpaidDays: 0 } }, config);
  const result = aggregateAttendanceDays([paid, unpaid, half], config);
  assert.equal(paid.paidDayContribution, 1);
  assert.equal(unpaid.paidDayContribution, 0);
  assert.equal(half.paidDayContribution, 0.5);
  assert.equal(result.counts.paidLeaveDays, 1.5);
  assert.equal(result.counts.unpaidLeaveDays, 1);
  assert.equal(formatMoney(result.salary.estimatedEarnedFixedSalary), "1211.54");
});

test("approved leave never overwrites attendance or creates time deductions", () => {
  const conflict = calculateAttendanceDay({ ...input({ checkIn: "11:15" }), leave: { paidDays: 1, unpaidDays: 0 } }, config);
  assert.equal(conflict.status, "BLOCKED");
  assert.match(conflict.exception, /conflicts with an attendance record/);
  assert.equal(conflict.lateDeduction, null);
});

test("calculation config leaves proposed divisors and durations unresolved", () => {
  const names = ["HRMS_SALARY_DIVISOR", "HRMS_PAYABLE_WORKING_MINUTES", "HRMS_BREAK_MINUTES", "HRMS_LATE_CHARGE_POLICY", "HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED", "HRMS_EARLY_DEPARTURE_CHARGE_POLICY", "HRMS_HALF_DAY_MINIMUM_MINUTES", "HRMS_FULL_DAY_MINIMUM_MINUTES", "HRMS_OVERTIME_THRESHOLD_MINUTES", "HRMS_OVERTIME_REQUIRES_APPROVAL", "HRMS_WEEKLY_OFF_PAID", "HRMS_PUBLIC_HOLIDAYS_JSON", "HRMS_PUBLIC_HOLIDAY_PAID"];
  const prior = names.map((name) => process.env[name]);
  for (const name of names) delete process.env[name];
  try {
    const result = getAttendanceCalculationConfig();
    assert.equal(result.salaryDivisor, null);
    assert.equal(result.payableWorkingMinutes, null);
    assert.ok(result.blockers.some((message) => message.includes("26 is proposed only")));
    assert.ok(result.blockers.some((message) => message.includes("Public holiday dates and pay treatment")));
  } finally {
    names.forEach((name, index) => prior[index] === undefined ? delete process.env[name] : process.env[name] = prior[index]);
  }
});

test("summary lifecycle blocks invalid transitions and blocked calculations", () => {
  assert.equal(summaryTransitionError("CALCULATED", "BLOCKED", "review"), "BLOCKED");
  assert.equal(summaryTransitionError("CALCULATED", "READY", "review"), null);
  assert.equal(summaryTransitionError("CALCULATED", "READY", "approve"), "INVALID_TRANSITION");
  assert.equal(summaryTransitionError("LOCKED", "READY", "approve"), "LOCKED");
  assert.equal(summaryTransitionError("LOCKED", "READY", "reopen"), null);
});
