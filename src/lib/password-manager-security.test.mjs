import test from "node:test";
import assert from "node:assert/strict";
import {
  comparePasswordManagerPin,
  configuredPasswordManagerPin,
  decryptPasswordManagerSecret,
  encryptPasswordManagerSecret,
  isPasswordManagerSecretEncrypted,
  normalizePasswordManagerEmail,
} from "./password-manager-security.ts";

test("PIN stays a string and preserves leading zeroes", () => {
  const previous = process.env.PASSWORD_MANAGER_PIN;
  process.env.PASSWORD_MANAGER_PIN = "019223";
  try {
    assert.equal(configuredPasswordManagerPin(), "019223");
    assert.equal(comparePasswordManagerPin("019223", "019223"), true);
    assert.equal(comparePasswordManagerPin("19223", "019223"), false);
  } finally {
    if (previous === undefined) delete process.env.PASSWORD_MANAGER_PIN;
    else process.env.PASSWORD_MANAGER_PIN = previous;
  }
});

test("missing and malformed PIN configuration fails closed", () => {
  const previous = process.env.PASSWORD_MANAGER_PIN;
  try {
    delete process.env.PASSWORD_MANAGER_PIN;
    assert.throws(() => configuredPasswordManagerPin());
    process.env.PASSWORD_MANAGER_PIN = "12345x";
    assert.throws(() => configuredPasswordManagerPin());
  } finally {
    if (previous === undefined) delete process.env.PASSWORD_MANAGER_PIN;
    else process.env.PASSWORD_MANAGER_PIN = previous;
  }
});

test("credential encryption uses authenticated reversible encryption", () => {
  const previous = process.env.PASSWORD_MANAGER_ENCRYPTION_KEY;
  process.env.PASSWORD_MANAGER_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const a = encryptPasswordManagerSecret("synthetic-example-secret");
    const b = encryptPasswordManagerSecret("synthetic-example-secret");
    assert.equal(isPasswordManagerSecretEncrypted(a), true);
    assert.notEqual(a, b, "each encryption uses a unique nonce");
    assert.deepEqual(decryptPasswordManagerSecret(a), { value: "synthetic-example-secret", legacyPlaintext: false });
    const corrupted = `${a.slice(0, -2)}AA`;
    assert.throws(() => decryptPasswordManagerSecret(corrupted));
  } finally {
    if (previous === undefined) delete process.env.PASSWORD_MANAGER_ENCRYPTION_KEY;
    else process.env.PASSWORD_MANAGER_ENCRYPTION_KEY = previous;
  }
});

test("email normalization accepts omitted values and rejects malformed addresses", () => {
  assert.equal(normalizePasswordManagerEmail("  ADMIN@Example.com "), "admin@example.com");
  assert.equal(normalizePasswordManagerEmail("  "), null);
  assert.equal(normalizePasswordManagerEmail(undefined), null);
  assert.throws(() => normalizePasswordManagerEmail("not-an-email"));
});

