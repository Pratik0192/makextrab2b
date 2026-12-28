import test from "node:test";
import assert from "node:assert/strict";
import { monthlyWorkingDayPolicy } from "./monthly-working-days.ts";

const assignment = (effectiveDate, newWeeklyOffDay = "SUNDAY", previousWeeklyOffDay = null) => ({ effectiveDate, previousWeeklyOffDay, newWeeklyOffDay });

test("full-calendar divisor handles 28, 29, 30 and 31 days and leap years", () => {
  const history = [assignment("2020-01-01")];
  const cases = [
    ["2021-02", 28, 4, 24],
    ["2024-02", 29, 4, 25],
    ["2026-04", 30, 4, 26],
    ["2027-01", 31, 5, 26],
    ["2026-12", 31, 4, 27],
  ];
  for (const [month, calendarDays, offs, divisor] of cases) {
    const result = monthlyWorkingDayPolicy({ month, joiningDate: "2020-01-01", lastWorkingDate: null, history });
    assert.equal(result.totalCalendarDays, calendarDays, month);
    assert.equal(result.applicableWeeklyOffDays, offs, month);
    assert.equal(result.salaryDivisor, divisor, month);
  }
});

test("different employees receive divisors from their own weekly-off days", () => {
  const sunday = monthlyWorkingDayPolicy({ month: "2026-12", joiningDate: "2020-01-01", lastWorkingDate: null, history: [assignment("2020-01-01", "SUNDAY")] });
  const monday = monthlyWorkingDayPolicy({ month: "2026-12", joiningDate: "2020-01-01", lastWorkingDate: null, history: [assignment("2020-01-01", "MONDAY")] });
  assert.equal(sunday.salaryDivisor, 27);
  assert.equal(sunday.applicableWeeklyOffDays, 4);
  assert.equal(monday.salaryDivisor, 27);
  assert.equal(monday.applicableWeeklyOffDays, 4);
  assert.notDeepEqual(sunday.weeklyOffDates, monday.weeklyOffDates);
});

test("effective-dated weekly-off changes apply within the same month", () => {
  const result = monthlyWorkingDayPolicy({ month: "2026-12", joiningDate: "2020-01-01", lastWorkingDate: null, history: [assignment("2020-01-01", "SUNDAY"), assignment("2026-12-15", "MONDAY", "SUNDAY")] });
  assert.deepEqual(result.weeklyOffDates, ["2026-12-06", "2026-12-13", "2026-12-21", "2026-12-28"]);
  assert.equal(result.salaryDivisor, 27);
});

test("mid-month joining and exit restrict eligible days without changing the full-month divisor", () => {
  const joined = monthlyWorkingDayPolicy({ month: "2027-01", joiningDate: "2027-01-15", lastWorkingDate: null, history: [assignment("2027-01-15")] });
  assert.equal(joined.salaryDivisor, 26);
  assert.equal(joined.eligibleWorkingDays, 14);
  assert.equal(joined.weeklyOffByDate["2027-01-03"], "SUNDAY");

  const exited = monthlyWorkingDayPolicy({ month: "2026-12", joiningDate: "2026-01-01", lastWorkingDate: "2026-12-15", history: [assignment("2026-01-01")] });
  assert.equal(exited.salaryDivisor, 27);
  assert.equal(exited.eligibleWorkingDays, 13);
  assert.equal(exited.weeklyOffByDate["2026-12-27"], "SUNDAY");
});

test("incomplete month calculations still use the full calendar divisor", () => {
  const result = monthlyWorkingDayPolicy({ month: "2026-12", joiningDate: "2026-12-10", lastWorkingDate: null, history: [assignment("2026-12-10")] });
  assert.equal(result.totalCalendarDays, 31);
  assert.equal(result.applicableWeeklyOffDays, 4);
  assert.equal(result.salaryDivisor, 27);
  assert.equal(result.eligibleWorkingDays, 19);
});

test("attendance weekly-off snapshots override that date and unverified schedules block the divisor", () => {
  const snapshotted = monthlyWorkingDayPolicy({ month: "2026-12", joiningDate: "2020-01-01", lastWorkingDate: null, history: [assignment("2020-01-01")], weeklyOffSnapshots: new Map([["2026-12-20", "MONDAY"]]) });
  assert.equal(snapshotted.weeklyOffByDate["2026-12-20"], "MONDAY");
  assert.equal(snapshotted.salaryDivisor, 28);
  assert.equal(snapshotted.applicableWeeklyOffDays, 3);

  const missing = monthlyWorkingDayPolicy({ month: "2026-12", joiningDate: "2026-12-10", lastWorkingDate: null, history: [] });
  assert.equal(missing.salaryDivisor, null);
  assert.ok(missing.blockers.some((message) => message.includes("verified weekly-off assignment")));
});
