const SCALE = BigInt(100_000_000);
const MILLION = BigInt(1_000_000);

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
