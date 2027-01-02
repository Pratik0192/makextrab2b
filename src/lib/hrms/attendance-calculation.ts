import { getFixedMonthlySalary } from "./config.ts";
import { MONTHLY_SALARY_POLICY_VERSION } from "./monthly-working-days.ts";

export type ChargePolicy = "NONE" | "AFTER_GRACE_EXCESS" | "AFTER_GRACE_FULL";
export type PartialDayTimeDeductionPolicy = "BLOCK" | "NO_ADDITIONAL_TIME_DEDUCTIONS";
export type AttendancePolicyVersion = "LEGACY_DURATION_V1" | "CHECK_IN_LATE_DEDUCTION_V1";
export type AttendancePolicyMode = "LEGACY_MANUAL_CHECKOUT" | "CHECK_IN_AUTO_CHECKOUT";
export type SummaryAction = "review" | "approve" | "lock" | "reopen";
export function summaryTransitionError(status: string, calculationStatus: string, action: SummaryAction): string | null {
  if (status === "LOCKED" && action !== "reopen") return "LOCKED";
  if (action === "review" && status !== "CALCULATED") return "INVALID_TRANSITION";
  if (action === "approve" && status !== "CALCULATED" && status !== "REVIEWED") return "INVALID_TRANSITION";
  if (action === "lock" && status !== "APPROVED") return "INVALID_TRANSITION";
  if (action === "reopen" && status !== "APPROVED" && status !== "LOCKED") return "INVALID_TRANSITION";
  if ((action === "review" || action === "approve") && calculationStatus !== "READY") return "BLOCKED";
  return null;
}
export type AttendanceCalculationConfig = {
  monthlyFixedSalary: number | null;
  salaryDivisor: number | null;
  salaryPolicyVersion: string;
  payableWorkingMinutes: number | null;
  breakMinutes: number | null;
  latePolicy: ChargePolicy | null;
  earlyDeparturePolicy: ChargePolicy | null;
  earlyDepartureEnabled: boolean | null;
  partialDayTimeDeductionPolicy: PartialDayTimeDeductionPolicy;
  halfDayMinimumMinutes: number | null;
  fullDayMinimumMinutes: number | null;
  overtimeThresholdMinutes: number | null;
  overtimeRequiresApproval: boolean | null;
  weeklyOffPaid: boolean;
  publicHolidayDates: string[] | null;
  publicHolidayPaid: boolean | null;
  policyMode?: AttendancePolicyMode;
  policyEffectiveFrom?: string | null;
  legacyDurationConfigurationAvailable?: boolean;
  blockers: string[];
};

const integerSetting = (name: string, min: number, max: number): number | null => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return null;
  if (!/^\d+$/.test(raw.trim())) throw new Error(`${name} must be a whole number.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}.`);
  return value;
};

const booleanSetting = (name: string): boolean | null => {
  const value = process.env[name]?.trim().toLowerCase();
  if (value === undefined || value === "") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`${name} must be true or false.`);
};

const chargePolicy = (name: string): ChargePolicy | null => {
  const value = process.env[name]?.trim().toUpperCase();
  if (!value) return null;
  if (value === "NONE" || value === "AFTER_GRACE_EXCESS" || value === "AFTER_GRACE_FULL") return value;
  throw new Error(`${name} must be NONE, AFTER_GRACE_EXCESS, or AFTER_GRACE_FULL.`);
};

const partialDayTimeDeductionPolicy = (): PartialDayTimeDeductionPolicy => {
  const value = process.env.HRMS_PARTIAL_DAY_TIME_DEDUCTION_POLICY?.trim().toUpperCase();
  if (!value || value === "BLOCK") return "BLOCK";
  if (value === "NO_ADDITIONAL_TIME_DEDUCTIONS") return value;
  throw new Error("HRMS_PARTIAL_DAY_TIME_DEDUCTION_POLICY must be BLOCK or NO_ADDITIONAL_TIME_DEDUCTIONS.");
};

const holidayDates = (): string[] | null => {
  const raw = process.env.HRMS_PUBLIC_HOLIDAYS_JSON;
  if (raw === undefined || raw.trim() === "") return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error("HRMS_PUBLIC_HOLIDAYS_JSON must be a JSON array of YYYY-MM-DD dates."); }
  if (!Array.isArray(value) || value.some((date) => typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)) throw new Error("HRMS_PUBLIC_HOLIDAYS_JSON must be a JSON array of valid YYYY-MM-DD dates.");
  return [...new Set(value as string[])].sort();
};

