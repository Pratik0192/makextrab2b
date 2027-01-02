import test from "node:test";
import assert from "node:assert/strict";
import { aggregateAttendanceDays, attendanceConfigurationMatchesSnapshot, attendancePolicyVersionForDate, calculateAttendanceDay, chargeableMinutes, formatMoney, getAttendanceCalculationConfig, summaryTransitionError } from "./attendance-calculation.ts";
import { monthlyWorkingDayPolicy } from "./monthly-working-days.ts";
import { automaticCheckoutEligibility, canReconcileAutomaticCheckout, scheduledShiftEnd } from "./automatic-checkout-policy.ts";

const config = { monthlyFixedSalary: 21000, salaryDivisor: 26, payableWorkingMinutes: 540, breakMinutes: 0, latePolicy: "NONE", earlyDeparturePolicy: "NONE", earlyDepartureEnabled: true, partialDayTimeDeductionPolicy: "BLOCK", halfDayMinimumMinutes: 240, fullDayMinimumMinutes: 480, overtimeThresholdMinutes: 0, overtimeRequiresApproval: true, weeklyOffPaid: true, blockers: [] };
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

test("zero-payable days retain actual minutes but never add time deductions", () => {
  const short = input({ date: "2026-12-21", checkIn: "19:51", checkOut: "19:54" });
  short.attendance.checkInAt = new Date("2026-12-21T19:51:18+05:30");
  short.attendance.checkOutAt = new Date("2026-12-21T19:54:08+05:30");
  const day = calculateAttendanceDay(short, config);
  assert.equal(day.status, "SHORT_ATTENDANCE");
  assert.equal(day.paidDayContribution, 0);
  assert.equal(day.grossWorkedMinutes, 2);
  assert.ok(day.actualLateMinutes > 0);
  assert.ok(day.actualEarlyDepartureMinutes > 0);
  assert.equal(day.lateDeduction, "0.00000000");
  assert.equal(day.earlyDepartureDeduction, "0.00000000");
  assert.equal(day.exception, null);
});

