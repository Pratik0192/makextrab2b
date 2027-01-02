import test from "node:test";
import assert from "node:assert/strict";
import { addMonths, monthDateKeys, monthGridDateKeys } from "./leave-calendar-display.ts";

test("monthly date keys include leap and non-leap February correctly", () => {
  assert.equal(monthDateKeys("2024-02").length, 29);
  assert.equal(monthDateKeys("2023-02").length, 28);
});

test("calendar grid starts Monday and includes only whole displayed weeks", () => {
  const dates = monthGridDateKeys("2026-12");
  assert.equal(dates.length % 7, 0);
  assert.equal(dates.length, 35);
  assert.equal(new Date(`${dates[0]}T00:00:00.000Z`).getUTCDay(), 1);
  assert.equal(dates.includes("2026-12-01"), true);
  assert.equal(dates.includes("2026-12-31"), true);
});

test("calendar grid accommodates a month spanning six Monday-first weeks", () => {
  const dates = monthGridDateKeys("2026-08");
  assert.equal(dates.length, 42);
  assert.equal(dates.includes("2026-08-01"), true);
  assert.equal(dates.includes("2026-08-31"), true);
});

test("month navigation crosses year boundaries", () => {
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
});
