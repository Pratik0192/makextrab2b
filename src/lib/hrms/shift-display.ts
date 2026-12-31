export type ShiftSchedule = { startTime: string; endTime: string; gracePeriodMinutes: number };

function minutesOf(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]), minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null;
}

export function isOvernightShift(startTime: string, endTime: string) {
  const start = minutesOf(startTime), end = minutesOf(endTime);
  return start !== null && end !== null && end <= start;
}

export function scheduledShiftDurationMinutes(startTime: string, endTime: string) {
  const start = minutesOf(startTime), end = minutesOf(endTime);
  if (start === null || end === null) return null;
  return end <= start ? end + 1440 - start : end - start;
}

export function formatShiftDuration(minutes: number | null) {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return "—";
  const hours = Math.floor(minutes / 60), remainder = minutes % 60;
  return [hours ? `${hours} hr${hours === 1 ? "" : "s"}` : "", remainder ? `${remainder} min${remainder === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ") || "0 min";
}

export function formatShiftTime(value: string) {
  const minutes = minutesOf(value);
  if (minutes === null) return "—";
  const hour = Math.floor(minutes / 60), minute = minutes % 60;
  const period = hour >= 12 ? "pm" : "am";
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${String(minute).padStart(2, "0")} ${period}`;
}

export function shiftPreview(schedule: ShiftSchedule) {
  const start = minutesOf(schedule.startTime), end = minutesOf(schedule.endTime);
  if (start === null || end === null || !Number.isInteger(schedule.gracePeriodMinutes) || schedule.gracePeriodMinutes < 0) return null;
  const graceEnd = start + schedule.gracePeriodMinutes;
  const duration = scheduledShiftDurationMinutes(schedule.startTime, schedule.endTime);
  const time = (totalMinutes: number) => {
    const minute = ((totalMinutes % 1440) + 1440) % 1440;
    return { label: formatShiftTime(`${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`), dayOffset: Math.floor(totalMinutes / 1440) };
  };
  return { start: time(start), graceEnd: time(graceEnd), end: { ...time(end + (end <= start ? 1440 : 0)), dayOffset: end <= start ? 1 : 0 }, overnight: end <= start, durationMinutes: duration };
}
