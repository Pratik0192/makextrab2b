import { LeaveApplicationStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { readPublicHolidays } from "@/lib/hrms/leave-service";
import { leaveWeekday } from "@/lib/hrms/leave";
import { weeklyOffForDate } from "@/lib/hrms/weekly-off-attendance";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const params = request.nextUrl.searchParams; const fromValue = params.get("from"); const toValue = params.get("to"); const q = params.get("q")?.trim().slice(0, 100); const status = params.get("status");
  if (!fromValue || !toValue || !/^\d{4}-\d{2}-\d{2}$/.test(fromValue) || !/^\d{4}-\d{2}-\d{2}$/.test(toValue) || toValue < fromValue) return NextResponse.json({ error: "Choose a valid calendar date range." }, { status: 400, headers });
  const from = new Date(`${fromValue}T00:00:00.000Z`); const to = new Date(`${toValue}T00:00:00.000Z`); const employeeId = params.get("employeeId"); const departmentId = params.get("departmentId"); const leaveTypeId = params.get("leaveTypeId");
  if ((to.getTime() - from.getTime()) / 86_400_000 > 92) return NextResponse.json({ error: "Calendar ranges are limited to 93 days." }, { status: 400, headers });
  const allowedStatuses = [LeaveApplicationStatus.PENDING, LeaveApplicationStatus.APPROVED, LeaveApplicationStatus.CANCELLATION_REQUESTED] as const;
  const where: Prisma.LeaveApplicationWhereInput = { status: status && allowedStatuses.some((value) => value === status) ? status as (typeof allowedStatuses)[number] : { in: [...allowedStatuses] }, startDate: { lte: to }, endDate: { gte: from }, ...(employeeId ? { employeeId } : {}), ...(leaveTypeId ? { leaveTypeId } : {}), ...(departmentId ? { employee: { departmentId } } : {}), ...(q ? { OR: [{ employee: { employeeCode: { contains: q, mode: "insensitive" } } }, { employee: { firstName: { contains: q, mode: "insensitive" } } }, { employee: { lastName: { contains: q, mode: "insensitive" } } }, { leaveType: { name: { contains: q, mode: "insensitive" } } }, { leaveType: { code: { contains: q, mode: "insensitive" } } }] } : {}) };
  const applications = await prisma.leaveApplication.findMany({ where, orderBy: [{ startDate: "asc" }, { employee: { lastName: "asc" } }], select: { id: true, status: true, approvedIsPaid: true, startDate: true, endDate: true, requestedContributions: true, approvedContributions: true, employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true, department: { select: { name: true } } } }, leaveType: { select: { name: true, code: true, isPaid: true } } } });
  const days = applications.flatMap((application) => {
    const activeApproved = application.status === "APPROVED" || application.status === "CANCELLATION_REQUESTED";
    const values = activeApproved && Array.isArray(application.approvedContributions) ? application.approvedContributions : Array.isArray(application.requestedContributions) ? application.requestedContributions : [];
    return (values as Array<{ date: string; days: number }>).filter((item) => item.date >= fromValue && item.date <= toValue).map((item) => ({ applicationId: application.id, date: item.date, days: item.days, status: application.status, isPaid: activeApproved ? application.approvedIsPaid : application.leaveType.isPaid, leaveType: application.leaveType, employee: application.employee }));
  });
  let holidays: string[] = [];
  try { holidays = [...readPublicHolidays()].filter((date) => date >= fromValue && date <= toValue); }
  catch { return NextResponse.json({ error: "The server public holiday list is invalid." }, { status: 503, headers }); }
  const employees = await prisma.employee.findMany({ where: { status: "ACTIVE", archivedAt: null, ...(departmentId ? { departmentId } : {}), ...(employeeId ? { id: employeeId } : {}) }, select: { weeklyOffDay: true, history: { orderBy: { effectiveDate: "asc" }, select: { effectiveDate: true, createdAt: true, previousWeeklyOffDay: true, newWeeklyOffDay: true } } } });
  const weeklyOffs: Array<{ date: string; employeeCount: number }> = [];
  for (let cursor = from; cursor <= to; cursor = new Date(cursor.getTime() + 86_400_000)) { const date = cursor.toISOString().slice(0, 10); const count = employees.filter((employee) => weeklyOffForDate(date, employee.history, employee.history.length ? null : employee.weeklyOffDay) === leaveWeekday(date)).length; if (count) weeklyOffs.push({ date, employeeCount: count }); }
  return NextResponse.json({ from: fromValue, to: toValue, days, publicHolidays: holidays, weeklyOffs }, { headers });
}
