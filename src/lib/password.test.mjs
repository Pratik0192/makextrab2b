import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, verifyPassword } from "./password.ts";
import { validatePasswordStrength } from "./password-policy.ts";

test("uses the existing strong-password rule", () => {
  assert.equal(validatePasswordStrength("Good-Employee-2026!"), null);
  assert.match(validatePasswordStrength("short"), /12–128/);
  assert.notEqual(validatePasswordStrength("lowercase-no-symbol-2026"), null);
  assert.notEqual(validatePasswordStrength("UPPERCASE-WITH-SYMBOL!"), null);
});

test("stores a bcrypt hash and verifies only the matching password", async () => {
  const password = "Good-Employee-2026!";
  const hash = await hashPassword(password);
  assert.notEqual(hash, password);
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("Wrong-Employee-2026!", hash), false);
});
