import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { indiaToday } from "@/lib/hrms/leave-service";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const today = indiaToday(); const now = new Date(`${today}T00:00:00.000Z`); const month = `${today.slice(0, 7)}-01`; const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const [approvedToday, upcoming, pending, cancellation, monthly, exceptions] = await Promise.all([
    prisma.leaveApplication.findMany({ where: { status: { in: ["APPROVED", "CANCELLATION_REQUESTED"] }, startDate: { lte: now }, endDate: { gte: now } }, select: { employeeId: true, approvedContributions: true } }),
    prisma.leaveApplication.count({ where: { status: "APPROVED", startDate: { gt: now, lte: new Date(now.getTime() + 30 * 86_400_000) } } }),
    prisma.leaveApplication.count({ where: { status: "PENDING" } }),
    prisma.leaveApplication.count({ where: { status: "CANCELLATION_REQUESTED" } }),
    prisma.leaveApplication.findMany({ where: { status: { in: ["APPROVED", "CANCELLATION_REQUESTED"] }, startDate: { lt: nextMonth }, endDate: { gte: new Date(month) } }, select: { approvedIsPaid: true, approvedContributions: true } }),
    prisma.attendanceException.count({ where: { resolvedAt: null, type: "LEAVE_ATTENDANCE_CONFLICT" } }),
  ]);
  const paidAndUnpaid = { paid: 0, unpaid: 0 };
  for (const application of monthly) if (Array.isArray(application.approvedContributions)) for (const item of application.approvedContributions as Array<{ date: string; days: number }>) if (item.date >= month && item.date < nextMonth.toISOString().slice(0, 10)) paidAndUnpaid[application.approvedIsPaid ? "paid" : "unpaid"] += item.days;
  const peopleToday = new Set(approvedToday.filter((application) => Array.isArray(application.approvedContributions) && application.approvedContributions.some((item) => item && typeof item === "object" && "date" in item && item.date === today)).map((application) => application.employeeId));
  return NextResponse.json({ today, employeesOnApprovedLeaveToday: peopleToday.size, upcomingApprovedApplications: upcoming, pendingApplications: pending, pendingCancellationRequests: cancellation, approvedPaidLeaveDaysThisMonth: paidAndUnpaid.paid, approvedUnpaidLeaveDaysThisMonth: paidAndUnpaid.unpaid, unresolvedLeaveAttendanceConflicts: exceptions }, { headers });
}
