import assert from "node:assert/strict";
import test from "node:test";
import { approvedLeaveCoverageForDate, attendanceEligibilityStatus } from "./attendance-eligibility-rules.ts";
import { isWeeklyOffOn } from "./schedule.ts";
import { weeklyOffForDate } from "./weekly-off-attendance.ts";

const date = "2026-12-10";
const application = (status, days, isPaid = true, leaveTypeName = "Casual Leave") => ({
  status,
  approvedContributions: [{ date, days }],
  approvedIsPaid: isPaid,
  leaveType: { name: leaveTypeName },
});

test("only approved effective full-day leave prevents attendance; half-day leave remains eligible", () => {
  assert.equal(approvedLeaveCoverageForDate([application("PENDING", 1)], date), null);
  assert.equal(approvedLeaveCoverageForDate([application("REJECTED", 1)], date), null);
  assert.equal(approvedLeaveCoverageForDate([application("CANCELLED", 1)], date), null);
  assert.deepEqual(approvedLeaveCoverageForDate([application("APPROVED", 1, false)], date), {
    kind: "FULL_DAY",
    leaveTypeName: "Casual Leave",
    isPaid: false,
  });
  assert.equal(attendanceEligibilityStatus(false, approvedLeaveCoverageForDate([application("APPROVED", 1)], date)), "APPROVED_FULL_DAY_LEAVE");
  assert.equal(approvedLeaveCoverageForDate([application("APPROVED", 0.5)], date)?.kind, "HALF_DAY");
  assert.equal(attendanceEligibilityStatus(false, approvedLeaveCoverageForDate([application("APPROVED", 0.5)], date)), "AVAILABLE");
});

test("complementary approved half-days together cover a full attendance day", () => {
  const coverage = approvedLeaveCoverageForDate([
    application("APPROVED", 0.5, true, "Casual Leave"),
    application("APPROVED", 0.5, true, "Earned Leave"),
  ], date);
  assert.deepEqual(coverage, { kind: "FULL_DAY", leaveTypeName: "Casual Leave + Earned Leave", isPaid: true });
  assert.equal(attendanceEligibilityStatus(false, coverage), "APPROVED_FULL_DAY_LEAVE");
});

test("weekly off takes precedence and leaves pending or cancelled do not make working days ineligible", () => {
  assert.equal(attendanceEligibilityStatus(true, application("APPROVED", 1)), "WEEKLY_OFF");
  assert.equal(attendanceEligibilityStatus(false, approvedLeaveCoverageForDate([application("CANCELLATION_REQUESTED", 1)], date)), "APPROVED_FULL_DAY_LEAVE");
  assert.equal(attendanceEligibilityStatus(false, approvedLeaveCoverageForDate([application("PENDING", 1)], date)), "AVAILABLE");
});

test("effective employee weekly-off assignments support non-Sunday offs and scheduled Sundays", () => {
  const history = [{ effectiveDate: "2026-12-01", previousWeeklyOffDay: "SUNDAY", newWeeklyOffDay: "WEDNESDAY" }];
  const wednesdayOff = weeklyOffForDate("2026-12-09", history);
  const sundayWorking = weeklyOffForDate("2026-12-13", history);
  assert.equal(isWeeklyOffOn(new Date("2026-12-09T00:00:00.000Z"), wednesdayOff), true);
  assert.equal(attendanceEligibilityStatus(isWeeklyOffOn(new Date("2026-12-13T00:00:00.000Z"), sundayWorking), null), "AVAILABLE");
});
