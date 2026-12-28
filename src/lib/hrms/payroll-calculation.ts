const SCALE = BigInt(100_000_000);
const MILLION = BigInt(1_000_000);

export function payrollDecimal(value: unknown): string | null {
  let text: string | null = null;
  if (typeof value === "string" && value.trim()) text = value.trim();
  else if (typeof value === "number" && Number.isFinite(value)) text = String(value);
  else if (value && typeof value === "object" && "toFixed" in value && typeof value.toFixed === "function") {
    try { text = value.toFixed(8); } catch { return null; }
  }
  return text && /^-?\d+(?:\.\d{1,8})?$/.test(text) ? text : null;
}

export function payrollInputBlockers(input: { monthlySalary: string | null; salaryDivisor: number | null; paidDays: number | null; lateDeduction: string | null; earlyDeduction: string | null }) {
  const blockers: string[] = [];
  const salary = input.monthlySalary === null ? null : Number(input.monthlySalary);
  if (input.monthlySalary === null) blockers.push("Attendance summary is missing its fixed monthly salary snapshot.");
  else if (salary === null || !Number.isFinite(salary) || salary <= 0) blockers.push("Attendance summary has an invalid fixed monthly salary snapshot.");
  if (input.salaryDivisor === null) blockers.push("Attendance summary is missing its monthly working-day divisor snapshot. Recalculate, review, approve and lock the attendance summary.");
  else if (!Number.isSafeInteger(input.salaryDivisor) || input.salaryDivisor <= 0) blockers.push("Attendance summary has an invalid monthly working-day divisor.");
  if (input.paidDays === null) blockers.push("Attendance summary is missing its payable-day total.");
  else if (!Number.isFinite(input.paidDays) || input.paidDays < 0) blockers.push("Attendance summary has an invalid payable-day total.");
  if (input.lateDeduction === null) blockers.push("Attendance summary is missing its late-arrival deduction value.");
  else if (!Number.isFinite(Number(input.lateDeduction)) || Number(input.lateDeduction) < 0) blockers.push("Attendance summary has an invalid late-arrival deduction value.");
  if (input.earlyDeduction === null) blockers.push("Attendance summary is missing its early-departure deduction value.");
  else if (!Number.isFinite(Number(input.earlyDeduction)) || Number(input.earlyDeduction) < 0) blockers.push("Attendance summary has an invalid early-departure deduction value.");
  return blockers;
}

export function payrollAttendanceSummaryBlockers(input: { status: string; approved: boolean; calculationStatus: string; configurationMatches: boolean; issues: string[] }) {
  const blockers: string[] = [];
  if (!input.configurationMatches) blockers.push("Attendance calculation configuration differs from the current server configuration. Recalculate attendance through its authorized workflow.");
  if (input.status !== "LOCKED" || !input.approved) blockers.push(`Attendance summary is ${input.status}; payroll requires an approved and locked summary.`);
  if (input.calculationStatus !== "READY") blockers.push("Attendance summary has calculation blockers.");
  blockers.push(...input.issues);
  return blockers;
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
