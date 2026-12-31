import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import { attendanceDateKey, getSFaceCosineThreshold, passedSFaceThreshold, isValidAttendanceFaceUpload, getAttendanceFaceUploadError, ATTENDANCE_FORM_HEADERS } from "./attendance-policy.ts";
import { attendanceDateForShift, formatLateDuration, isWeekDay, lateMinutesAtShift, validateShiftInput } from "./schedule.ts";
import { blockingMonthlyReviewExceptions, isDependentMissingCheckoutException, isEffectiveAttendanceRecord, weeklyOffForDate, weeklyOffOutcomeFromEvents, weeklyOffOutcomeProtectionError, WEEKLY_OFF_OUTCOME_ACTION } from "./weekly-off-attendance.ts";

function kolkata(date, time) {
  return new Date(`${date}T${time}:00+05:30`);
}

test("shift late boundaries use each start time and grace period in Asia/Kolkata", () => {
  const cases = [
    ["2026-12-06", "11:30", "11:00", 30, 0], ["2026-12-06", "11:31", "11:00", 30, 1], ["2026-12-06", "11:40", "11:00", 30, 10], ["2026-12-06", "12:00", "11:00", 30, 30],
    ["2026-12-06", "08:30", "08:00", 30, 0], ["2026-12-06", "08:31", "08:00", 30, 1],
    ["2026-12-06", "21:30", "21:00", 30, 0], ["2026-12-06", "21:31", "21:00", 30, 1], ["2026-12-06", "22:00", "21:00", 30, 30],
  ];
  for (const [date, time, start, grace, expected] of cases) {
    assert.equal(lateMinutesAtShift(kolkata(date, time), start, grace, new Date(`${date}T00:00:00.000Z`)), expected, `${start}+${grace} at ${time}`);
  }
});

test("overnight attendance is assigned to the scheduled shift start date", () => {
  assert.equal(attendanceDateForShift(kolkata("2026-12-06", "03:00"), "21:00", "05:00").toISOString().slice(0, 10), "2026-12-05");
  assert.equal(attendanceDateForShift(kolkata("2026-12-06", "20:00"), "21:00", "05:00").toISOString().slice(0, 10), "2026-12-06");
  assert.equal(lateMinutesAtShift(kolkata("2026-12-06", "03:00"), "21:00", 30, new Date("2026-12-05T00:00:00.000Z")), 330);
});

test("all weekly off enum values validate", () => {
  for (const day of ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]) assert.equal(isWeekDay(day), true);
  assert.equal(isWeekDay("FUNDAY"), false);
});

test("weekly-off date resolution honors effective history and attendance snapshots", () => {
  const history = [{ effectiveDate: new Date("2026-12-20T00:00:00Z"), createdAt: new Date("2026-12-20T05:00:00Z"), previousWeeklyOffDay: "SATURDAY", newWeeklyOffDay: "SUNDAY" }];
  assert.equal(weeklyOffForDate("2026-12-13", history), "SATURDAY");
  assert.equal(weeklyOffForDate("2026-12-20", history), "SUNDAY");
  assert.equal(weeklyOffForDate("2026-12-13", history, "SUNDAY"), "SUNDAY");
  assert.equal(weeklyOffForDate("2026-12-13", []), null);
});

test("the latest audited weekly-off outcome controls whether attendance is accidental", () => {
  const event = (outcome) => ({ details: { action: WEEKLY_OFF_OUTCOME_ACTION, outcome } });
  assert.equal(weeklyOffOutcomeFromEvents([event("ACCIDENTAL_NO_WORK")]), "ACCIDENTAL_NO_WORK");
  assert.equal(weeklyOffOutcomeFromEvents([event("REOPEN_REVIEW"), event("ACCIDENTAL_NO_WORK")]), null);
  assert.equal(weeklyOffOutcomeFromEvents([event("ACTUAL_WORK")]), "ACTUAL_WORK");
});