export function getAttendanceCalculationConfig(): AttendanceCalculationConfig {
  const blockers: string[] = [];
  const policyModeValue = process.env.HRMS_ATTENDANCE_POLICY_MODE?.trim().toUpperCase() || "LEGACY_MANUAL_CHECKOUT";
  if (policyModeValue !== "LEGACY_MANUAL_CHECKOUT" && policyModeValue !== "CHECK_IN_AUTO_CHECKOUT") throw new Error("HRMS_ATTENDANCE_POLICY_MODE must be LEGACY_MANUAL_CHECKOUT or CHECK_IN_AUTO_CHECKOUT.");
  const policyMode = policyModeValue as AttendancePolicyMode;
  const policyEffectiveFrom = process.env.HRMS_ATTENDANCE_POLICY_EFFECTIVE_FROM?.trim() || null;
  const effectiveDate = policyEffectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(policyEffectiveFrom) ? new Date(`${policyEffectiveFrom}T00:00:00.000Z`) : null;
  if (policyMode === "CHECK_IN_AUTO_CHECKOUT" && (!effectiveDate || Number.isNaN(effectiveDate.getTime()) || effectiveDate.toISOString().slice(0, 10) !== policyEffectiveFrom)) throw new Error("HRMS_ATTENDANCE_POLICY_EFFECTIVE_FROM must be a valid YYYY-MM-DD date when automatic checkout policy is enabled.");
  let monthlyFixedSalary: number | null = null;
  try { monthlyFixedSalary = getFixedMonthlySalary(); } catch { blockers.push("HRMS_FIXED_MONTHLY_SALARY is missing or invalid."); }
  // The active salary divisor is month and employee schedule specific. Keep
  // this compatibility field null so an old environment variable cannot win.
  const salaryDivisor = null;
  const payableWorkingMinutes = integerSetting("HRMS_PAYABLE_WORKING_MINUTES", 1, 1440);
  const revised = policyMode === "CHECK_IN_AUTO_CHECKOUT";
  const optionalLegacy = <T,>(read: () => T): T | null => { try { return read(); } catch { return null; } };
  // Duration, early-departure and overtime settings are legacy-only. They are
  // deliberately not parsed or required while the confirmed revised policy is
  // active, but remain available for historical rows carrying the legacy version.
  const breakMinutes = revised ? optionalLegacy(() => integerSetting("HRMS_BREAK_MINUTES", 0, 720)) : integerSetting("HRMS_BREAK_MINUTES", 0, 720);
  const latePolicy = chargePolicy("HRMS_LATE_CHARGE_POLICY");
  const earlyDeparturePolicy = revised ? optionalLegacy(() => chargePolicy("HRMS_EARLY_DEPARTURE_CHARGE_POLICY")) : chargePolicy("HRMS_EARLY_DEPARTURE_CHARGE_POLICY");
  const earlyDepartureEnabled = revised ? optionalLegacy(() => booleanSetting("HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED")) : booleanSetting("HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED");
  const partialDayPolicy = revised ? (optionalLegacy(() => partialDayTimeDeductionPolicy()) ?? "NO_ADDITIONAL_TIME_DEDUCTIONS") : partialDayTimeDeductionPolicy();
  const halfDayMinimumMinutes = revised ? optionalLegacy(() => integerSetting("HRMS_HALF_DAY_MINIMUM_MINUTES", 1, 1440)) : integerSetting("HRMS_HALF_DAY_MINIMUM_MINUTES", 1, 1440);
  const fullDayMinimumMinutes = revised ? optionalLegacy(() => integerSetting("HRMS_FULL_DAY_MINIMUM_MINUTES", 1, 1440)) : integerSetting("HRMS_FULL_DAY_MINIMUM_MINUTES", 1, 1440);
  const overtimeThresholdMinutes = revised ? optionalLegacy(() => integerSetting("HRMS_OVERTIME_THRESHOLD_MINUTES", 0, 1440)) : integerSetting("HRMS_OVERTIME_THRESHOLD_MINUTES", 0, 1440);
  const overtimeRequiresApproval = revised ? optionalLegacy(() => booleanSetting("HRMS_OVERTIME_REQUIRES_APPROVAL")) : booleanSetting("HRMS_OVERTIME_REQUIRES_APPROVAL");
  // Weekly offs are excluded from payable salary days by the approved policy.
  const weeklyOffPaid = false;
  const publicHolidayDates = holidayDates();
  const publicHolidayPaid = booleanSetting("HRMS_PUBLIC_HOLIDAY_PAID");
  if (payableWorkingMinutes === null) blockers.push("Payable working minutes require company configuration (540 is proposed only).");
  if (latePolicy === null || (revised && latePolicy !== "AFTER_GRACE_EXCESS")) blockers.push(revised ? "HRMS_LATE_CHARGE_POLICY must be AFTER_GRACE_EXCESS for the automatic-checkout attendance policy." : "Late-arrival grace and chargeability policy require company configuration.");
  if (!revised && breakMinutes === null) blockers.push("Break duration and treatment require company configuration.");
  if (!revised && (earlyDepartureEnabled === null || earlyDeparturePolicy === null)) blockers.push("Early-departure deduction policy requires company configuration.");
  if (!revised && (halfDayMinimumMinutes === null || fullDayMinimumMinutes === null || (halfDayMinimumMinutes !== null && fullDayMinimumMinutes !== null && fullDayMinimumMinutes < halfDayMinimumMinutes))) blockers.push("Half-day and full-day duration thresholds require valid company configuration.");
  if (!revised && (overtimeThresholdMinutes === null || overtimeRequiresApproval === null)) blockers.push("Overtime threshold and approval policy require company configuration.");
  if (publicHolidayDates === null || publicHolidayPaid === null) blockers.push("Public holiday dates and pay treatment require company configuration.");
  const legacyDurationConfigurationAvailable = breakMinutes !== null && latePolicy !== null && earlyDeparturePolicy !== null && earlyDepartureEnabled !== null && halfDayMinimumMinutes !== null && fullDayMinimumMinutes !== null && fullDayMinimumMinutes >= halfDayMinimumMinutes && overtimeThresholdMinutes !== null && overtimeRequiresApproval !== null;
  return { monthlyFixedSalary, salaryDivisor, salaryPolicyVersion: MONTHLY_SALARY_POLICY_VERSION, payableWorkingMinutes, breakMinutes, latePolicy, earlyDeparturePolicy, earlyDepartureEnabled, partialDayTimeDeductionPolicy: partialDayPolicy, halfDayMinimumMinutes, fullDayMinimumMinutes, overtimeThresholdMinutes, overtimeRequiresApproval, weeklyOffPaid, publicHolidayDates, publicHolidayPaid, policyMode, policyEffectiveFrom, legacyDurationConfigurationAvailable, blockers };
}

