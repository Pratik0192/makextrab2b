import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceDateValue, ATTENDANCE_TIME_ZONE } from "@/lib/hrms/attendance-policy";
import { isWeeklyOffOn } from "@/lib/hrms/schedule";
import { isEffectiveAttendanceRecord, weeklyOffForDate, weeklyOffOutcomeFromEvents } from "@/lib/hrms/weekly-off-attendance";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;

  const today = attendanceDateValue(new Date());
  const dateKey = today.toISOString().slice(0, 10);
  const [total, active, onboarding, departments, designations, pendingExits, archived, employees, attendance, approvedLeave, pendingCorrections, pendingLeave, payroll] = await Promise.all([
    prisma.employee.count({ where: { archivedAt: null } }),
    prisma.employee.count({ where: { archivedAt: null, status: "ACTIVE", exit: null } }),
    prisma.employee.count({ where: { archivedAt: null, status: "ONBOARDING" } }),
    prisma.department.count({ where: { isActive: true } }),
    prisma.designation.count({ where: { isActive: true } }),
    prisma.employeeExit.count({ where: { status: { not: "COMPLETED" } } }),
    prisma.employee.count({ where: { archivedAt: { not: null } } }),
    prisma.employee.findMany({ where: { status: "ACTIVE", archivedAt: null, exit: null, joiningDate: { lte: today } }, select: { id: true } }),
    prisma.dailyAttendance.findMany({ where: { attendanceDate: today, employee: { status: "ACTIVE", archivedAt: null, exit: null, joiningDate: { lte: today } } }, select: { employeeId: true, lateMinutes: true, weeklyOffSnapshot: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } }, employee: { select: { history: { orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }], select: { effectiveDate: true, createdAt: true, previousWeeklyOffDay: true, newWeeklyOffDay: true } } } } } }),
    prisma.leaveApplication.findMany({ where: { status: { in: ["APPROVED", "CANCELLATION_REQUESTED"] }, startDate: { lte: today }, endDate: { gte: today } }, select: { employeeId: true, approvedContributions: true } }),
    prisma.attendanceCorrectionRequest.count({ where: { status: "PENDING" } }),
    prisma.leaveApplication.count({ where: { status: "PENDING" } }),
    prisma.payrollPreparation.findUnique({ where: { month: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)) }, select: { id: true, month: true, status: true, totalEligibleEmployees: true, totalCalculatedEmployees: true, totalExceptionEmployees: true, totalCalculatedNetSalary: true, totalAdditionalDeductions: true, totalFinalisedPayable: true, totalEffectivePaid: true, totalOutstanding: true } }),
  ]);

  const activeEmployeeIds = new Set(employees.map((employee) => employee.id));
  const onLeaveIds = new Set(approvedLeave.filter((item) => activeEmployeeIds.has(item.employeeId) && Array.isArray(item.approvedContributions) && item.approvedContributions.some((contribution) => contribution && typeof contribution === "object" && "date" in contribution && contribution.date === dateKey)).map((item) => item.employeeId));
  const effectiveAttendance = attendance.filter((record) => {
    const weeklyOff = weeklyOffForDate(dateKey, record.employee.history, record.weeklyOffSnapshot);
    return isEffectiveAttendanceRecord({ isWeeklyOff: isWeeklyOffOn(today, weeklyOff), outcome: weeklyOffOutcomeFromEvents(record.events) });
  });
  const attendanceCounts = {
    present: effectiveAttendance.length,
    onLeave: onLeaveIds.size,
    late: effectiveAttendance.filter((record) => record.lateMinutes > 0).length,
    absent: null,
  };

  const monthLabel = new Intl.DateTimeFormat("en-IN", { timeZone: ATTENDANCE_TIME_ZONE, month: "long", year: "numeric" }).format(today);
  const payrollOverview = payroll ? {
    id: payroll.id,
    month: monthLabel,
    status: payroll.status,
    employeesIncluded: payroll.totalEligibleEmployees,
    calculatedEmployees: payroll.totalCalculatedEmployees,
    exceptions: payroll.totalExceptionEmployees,
    calculatedNet: Number(payroll.totalCalculatedNetSalary),
    deductions: Number(payroll.totalAdditionalDeductions),
    finalisedPayable: Number(payroll.totalFinalisedPayable),
    effectivePaid: Number(payroll.totalEffectivePaid),
    outstanding: Number(payroll.totalOutstanding),
  } : null;

  return NextResponse.json({
    stats: { total, active, onboarding, departments, designations, pendingExits, archived },
    today: { date: dateKey, ...attendanceCounts, absenceUnavailableReason: "No configured daily absence determination point is available. Employees without attendance remain unclassified here.", pendingCorrections, pendingLeave },
    payroll: payrollOverview,
  }, { headers });
}
