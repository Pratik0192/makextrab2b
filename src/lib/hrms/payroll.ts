import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { getAttendanceCalculationConfig, type AttendanceCalculationConfig } from "@/lib/hrms/attendance-calculation";

const SCALE = BigInt(100_000_000);
const MILLION = BigInt(1_000_000);
const safeObject = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const finite = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() && Number.isFinite(Number(value)) ? Number(value) : null;
const decimal = (value: unknown) => typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? value.toFixed(8) : null;

export function payrollMonth(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new Error("Choose a valid payroll month.");
  const [year, month] = value.split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 1));
  const today = attendanceDateValue(new Date());
  if (start.getTime() > Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)) throw new Error("Payroll cannot be prepared for a future month.");
  return { key: value, year, start, end, endDay: new Date(end.getTime() - 86_400_000) };
}

export function currentPayrollConfiguration(): AttendanceCalculationConfig {
  return getAttendanceCalculationConfig();
}

function decimalScaled(value: string): bigint | null {
  const match = /^(-?)(\d+)(?:\.(\d{1,8}))?$/.exec(value.trim());
  if (!match) return null;
  const scaled = BigInt(match[2]) * SCALE + BigInt((match[3] ?? "").padEnd(8, "0") || "0");
  return match[1] ? -scaled : scaled;
}

export function payrollCalculation(input: { monthlySalary: string; salaryDivisor: number; paidDays: number; lateDeduction: string; earlyDeduction: string; otherEarningsCents: bigint; otherDeductionsCents: bigint }) {
  if (!Number.isSafeInteger(input.salaryDivisor) || input.salaryDivisor <= 0) throw new Error("The attendance salary divisor is missing or invalid.");
  if (!Number.isFinite(input.paidDays) || input.paidDays < 0) throw new Error("Attendance paid-day total is missing or invalid.");
  const salaryScaled = decimalScaled(input.monthlySalary);
  const lateScaled = decimalScaled(input.lateDeduction);
  const earlyScaled = decimalScaled(input.earlyDeduction);
  if (salaryScaled === null || salaryScaled <= BigInt(0) || lateScaled === null || earlyScaled === null || lateScaled < BigInt(0) || earlyScaled < BigInt(0)) throw new Error("Salary or attendance deduction values are invalid.");
  const paidDaysScaled = BigInt(Math.round(input.paidDays * 10_000));
  const dailyRateScaled = salaryScaled / BigInt(input.salaryDivisor);
  const earnedScaled = salaryScaled * paidDaysScaled / (BigInt(input.salaryDivisor) * BigInt(10_000));
  const totalAdditionalEarningsScaled = input.otherEarningsCents * MILLION;
  const otherDeductionsScaled = input.otherDeductionsCents * MILLION;
  const additionalDeductionsScaled = lateScaled + earlyScaled + otherDeductionsScaled;
  const netScaled = earnedScaled + totalAdditionalEarningsScaled - additionalDeductionsScaled;
  const roundToCents = (value: bigint) => value >= BigInt(0) ? (value + BigInt(500_000)) / MILLION : (value - BigInt(500_000)) / MILLION;
  const centsText = (value: bigint) => `${value < BigInt(0) ? "-" : ""}${(value < BigInt(0) ? -value : value) / BigInt(100)}.${String((value < BigInt(0) ? -value : value) % BigInt(100)).padStart(2, "0")}`;
  const scaledText = (value: bigint) => `${value < BigInt(0) ? "-" : ""}${(value < BigInt(0) ? -value : value) / SCALE}.${String((value < BigInt(0) ? -value : value) % SCALE).padStart(8, "0")}`;
  return { dailySalaryRate: scaledText(dailyRateScaled), earnedFixedSalary: scaledText(earnedScaled), lateDeduction: scaledText(lateScaled), earlyDepartureDeduction: scaledText(earlyScaled), otherAuthorizedDeductions: centsText(input.otherDeductionsCents), totalAdditionalEarnings: centsText(input.otherEarningsCents), totalAdditionalDeductions: scaledText(additionalDeductionsScaled), calculatedNetSalary: centsText(roundToCents(netScaled)), netIsNegative: netScaled < BigInt(0) };
}