export function attendancePolicyVersionForDate(date: string): AttendancePolicyVersion {
  const config = getAttendanceCalculationConfig();
  return config.policyMode === "CHECK_IN_AUTO_CHECKOUT" && config.policyEffectiveFrom && date >= config.policyEffectiveFrom
    ? "CHECK_IN_LATE_DEDUCTION_V1"
    : "LEGACY_DURATION_V1";
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export function attendanceConfigurationMatchesSnapshot(snapshot: unknown, active: AttendanceCalculationConfig) {
  const comparable = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const fields = { ...(value as Record<string, unknown>) };
    delete fields.salaryDivisor;
    delete fields.salaryPolicy;
    delete fields.monthlySchedule;
    return fields;
  };
  return stableJson(comparable(snapshot)) === stableJson(comparable(active));
}

export function elapsedWholeMinutes(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 60_000);
}

export function chargeableMinutes(actual: number, grace: number, policy: ChargePolicy): number {
  if (policy === "NONE") return actual;
  if (policy === "AFTER_GRACE_EXCESS") return Math.max(0, actual - grace);
  return actual > grace ? actual : 0;
}

export function indiaLocalInstant(date: string, time: string, nextDay = false): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  return new Date(Date.UTC(year, month - 1, day + (nextDay ? 1 : 0), hour, minute) - 330 * 60_000);
}

export function fixedPrecisionRate(monthlySalary: number, divisor: number, payableMinutes: number): string {
  return String(Math.floor(Math.round(monthlySalary * 100) * 1_000_000 / (divisor * payableMinutes)));
}

export function decimalFromScaledInteger(value: number, scale = 100_000_000): string {
  const negative = value < 0;
  const absolute = Math.abs(Math.trunc(value));
  const whole = Math.floor(absolute / scale);
  const fractional = String(absolute % scale).padStart(8, "0");
  return `${negative ? "-" : ""}${whole}.${fractional}`;
}

