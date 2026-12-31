import { NextRequest, NextResponse } from "next/server";
import { AttendanceCorrectionStatus, AttendanceStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { resolveAttendanceEligibility } from "@/lib/hrms/attendance-eligibility";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const now = new Date();
  const eligibility = await resolveAttendanceEligibility(prisma, employee.id, now);
  const today = eligibility.attendanceDate;
  const weeklyOffToday = eligibility.status === "WEEKLY_OFF";
  const params = request.nextUrl.searchParams;
  const eligibilityResponse = { status: eligibility.status, message: eligibility.message, leaveTypeName: eligibility.leave?.leaveTypeName ?? null, leaveIsPaid: eligibility.leave?.isPaid ?? null, halfDayLeave: eligibility.leave?.kind === "HALF_DAY" };
  if (params.get("eligibilityOnly") === "true") return NextResponse.json({ eligibility: eligibilityResponse, scheduleDate: today.toISOString().slice(0, 10) }, { headers });
  const month = params.get("month");
  if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Choose a valid attendance month." }, { status: 400, headers });
  const selectedStatus = params.get("status");
  if (selectedStatus && !Object.values(AttendanceStatus).includes(selectedStatus as AttendanceStatus)) return NextResponse.json({ error: "Choose a valid attendance status." }, { status: 400, headers });
  const correctionStatus = params.get("correctionStatus");
  if (correctionStatus && !Object.values(AttendanceCorrectionStatus).includes(correctionStatus as AttendanceCorrectionStatus)) return NextResponse.json({ error: "Choose a valid correction status." }, { status: 400, headers });
  let monthRange: { gte: Date; lt: Date } | undefined;
  if (month) { const [year, number] = month.split("-").map(Number); monthRange = { gte: new Date(Date.UTC(year, number - 1, 1)), lt: new Date(Date.UTC(year, number, 1)) }; }
  const where = { employeeId: employee.id, ...(monthRange ? { attendanceDate: monthRange } : {}), ...(selectedStatus ? { status: selectedStatus as AttendanceStatus } : {}), ...(params.get("late") === "true" ? { lateMinutes: { gt: 0 } } : {}), ...(correctionStatus ? { corrections: { some: { status: correctionStatus as AttendanceCorrectionStatus } } } : {}) };
  const page = Math.max(1, Number(params.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(params.get("pageSize")) || 31));
  const filtered = Boolean(month || selectedStatus || params.get("late") === "true" || correctionStatus || params.has("page"));
  const [todayRecord, history] = await Promise.all([
    prisma.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: employee.id, attendanceDate: today } }, select: { id: true, attendanceDate: true, checkInAt: true, checkOutAt: true, lateMinutes: true, status: true, policyVersion: true, checkoutSource: true, weeklyOffSnapshot: true, checkInVerificationStatus: true, checkOutVerificationStatus: true } }),
    prisma.dailyAttendance.findMany({ where, orderBy: { attendanceDate: "desc" }, skip: filtered ? (page - 1) * pageSize : 0, take: filtered ? pageSize : 31, select: { attendanceDate: true, checkInAt: true, checkOutAt: true, lateMinutes: true, status: true, policyVersion: true, checkoutSource: true, weeklyOffSnapshot: true, shiftNameSnapshot: true, shiftStartTimeSnapshot: true, shiftEndTimeSnapshot: true, corrections: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, status: true, reason: true, reviewRemarks: true, reviewedAt: true, createdAt: true } } } }),
  ]);
  const total = filtered ? await prisma.dailyAttendance.count({ where }) : history.length;
  return NextResponse.json({ today: todayRecord, history, pagination: { page, pageSize: filtered ? pageSize : history.length, total, pages: Math.max(1, Math.ceil(total / (filtered ? pageSize : Math.max(1, history.length)))) }, schedule: eligibility.shift, scheduleDate: today.toISOString().slice(0, 10), weeklyOffToday, eligibility: eligibilityResponse }, { headers });
}
