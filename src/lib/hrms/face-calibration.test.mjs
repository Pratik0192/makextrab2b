import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import { CALIBRATION_FORM_HEADERS } from "./face-calibration-form.ts";
import { fingerprintCalibrationImage } from "./biometric-crypto.ts";
import { buildFaceCalibrationReport, getCalibrationMinimums, hasCalibrationAdminRole, hasExplicitCalibrationConsent, isValidCalibrationPair } from "./face-calibration-policy.ts";

const minimums = { employees: 2, genuineComparisons: 2, impostorComparisons: 1, captureSessionsPerEmployee: 2, deviceCategories: 2, lightingCategories: 2 };
const readyInput = (overrides = {}) => ({
  genuine: [{ participantKey: "p1", score: 0.8 }, { participantKey: "p2", score: 0.9 }],
  impostor: [{ participantAKey: "p1", participantBKey: "p2", score: 0.2 }],
  uniqueEmployees: 2, employeeCaptureCounts: [2, 2], employeeSampleCounts: [3, 3], deviceCategories: ["PHONE", "DESKTOP"], lightingCategories: ["NORMAL", "DIM"], rejectedSamples: 0, minimums,
  ...overrides,
});

test("proposes a candidate only for sufficient, non-overlapping data", () => {
  const report = buildFaceCalibrationReport(readyInput());
  assert.equal(report.qualityStatus, "PROVISIONAL_RECOMMENDATION_AVAILABLE");
  assert.equal(report.recommendedThreshold, 0.5);
  assert.equal(report.genuine.count, 2);
  assert.equal(report.impostor.count, 1);
  assert.equal(report.quality.comparisonsShareParticipantsAndSamples, true);
});

test("uses production >= acceptance semantics for FMR and < semantics for FNMR", () => {
  const report = buildFaceCalibrationReport(readyInput({ genuine: [{ participantKey: "p1", score: 0.5 }, { participantKey: "p2", score: 0.9 }], impostor: [{ participantAKey: "p1", participantBKey: "p2", score: 0.5 }] }));
  const boundary = report.candidates.find((item) => item.threshold === 0.5);
  assert.equal(boundary.falseMatchRate, 1);
  assert.equal(boundary.falseNonMatchRate, 0);
  assert.equal(boundary.genuineAcceptanceRate, 1);
  assert.equal(boundary.impostorAcceptanceRate, 1);
});

test("requires coverage and refuses to recommend for insufficient sample size", () => {
  const report = buildFaceCalibrationReport(readyInput({ genuine: [], uniqueEmployees: 1, employeeCaptureCounts: [1], deviceCategories: ["PHONE"], lightingCategories: ["NORMAL"] }));
  assert.equal(report.qualityStatus, "INSUFFICIENT_CALIBRATION_DATA");
  assert.equal(report.recommendedThreshold, null);
  assert.ok(report.qualityWarnings.includes("TOO_FEW_UNIQUE_EMPLOYEES"));
  assert.ok(report.qualityWarnings.includes("MISSING_DEVICE_VARIATION"));
});

test("overlapping distributions are not recommended", () => {
  const report = buildFaceCalibrationReport(readyInput({ genuine: [{ participantKey: "p1", score: 0.3 }, { participantKey: "p2", score: 0.9 }], impostor: [{ participantAKey: "p1", participantBKey: "p2", score: 0.5 }] }));
  assert.equal(report.qualityStatus, "DISTRIBUTIONS_OVERLAP");
  assert.equal(report.recommendedThreshold, null);
});

test("rejects same-identity impostor pairs and invalid scores; reports rejected images as notice", () => {
  const report = buildFaceCalibrationReport(readyInput({ impostor: [
    { participantAKey: "p1", participantBKey: "p1", score: 0.99 },
    { participantAKey: "p1", participantBKey: "p2", score: 0.2 },
    { participantAKey: "p2", participantBKey: "p1", score: Number.NaN },
  ], rejectedSamples: 1 }));
  assert.equal(report.impostor.count, 1);
  assert.ok(report.notices.includes("REJECTED_SAMPLES_PRESENT"));
  assert.equal(report.qualityStatus, "PROVISIONAL_RECOMMENDATION_AVAILABLE");
});

test("configuration minimums accept only bounded positive integers", () => {
  const settings = getCalibrationMinimums({ HRMS_FACE_CALIBRATION_MIN_EMPLOYEES: "3", HRMS_FACE_CALIBRATION_MIN_GENUINE_COMPARISONS: "0" });
  assert.equal(settings.employees, 3);
  assert.equal(settings.genuineComparisons, 40);
});

test("only SUPER_ADMIN matches the calibration role guard", () => {
  assert.equal(hasCalibrationAdminRole("SUPER_ADMIN"), true);
  for (const role of ["EMPLOYEE", "HR_MANAGER", "CUSTOMER", "SALES_MANAGER"]) assert.equal(hasCalibrationAdminRole(role), false);
});

test("calibration consent requires the separate explicit purpose acknowledgement", () => {
  assert.equal(hasExplicitCalibrationConsent(true, "calibration-consent-v1"), true);
  assert.equal(hasExplicitCalibrationConsent(false, "calibration-consent-v1"), false);
  assert.equal(hasExplicitCalibrationConsent(true, "attendance-consent-v1"), false);
});

test("genuine comparisons use one identity and impostor comparisons always cross identities", () => {
  const reference = { employeeId: "e1", participantId: "p1", kind: "APPROVED_REFERENCE" };
  const capture = { employeeId: "e1", participantId: "p1", kind: "CALIBRATION_CAPTURE" };
  const otherCapture = { employeeId: "e2", participantId: "p2", kind: "CALIBRATION_CAPTURE" };
  assert.equal(isValidCalibrationPair(reference, capture), true);
  assert.equal(isValidCalibrationPair(reference, { ...reference }), false);
  assert.equal(isValidCalibrationPair(reference, { ...capture, participantId: "p2" }), false);
  assert.equal(isValidCalibrationPair(reference, otherCapture), true);
  assert.equal(isValidCalibrationPair(reference, { ...reference, employeeId: "e2", participantId: "p2" }), false);
});

test("Axios preserves calibration uploads as multipart FormData", () => {
  const form = new FormData();
  const image = new File([new Uint8Array([1, 2, 3])], "capture.jpg", { type: "image/jpeg" });
  form.append("image", image, image.name);
  form.append("deviceCategory", "PHONE");
  form.append("lightingCategory", "NORMAL");
  const instance = axios.create({ headers: { "Content-Type": "application/json" } });
  const headers = new axios.AxiosHeaders({ ...instance.defaults.headers.common, ...CALIBRATION_FORM_HEADERS });
  const transform = Array.isArray(instance.defaults.transformRequest) ? instance.defaults.transformRequest[0] : instance.defaults.transformRequest;
  assert.equal(transform.call(instance.defaults, form, headers), form);
  assert.equal(headers.getContentType(), false);
});

test("duplicate image fingerprints are keyed, stable per session and session-scoped", () => {
  const prior = process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
  process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const image = Buffer.from("test-image-bytes");
    const first = fingerprintCalibrationImage("session-a", image);
    assert.equal(fingerprintCalibrationImage("session-a", image), first);
    assert.notEqual(fingerprintCalibrationImage("session-b", image), first);
    assert.notEqual(first, image.toString("hex"));
  } finally {
    if (prior === undefined) delete process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
    else process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY = prior;
  }
});
