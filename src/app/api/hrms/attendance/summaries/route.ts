import { AttendanceCalculationStatus, AttendanceSummaryStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceSummaryApprovalBlockers } from "@/lib/hrms/attendance-summary-workflow";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
function monthRange(value: string | null) {
  if (!value || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  const [year, month] = value.split("-").map(Number);
  return { key: value, from: new Date(Date.UTC(year, month - 1, 1)), to: new Date(Date.UTC(year, month, 1)) };
}

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const range = monthRange(request.nextUrl.searchParams.get("month"));
  if (!range) return NextResponse.json({ error: "Choose a valid month." }, { status: 400, headers });
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") || 1));
  const pageSize = Math.min(100, Math.max(1, Number(request.nextUrl.searchParams.get("pageSize") || 50)));
  const status = request.nextUrl.searchParams.get("status");
  const calculationStatus = request.nextUrl.searchParams.get("calculationStatus");
  const departmentId = request.nextUrl.searchParams.get("departmentId");
  const designationId = request.nextUrl.searchParams.get("designationId");
  const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 100);
  const workflowStatus: Prisma.MonthlyAttendanceSummaryWhereInput["status"] = status === "CALCULATED" || status === "REVIEWED" ? { in: [AttendanceSummaryStatus.CALCULATED, AttendanceSummaryStatus.REVIEWED] } : status === "APPROVED" || status === "LOCKED" ? { in: [AttendanceSummaryStatus.APPROVED, AttendanceSummaryStatus.LOCKED] } : status === AttendanceSummaryStatus.DRAFT ? AttendanceSummaryStatus.DRAFT : undefined;
  const where: Prisma.MonthlyAttendanceSummaryWhereInput = { month: range.from, ...(workflowStatus ? { status: workflowStatus } : {}), ...(calculationStatus === "READY" || calculationStatus === "BLOCKED" ? { calculationStatus: calculationStatus as AttendanceCalculationStatus } : {}), employee: { ...(departmentId ? { departmentId } : {}), ...(designationId ? { designationId } : {}), ...(q ? { OR: [{ employeeCode: { contains: q, mode: "insensitive" } }, { firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }] } : {}) } };
  const [items, total, pendingCorrections, pendingExceptions] = await prisma.$transaction([
    prisma.monthlyAttendanceSummary.findMany({ where, orderBy: [{ employee: { lastName: "asc" } }, { employee: { firstName: "asc" } }], skip: (page - 1) * pageSize, take: pageSize, select: { id: true, employeeId: true, month: true, status: true, calculationStatus: true, blockingIssues: true, configurationSnapshot: true, result: true, paidDays: true, totalAttendanceImpact: true, calculatedAt: true, reviewedAt: true, approvedAt: true, lockedAt: true, version: true, employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true, department: { select: { name: true } }, designation: { select: { name: true } } } } } }),
    prisma.monthlyAttendanceSummary.count({ where }),
    prisma.attendanceCorrectionRequest.count({ where: { status: "PENDING", attendanceDate: { gte: range.from, lt: range.to } } }),
    prisma.attendanceException.count({ where: { resolvedAt: null, OR: [{ attendance: { attendanceDate: { gte: range.from, lt: range.to } } }, { attendanceId: null, createdAt: { gte: range.from, lt: range.to } }] } }),
  ]);
  const itemsWithEligibility = await Promise.all(items.map(async (item) => {
    const awaitingApproval = item.status === AttendanceSummaryStatus.CALCULATED || item.status === AttendanceSummaryStatus.REVIEWED;
    const needsLegacyProtection = item.status === AttendanceSummaryStatus.APPROVED && item.lockedAt === null;
    if (!awaitingApproval && !needsLegacyProtection) return { ...item, approvalBlockers: [] as string[] };
    const validationTarget = needsLegacyProtection ? { ...item, status: AttendanceSummaryStatus.CALCULATED } : item;
    const approvalBlockers = await prisma.$transaction((tx) => attendanceSummaryApprovalBlockers(tx, validationTarget));
    return { ...item, approvalBlockers };
  }));
  return NextResponse.json({ month: range.key, items: itemsWithEligibility, pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) }, pendingCorrections, pendingExceptions }, { headers });
}