export function calculateDeduction(monthlySalary: number, divisor: number, payableMinutes: number, minutes: number): string {
  const salaryCents = Math.round(monthlySalary * 100);
  const scaledDeduction = Math.floor(salaryCents * 1_000_000 * minutes / (divisor * payableMinutes));
  return decimalFromScaledInteger(scaledDeduction);
}

export function formatMoneyFromScaled(value: number): string {
  const cents = Math.floor((value + 500_000) / 1_000_000);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

export function formatMoney(value: string): string {
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
  let scaled = Number(whole) * 100_000_000 + Number(fraction.padEnd(8, "0").slice(0, 8));
  if (negative) scaled = -scaled;
  const sign = scaled < 0 ? "-" : "";
  const absolute = Math.abs(scaled);
  const cents = Math.floor((absolute + 500_000) / 1_000_000);
  return `${sign}${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

export type AttendanceDayInput = {
  date: string;
  joiningDate: string;
  lastWorkingDate: string | null;
  weeklyOffDay: string | null;
  shift: { startTime: string; endTime: string; gracePeriodMinutes: number } | null;
  attendance: { checkInAt: Date | null; checkOutAt: Date | null; shiftStartTimeSnapshot: string | null; shiftEndTimeSnapshot: string | null; shiftGracePeriodMinutesSnapshot: number | null; checkoutSource?: string | null; automaticCheckoutProcessedAt?: Date | null } | null;
  policyVersion?: AttendancePolicyVersion | null;
  hasBlockingException: boolean;
  hasPendingCorrection: boolean;
  weeklyOffAttendanceOutcome?: "ACCIDENTAL_NO_WORK" | "ACTUAL_WORK" | null;
  leave?: { paidDays: number; unpaidDays: number; resolution?: "ATTENDANCE_PREVAILS" | "LEAVE_PREVAILS" } | null;
  nowDate: string;
  nowAt?: Date;
};

export type DailyCalculation = {
  date: string;
  status: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  actualCheckInAt: string | null;
  actualCheckOutAt: string | null;
  policyVersion: AttendancePolicyVersion | null;
  checkoutSource: string | null;
  automaticCheckoutProcessedAt: string | null;
  scheduledWorkingMinutes: number | null;
  attendanceDurationMinutes: number | null;
  grossWorkedMinutes: number | null;
  netWorkedMinutes: number | null;
  actualLateMinutes: number | null;
  chargeableLateMinutes: number | null;
  actualEarlyDepartureMinutes: number | null;
  chargeableEarlyDepartureMinutes: number | null;
  potentialOvertimeMinutes: number | null;
  approvedOvertimeMinutes: number;
  paidDayContribution: number | null;
  unpaidDayContribution: number | null;
  approvedPaidLeaveDays: number;
  approvedUnpaidLeaveDays: number;
  lateDeduction: string | null;
  earlyDepartureDeduction: string | null;
  exception: string | null;
};

function addDays(date: string, count: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + count)).toISOString().slice(0, 10);
}

function indiaWeekday(date: string): string {
  return ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${date}T00:00:00Z`).getUTCDay()];
}

function shiftTimes(date: string, shift: { startTime: string; endTime: string }) {
  const overnight = shift.endTime <= shift.startTime;
  return {
    start: indiaLocalInstant(date, shift.startTime),
    end: indiaLocalInstant(date, shift.endTime, overnight),
    scheduledEndDate: overnight ? addDays(date, 1) : date,
  };
}

