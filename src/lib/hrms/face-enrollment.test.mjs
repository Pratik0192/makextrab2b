import assert from "node:assert/strict";
import test from "node:test";
import { canApproveFaceEnrollment, decideFaceSubmissionStatus } from "./face-enrollment-policy.ts";
import { decryptBiometricBytes, encryptBiometricBytes } from "./biometric-crypto.ts";

test("face status cannot pass or approve without both server checks", () => {
  assert.equal(decideFaceSubmissionStatus("UNAVAILABLE", "UNAVAILABLE", false), "PENDING_VERIFICATION");
  assert.equal(decideFaceSubmissionStatus("PASSED", "UNAVAILABLE", false), "PENDING_VERIFICATION");
  assert.equal(decideFaceSubmissionStatus("FAILED", "PASSED", false), "PENDING_VERIFICATION");
  assert.equal(canApproveFaceEnrollment("PENDING_VERIFICATION", "PASSED", "PASSED", true), false);
  assert.equal(canApproveFaceEnrollment("PENDING_APPROVAL", "PASSED", "PASSED", false), true);
});

test("manual review only creates a review-pending state and must still be approved by admin", () => {
  assert.equal(decideFaceSubmissionStatus("UNAVAILABLE", "UNAVAILABLE", true), "PENDING_APPROVAL");
  assert.equal(canApproveFaceEnrollment("PENDING_APPROVAL", "UNAVAILABLE", "UNAVAILABLE", true), true);
  assert.equal(canApproveFaceEnrollment("APPROVED", "PASSED", "PASSED", true), false);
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
