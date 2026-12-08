import test from "node:test";
import assert from "node:assert/strict";
import { lateMinutesAt, attendanceDateKey, getSFaceCosineThreshold, passedSFaceThreshold } from "./attendance-policy.ts";

test("late-minute grace rule is in Asia/Kolkata", () => {
  for (const [time, expected] of [["10:55", 0], ["11:00", 0], ["11:15", 0], ["11:30", 0], ["11:31", 1], ["11:40", 10], ["12:00", 30]]) {
    const [hour, minute] = time.split(":").map(Number);
    const utcMinute = hour * 60 + minute - 330;
    const date = new Date(Date.UTC(2026, 11, 6, Math.floor(utcMinute / 60), utcMinute % 60));
    assert.equal(lateMinutesAt(date), expected, time);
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
  assert.equal(getSFaceCosineThreshold("0.5"), 0.5);
  assert.equal(passedSFaceThreshold(0.51, 0.5), true);
  assert.equal(passedSFaceThreshold(Number.NaN, 0.5), false);
});