export function calculateAttendanceDay(input: AttendanceDayInput, config: AttendanceCalculationConfig): DailyCalculation {
  const blank = (status: string, exception: string | null = null): DailyCalculation => ({ date: input.date, status, scheduledStart: null, scheduledEnd: null, actualCheckInAt: input.attendance?.checkInAt?.toISOString() ?? null, actualCheckOutAt: input.attendance?.checkOutAt?.toISOString() ?? null, policyVersion: input.policyVersion ?? null, checkoutSource: input.attendance?.checkoutSource ?? null, automaticCheckoutProcessedAt: input.attendance?.automaticCheckoutProcessedAt?.toISOString() ?? null, scheduledWorkingMinutes: null, attendanceDurationMinutes: null, grossWorkedMinutes: null, netWorkedMinutes: null, actualLateMinutes: null, chargeableLateMinutes: null, actualEarlyDepartureMinutes: null, chargeableEarlyDepartureMinutes: null, potentialOvertimeMinutes: null, approvedOvertimeMinutes: 0, paidDayContribution: null, unpaidDayContribution: null, approvedPaidLeaveDays: 0, approvedUnpaidLeaveDays: 0, lateDeduction: null, earlyDepartureDeduction: null, exception });
  if (input.date < input.joiningDate || (input.lastWorkingDate && input.date > input.lastWorkingDate)) return blank("NOT_EMPLOYED");
  const publicHoliday = config.publicHolidayDates?.includes(input.date) ?? false;
  if (!input.weeklyOffDay) return blank("BLOCKED", "Employee has no applicable weekly-off assignment.");
  const weekOff = input.weeklyOffDay === indiaWeekday(input.date);
  if (input.date > input.nowDate) return weekOff ? { ...blank("WEEKLY_OFF"), paidDayContribution: 0, unpaidDayContribution: 0 } : blank("FUTURE", null);
  if (input.hasBlockingException) return blank("EXCEPTION", "Unresolved attendance exception blocks calculation.");
  if (input.hasPendingCorrection) return blank("CORRECTION_PENDING", "Attendance correction is pending review.");
  // Weekly offs are never payable. Resolve this before leave so an approved
  // leave overlapping a weekly off does not consume leave entitlement.
  if (weekOff && !input.attendance) return { ...blank("WEEKLY_OFF"), paidDayContribution: 0, unpaidDayContribution: 0 };
  if (weekOff && input.attendance) {
    if (input.weeklyOffAttendanceOutcome === "ACCIDENTAL_NO_WORK") return { ...blank("WEEKLY_OFF"), paidDayContribution: 0, unpaidDayContribution: 0 };
    return blank("BLOCKED", input.weeklyOffAttendanceOutcome === "ACTUAL_WORK" ? "Super Admin confirmed work on a weekly off; an approved weekly-off work and compensation policy is required." : "Attendance was recorded on a weekly off. Confirm accidental attendance or review it under an approved weekly-off work policy.");
  }
  const leavePaidDays = input.leave?.resolution === "ATTENDANCE_PREVAILS" ? 0 : Math.max(0, Math.min(1, input.leave?.paidDays ?? 0));
  const leaveUnpaidDays = input.leave?.resolution === "ATTENDANCE_PREVAILS" ? 0 : Math.max(0, Math.min(1 - leavePaidDays, input.leave?.unpaidDays ?? 0));
  const leaveDays = leavePaidDays + leaveUnpaidDays;
  if (leaveDays > 0 && input.attendance && input.leave?.resolution !== "LEAVE_PREVAILS") return blank("BLOCKED", "Approved leave conflicts with an attendance record; Super Admin resolution is required.");
  if (leaveDays > 0 && (!input.attendance || input.leave?.resolution === "LEAVE_PREVAILS")) {
    const paidDayContribution = leavePaidDays;
    const status = leavePaidDays > 0 ? "PAID_LEAVE" : "UNPAID_LEAVE";
    return { ...blank(status), paidDayContribution, unpaidDayContribution: 1 - paidDayContribution, approvedPaidLeaveDays: leavePaidDays, approvedUnpaidLeaveDays: leaveUnpaidDays };
  }
  if (publicHoliday && !input.attendance) return { ...blank("PUBLIC_HOLIDAY"), paidDayContribution: config.publicHolidayPaid === null ? null : config.publicHolidayPaid ? 1 : 0, unpaidDayContribution: config.publicHolidayPaid === null ? null : config.publicHolidayPaid ? 0 : 1 };
  if (publicHoliday && input.attendance) return blank("BLOCKED", "Work on a public holiday needs an explicit company pay/comp-off policy.");
  if (!input.shift && !input.attendance) return blank("BLOCKED", "Employee has no applicable shift assignment.");
  if (!input.attendance) {
    if (input.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" && input.date === input.nowDate && input.nowAt && input.shift && input.nowAt < shiftTimes(input.date, input.shift).end) return blank("IN_PROGRESS");
    return { ...blank("ABSENT"), paidDayContribution: 0, unpaidDayContribution: 1 };
  }
  const startTime = input.attendance.shiftStartTimeSnapshot;
  const endTime = input.attendance.shiftEndTimeSnapshot;
  const grace = input.attendance.shiftGracePeriodMinutesSnapshot;
  if (!startTime || !endTime || grace === null) return blank("BLOCKED", "Attendance row has no saved shift schedule snapshot.");
  const shift = { startTime, endTime };
  const times = shiftTimes(input.date, shift);
  if (input.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1") {
    if (!input.attendance.checkInAt) return blank("MISSING_CHECK_IN", "A verified check-in is required for payable attendance.");
    if (!input.attendance.checkOutAt) {
      if (input.date === input.nowDate && input.nowAt && input.nowAt < times.end) return blank("IN_PROGRESS");
      return blank("MISSING_AUTO_CHECKOUT", "Scheduled automatic checkout has not been reconciled.");
    }
    if (config.latePolicy !== "AFTER_GRACE_EXCESS" || config.monthlyFixedSalary === null || config.salaryDivisor === null || config.payableWorkingMinutes === null) {
      return blank("BLOCKED", "Automatic-checkout late-deduction configuration is incomplete.");
    }
    const actualLateMinutes = Math.max(0, elapsedWholeMinutes(times.start, input.attendance.checkInAt));
    const chargeableLateMinutes = chargeableMinutes(actualLateMinutes, grace, "AFTER_GRACE_EXCESS");
    const lateDeduction = calculateDeduction(config.monthlyFixedSalary, config.salaryDivisor, config.payableWorkingMinutes, chargeableLateMinutes);
    return {
      ...blank(actualLateMinutes > 0 ? "LATE" : "PRESENT"),
      scheduledStart: times.start.toISOString(),
      scheduledEnd: times.end.toISOString(),
      actualCheckInAt: input.attendance.checkInAt.toISOString(),
      actualCheckOutAt: input.attendance.checkOutAt.toISOString(),
      scheduledWorkingMinutes: config.payableWorkingMinutes,
      grossWorkedMinutes: Math.max(0, elapsedWholeMinutes(input.attendance.checkInAt, times.end)),
      attendanceDurationMinutes: Math.max(0, elapsedWholeMinutes(input.attendance.checkInAt, times.end)),
      actualLateMinutes,
      chargeableLateMinutes,
      actualEarlyDepartureMinutes: null,
      chargeableEarlyDepartureMinutes: null,
      potentialOvertimeMinutes: null,
      approvedOvertimeMinutes: 0,
      paidDayContribution: 1,
      unpaidDayContribution: 0,
      lateDeduction,
      earlyDepartureDeduction: "0.00000000",
      exception: null,
    };
  }
  if (config.policyMode === "CHECK_IN_AUTO_CHECKOUT" && !config.legacyDurationConfigurationAvailable) {
    return blank("BLOCKED", "Historical duration-based attendance settings are required to recalculate this legacy attendance record.");
  }
  const scheduledWorkingMinutes = config.payableWorkingMinutes;
  const actualCheckInAt = input.attendance.checkInAt;
  const actualCheckOutAt = input.attendance.checkOutAt;
  let grossWorkedMinutes: number | null = null;
  let netWorkedMinutes: number | null = null;
  let actualEarlyDepartureMinutes: number | null = null;
  let chargeableEarlyDepartureMinutes: number | null = null;
  let potentialOvertimeMinutes: number | null = null;
  if (actualCheckInAt && actualCheckOutAt) {
    grossWorkedMinutes = elapsedWholeMinutes(actualCheckInAt, actualCheckOutAt);
    if (grossWorkedMinutes < 0) return blank("INVALID_SEQUENCE", "Check-out precedes check-in.");
    netWorkedMinutes = config.breakMinutes === null ? null : Math.max(0, grossWorkedMinutes - config.breakMinutes);
    actualEarlyDepartureMinutes = Math.max(0, elapsedWholeMinutes(actualCheckOutAt, times.end));
    chargeableEarlyDepartureMinutes = config.earlyDeparturePolicy === null ? null : chargeableMinutes(actualEarlyDepartureMinutes, grace, config.earlyDeparturePolicy);
    potentialOvertimeMinutes = netWorkedMinutes === null || scheduledWorkingMinutes === null || config.overtimeThresholdMinutes === null ? null : Math.max(0, netWorkedMinutes - scheduledWorkingMinutes - config.overtimeThresholdMinutes);
  }
  const actualLateMinutes = actualCheckInAt ? Math.max(0, elapsedWholeMinutes(times.start, actualCheckInAt)) : null;
  const chargeableLateMinutes = actualLateMinutes === null || config.latePolicy === null ? null : chargeableMinutes(actualLateMinutes, grace, config.latePolicy);
  const complete = Boolean(actualCheckInAt && actualCheckOutAt);
  const paidDayContribution = complete && netWorkedMinutes !== null && config.halfDayMinimumMinutes !== null && config.fullDayMinimumMinutes !== null ? netWorkedMinutes < config.halfDayMinimumMinutes ? 0 : netWorkedMinutes < config.fullDayMinimumMinutes ? 0.5 : 1 : null;
  const status = !actualCheckInAt ? "MISSING_CHECK_IN" : !actualCheckOutAt ? "MISSING_CHECK_OUT" : paidDayContribution === 0.5 ? "HALF_DAY" : paidDayContribution === 0 ? "SHORT_ATTENDANCE" : "PRESENT";
  const zeroPayableDay = paidDayContribution === 0;
  const partiallyPayableDay = paidDayContribution !== null && paidDayContribution > 0 && paidDayContribution < 1;
  const partialTimeDeductionsSuppressed = zeroPayableDay || (partiallyPayableDay && config.partialDayTimeDeductionPolicy === "NO_ADDITIONAL_TIME_DEDUCTIONS");
  const overlapsDayBasedReduction = partiallyPayableDay && config.partialDayTimeDeductionPolicy === "BLOCK" && ((chargeableLateMinutes ?? 0) > 0 || (chargeableEarlyDepartureMinutes ?? 0) > 0);
  const salary = config.monthlyFixedSalary;
  const divisor = config.salaryDivisor;
  const payableMinutes = config.payableWorkingMinutes;
  const canCalculateDeduction = salary !== null && divisor !== null && payableMinutes !== null;
  const lateDeduction = partialTimeDeductionsSuppressed ? "0.00000000" : canCalculateDeduction && complete && !overlapsDayBasedReduction && chargeableLateMinutes !== null ? calculateDeduction(salary, divisor, payableMinutes, chargeableLateMinutes) : null;
  const earlyDepartureDeduction = partialTimeDeductionsSuppressed ? "0.00000000" : canCalculateDeduction && complete && !overlapsDayBasedReduction && config.earlyDepartureEnabled && chargeableEarlyDepartureMinutes !== null ? calculateDeduction(salary, divisor, payableMinutes, chargeableEarlyDepartureMinutes) : complete && !overlapsDayBasedReduction && config.earlyDepartureEnabled === false ? "0.00000000" : null;
  const exception = !complete ? "Incomplete attendance; financial time deductions are blocked." : overlapsDayBasedReduction ? "Partial-day salary and time deductions may overlap; financial deductions are blocked pending policy." : null;
  return { date: input.date, status, scheduledStart: times.start.toISOString(), scheduledEnd: times.end.toISOString(), actualCheckInAt: actualCheckInAt?.toISOString() ?? null, actualCheckOutAt: actualCheckOutAt?.toISOString() ?? null, policyVersion: input.policyVersion ?? null, checkoutSource: input.attendance?.checkoutSource ?? null, automaticCheckoutProcessedAt: input.attendance?.automaticCheckoutProcessedAt?.toISOString() ?? null, scheduledWorkingMinutes, attendanceDurationMinutes: null, grossWorkedMinutes, netWorkedMinutes, actualLateMinutes, chargeableLateMinutes, actualEarlyDepartureMinutes, chargeableEarlyDepartureMinutes, potentialOvertimeMinutes, approvedOvertimeMinutes: 0, paidDayContribution, unpaidDayContribution: paidDayContribution === null ? null : 1 - paidDayContribution, approvedPaidLeaveDays: 0, approvedUnpaidLeaveDays: 0, lateDeduction, earlyDepartureDeduction, exception };
}

export function aggregateAttendanceDays(days: DailyCalculation[], config: AttendanceCalculationConfig) {
  const sum = (select: (day: DailyCalculation) => number | null) => days.reduce((total, day) => total + (select(day) ?? 0), 0);
  const scaled = (value: string | null) => {
    if (!value) return 0;
    const negative = value.startsWith("-");
    const [whole, fraction = ""] = (negative ? value.slice(1) : value).split(".");
    const amount = Number(whole) * 100_000_000 + Number(fraction.padEnd(8, "0").slice(0, 8));
    return negative ? -amount : amount;
  };
  const lateDeductionScaled = days.reduce((total, day) => total + scaled(day.lateDeduction), 0);
  const earlyDeductionScaled = days.reduce((total, day) => total + scaled(day.earlyDepartureDeduction), 0);
  const paidDays = sum((day) => day.paidDayContribution);
  const dailyRateScaled = config.monthlyFixedSalary !== null && config.salaryDivisor ? Math.floor(Math.round(config.monthlyFixedSalary * 100) * 1_000_000 / config.salaryDivisor) : null;
  const earnedScaled = config.monthlyFixedSalary === null || !config.salaryDivisor ? null : Number(BigInt(Math.round(config.monthlyFixedSalary * 100)) * BigInt(1_000_000) * BigInt(Math.round(paidDays * 10_000)) / (BigInt(config.salaryDivisor) * BigInt(10_000)));
  const attendanceImpactScaled = lateDeductionScaled + earlyDeductionScaled;
  const unresolved = days.filter((day) => day.exception).map((day) => `${day.date}: ${day.exception}`);
  const blockers = [...new Set([...config.blockers, ...unresolved])];
  return {
    counts: { scheduledWorkingDays: days.filter((day) => day.status !== "NOT_EMPLOYED" && day.status !== "FUTURE" && day.status !== "WEEKLY_OFF").length, presentDays: days.filter((day) => day.status === "PRESENT" || day.status === "LATE").length, absentDays: days.filter((day) => day.status === "ABSENT").length, halfDays: days.filter((day) => day.status === "HALF_DAY").length, shortAttendanceDays: days.filter((day) => day.status === "SHORT_ATTENDANCE").length, paidLeaveDays: days.reduce((total, day) => total + (day.approvedPaidLeaveDays ?? 0), 0), unpaidLeaveDays: days.reduce((total, day) => total + (day.approvedUnpaidLeaveDays ?? 0), 0), weeklyOffs: days.filter((day) => day.status === "WEEKLY_OFF").length, publicHolidays: days.filter((day) => day.status === "PUBLIC_HOLIDAY").length, otherPayableDays: days.filter((day) => day.status === "OTHER_PAYABLE").length },
    totals: { paidDays, unpaidDays: sum((day) => day.unpaidDayContribution), actualWorkedMinutes: sum((day) => day.netWorkedMinutes), attendanceDurationMinutes: sum((day) => day.attendanceDurationMinutes), scheduledWorkingMinutes: sum((day) => day.scheduledWorkingMinutes), lateArrivals: days.filter((day) => (day.actualLateMinutes ?? 0) > 0).length, actualLateMinutes: sum((day) => day.actualLateMinutes), chargeableLateMinutes: sum((day) => day.chargeableLateMinutes), earlyDepartures: days.filter((day) => (day.actualEarlyDepartureMinutes ?? 0) > 0).length, actualEarlyDepartureMinutes: sum((day) => day.actualEarlyDepartureMinutes), chargeableEarlyDepartureMinutes: sum((day) => day.chargeableEarlyDepartureMinutes), potentialOvertimeMinutes: sum((day) => day.potentialOvertimeMinutes), approvedOvertimeMinutes: sum((day) => day.approvedOvertimeMinutes) },
    salary: { monthlyFixedSalary: config.monthlyFixedSalary, salaryDivisor: config.salaryDivisor, dailySalaryRate: dailyRateScaled === null ? null : decimalFromScaledInteger(dailyRateScaled), perMinuteRate: config.monthlyFixedSalary !== null && config.salaryDivisor && config.payableWorkingMinutes ? decimalFromScaledInteger(Math.floor(Math.round(config.monthlyFixedSalary * 100) * 1_000_000 / (config.salaryDivisor * config.payableWorkingMinutes))) : null, lateDeduction: decimalFromScaledInteger(lateDeductionScaled), earlyDepartureDeduction: decimalFromScaledInteger(earlyDeductionScaled), totalAttendanceImpact: decimalFromScaledInteger(attendanceImpactScaled), informationalPaidDayReductions: dailyRateScaled === null ? null : { absence: decimalFromScaledInteger(dailyRateScaled * days.filter((day) => day.status === "ABSENT").length), unpaidLeave: decimalFromScaledInteger(dailyRateScaled * days.filter((day) => day.status === "UNPAID_LEAVE").length), halfDay: decimalFromScaledInteger(Math.floor(dailyRateScaled * days.filter((day) => day.status === "HALF_DAY").length / 2)) }, estimatedEarnedFixedSalary: earnedScaled === null ? null : decimalFromScaledInteger(earnedScaled), estimatedAfterTimeDeductions: earnedScaled === null ? null : decimalFromScaledInteger(earnedScaled - attendanceImpactScaled) },
    blockers,
  };
}

