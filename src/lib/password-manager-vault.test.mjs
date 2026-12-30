import test from "node:test";
import assert from "node:assert/strict";
import { createPasswordManagerVaultToken, verifyPasswordManagerVaultToken } from "./password-manager-vault.ts";

test("vault token is bound to administrator and current application session", () => {
  const previous = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-only-jwt-signing-secret-with-more-than-32-bytes";
  try {
    const token = createPasswordManagerVaultToken("admin-1", "application-session-a");
    assert.equal(verifyPasswordManagerVaultToken(token, "admin-1", "application-session-a"), true);
    assert.equal(verifyPasswordManagerVaultToken(token, "admin-2", "application-session-a"), false);
    assert.equal(verifyPasswordManagerVaultToken(token, "admin-1", "application-session-b"), false);
    assert.equal(verifyPasswordManagerVaultToken("invalid", "admin-1", "application-session-a"), false);
  } finally {
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  }
});

