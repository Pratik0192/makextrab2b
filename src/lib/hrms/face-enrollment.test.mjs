import assert from "node:assert/strict";
import test from "node:test";
import axios from "axios";
import { canApproveFaceEnrollment, decideFaceSubmissionStatus, FACE_ENROLLMENT_FORM_HEADERS, getSingleFaceEnrollmentCapture, hasExplicitFaceEnrollmentConsent, isFaceEnrollmentConsentAccepted, isManualFaceReviewEnabled, manuallyApprovedCheckLabels, requiresManualFaceEnrollmentApprovalReason, validateFaceCaptureFileMetadata } from "./face-enrollment-policy.ts";
import { decryptBiometricBytes, encryptBiometricBytes } from "./biometric-crypto.ts";

test("face status cannot pass or approve without both server checks", () => {
  assert.equal(decideFaceSubmissionStatus("UNAVAILABLE", "UNAVAILABLE", false), "PENDING_VERIFICATION");
  assert.equal(decideFaceSubmissionStatus("PASSED", "UNAVAILABLE", false), "PENDING_VERIFICATION");
  assert.equal(decideFaceSubmissionStatus("FAILED", "PASSED", false), "PENDING_VERIFICATION");
  assert.equal(canApproveFaceEnrollment("PENDING_VERIFICATION", "PASSED", "PASSED", false), false);
  assert.equal(canApproveFaceEnrollment("PENDING_VERIFICATION", "PASSED", "PASSED", true), true);
  assert.equal(canApproveFaceEnrollment("PENDING_VERIFICATION", "UNAVAILABLE", "UNAVAILABLE", false), false);
  assert.equal(canApproveFaceEnrollment("PENDING_APPROVAL", "UNAVAILABLE", "UNAVAILABLE", false), false);
  assert.equal(canApproveFaceEnrollment("PENDING_APPROVAL", "PASSED", "PASSED", false), true);
});

test("manual review only creates a review-pending state and must still be approved by admin", () => {
  assert.equal(isManualFaceReviewEnabled("true"), true);
  for (const value of [undefined, "false", "TRUE", "1", " true "]) assert.equal(isManualFaceReviewEnabled(value), false);
  assert.equal(decideFaceSubmissionStatus("UNAVAILABLE", "UNAVAILABLE", true), "PENDING_APPROVAL");
  assert.equal(canApproveFaceEnrollment("PENDING_APPROVAL", "UNAVAILABLE", "UNAVAILABLE", true), true);
  assert.equal(canApproveFaceEnrollment("PENDING_VERIFICATION", "UNAVAILABLE", "UNAVAILABLE", true), true);
  assert.equal(canApproveFaceEnrollment("PENDING_VERIFICATION", "FAILED", "UNAVAILABLE", true), true);
  assert.equal(canApproveFaceEnrollment("APPROVED", "PASSED", "PASSED", true), false);
  assert.equal(canApproveFaceEnrollment("REJECTED", "UNAVAILABLE", "UNAVAILABLE", true), false);
  assert.equal(requiresManualFaceEnrollmentApprovalReason("PENDING_VERIFICATION", "PASSED", "PASSED"), true);
  assert.equal(requiresManualFaceEnrollmentApprovalReason("PENDING_APPROVAL", "UNAVAILABLE", "UNAVAILABLE"), true);
  assert.equal(requiresManualFaceEnrollmentApprovalReason("PENDING_APPROVAL", "PASSED", "PASSED"), false);
});

test("employee status labels manual review without claiming provider checks passed", () => {
  assert.deepEqual(manuallyApprovedCheckLabels("APPROVED", "UNAVAILABLE", "UNAVAILABLE"), {
    identity: "Manual review approved",
    liveness: "Not performed",
  });
  assert.deepEqual(manuallyApprovedCheckLabels("APPROVED", "FAILED", "NOT_RUN"), {
    identity: "Manual review approved after failed identity check",
    liveness: "Not performed",
  });
  assert.equal(manuallyApprovedCheckLabels("PENDING_VERIFICATION", "UNAVAILABLE", "UNAVAILABLE"), null);
});

test("face enrollment consent accepts only the explicit multipart affirmative string", () => {
  assert.equal(isFaceEnrollmentConsentAccepted("true"), true);
  for (const value of [null, undefined, false, true, "false", "yes", "1", " TRUE "]) {
    assert.equal(isFaceEnrollmentConsentAccepted(value), false);
  }
});

