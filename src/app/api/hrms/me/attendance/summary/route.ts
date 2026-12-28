import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const month = request.nextUrl.searchParams.get("month") || attendanceDateValue(new Date()).toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Choose a valid attendance month." }, { status: 400, headers });
  const [year, monthNumber] = month.split("-").map(Number);
  const period = new Date(Date.UTC(year, monthNumber - 1, 1));
  const item = await prisma.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: employee.id, month: period } }, select: { id: true, month: true, status: true, calculationStatus: true, blockingIssues: true, result: true, calculatedAt: true, reviewedAt: true, approvedAt: true, lockedAt: true } });
  if (!item) return NextResponse.json({ month, item: null }, { headers });
  const source = item.result && typeof item.result === "object" && !Array.isArray(item.result) ? item.result as Record<string, unknown> : {};
  const sourceCounts = source.counts && typeof source.counts === "object" && !Array.isArray(source.counts) ? source.counts as Record<string, unknown> : {};
  const sourceTotals = source.totals && typeof source.totals === "object" && !Array.isArray(source.totals) ? source.totals as Record<string, unknown> : {};
  const sourceSalary = source.salary && typeof source.salary === "object" && !Array.isArray(source.salary) ? source.salary as Record<string, unknown> : {};
  const sourceMonthlyPolicy = source.monthlyPolicy && typeof source.monthlyPolicy === "object" && !Array.isArray(source.monthlyPolicy) ? source.monthlyPolicy as Record<string, unknown> : {};
  const pick = (record: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((key) => Object.hasOwn(record, key)).map((key) => [key, record[key]]));
  const attendanceKeys = ["scheduledWorkingDays", "presentDays", "absentDays", "halfDays", "shortAttendanceDays", "paidLeaveDays", "unpaidLeaveDays", "weeklyOffs", "publicHolidays", "otherPayableDays"];
  const totalKeys = ["paidDays", "unpaidDays", "actualWorkedMinutes", "scheduledWorkingMinutes", "lateArrivals", "actualLateMinutes", "chargeableLateMinutes", "earlyDepartures", "actualEarlyDepartureMinutes", "chargeableEarlyDepartureMinutes", "potentialOvertimeMinutes", "approvedOvertimeMinutes"];
  const salaryKeys = ["monthlyFixedSalary", "salaryDivisor", "dailySalaryRate", "perMinuteRate", "lateDeduction", "earlyDepartureDeduction", "totalAttendanceImpact", "estimatedEarnedFixedSalary", "estimatedAfterTimeDeductions"];
  const policyKeys = ["policyVersion", "selectedMonth", "totalCalendarDays", "weeklyOffDates", "applicableWeeklyOffDays", "salaryDivisor", "eligibleWorkingDays", "referenceRule"];
  const dayKeys = ["date", "status", "scheduledStart", "scheduledEnd", "actualCheckInAt", "actualCheckOutAt", "netWorkedMinutes", "actualLateMinutes", "chargeableLateMinutes", "actualEarlyDepartureMinutes", "chargeableEarlyDepartureMinutes", "potentialOvertimeMinutes", "approvedOvertimeMinutes", "paidDayContribution", "approvedPaidLeaveDays", "approvedUnpaidLeaveDays", "exception"];
  const days = Array.isArray(source.days) ? source.days.map((value) => value && typeof value === "object" && !Array.isArray(value) ? pick(value as Record<string, unknown>, dayKeys) : null).filter(Boolean) : [];
  const safeItem = { id: item.id, month: item.month, status: item.status, calculationStatus: item.calculationStatus, blockingIssues: item.blockingIssues, calculatedAt: item.calculatedAt, reviewedAt: item.reviewedAt, approvedAt: item.approvedAt, lockedAt: item.lockedAt, result: { monthlyPolicy: pick(sourceMonthlyPolicy, policyKeys), counts: pick(sourceCounts, attendanceKeys), totals: pick(sourceTotals, totalKeys), salary: pick(sourceSalary, salaryKeys), days } };
  return NextResponse.json({ month, item: safeItem }, { headers });
}
