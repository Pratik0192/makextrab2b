import assert from "node:assert/strict";
import test from "node:test";
import { validateEmployeeAccountInput } from "./employee-account.ts";

const strongPassword = "Strong-Employee-2026!";

test("new employee login requires valid email, role, password, and confirmation", () => {
  const base = { mode: "create", email: "employee@example.com", role: "EMPLOYEE", password: strongPassword, confirmPassword: strongPassword };
  assert.equal(validateEmployeeAccountInput(base), null);
  assert.match(validateEmployeeAccountInput({ ...base, email: "" }), /email address/);
  assert.match(validateEmployeeAccountInput({ ...base, role: "CUSTOMER" }), /internal employee role/);
  assert.match(validateEmployeeAccountInput({ ...base, password: "", confirmPassword: "" }), /required/);
  assert.match(validateEmployeeAccountInput({ ...base, password: "" }), /required/);
  assert.match(validateEmployeeAccountInput({ ...base, confirmPassword: "" }), /required/);
  assert.match(validateEmployeeAccountInput({ ...base, email: "not-an-email" }), /email address/);
  assert.match(validateEmployeeAccountInput({ ...base, confirmPassword: "Different-Employee-2026!" }), /do not match/);
  assert.match(validateEmployeeAccountInput({ ...base, password: "weak", confirmPassword: "weak" }), /12–128/);
});

test("linking an existing account needs a user id but does not require a password", () => {
  assert.equal(validateEmployeeAccountInput({ mode: "link", userId: "existing-user" }), null);
  assert.match(validateEmployeeAccountInput({ mode: "link" }), /Choose an existing user/);
});

test("no-login mode is accepted only when the caller explicitly allows it", () => {
  assert.equal(validateEmployeeAccountInput({ mode: "none" }, true), null);
  assert.match(validateEmployeeAccountInput({ mode: "none" }), /create or link/);
});
