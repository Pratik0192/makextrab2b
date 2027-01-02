export type LeaveContribution = { date: string; days: number };
export type LeaveAllocationPeriodValue = "CALENDAR_YEAR" | "FINANCIAL_YEAR" | "CALENDAR_MONTH";

export function parseLeaveDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}

export function addLeaveDateDays(value: string, count: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function leaveDateRange(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  for (let date = startDate; date <= endDate; date = addLeaveDateDays(date, 1)) dates.push(date);
  return dates;
}

export function leaveWeekday(date: string): string {
  return ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${date}T00:00:00.000Z`).getUTCDay()];
}

export function calculateLeaveContributions(input: {
  startDate: string;
  endDate: string;
  halfDayDate?: string | null;
  weeklyOffDates?: Set<string>;
  publicHolidayDates?: Set<string>;
  includeWeeklyOffs?: boolean | null;
  includePublicHolidays?: boolean | null;
}): LeaveContribution[] {
  return leaveDateRange(input.startDate, input.endDate).flatMap((date) => {
    if (input.weeklyOffDates?.has(date) && input.includeWeeklyOffs !== true) return [];
    if (input.publicHolidayDates?.has(date) && input.includePublicHolidays !== true) return [];
    return [{ date, days: date === input.halfDayDate ? 0.5 : 1 }];
  });
}

export function leaveAllocationPeriodStart(date: string, period: LeaveAllocationPeriodValue): string {
  const [yearValue, monthValue] = date.split("-").map(Number);
  if (period === "CALENDAR_MONTH") return `${yearValue}-${String(monthValue).padStart(2, "0")}-01`;
  if (period === "FINANCIAL_YEAR") return `${monthValue >= 4 ? yearValue : yearValue - 1}-04-01`;
  return `${yearValue}-01-01`;
}

export function leavePeriodStarts(contributions: LeaveContribution[], period: LeaveAllocationPeriodValue): Map<string, number> {
  const result = new Map<string, number>();
  for (const item of contributions) {
    const key = leaveAllocationPeriodStart(item.date, period);
    result.set(key, (result.get(key) ?? 0) + item.days);
  }
  return result;
}

export function leaveQuantityHundredths(value: string | number): number {
  const text = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error("Leave quantity must be a positive value with at most two decimal places.");
  const [whole, fraction = ""] = text.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Leave quantity must be greater than zero.");
  return amount;
}

/** Parses non-negative balance totals, where an empty aggregate is a valid zero. */
export function leaveAggregateHundredths(value: string | number): number {
  const text = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw new Error("Leave balance totals must be non-negative values with at most two decimal places.");
  const [whole, fraction = ""] = text.split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) throw new Error("Leave balance total exceeds the supported range.");
  return amount;
}

export function leaveBalanceHundredths(entries: Array<{ amount: string | number; direction: "CREDIT" | "DEBIT" }>): number {
  return entries.reduce((sum, entry) => sum + (entry.direction === "CREDIT" ? 1 : -1) * leaveQuantityHundredths(String(entry.amount)), 0);
}

/** Subtracts already-aggregated ledger totals. These are balance values, so zero is valid. */
export function leaveAvailableBalanceHundredths(credits: number, debits: number, pending = 0, reservePending = false): number {
  for (const amount of [credits, debits, pending]) {
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Aggregated leave balance values must be non-negative hundredths.");
  }
  return credits - debits - (reservePending ? pending : 0);
}

/** Expiring leave stays period-scoped; only non-expiring balances may roll continuously. */
export function usesContinuousLeaveBalance(balanceBehavior: string | null | undefined, expiryMonths: number | null): boolean {
  return balanceBehavior === "CONTINUOUS" && expiryMonths === null;
}

export function planLeaveConsumption(buckets: Array<{ allocationPeriod: string; availableHundredths: number }>, requestedHundredths: number): Array<{ allocationPeriod: string; amountHundredths: number }> {
  if (!Number.isSafeInteger(requestedHundredths) || requestedHundredths <= 0) throw new Error("Leave consumption must be a positive number of hundredths.");
  let remaining = requestedHundredths;
  const plan: Array<{ allocationPeriod: string; amountHundredths: number }> = [];
  for (const bucket of [...buckets].sort((a, b) => a.allocationPeriod.localeCompare(b.allocationPeriod))) {
    if (!Number.isSafeInteger(bucket.availableHundredths) || bucket.availableHundredths < 0) throw new Error("Leave balance buckets must be non-negative hundredths.");
    const amountHundredths = Math.min(remaining, bucket.availableHundredths);
    if (amountHundredths > 0) plan.push({ allocationPeriod: bucket.allocationPeriod, amountHundredths });
    remaining -= amountHundredths;
    if (remaining === 0) break;
  }
  if (remaining > 0) throw new Error("Insufficient eligible leave balance.");
  return plan;
}

export function leaveQuantityFromHundredths(value: number): string {
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  return `${sign}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}

export function canComplementHalfDayOverlap(input: {
  enabled: boolean;
  startDate: string;
  endDate: string;
  halfDayDate: string | null;
  halfDaySession: string | null;
  existingStartDate: string;
  existingEndDate: string;
  existingHalfDayDate: string | null;
  existingHalfDaySession: string | null;
}): boolean {
  return input.enabled && input.startDate === input.endDate && input.startDate === input.existingStartDate && input.existingStartDate === input.existingEndDate && input.halfDayDate === input.startDate && input.existingHalfDayDate === input.startDate && input.halfDaySession !== input.existingHalfDaySession && ["MORNING", "AFTERNOON"].includes(input.halfDaySession ?? "") && ["MORNING", "AFTERNOON"].includes(input.existingHalfDaySession ?? "");
}
