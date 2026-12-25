import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const month = request.nextUrl.searchParams.get("month"); const employeeId = request.nextUrl.searchParams.get("employeeId");
  if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Choose a valid month." }, { status: 400, headers });
  const from = new Date(`${month}-01T00:00:00.000Z`); const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const nextMonth = to.toISOString().slice(0, 7);
  const [applications, summaries, exceptions] = await Promise.all([
    prisma.leaveApplication.findMany({ where: { ...(employeeId ? { employeeId } : {}), startDate: { lt: to }, endDate: { gte: from } }, include: { employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true, department: { select: { name: true } }, designation: { select: { name: true } } } }, leaveType: { select: { id: true, name: true, code: true } } } }),
    prisma.monthlyAttendanceSummary.findMany({ where: { month: from, ...(employeeId ? { employeeId } : {}) }, select: { employeeId: true, status: true, calculationStatus: true, version: true } }),
    prisma.attendanceException.findMany({ where: { resolvedAt: null, createdAt: { gte: from, lt: to }, ...(employeeId ? { employeeId } : {}) }, select: { employeeId: true, id: true, type: true } }),
  ]);
  const grouped = new Map<string, { employee: typeof applications[number]["employee"]; applications: typeof applications; paidDays: number; unpaidDays: number; halfDays: number; byType: Record<string, { code: string; name: string; paidDays: number; unpaidDays: number; applications: number }> }>();
  for (const application of applications) {
    const group = grouped.get(application.employeeId) ?? { employee: application.employee, applications: [], paidDays: 0, unpaidDays: 0, halfDays: 0, byType: {} };
    group.applications.push(application);
    if (application.status === "APPROVED" || application.status === "CANCELLATION_REQUESTED") {
      const contributions = Array.isArray(application.approvedContributions) ? application.approvedContributions as Array<{ date: string; days: number }> : [];
      const effective = contributions.filter((entry) => entry.date >= `${month}-01` && entry.date < `${nextMonth}-01`);
      const days = effective.reduce((sum, entry) => sum + (typeof entry.days === "number" ? entry.days : 0), 0);
      const isPaid = application.approvedIsPaid === true;
      if (isPaid) group.paidDays += days; else group.unpaidDays += days;
      group.halfDays += effective.filter((entry) => entry.days === 0.5).length;
      const key = application.leaveTypeId; const type = group.byType[key] ?? { code: application.leaveType.code, name: application.leaveType.name, paidDays: 0, unpaidDays: 0, applications: 0 };
      if (isPaid) type.paidDays += days; else type.unpaidDays += days;
      type.applications += 1; group.byType[key] = type;
    }
    grouped.set(application.employeeId, group);
  }
  const summaryByEmployee = new Map(summaries.map((item) => [item.employeeId, item]));
  const items = [...grouped.values()].map((group) => ({ employee: group.employee, month, applicationCounts: Object.fromEntries(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "CANCELLED", "CANCELLATION_REQUESTED"].map((status) => [status, group.applications.filter((item) => item.status === status).length])), pendingCancellationRequests: group.applications.filter((item) => item.status === "CANCELLATION_REQUESTED").length, approvedPaidDays: group.paidDays, approvedUnpaidDays: group.unpaidDays, approvedHalfDays: group.halfDays, leaveTypeConsumption: Object.values(group.byType), attendanceIntegration: summaryByEmployee.get(group.employee.id) ?? null, outstandingLeaveRelatedExceptions: exceptions.filter((item) => item.employeeId === group.employee.id) }));
  return NextResponse.json({ month, items, applicationCount: applications.length }, { headers });
}