test("daily and monthly exception handling ignore only a dependent missing checkout after accidental weekly-off confirmation", () => {
  const base = { type: "MISSING_CHECK_OUT", attendanceId: "attendance-1", attendanceDate: "2026-12-20", selectedDate: "2026-12-20", isWeeklyOff: true, outcome: "ACCIDENTAL_NO_WORK" };
  assert.equal(isDependentMissingCheckoutException(base), true);
  assert.equal(isDependentMissingCheckoutException({ ...base, type: "FACE_VERIFICATION_FAILURE" }), false);
  assert.equal(isDependentMissingCheckoutException({ ...base, isWeeklyOff: false }), false);
  assert.equal(isDependentMissingCheckoutException({ ...base, outcome: null }), false);
  assert.equal(isDependentMissingCheckoutException({ ...base, attendanceDate: "2026-12-19" }), false);
});

test("monthly review shares accidental weekly-off exception rules and employee scope", () => {
  const accidental = { employeeId: "anjana", type: "MISSING_CHECK_OUT", attendanceId: "a1", attendanceDate: "2026-12-20", selectedDate: "2026-12-20", isWeeklyOff: true, outcome: "ACCIDENTAL_NO_WORK" };
  const independent = { ...accidental, type: "FACE_VERIFICATION_FAILURE", attendanceId: "a2", outcome: null };
  const otherEmployee = { ...independent, employeeId: "pratik", type: "MISSING_CHECK_OUT" };
  assert.deepEqual(blockingMonthlyReviewExceptions([accidental, independent, otherEmployee], "anjana"), [independent]);
  assert.equal(blockingMonthlyReviewExceptions([accidental], "anjana").length, 0);
});

test("confirmed accidental weekly-off rows are excluded from effective attendance metrics without changing the source row", () => {
  assert.equal(isEffectiveAttendanceRecord({ isWeeklyOff: true, outcome: "ACCIDENTAL_NO_WORK" }), false);
  assert.equal(isEffectiveAttendanceRecord({ isWeeklyOff: true, outcome: null }), true);
  assert.equal(isEffectiveAttendanceRecord({ isWeeklyOff: false, outcome: "ACCIDENTAL_NO_WORK" }), true);
});

test("weekly-off outcomes retain locked summary, finalised payroll, and pending correction protections", () => {
  assert.match(weeklyOffOutcomeProtectionError({ summaryStatus: "LOCKED", payrollFinalised: false, pendingCorrection: false }), /summary is locked/);
  assert.match(weeklyOffOutcomeProtectionError({ summaryStatus: "CALCULATED", payrollFinalised: true, pendingCorrection: false }), /Payroll.*finalised/);
  assert.match(weeklyOffOutcomeProtectionError({ summaryStatus: "CALCULATED", payrollFinalised: false, pendingCorrection: true }), /pending attendance correction/);
  assert.equal(weeklyOffOutcomeProtectionError({ summaryStatus: "CALCULATED", payrollFinalised: false, pendingCorrection: false }), null);
});

test("shift configuration validates times, codes, and grace periods", () => {
  assert.deepEqual(validateShiftInput({ name: "Morning", code: "morning-1", startTime: "08:00", endTime: "16:00", gracePeriodMinutes: 15 }), { name: "Morning", code: "MORNING-1", startTime: "08:00", endTime: "16:00", gracePeriodMinutes: 15 });
  assert.match(validateShiftInput({ name: "", code: "BAD CODE", startTime: "8:00", endTime: "26:00", gracePeriodMinutes: -1 }), /shift name/);
  assert.match(validateShiftInput({ name: "Shift", code: "BAD CODE", startTime: "08:00", endTime: "16:00", gracePeriodMinutes: 15 }), /shift code/);
  assert.match(validateShiftInput({ name: "Shift", code: "S1", startTime: "8:00", endTime: "16:00", gracePeriodMinutes: 15 }), /HH:mm/);
  assert.match(validateShiftInput({ name: "Shift", code: "S1", startTime: "08:00", endTime: "16:00", gracePeriodMinutes: 1441 }), /Grace period/);
});

test("late duration uses readable hours and minutes", () => {
  for (const [minutes, expected] of [[0, "0 minutes"], [1, "1 minute"], [60, "1 hour"], [62, "1 hour 2 minutes"], [302, "5 hours 2 minutes"], [-2, "0 minutes"]]) {
    assert.equal(formatLateDuration(minutes), expected);
  }
  for (const [minutes, expected] of [[null, "0 mins"], [undefined, "0 mins"], [0, "0 mins"], [1, "1 min"], [47, "47 mins"], [60, "1 hr"], [61, "1 hr 1 min"], [86, "1 hr 26 mins"], [120, "2 hrs"], [304, "5 hrs 4 mins"], [501, "8 hrs 21 mins"]]) {
    assert.equal(formatLateDuration(minutes, "compact"), expected);
  }
});