test("configured no-additional-deduction policy applies to half-days", () => {
  const partial = calculateAttendanceDay(input({ checkIn: "11:10", checkOut: "16:00" }), { ...config, partialDayTimeDeductionPolicy: "NO_ADDITIONAL_TIME_DEDUCTIONS" });
  assert.equal(partial.status, "HALF_DAY");
  assert.equal(partial.paidDayContribution, 0.5);
  assert.ok(partial.actualLateMinutes > 0);
  assert.equal(partial.lateDeduction, "0.00000000");
  assert.equal(partial.earlyDepartureDeduction, "0.00000000");
  assert.equal(partial.exception, null);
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

test("weekly-off attendance requires a reviewed outcome and only confirmed accidental attendance is treated as weekly off", () => {
  const weeklyOffAttendance = input({ date: "2026-12-13", checkIn: "16:34", checkOut: null });
  weeklyOffAttendance.attendance.shiftStartTimeSnapshot = null;
  weeklyOffAttendance.attendance.shiftEndTimeSnapshot = null;
  weeklyOffAttendance.attendance.shiftGracePeriodMinutesSnapshot = null;
  const unreviewed = calculateAttendanceDay(weeklyOffAttendance, config);
  assert.equal(unreviewed.status, "BLOCKED");
  assert.match(unreviewed.exception, /Confirm accidental attendance/);
  const accidental = calculateAttendanceDay({ ...weeklyOffAttendance, weeklyOffAttendanceOutcome: "ACCIDENTAL_NO_WORK" }, config);
  assert.equal(accidental.status, "WEEKLY_OFF");
  assert.equal(accidental.paidDayContribution, 0);
  assert.equal(accidental.unpaidDayContribution, 0);
  assert.equal(accidental.actualCheckInAt, weeklyOffAttendance.attendance.checkInAt.toISOString());
  const actualWork = calculateAttendanceDay({ ...weeklyOffAttendance, weeklyOffAttendanceOutcome: "ACTUAL_WORK" }, config);
  assert.equal(actualWork.status, "BLOCKED");
  assert.match(actualWork.exception, /approved weekly-off work and compensation policy/);
});

test("weekly offs never contribute payable or unpaid days, including overlapping paid leave and accidental check-ins", () => {
  const sundayInput = { ...input({ date: "2026-12-20", checkIn: null, checkOut: null }), attendance: null, leave: { paidDays: 1, unpaidDays: 0 } };
  const sunday = calculateAttendanceDay(sundayInput, { ...config, weeklyOffPaid: true });
  assert.equal(sunday.status, "WEEKLY_OFF");
  assert.equal(sunday.paidDayContribution, 0);
  assert.equal(sunday.unpaidDayContribution, 0);
  assert.equal(sunday.approvedPaidLeaveDays, 0);
  assert.equal(sunday.exception, null);
  const actual = calculateAttendanceDay({ ...input({ date: "2026-12-20", checkOut: null }), weeklyOffAttendanceOutcome: "ACCIDENTAL_NO_WORK" }, config);
  assert.equal(actual.status, "WEEKLY_OFF");
  assert.equal(actual.paidDayContribution, 0);
  assert.equal(actual.lateDeduction, null);
  assert.equal(actual.earlyDepartureDeduction, null);
});

test("an independent unresolved exception still blocks a confirmed accidental weekly-off check-in", () => {
  const attendance = input({ date: "2026-12-20", checkIn: "00:11", checkOut: null });
  attendance.weeklyOffAttendanceOutcome = "ACCIDENTAL_NO_WORK";
  attendance.hasBlockingException = true;
  const day = calculateAttendanceDay(attendance, config);
  assert.equal(day.status, "EXCEPTION");
  assert.match(day.exception, /Unresolved attendance exception/);
  assert.equal(day.actualCheckInAt, attendance.attendance.checkInAt.toISOString());
});

test("missing shift snapshots on normal working days continue to block calculation", () => {
  const workingDay = input({ date: "2026-12-14" });
  workingDay.attendance.shiftStartTimeSnapshot = null;
  workingDay.attendance.shiftEndTimeSnapshot = null;
  workingDay.attendance.shiftGracePeriodMinutesSnapshot = null;
  const day = calculateAttendanceDay(workingDay, config);
  assert.equal(day.status, "BLOCKED");
  assert.equal(day.exception, "Attendance row has no saved shift schedule snapshot.");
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

test("each full divisor's completed month earns exactly the configured fixed salary", () => {
  for (const divisor of [24, 25, 26, 27, 28]) {
    const days = Array.from({ length: divisor }, (_, index) => ({ date: `2026-01-${String(index + 1).padStart(2, "0")}`, status: "PRESENT", paidDayContribution: 1, unpaidDayContribution: 0, netWorkedMinutes: 540, scheduledWorkingMinutes: 540, actualLateMinutes: 0, chargeableLateMinutes: 0, actualEarlyDepartureMinutes: 0, chargeableEarlyDepartureMinutes: 0, potentialOvertimeMinutes: 0, approvedOvertimeMinutes: 0, lateDeduction: "0.00000000", earlyDepartureDeduction: "0.00000000", exception: null }));
    const result = aggregateAttendanceDays(days, { ...config, salaryDivisor: divisor });
    assert.equal(result.salary.estimatedEarnedFixedSalary, "21000.00000000", `divisor ${divisor}`);
  }
});

test("zero payable days and zero earned salary remain review eligible when there are no blockers", () => {
  const monthConfig = { ...config, salaryDivisor: 27 };
  const days = Array.from({ length: 31 }, (_, index) => {
    const date = `2026-12-${String(index + 1).padStart(2, "0")}`;
    return calculateAttendanceDay({ ...input({ date }), attendance: null }, monthConfig);
  });
  const result = aggregateAttendanceDays(days, monthConfig);
  assert.equal(result.totals.paidDays, 0);
  assert.equal(result.salary.estimatedEarnedFixedSalary, "0.00000000");
  assert.deepEqual(result.blockers, []);
  assert.equal(summaryTransitionError("CALCULATED", "READY", "review"), null);
});

test("late deductions use the dynamic month divisor", () => {
  const day = calculateAttendanceDay(input({ checkIn: "11:10" }), { ...config, salaryDivisor: 27 });
  assert.equal(formatMoney(day.lateDeduction), "14.40");
});

test("automatic-checkout policy treats a verified late check-in as one day and deducts only chargeable minutes", () => {
  const dayInput = input({ date: "2026-12-07", checkIn: "11:40", checkOut: "20:00" });
  dayInput.weeklyOffDay = "SUNDAY";
  dayInput.shift.gracePeriodMinutes = 30;
  dayInput.attendance.shiftGracePeriodMinutesSnapshot = 30;
  dayInput.attendance.checkOutAt = new Date("2026-12-07T20:00:00+05:30");
  dayInput.attendance.checkoutSource = "SYSTEM_AUTO_CHECKOUT";
  dayInput.policyVersion = "CHECK_IN_LATE_DEDUCTION_V1";
  const revised = calculateAttendanceDay(dayInput, { ...config, salaryDivisor: 27, latePolicy: "AFTER_GRACE_EXCESS" });
  assert.equal(revised.status, "LATE");
  assert.equal(revised.actualLateMinutes, 40);
  assert.equal(revised.chargeableLateMinutes, 10);
  assert.equal(revised.paidDayContribution, 1);
  assert.equal(formatMoney(revised.lateDeduction), "14.40");
  assert.equal(revised.earlyDepartureDeduction, "0.00000000");
  assert.equal(revised.potentialOvertimeMinutes, null);
  assert.equal(revised.checkoutSource, "SYSTEM_AUTO_CHECKOUT");
  const totals = aggregateAttendanceDays([revised], { ...config, salaryDivisor: 27 });
  assert.equal(totals.counts.presentDays, 1);
  assert.equal(totals.totals.paidDays, 1);
});

test("automatic policy grace boundary and per-minute deduction examples follow the dynamic divisor", () => {
  const cases = [["11:00", 0, "0.00"], ["11:30", 30, "0.00"], ["11:31", 31, "1.44"], ["12:00", 60, "43.21"]];
  for (const [checkIn, expectedLate, expectedDeduction] of cases) {
    const dayInput = input({ date: "2026-12-07", checkIn, checkOut: "20:00" });
    dayInput.attendance.shiftGracePeriodMinutesSnapshot = 30;
    dayInput.policyVersion = "CHECK_IN_LATE_DEDUCTION_V1";
    const day = calculateAttendanceDay(dayInput, { ...config, salaryDivisor: 27, latePolicy: "AFTER_GRACE_EXCESS" });
    assert.equal(day.actualLateMinutes, expectedLate);
    assert.equal(formatMoney(day.lateDeduction), expectedDeduction);
    assert.equal(day.paidDayContribution, 1);
  }
});

test("automatic policy does not classify a current unfinished shift as absent or block it", () => {
  const noCheckin = { ...input({ date: "2026-12-07", checkIn: null, checkOut: null }), attendance: null, policyVersion: "CHECK_IN_LATE_DEDUCTION_V1", nowDate: "2026-12-07", nowAt: new Date("2026-12-07T16:00:00+05:30") };
  const missingCheckout = { ...input({ date: "2026-12-07", checkIn: "11:40", checkOut: null }), policyVersion: "CHECK_IN_LATE_DEDUCTION_V1", nowDate: "2026-12-07", nowAt: new Date("2026-12-07T16:00:00+05:30") };
  assert.equal(calculateAttendanceDay(noCheckin, { ...config, salaryDivisor: 27 }).status, "IN_PROGRESS");
  assert.equal(calculateAttendanceDay(missingCheckout, { ...config, salaryDivisor: 27 }).status, "IN_PROGRESS");
  assert.equal(calculateAttendanceDay(missingCheckout, { ...config, salaryDivisor: 27 }).exception, null);
  const missed = calculateAttendanceDay({ ...missingCheckout, nowAt: new Date("2026-12-08T08:31:00+05:30") }, { ...config, salaryDivisor: 27 });
  assert.match(missed.exception, /automatic checkout has not been reconciled/);
  const absent = calculateAttendanceDay({ ...noCheckin, nowAt: new Date("2026-12-07T20:01:00+05:30") }, { ...config, salaryDivisor: 27 });
  assert.equal(absent.status, "ABSENT");
  assert.equal(absent.paidDayContribution, 0);
});

test("automatic checkout uses saved Asia/Kolkata shift end including overnight shifts", () => {
  const end = scheduledShiftEnd("2026-12-07", "11:00", "20:00");
  assert.equal(end.toISOString(), "2026-12-07T14:30:00.000Z");
  const overnightEnd = scheduledShiftEnd("2026-12-07", "21:00", "05:00");
  assert.equal(overnightEnd.toISOString(), "2026-12-07T23:30:00.000Z");
});

test("automatic checkout eligibility requires check-in, saved schedule and no unresolved review work", () => {
  const base = { date: "2026-12-07", checkInAt: new Date("2026-12-07T11:00:00+05:30"), shiftStartTime: "11:00", shiftEndTime: "20:00", now: new Date("2026-12-07T20:05:00+05:30"), isWeeklyOff: false, hasUnresolvedException: false, hasPendingCorrection: false };
  assert.equal(automaticCheckoutEligibility(base).due, true);
  assert.equal(automaticCheckoutEligibility({ ...base, now: new Date("2026-12-07T19:59:00+05:30") }).reason, "SHIFT_NOT_ENDED");
  assert.equal(automaticCheckoutEligibility({ ...base, hasUnresolvedException: true }).reason, "UNRESOLVED_EXCEPTION");
  assert.equal(automaticCheckoutEligibility({ ...base, hasPendingCorrection: true }).reason, "PENDING_CORRECTION");
  assert.equal(automaticCheckoutEligibility({ ...base, isWeeklyOff: true }).reason, "WEEKLY_OFF_OUTCOME_REQUIRED");
  assert.equal(automaticCheckoutEligibility({ ...base, shiftEndTime: null }).reason, "MISSING_SHIFT_SNAPSHOT");
  assert.equal(automaticCheckoutEligibility({ ...base, checkInAt: null }).reason, "NO_CHECK_IN");
  assert.equal(canReconcileAutomaticCheckout({ summaryStatus: "LOCKED", payrollFinalised: false }), false);
  assert.equal(canReconcileAutomaticCheckout({ summaryStatus: "CALCULATED", payrollFinalised: true }), false);
  assert.equal(canReconcileAutomaticCheckout({ summaryStatus: "CALCULATED", payrollFinalised: false }), true);
});

test("prospective policy date is versioned and obsolete duration or overtime settings do not block new policy", () => {
  const names = ["HRMS_ATTENDANCE_POLICY_MODE", "HRMS_ATTENDANCE_POLICY_EFFECTIVE_FROM", "HRMS_PAYABLE_WORKING_MINUTES", "HRMS_LATE_CHARGE_POLICY", "HRMS_BREAK_MINUTES", "HRMS_EARLY_DEPARTURE_CHARGE_POLICY", "HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED", "HRMS_HALF_DAY_MINIMUM_MINUTES", "HRMS_FULL_DAY_MINIMUM_MINUTES", "HRMS_OVERTIME_THRESHOLD_MINUTES", "HRMS_OVERTIME_REQUIRES_APPROVAL", "HRMS_PUBLIC_HOLIDAYS_JSON", "HRMS_PUBLIC_HOLIDAY_PAID"];
  const prior = names.map((name) => process.env[name]);
  try {
    process.env.HRMS_ATTENDANCE_POLICY_MODE = "CHECK_IN_AUTO_CHECKOUT";
    process.env.HRMS_ATTENDANCE_POLICY_EFFECTIVE_FROM = "2027-01-01";
    process.env.HRMS_PAYABLE_WORKING_MINUTES = "540";
    process.env.HRMS_LATE_CHARGE_POLICY = "AFTER_GRACE_EXCESS";
    process.env.HRMS_PUBLIC_HOLIDAYS_JSON = "[]";
    process.env.HRMS_PUBLIC_HOLIDAY_PAID = "true";
    for (const name of names.slice(4, 11)) delete process.env[name];
    assert.equal(attendancePolicyVersionForDate("2026-12-31"), "LEGACY_DURATION_V1");
    assert.equal(attendancePolicyVersionForDate("2027-01-01"), "CHECK_IN_LATE_DEDUCTION_V1");
    const settings = getAttendanceCalculationConfig();
    assert.equal(settings.blockers.some((message) => /break|half-day|full-day|early-departure|overtime/i.test(message)), false);
  } finally {
    names.forEach((name, index) => prior[index] === undefined ? delete process.env[name] : process.env[name] = prior[index]);
  }
});

test("December 2026 MXT-EMP-002 scenario uses 27 days, zero weekly-off pay, and one paid-leave day", () => {
  const month = "2026-12";
  const policy = monthlyWorkingDayPolicy({ month, joiningDate: "2026-12-10", lastWorkingDate: null, history: [{ effectiveDate: "2026-12-10", previousWeeklyOffDay: null, newWeeklyOffDay: "SUNDAY" }] });
  assert.equal(policy.salaryDivisor, 27);
  assert.equal(policy.applicableWeeklyOffDays, 4);
  const employeeConfig = { ...config, salaryDivisor: policy.salaryDivisor };
  const days = [];
  for (const date of Object.keys(policy.weeklyOffByDate)) {
    const weeklyOffDay = policy.weeklyOffByDate[date];
    let dayInput = { ...input({ date, checkIn: null, checkOut: null }), weeklyOffDay, attendance: null };
    if (date === "2026-12-13") {
      dayInput = { ...input({ date, checkIn: "16:34", checkOut: null }), weeklyOffDay, weeklyOffAttendanceOutcome: "ACCIDENTAL_NO_WORK" };
      dayInput.attendance.shiftStartTimeSnapshot = null;
      dayInput.attendance.shiftEndTimeSnapshot = null;
      dayInput.attendance.shiftGracePeriodMinutesSnapshot = null;
    } else if (date === "2026-12-21") {
      dayInput = { ...input({ date, checkIn: "19:51", checkOut: "19:54" }), weeklyOffDay };
    } else if (date === "2026-12-28") {
      dayInput.leave = { paidDays: 1, unpaidDays: 0 };
    }
    days.push(calculateAttendanceDay(dayInput, employeeConfig));
  }
  const result = aggregateAttendanceDays(days, employeeConfig);
  assert.equal(result.counts.presentDays, 0);
  assert.equal(result.counts.weeklyOffs, 4);
  assert.equal(result.totals.paidDays, 1);
  assert.equal(result.salary.estimatedEarnedFixedSalary, "777.77777777");
  assert.equal(formatMoney(result.salary.estimatedEarnedFixedSalary), "777.78");
  assert.equal(result.salary.totalAttendanceImpact, "0.00000000");
  assert.equal(days.find((day) => day.date === "2026-12-13")?.paidDayContribution, 0);
  assert.equal(days.find((day) => day.date === "2026-12-21")?.paidDayContribution, 0);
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

test("legacy fixed-divisor and weekly-off-paid environment values do not influence the active policy", () => {
  const names = ["HRMS_SALARY_DIVISOR", "HRMS_PAYABLE_WORKING_MINUTES", "HRMS_BREAK_MINUTES", "HRMS_LATE_CHARGE_POLICY", "HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED", "HRMS_EARLY_DEPARTURE_CHARGE_POLICY", "HRMS_PARTIAL_DAY_TIME_DEDUCTION_POLICY", "HRMS_HALF_DAY_MINIMUM_MINUTES", "HRMS_FULL_DAY_MINIMUM_MINUTES", "HRMS_OVERTIME_THRESHOLD_MINUTES", "HRMS_OVERTIME_REQUIRES_APPROVAL", "HRMS_WEEKLY_OFF_PAID", "HRMS_PUBLIC_HOLIDAYS_JSON", "HRMS_PUBLIC_HOLIDAY_PAID"];
  const prior = names.map((name) => process.env[name]);
  for (const name of names) delete process.env[name];
  try {
    process.env.HRMS_SALARY_DIVISOR = "26";
    process.env.HRMS_WEEKLY_OFF_PAID = "true";
    const result = getAttendanceCalculationConfig();
    assert.equal(result.salaryDivisor, null);
    assert.equal(result.weeklyOffPaid, false);
    assert.equal(result.salaryPolicyVersion, "MONTHLY_CALENDAR_WEEKLY_OFFS_V1");
    assert.equal(result.payableWorkingMinutes, null);
    assert.equal(result.partialDayTimeDeductionPolicy, "BLOCK");
    assert.ok(!result.blockers.some((message) => message.toLowerCase().includes("salary divisor")));
    assert.ok(result.blockers.some((message) => message.includes("Public holiday dates and pay treatment")));
    process.env.HRMS_PARTIAL_DAY_TIME_DEDUCTION_POLICY = "NO_ADDITIONAL_TIME_DEDUCTIONS";
    assert.equal(getAttendanceCalculationConfig().partialDayTimeDeductionPolicy, "NO_ADDITIONAL_TIME_DEDUCTIONS");
    process.env.HRMS_PARTIAL_DAY_TIME_DEDUCTION_POLICY = "UNAPPROVED_POLICY";
    assert.throws(() => getAttendanceCalculationConfig(), /HRMS_PARTIAL_DAY_TIME_DEDUCTION_POLICY must be BLOCK or NO_ADDITIONAL_TIME_DEDUCTIONS/);
  } finally {
    names.forEach((name, index) => prior[index] === undefined ? delete process.env[name] : process.env[name] = prior[index]);
  }
});

test("month-specific divisor metadata matches the active policy while legacy snapshots require recalculation", () => {
  const active = { monthlyFixedSalary: 21000, salaryDivisor: null, salaryPolicyVersion: "MONTHLY_CALENDAR_WEEKLY_OFFS_V1", payableWorkingMinutes: 540, breakMinutes: 0, latePolicy: "NONE", earlyDeparturePolicy: "NONE", earlyDepartureEnabled: true, partialDayTimeDeductionPolicy: "BLOCK", halfDayMinimumMinutes: 240, fullDayMinimumMinutes: 480, overtimeThresholdMinutes: 0, overtimeRequiresApproval: true, weeklyOffPaid: false, publicHolidayDates: [], publicHolidayPaid: true, blockers: [] };
  assert.equal(attendanceConfigurationMatchesSnapshot({ ...active, salaryDivisor: 27, salaryPolicy: { selectedMonth: "2026-12", salaryDivisor: 27 } }, active), true);
  assert.equal(attendanceConfigurationMatchesSnapshot({ ...active, salaryDivisor: 26, salaryPolicyVersion: undefined, weeklyOffPaid: true }, active), false);
});

test("summary lifecycle blocks invalid transitions and blocked calculations", () => {
  assert.equal(summaryTransitionError("CALCULATED", "BLOCKED", "review"), "BLOCKED");
  assert.equal(summaryTransitionError("CALCULATED", "READY", "review"), null);
  assert.equal(summaryTransitionError("CALCULATED", "READY", "approve"), null);
  assert.equal(summaryTransitionError("CALCULATED", "BLOCKED", "approve"), "BLOCKED");
  assert.equal(summaryTransitionError("LOCKED", "READY", "approve"), "LOCKED");
  assert.equal(summaryTransitionError("LOCKED", "READY", "reopen"), null);
  assert.equal(summaryTransitionError("REVIEWED", "READY", "approve"), null);
  assert.equal(summaryTransitionError("APPROVED", "READY", "approve"), "INVALID_TRANSITION");
  assert.equal(summaryTransitionError("APPROVED", "READY", "lock"), null);
  assert.equal(summaryTransitionError("LOCKED", "READY", "lock"), "LOCKED");
});