test("face enrollment form rejects missing, duplicate, or non-affirmative consent fields", () => {
  const form = new FormData();
  assert.equal(hasExplicitFaceEnrollmentConsent(form), false);
  form.append("consent", "false");
  assert.equal(hasExplicitFaceEnrollmentConsent(form), false);
  form.set("consent", "true");
  assert.equal(hasExplicitFaceEnrollmentConsent(form), true);
  form.append("consent", "false");
  assert.equal(hasExplicitFaceEnrollmentConsent(form), false);
});

test("face enrollment requires exactly one non-empty image file", () => {
  const missing = new FormData();
  assert.equal(getSingleFaceEnrollmentCapture(missing), null);

  const emptyCapture = new FormData();
  emptyCapture.append("capture", new File([], "empty.jpg", { type: "image/jpeg" }));
  assert.equal(getSingleFaceEnrollmentCapture(emptyCapture), null);

  const multiple = new FormData();
  multiple.append("capture", new File(["first image bytes"], "first.jpg", { type: "image/jpeg" }));
  multiple.append("capture", new File(["second image bytes"], "second.jpg", { type: "image/jpeg" }));
  assert.equal(getSingleFaceEnrollmentCapture(multiple), null);

  const valid = new FormData();
  const photo = new File([new Uint8Array(32)], "front-facing.jpg", { type: "image/jpeg" });
  valid.append("capture", photo);
  assert.equal(getSingleFaceEnrollmentCapture(valid)?.name, "front-facing.jpg");
});

test("single face capture metadata rejects missing, unsupported, empty, and oversized files", () => {
  assert.match(validateFaceCaptureFileMetadata(null), /missing/);
  assert.match(validateFaceCaptureFileMetadata({ type: "text/plain", size: 64 }), /JPG, PNG, or WEBP/);
  assert.match(validateFaceCaptureFileMetadata({ type: "image/jpeg", size: 0 }), /up to 2 MB/);
  assert.match(validateFaceCaptureFileMetadata({ type: "image/jpeg", size: 2 * 1024 * 1024 + 1 }), /up to 2 MB/);
  assert.equal(validateFaceCaptureFileMetadata({ type: "image/jpeg", size: 32 }), null);
});

test("Axios keeps face enrollment FormData binary instead of JSON-stringifying its file", () => {
  const form = new FormData();
  const photo = new File([new Uint8Array([1, 2, 3, 4])], "front-facing.jpg", { type: "image/jpeg" });
  form.append("consent", "true");
  form.append("capture", photo, photo.name);

  const instance = axios.create({ headers: { "Content-Type": "application/json" } });
  const headers = new axios.AxiosHeaders({ ...instance.defaults.headers.common, ...FACE_ENROLLMENT_FORM_HEADERS });
  const transform = Array.isArray(instance.defaults.transformRequest) ? instance.defaults.transformRequest[0] : instance.defaults.transformRequest;
  const body = transform.call(instance.defaults, form, headers);

  assert.equal(body, form);
  assert.equal(headers.getContentType(), false);
  assert.equal(form.get("consent"), "true");
  assert.equal(form.get("capture").size, 4);
  assert.equal(form.get("capture").type, "image/jpeg");
});

test("AES-GCM biometric encryption round-trips and rejects tampering", () => {
  const previous = process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
  process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY = Buffer.alloc(32, 37).toString("base64");
  try {
    const source = Buffer.from("private enrollment image bytes");
    const encrypted = encryptBiometricBytes(source);
    assert.equal(encrypted.subarray(0, 4).toString(), "MXB1");
    assert.deepEqual(decryptBiometricBytes(encrypted), source);
    const tampered = Buffer.from(encrypted);
    tampered[tampered.length - 1] ^= 1;
    assert.throws(() => decryptBiometricBytes(tampered));
  } finally {
    if (previous === undefined) delete process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
    else process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY = previous;
  }
});

test("biometric encryption fails closed without a valid key", () => {
  const previous = process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
  try {
    delete process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
    assert.throws(() => encryptBiometricBytes(Buffer.from("image")), /not configured/);
    process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY = Buffer.from("too short").toString("base64");
    assert.throws(() => encryptBiometricBytes(Buffer.from("image")), /32-byte key/);
  } finally {
    if (previous === undefined) delete process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY;
    else process.env.HRMS_BIOMETRIC_ENCRYPTION_KEY = previous;
  }
});
