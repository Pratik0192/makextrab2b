export const WEEKDAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"] as const;
export type WeekDayValue = typeof WEEKDAYS[number];
export type ShiftInput = { name?: unknown; code?: unknown; startTime?: unknown; endTime?: unknown; gracePeriodMinutes?: unknown };
export type ValidShiftInput = { name: string; code: string; startTime: string; endTime: string; gracePeriodMinutes: number };

export function isWeekDay(value: unknown): value is WeekDayValue {
  return typeof value === "string" && WEEKDAYS.includes(value as WeekDayValue);
}

export function validateShiftInput(input: ShiftInput): ValidShiftInput | string {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
  const startTime = typeof input.startTime === "string" ? input.startTime : "";
  const endTime = typeof input.endTime === "string" ? input.endTime : "";
  const gracePeriodMinutes = input.gracePeriodMinutes === undefined ? 30 : Number(input.gracePeriodMinutes);
  if (!name || name.length > 100) return "Enter a shift name up to 100 characters.";
  if (!/^[A-Z0-9][A-Z0-9_-]{0,29}$/.test(code)) return "Enter a shift code using letters, numbers, hyphens, or underscores (max 30 characters).";
  if (!isValidShiftTime(startTime) || !isValidShiftTime(endTime)) return "Enter shift times using 24-hour HH:mm format.";
  if (!Number.isInteger(gracePeriodMinutes) || gracePeriodMinutes < 0 || gracePeriodMinutes > 1440) return "Grace period must be between 0 and 1440 minutes.";
  return { name, code, startTime, endTime, gracePeriodMinutes };
}

export function isValidShiftTime(value: string): boolean {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return false;
  return true;
}

function timeMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function localParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { year: Number(get("year")), month: Number(get("month")), day: Number(get("day")), minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function attendanceDateForShift(date: Date, startTime: string, endTime: string): Date {
  const current = localParts(date);
  const overnight = timeMinutes(endTime) <= timeMinutes(startTime);
  const shiftDay = new Date(Date.UTC(current.year, current.month - 1, current.day - (overnight && current.minute < timeMinutes(endTime) ? 1 : 0)));
  return shiftDay;
}

export function lateMinutesAtShift(date: Date, startTime: string, gracePeriodMinutes: number, attendanceDate: Date): number {
  const local = localParts(date);
  const actualMinute = Date.UTC(local.year, local.month - 1, local.day, Math.floor(local.minute / 60), local.minute % 60) / 60_000;
  const scheduled = new Date(attendanceDate.getTime()).toISOString().slice(0, 10).split("-").map(Number);
  const [hours, minutes] = startTime.split(":").map(Number);
  const thresholdMinute = Date.UTC(scheduled[0], scheduled[1] - 1, scheduled[2], hours, minutes + gracePeriodMinutes) / 60_000;
  return Math.max(0, Math.floor(actualMinute - thresholdMinute));
}

export function isWeeklyOffOn(attendanceDate: Date, weeklyOff: WeekDayValue | null | undefined): boolean {
  if (!weeklyOff) return false;
  const weekdays: WeekDayValue[] = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  return weekdays[new Date(attendanceDate).getUTCDay()] === weeklyOff;
}

export function formatLateDuration(
  minutes?: number | null,
  style: "long" | "compact" = "long",
): string {
  const safeMinutes = typeof minutes === "number" && Number.isFinite(minutes)
    ? Math.max(0, Math.floor(minutes))
    : 0;
  const hours = Math.floor(safeMinutes / 60), remainder = safeMinutes % 60;
  const units: string[] = [];
  if (hours) units.push(style === "compact" ? `${hours} hr${hours === 1 ? "" : "s"}` : `${hours} hour${hours === 1 ? "" : "s"}`);
  if (remainder || !hours) units.push(style === "compact" ? `${remainder} min${remainder === 1 ? "" : "s"}` : `${remainder} minute${remainder === 1 ? "" : "s"}`);
  return units.join(" ");
}
