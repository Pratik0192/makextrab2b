import test from "node:test";
import assert from "node:assert/strict";
import { dailyAttendancePresentation, formatAttendanceTimestamp } from "./attendance-display.ts";

const today = "2027-01-01";
const row = (startTime, endTime) => ({ isWeeklyOff: false, joiningDate: "2026-12-01", attendance: null, schedule: { startTime, endTime } });

test("current-day absence stays provisional before a daytime shift starts or ends", () => {
  assert.deepEqual(dailyAttendancePresentation(row("09:00", "17:00"), today, today, 8 * 60), { label: "Shift not started", provisional: true });
  assert.deepEqual(dailyAttendancePresentation(row("09:00", "17:00"), today, today, 12 * 60), { label: "Awaiting check-in", provisional: true });
  assert.deepEqual(dailyAttendancePresentation(row("09:00", "17:00"), today, today, 17 * 60), { label: "Absent", provisional: false });
});

test("overnight, weekly-off, future-employment and missing-schedule states are not prematurely absent", () => {
  assert.deepEqual(dailyAttendancePresentation(row("21:00", "06:00"), today, today, 2 * 60), { label: "Awaiting check-in", provisional: true });
  assert.deepEqual(dailyAttendancePresentation(row("21:00", "06:00"), today, today, 12 * 60), { label: "Shift not started", provisional: true });
  assert.deepEqual(dailyAttendancePresentation(row("21:00", "06:00"), today, today, 22 * 60), { label: "Awaiting check-in", provisional: true });
  assert.deepEqual(dailyAttendancePresentation({ ...row("09:00", "17:00"), isWeeklyOff: true }, today, today, 12 * 60), { label: "Weekly off", provisional: false });
  assert.deepEqual(dailyAttendancePresentation({ ...row("09:00", "17:00"), joiningDate: "2027-01-02" }, today, today, 12 * 60), { label: "Not employed", provisional: false });
  assert.deepEqual(dailyAttendancePresentation({ ...row("09:00", "17:00"), schedule: null }, today, today, 12 * 60), { label: "Schedule unassigned", provisional: false });
});

test("attendance detail timestamp formatting uses compatible options and preserves Asia/Kolkata time", () => {
  assert.equal(formatAttendanceTimestamp(null), "—");
  assert.equal(formatAttendanceTimestamp("not-a-date"), "—");
  const formatted = formatAttendanceTimestamp("2026-12-31T14:30:00.000Z");
  assert.match(formatted, /31 Dec 2026/);
  assert.match(formatted, /8:00:00 pm/i);
});
