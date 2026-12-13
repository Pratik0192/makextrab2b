import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import { lateMinutesAt, attendanceDateKey, getSFaceCosineThreshold, matchesVerifiedSFaceThreshold, passedSFaceThreshold, isValidAttendanceFaceUpload, getAttendanceFaceUploadError, ATTENDANCE_FORM_HEADERS } from "./attendance-policy.ts";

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

test("attendance requires a running threshold that exactly matches an approved calibration", () => {
  assert.equal(matchesVerifiedSFaceThreshold("0.42", 0.42), true);
  assert.equal(matchesVerifiedSFaceThreshold("0.42", 0.41), false);
  assert.equal(matchesVerifiedSFaceThreshold(undefined, 0.42), false);
  assert.equal(matchesVerifiedSFaceThreshold("NaN", 0.42), false);
  assert.equal(matchesVerifiedSFaceThreshold("0.42", null), false);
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
