export type WeeklyOffAssignmentHistory<T extends string = string> = {
  effectiveDate: Date | string;
  createdAt?: Date | string;
  previousWeeklyOffDay: T | null;
  newWeeklyOffDay: T | null;
};

export type WeeklyOffAttendanceOutcome = "ACCIDENTAL_NO_WORK" | "ACTUAL_WORK";
export const WEEKLY_OFF_OUTCOME_ACTION = "WEEKLY_OFF_ATTENDANCE_OUTCOME_RECORDED";

const dateKey = (value: Date | string) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
const timestamp = (value: Date | string) =>
  value instanceof Date ? value.getTime() : new Date(value).getTime();

export function weeklyOffForDate<T extends string>(
  date: string,
  history: WeeklyOffAssignmentHistory<T>[],
  weeklyOffSnapshot: T | null = null,
) {
  const scheduleHistory = history
    .filter((item) => item.previousWeeklyOffDay !== null || item.newWeeklyOffDay !== null)
    .slice()
    .sort((left, right) =>
      dateKey(left.effectiveDate).localeCompare(dateKey(right.effectiveDate)) ||
      timestamp(left.createdAt ?? left.effectiveDate) - timestamp(right.createdAt ?? right.effectiveDate),
    );
  const prior = scheduleHistory.filter((item) => dateKey(item.effectiveDate) <= date).at(-1);
  const firstFuture = scheduleHistory.find((item) => dateKey(item.effectiveDate) > date);
  let weeklyOffDay: T | null = null;
  if (prior) weeklyOffDay = prior.newWeeklyOffDay;
  else if (firstFuture) weeklyOffDay = firstFuture.previousWeeklyOffDay;
  return weeklyOffSnapshot ?? weeklyOffDay;
}

export function weeklyOffOutcomeFromEvents(
  events: Array<{ details: unknown }>,
): WeeklyOffAttendanceOutcome | null {
  for (const event of events) {
    if (!event.details || typeof event.details !== "object" || Array.isArray(event.details)) continue;
    const details = event.details as Record<string, unknown>;
    if (details.action !== WEEKLY_OFF_OUTCOME_ACTION) continue;
    if (details.outcome === "ACCIDENTAL_NO_WORK" || details.outcome === "ACTUAL_WORK") return details.outcome;
    if (details.outcome === "REOPEN_REVIEW") return null;
  }
  return null;
}

export function isDependentMissingCheckoutException(input: {
  type: string;
  attendanceId: string | null;
  attendanceDate: string | null;
  selectedDate: string;
  isWeeklyOff: boolean;
  outcome: WeeklyOffAttendanceOutcome | null;
}) {
  return input.type === "MISSING_CHECK_OUT" &&
    input.attendanceId !== null &&
    input.attendanceDate === input.selectedDate &&
    input.isWeeklyOff &&
    input.outcome === "ACCIDENTAL_NO_WORK";
}

export type MonthlyReviewException = {
  employeeId: string;
  type: string;
  attendanceId: string | null;
  attendanceDate: string | null;
  selectedDate: string;
  isWeeklyOff: boolean;
  outcome: WeeklyOffAttendanceOutcome | null;
};

/** Applies the same employee scope and accidental weekly-off exception rule to monthly review actions. */
export function blockingMonthlyReviewExceptions(
  exceptions: MonthlyReviewException[],
  employeeId: string,
) {
  return exceptions.filter((exception) => exception.employeeId === employeeId &&
    !isDependentMissingCheckoutException(exception));
}

export function isEffectiveAttendanceRecord(input: {
  isWeeklyOff: boolean;
  outcome: WeeklyOffAttendanceOutcome | null;
}) {
  return !(input.isWeeklyOff && input.outcome === "ACCIDENTAL_NO_WORK");
}

export function weeklyOffOutcomeProtectionError(input: {
  summaryStatus: string | null;
  payrollFinalised: boolean;
  pendingCorrection: boolean;
}) {
  if (input.summaryStatus === "LOCKED") return "The monthly attendance summary is locked. Use its authorized reopen workflow before changing this outcome.";
  if (input.payrollFinalised) return "Payroll for this month is finalised. Attendance outcomes cannot be changed here.";
  if (input.pendingCorrection) return "Review the pending attendance correction before setting a weekly-off outcome.";
  return null;
}
