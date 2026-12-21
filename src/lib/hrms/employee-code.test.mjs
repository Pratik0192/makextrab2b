import test from "node:test";
import assert from "node:assert/strict";
import { formatEmployeeCode } from "./employee-code.ts";

test("formats generated employee IDs without truncating large values", () => {
  assert.equal(formatEmployeeCode(1n), "MXT-EMP-001");
  assert.equal(formatEmployeeCode(999), "MXT-EMP-999");
  assert.equal(formatEmployeeCode(1000), "MXT-EMP-1000");
});