export function stablePayrollJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stablePayrollJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${stablePayrollJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export function calculatePayrollItem(input: { employee: Record<string, unknown>; summary: Record<string, unknown> | null; currentConfig: AttendanceCalculationConfig; pendingLeaveCount: number; pendingCorrectionCount: number; openExceptionCount: number; adjustments: Array<{ direction: string; amount: string }>; leaveApplications?: unknown[] }) {
  const blockingIssues: string[] = [];
  const warnings: string[] = ["Statutory payroll applicability has not been configured; this preparation is not production statutory payroll."];
  const summary = input.summary;
  if (!summary) {
    blockingIssues.push("No attendance summary exists for this employee and payroll month.");
    return { status: "BLOCKED", blockingIssues, warnings, sourceAttendanceSummaryId: null, sourceAttendanceVersion: null, monthlyFixedSalary: null, salaryDivisor: null, paidDays: null, earnedFixedSalary: null, approvedIncentiveAmount: "0.00", approvedOvertimeAmount: "0.00", otherAuthorizedEarnings: "0.00", lateDeduction: "0.00000000", earlyDepartureDeduction: "0.00000000", otherAuthorizedDeductions: "0.00", totalAdditionalEarnings: "0.00", totalAdditionalDeductions: "0.00000000", calculatedNetSalary: null, attendanceSnapshot: null, calculationSnapshot: null };
  }
  const result = safeObject(summary.result);
  const counts = safeObject(result.counts);
  const totals = safeObject(result.totals);
  const salary = safeObject(result.salary);
  const sourceConfig = summary.configurationSnapshot;
  const config = input.currentConfig;
  blockingIssues.push(...config.blockers.map((issue) => `Current attendance configuration: ${issue}`));
  if (stablePayrollJson(sourceConfig) !== stablePayrollJson(config)) blockingIssues.push("Attendance calculation configuration differs from the current server configuration. Recalculate attendance through its authorized workflow.");
  if (summary.status !== "LOCKED") blockingIssues.push(`Attendance summary is ${String(summary.status)}; payroll requires an approved and locked summary.`);
  if (summary.calculationStatus !== "READY") blockingIssues.push("Attendance summary has calculation blockers.");
  const summaryIssues = Array.isArray(summary.blockingIssues) ? summary.blockingIssues.filter((issue): issue is string => typeof issue === "string") : [];
  blockingIssues.push(...summaryIssues);
  if (input.pendingCorrectionCount) blockingIssues.push(`${input.pendingCorrectionCount} attendance correction request(s) are pending.`);
  if (input.openExceptionCount) blockingIssues.push(`${input.openExceptionCount} attendance exception(s) are unresolved.`);
  if (input.pendingLeaveCount) blockingIssues.push(`${input.pendingLeaveCount} leave application/cancellation request(s) affect this period.`);

  const monthlyFixedSalary = decimal(summary.monthlyFixedSalary);
  const salaryDivisor = finite(summary.salaryDivisor);
  const paidDays = finite(totals.paidDays);
  const late = decimal(salary.lateDeduction);
  const early = decimal(salary.earlyDepartureDeduction);
  if (!monthlyFixedSalary || salaryDivisor === null || salaryDivisor <= 0 || paidDays === null || late === null || early === null) blockingIssues.push("Attendance summary lacks valid salary, divisor, paid-day or deduction values.");
  if (monthlyFixedSalary && config.monthlyFixedSalary !== null && Number(monthlyFixedSalary) !== config.monthlyFixedSalary) blockingIssues.push("Attendance summary salary differs from the current configured monthly salary.");
  if (salaryDivisor !== null && config.salaryDivisor !== null && salaryDivisor !== config.salaryDivisor) blockingIssues.push("Attendance summary salary divisor differs from current attendance policy.");
  if (paidDays !== null && salaryDivisor !== null && paidDays > salaryDivisor) blockingIssues.push("Paid days exceed the configured salary divisor; confirm the applicable pay policy before approval.");
  const approvedOvertimeMinutes = finite(totals.approvedOvertimeMinutes) ?? 0;
  if (approvedOvertimeMinutes > 0) blockingIssues.push("Approved overtime has no configured compensation amount or policy.");
  if (input.employee.status === "INACTIVE") blockingIssues.push("Employee is currently inactive and the effective inactive date is not recorded; confirm eligible employment dates before payroll approval.");
  if (!input.employee.activationDate) warnings.push("No recorded onboarding activation timestamp; joining date is used for historical payroll eligibility.");

  const otherEarningsCents = input.adjustments.filter((adjustment) => adjustment.direction === "EARNING").reduce((sum, adjustment) => sum + BigInt(Math.round(Number(adjustment.amount) * 100)), BigInt(0));
  const otherDeductionsCents = input.adjustments.filter((adjustment) => adjustment.direction === "DEDUCTION").reduce((sum, adjustment) => sum + BigInt(Math.round(Number(adjustment.amount) * 100)), BigInt(0));
  let amounts: ReturnType<typeof payrollCalculation> | null = null;
  if (monthlyFixedSalary && salaryDivisor && paidDays !== null && late && early) {
    try { amounts = payrollCalculation({ monthlySalary: monthlyFixedSalary, salaryDivisor, paidDays, lateDeduction: late, earlyDeduction: early, otherEarningsCents, otherDeductionsCents }); }
    catch (error) { blockingIssues.push(error instanceof Error ? error.message : "Payroll amount calculation failed."); }
  }
  if (amounts?.netIsNegative) blockingIssues.push("Calculated net salary is negative; an authorized resolution is required.");
  const attendanceSnapshot = { counts, totals, salary, status: summary.status, calculationStatus: summary.calculationStatus, blockingIssues: summaryIssues, configurationSnapshot: sourceConfig };
  return {
    status: blockingIssues.length ? "BLOCKED" : "CALCULATED", blockingIssues: [...new Set(blockingIssues)], warnings,
    sourceAttendanceSummaryId: String(summary.id), sourceAttendanceVersion: Number(summary.version), monthlyFixedSalary, salaryDivisor, paidDays: paidDays?.toFixed(4) ?? null,
    earnedFixedSalary: amounts?.earnedFixedSalary ?? null, approvedIncentiveAmount: "0.00", approvedOvertimeAmount: "0.00", otherAuthorizedEarnings: amounts?.totalAdditionalEarnings ?? "0.00",
    lateDeduction: amounts?.lateDeduction ?? late ?? "0.00000000", earlyDepartureDeduction: amounts?.earlyDepartureDeduction ?? early ?? "0.00000000", otherAuthorizedDeductions: amounts?.otherAuthorizedDeductions ?? "0.00",
    totalAdditionalEarnings: amounts?.totalAdditionalEarnings ?? "0.00", totalAdditionalDeductions: amounts?.totalAdditionalDeductions ?? "0.00000000", calculatedNetSalary: amounts?.calculatedNetSalary ?? null,
    attendanceSnapshot, calculationSnapshot: { employee: input.employee, summary: attendanceSnapshot, leaveApplications: input.leaveApplications ?? [], amounts, adjustments: input.adjustments, calculatedAt: new Date().toISOString(), currency: "INR", roundingPolicy: "Internal fixed precision; final net salary rounded half-up to two decimals." },
  };
}

export function payrollJsonObject(value: unknown) { return safeObject(value); }