test("attendance date follows Asia/Kolkata, including midnight boundary", () => {
  assert.equal(attendanceDateKey(new Date("2026-12-05T18:29:59Z")), "2026-12-05");
  assert.equal(attendanceDateKey(new Date("2026-12-05T18:30:00Z")), "2026-12-06");
});

test("SFace threshold fails closed and enforces cosine range", () => {
  assert.equal(getSFaceCosineThreshold(undefined), null);
  assert.equal(getSFaceCosineThreshold(""), null);
  assert.equal(getSFaceCosineThreshold("95"), null);
  assert.equal(getSFaceCosineThreshold("NaN"), null);
  assert.equal(getSFaceCosineThreshold("Infinity"), null);
  assert.equal(getSFaceCosineThreshold("-1"), -1);
  assert.equal(getSFaceCosineThreshold("1"), 1);
  assert.equal(getSFaceCosineThreshold("0.5"), 0.5);
  assert.equal(passedSFaceThreshold(0.51, 0.5), true);
  assert.equal(passedSFaceThreshold(Number.NaN, 0.5), false);
});

test("attendance accepts one valid face upload without a background image", () => {
  const form = new FormData();
  form.set("faceImage", new File([new Uint8Array(32)], "face.jpg", { type: "image/jpeg" }));
  assert.equal(isValidAttendanceFaceUpload(form.get("faceImage"), 2 * 1024 * 1024), true);
  assert.equal(form.has("backgroundImage"), false);
});

test("Axios preserves attendance face image as multipart FormData bytes", async () => {
  const form = new FormData();
  const sourceBytes = new Uint8Array([0xff, 0xd8, 0x01, 0x02, 0x03, 0xff, 0xd9]);
  const image = new File([sourceBytes], "attendance-face.jpg", { type: "image/jpeg" });
  form.append("faceImage", image, "attendance-face.jpg");
  form.append("idempotencyKey", "7d539b8f-5ad8-4cee-b2c2-f47d603e8c6c");

  const instance = axios.create({ headers: { "Content-Type": "application/json" } });
  const headers = new axios.AxiosHeaders({ ...instance.defaults.headers.common, ...ATTENDANCE_FORM_HEADERS });
  const transform = Array.isArray(instance.defaults.transformRequest) ? instance.defaults.transformRequest[0] : instance.defaults.transformRequest;
  const body = transform.call(instance.defaults, form, headers);

  assert.equal(body, form);
  assert.equal(headers.getContentType(), false);
  const uploaded = form.get("faceImage");
  assert.ok(uploaded instanceof File);
  assert.equal(uploaded.size, sourceBytes.length);
  assert.deepEqual(new Uint8Array(await uploaded.arrayBuffer()), sourceBytes);
  assert.equal(form.get("idempotencyKey"), "7d539b8f-5ad8-4cee-b2c2-f47d603e8c6c");
  assert.equal(form.has("backgroundImage"), false);
});

test("attendance rejects missing or invalid face uploads", () => {
  assert.equal(isValidAttendanceFaceUpload(null, 2 * 1024 * 1024), false);
  assert.equal(isValidAttendanceFaceUpload({ size: 0, type: "image/jpeg" }, 2 * 1024 * 1024), false);
  assert.equal(isValidAttendanceFaceUpload({ size: 32, type: "text/plain" }, 2 * 1024 * 1024), false);
  assert.equal(isValidAttendanceFaceUpload({ size: 2 * 1024 * 1024 + 1, type: "image/jpeg" }, 2 * 1024 * 1024), false);
  assert.match(getAttendanceFaceUploadError(null, 2 * 1024 * 1024), /missing/);
  assert.match(getAttendanceFaceUploadError({ size: 0, type: "image/jpeg" }, 2 * 1024 * 1024), /empty or incomplete/);
  assert.match(getAttendanceFaceUploadError({ size: 32, type: "text/plain" }, 2 * 1024 * 1024), /JPG, PNG, or WEBP/);
});
