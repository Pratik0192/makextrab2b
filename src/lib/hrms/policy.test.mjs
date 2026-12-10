import assert from "node:assert/strict";
import test from "node:test";
import { canAccessEmployee, canArchiveEmployee, canLinkUserToEmployee, canManageEmployeePasswords, canSelfAccessEmployee, hasActiveEmployeeMapping, isHrmsEmployeeRole } from "./policy.ts";
import { parseFixedMonthlySalary } from "./config.ts";
import { amount, cleanText, parseDate } from "./validation.ts";
import { insertCreatedMaster } from "./master-list.ts";

test("only employee roles receive self-service access; HR_MANAGER is not an admin", () => {
  for (const role of ["SALES_MANAGER", "SALES_EXECUTIVE", "ACCOUNTS", "INVENTORY", "PURCHASE", "HR_MANAGER", "POS_CASHIER", "EMPLOYEE"]) assert.equal(isHrmsEmployeeRole(role), true);
  assert.equal(isHrmsEmployeeRole("CUSTOMER"), false);
  assert.equal(isHrmsEmployeeRole("SUPER_ADMIN"), false);
});

test("employee ownership prevents ID substitution while Super Admin can administer", () => {
  assert.equal(canAccessEmployee({ id: "user-a", role: "EMPLOYEE" }, { userId: "user-a" }), true);
  assert.equal(canAccessEmployee({ id: "user-a", role: "EMPLOYEE" }, { userId: "user-b" }), false);
  assert.equal(canAccessEmployee({ id: "admin", role: "SUPER_ADMIN" }, { userId: "user-b" }), true);
});

test("Customer accounts cannot be linked as employees", () => {
  assert.equal(canLinkUserToEmployee("SALES_EXECUTIVE"), true);
  assert.equal(canLinkUserToEmployee("CUSTOMER"), false);
});

test("only Super Admin can manage employee passwords", () => {
  assert.equal(canManageEmployeePasswords("SUPER_ADMIN"), true);
  for (const role of ["SALES_MANAGER", "SALES_EXECUTIVE", "ACCOUNTS", "INVENTORY", "PURCHASE", "HR_MANAGER", "POS_CASHIER", "EMPLOYEE", "CUSTOMER"]) assert.equal(canManageEmployeePasswords(role), false);
});

test("duplicate user mapping checks count onboarding and active records but allow inactive history", () => {
  assert.equal(hasActiveEmployeeMapping(["INACTIVE", "RESIGNED"]), false);
  assert.equal(hasActiveEmployeeMapping(["ONBOARDING"]), true);
  assert.equal(hasActiveEmployeeMapping(["ACTIVE"]), true);
});

test("self-service stops on inactive, exited, or archived profiles", () => {
  assert.equal(canSelfAccessEmployee("ACTIVE", null, false), true);
  assert.equal(canSelfAccessEmployee("INACTIVE", null, false), false);
  assert.equal(canSelfAccessEmployee("ACTIVE", null, true), false);
  assert.equal(canSelfAccessEmployee("ACTIVE", "2026-12-01", false), false);
});

test("archival requires all clearance and approved or paid settlement", () => {
  assert.equal(canArchiveEmployee("COMPLETED", [true, true], "APPROVED"), true);
  assert.equal(canArchiveEmployee("COMPLETED", [true], "PAID"), true);
  assert.equal(canArchiveEmployee("COMPLETED", [true, false], "APPROVED"), false);
  assert.equal(canArchiveEmployee("SETTLEMENT_PENDING", [true], "DRAFT"), false);
  assert.equal(canArchiveEmployee("COMPLETED", [], "PAID"), false);
});

test("fixed salary configuration is server-validated and never defaults to zero", () => {
  assert.equal(parseFixedMonthlySalary("21000"), 21000);
  assert.equal(parseFixedMonthlySalary("21000.50"), 21000.5);
  for (const value of [undefined, "", "zero", "0", "-1", "1.234"]) assert.throws(() => parseFixedMonthlySalary(value));
});

test("input validators reject malformed text, dates, and negative money", () => {
  assert.equal(cleanText(" Employee A "), "Employee A");
  assert.equal(cleanText(" "), null);
  assert.equal(parseDate("2026-12-06") instanceof Date, true);
  assert.equal(parseDate("not-a-date"), null);
  assert.equal(amount("100.00"), 100);
  assert.equal(amount("-1"), null);
});

test("new department and designation rows are inserted, de-duplicated, sorted, and keep employee counts", () => {
  const existing = [{ id: "b", name: "Sales", _count: { employees: 2 } }];
  const result = insertCreatedMaster(existing, { id: "a", name: "Accounts", isActive: true }, "");
  assert.deepEqual(result.map((row) => row.name), ["Accounts", "Sales"]);
  assert.deepEqual(result[0]._count, { employees: 0 });
  const replaced = insertCreatedMaster(result, { id: "a", name: "Accounts Updated", isActive: true }, "");
  assert.equal(replaced.length, 2);
  assert.equal(replaced[0].name, "Accounts Updated");
});

test("optimistic master insertion respects the active search query", () => {
  const rows = [{ id: "b", name: "Sales" }];
  assert.equal(insertCreatedMaster(rows, { id: "a", name: "Accounts" }, "sales"), rows);
  assert.equal(insertCreatedMaster(rows, { id: "a", name: "Sales Executive" }, "sales").length, 2);
});
