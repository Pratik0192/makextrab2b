import test from "node:test";
import assert from "node:assert/strict";
import { formatShiftDuration, formatShiftTime, isOvernightShift, scheduledShiftDurationMinutes, shiftPreview } from "./shift-display.ts";

test("formats daytime and overnight scheduled durations", () => {
  assert.equal(scheduledShiftDurationMinutes("09:00", "17:00"), 480);
  assert.equal(scheduledShiftDurationMinutes("21:00", "06:00"), 540);
  assert.equal(scheduledShiftDurationMinutes("09:00", "09:00"), 1440);
  assert.equal(formatShiftDuration(510), "8 hrs 30 mins");
  assert.equal(formatShiftDuration(null), "—");
});

test("retains end-at-or-before-start next-day semantics", () => {
  assert.equal(isOvernightShift("21:00", "06:00"), true);
  assert.equal(isOvernightShift("09:00", "17:00"), false);
  assert.equal(isOvernightShift("09:00", "09:00"), true);
});

test("formats schedule points and a grace period crossing midnight", () => {
  const daytime = shiftPreview({ startTime: "11:00", endTime: "20:00", gracePeriodMinutes: 30 });
  assert.deepEqual(daytime && [daytime.start.label, daytime.graceEnd.label, daytime.end.label, daytime.durationMinutes], ["11:00 am", "11:30 am", "8:00 pm", 540]);
  const overnight = shiftPreview({ startTime: "23:50", endTime: "06:00", gracePeriodMinutes: 30 });
  assert.deepEqual(overnight && [overnight.start.label, overnight.graceEnd.label, overnight.graceEnd.dayOffset, overnight.end.label, overnight.end.dayOffset], ["11:50 pm", "12:20 am", 1, "6:00 am", 1]);
  assert.equal(formatShiftTime("24:00"), "—");
});
