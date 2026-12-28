import { weeklyOffForDate, type WeeklyOffAssignmentHistory } from "./weekly-off-attendance.ts";

export const MONTHLY_SALARY_POLICY_VERSION = "MONTHLY_CALENDAR_WEEKLY_OFFS_V1";

export type MonthlyWorkingDayInput<T extends string = string> = {
  month: string;
  joiningDate: string;
  lastWorkingDate: string | null;
  history: WeeklyOffAssignmentHistory<T>[];
  weeklyOffSnapshots?: Map<string, T | null>;
};

export type MonthlyWorkingDayPolicy<T extends string = string> = {
  month: string;
  policyVersion: typeof MONTHLY_SALARY_POLICY_VERSION;
  totalCalendarDays: number;
  weeklyOffDates: string[];
  applicableWeeklyOffDays: number;
  salaryDivisor: number | null;
  eligibleWorkingDays: number;
  weeklyOffByDate: Record<string, T | null>;
  referenceRule: string;
  blockers: string[];
};

const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const monthFormat = /^\d{4}-(0[1-9]|1[0-2])$/;
const datesInMonth = (month: string) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const result: string[] = [];
  for (let day = 1; day <= new Date(Date.UTC(year, monthNumber, 0)).getUTCDate(); day += 1) {
    result.push(`${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  return result;
};
const isOff = (date: string, day: string | null | undefined) => day !== null && day !== undefined &&
  ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${date}T00:00:00.000Z`).getUTCDay()] === day;

/**
 * Builds the divisor for a complete calendar month. Employment bounds only
 * limit eligible payable days. For calendar dates outside employment, the
 * nearest verified employment-period assignment is used as the reference;
 * no assignment history is written or inferred from an unverified current
 * value. A schedule gap during employment is a blocker.
 */
export function monthlyWorkingDayPolicy<T extends string = string>(input: MonthlyWorkingDayInput<T>): MonthlyWorkingDayPolicy<T> {
  if (!monthFormat.test(input.month)) throw new Error("Choose a valid month for the salary divisor.");
  const dates = datesInMonth(input.month);
  const monthStart = dates[0];
  const monthEnd = dates.at(-1)!;
  const employmentStart = input.joiningDate > monthStart ? input.joiningDate : monthStart;
  const employmentEnd = input.lastWorkingDate && input.lastWorkingDate < monthEnd ? input.lastWorkingDate : monthEnd;
  const employedDates = dates.filter((date) => date >= employmentStart && date <= employmentEnd);
  const resolve = (date: string) => weeklyOffForDate(date, input.history, input.weeklyOffSnapshots?.get(date) ?? null);
  const blockers: string[] = [];
  let firstReference: T | null = employedDates.length ? resolve(employedDates[0]) : null;
  let lastReference: T | null = employedDates.length ? resolve(employedDates.at(-1)!) : null;
  if (!employedDates.length) {
    const outsideReferenceDate = input.lastWorkingDate && input.lastWorkingDate < monthStart ? input.lastWorkingDate : input.joiningDate;
    firstReference = resolve(outsideReferenceDate);
    lastReference = firstReference;
    if (!firstReference) blockers.push("No verified weekly-off assignment is available to establish this month's full-calendar salary divisor.");
  } else {
    if (!firstReference) blockers.push(`No verified weekly-off assignment applies on the first eligible employment date (${employedDates[0]}).`);
    if (!lastReference) blockers.push(`No verified weekly-off assignment applies on the last eligible employment date (${employedDates.at(-1)}).`);
  }

  const weeklyOffByDate: Record<string, T | null> = {};
  for (const date of dates) {
    const isInsideEmployment = date >= employmentStart && date <= employmentEnd;
    const day = isInsideEmployment ? resolve(date) : date < employmentStart ? firstReference : lastReference;
    if (!day && isInsideEmployment) blockers.push(`No verified weekly-off assignment applies on ${date}.`);
    weeklyOffByDate[date] = day;
  }
  const uniqueBlockers = [...new Set(blockers)];
  const weeklyOffDates = dates.filter((date) => isOff(date, weeklyOffByDate[date]));
  const applicableWeeklyOffDays = weeklyOffDates.length;
  return {
    month: input.month,
    policyVersion: MONTHLY_SALARY_POLICY_VERSION,
    totalCalendarDays: dates.length,
    weeklyOffDates,
    applicableWeeklyOffDays,
    salaryDivisor: uniqueBlockers.length ? null : dates.length - applicableWeeklyOffDays,
    eligibleWorkingDays: employedDates.filter((date) => !isOff(date, weeklyOffByDate[date])).length,
    weeklyOffByDate,
    referenceRule: "Use effective-dated assignments within employment; outside employment, extend the nearest verified employment-period assignment to the full calendar month.",
    blockers: uniqueBlockers,
  };
}

export function monthCalendarDates(month: string) {
  if (!monthFormat.test(month)) throw new Error("Choose a valid month.");
  return datesInMonth(month);
}

export function dateKeyForEmployment(value: Date | string) {
  return value instanceof Date ? dateKey(value) : value.slice(0, 10);
}
