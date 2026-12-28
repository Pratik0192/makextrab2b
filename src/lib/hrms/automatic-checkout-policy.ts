import { indiaLocalInstant } from "./attendance-calculation.ts";

export function scheduledShiftEnd(date: string, startTime: string, endTime: string) {
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) return null;
  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);
  if (startHour > 23 || endHour > 23 || startMinute > 59 || endMinute > 59) return null;
  return indiaLocalInstant(date, endTime, endTime <= startTime);
}

export function automaticCheckoutEligibility(input: {
  date: string;
  checkInAt: Date | null;
  shiftStartTime: string | null;
  shiftEndTime: string | null;
  now: Date;
  isWeeklyOff: boolean;
  hasUnresolvedException: boolean;
  hasPendingCorrection: boolean;
}) {
  if (!input.checkInAt) return { due: false, end: null, reason: "NO_CHECK_IN" as const };
  if (!input.shiftStartTime || !input.shiftEndTime) return { due: false, end: null, reason: "MISSING_SHIFT_SNAPSHOT" as const };
  if (input.hasUnresolvedException) return { due: false, end: null, reason: "UNRESOLVED_EXCEPTION" as const };
  if (input.hasPendingCorrection) return { due: false, end: null, reason: "PENDING_CORRECTION" as const };
  if (input.isWeeklyOff) return { due: false, end: null, reason: "WEEKLY_OFF_OUTCOME_REQUIRED" as const };
  const end = scheduledShiftEnd(input.date, input.shiftStartTime, input.shiftEndTime);
  if (!end) return { due: false, end: null, reason: "INVALID_SHIFT_SNAPSHOT" as const };
  if (end < input.checkInAt) return { due: false, end, reason: "CHECK_IN_AFTER_SHIFT_END" as const };
  if (input.now < end) return { due: false, end, reason: "SHIFT_NOT_ENDED" as const };
  return { due: true, end, reason: null };
}

export function canReconcileAutomaticCheckout(input: { summaryStatus: string | null; payrollFinalised: boolean }) {
  return input.summaryStatus !== "LOCKED" && !input.payrollFinalised;
}
