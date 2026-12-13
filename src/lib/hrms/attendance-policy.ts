export const ATTENDANCE_TIME_ZONE = "Asia/Kolkata";
export const ATTENDANCE_FORM_HEADERS = { "Content-Type": false } as const;

export function attendanceDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: ATTENDANCE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function attendanceDateValue(date: Date): Date {
  return new Date(`${attendanceDateKey(date)}T00:00:00.000Z`);
}

export function lateMinutesAt(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: ATTENDANCE_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return Math.max(0, hour * 60 + minute - (11 * 60 + 30));
}

export function getSFaceCosineThreshold(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= -1 && parsed <= 1 ? parsed : null;
}

export function matchesVerifiedSFaceThreshold(configuredValue: string | undefined, approvedThreshold: number | null | undefined): boolean {
  const configured = getSFaceCosineThreshold(configuredValue);
  return configured !== null && typeof approvedThreshold === "number" && Number.isFinite(approvedThreshold) && configured === approvedThreshold;
}

export function passedSFaceThreshold(score: number, threshold: number): boolean {
  return Number.isFinite(score) && score >= threshold;
}

export function isValidAttendanceFaceUpload(file: { size: number; type: string } | null, maxBytes: number): boolean {
  return getAttendanceFaceUploadError(file, maxBytes) === null;
}

export function getAttendanceFaceUploadError(file: { size: number; type: string } | null, maxBytes: number): string | null {
  if (!file) return "The face photo is missing. Capture one clear photo and try again.";
  if (file.size < 16) return "The face photo is empty or incomplete. Capture it again.";
  if (file.size > maxBytes) return "The face photo is too large. Capture a photo under 2 MB.";
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return "Use a JPG, PNG, or WEBP face photo.";
  return null;
}
