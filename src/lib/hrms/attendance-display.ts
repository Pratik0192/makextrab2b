type DailyRowLike = {
  isWeeklyOff: boolean;
  joiningDate: string;
  attendance: { status: string; weeklyOffOutcome: "ACCIDENTAL_NO_WORK" | "ACTUAL_WORK" | null } | null;
  schedule: { startTime: string; endTime: string } | null;
};

export function dailyAttendancePresentation(row: DailyRowLike, selectedDate: string, today: string, currentMinute: number) {
  if (row.isWeeklyOff) return { label: "Weekly off", provisional: false };
  if (row.attendance) return { label: row.attendance.weeklyOffOutcome === "ACCIDENTAL_NO_WORK" ? "Weekly off" : row.attendance.status.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()), provisional: false };
  if (row.joiningDate > selectedDate) return { label: "Not employed", provisional: false };
  if (!row.schedule) return { label: "Schedule unassigned", provisional: false };
  if (selectedDate !== today) return { label: "Absent", provisional: false };
  const start = minutes(row.schedule.startTime), end = minutes(row.schedule.endTime);
  if (start === null || end === null) return { label: "Schedule unassigned", provisional: false };
  if (end <= start) {
    if (currentMinute >= start || currentMinute < end) return { label: "Awaiting check-in", provisional: true };
    return { label: "Shift not started", provisional: true };
  }
  if (currentMinute < start) return { label: "Shift not started", provisional: true };
  if (currentMinute < end) return { label: "Awaiting check-in", provisional: true };
  return { label: "Absent", provisional: false };
}

export function formatAttendanceTimestamp(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function minutes(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]), minute = Number(match[2]);
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
}
