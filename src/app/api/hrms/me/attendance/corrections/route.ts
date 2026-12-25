import { AttendanceEventType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { attendanceDateKey, attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { consumeRateLimit } from "@/lib/auth";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const items = await prisma.attendanceCorrectionRequest.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, attendanceDate: true, requestedCheckInAt: true, requestedCheckOutAt: true, previousCheckInAt: true, previousCheckOutAt: true, reason: true, status: true, reviewedAt: true, createdAt: true } });
  return NextResponse.json({ items }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const rate = consumeRateLimit(`hrms-attendance-correction:${auth.id}`, 12, 60 * 60 * 1000);
  if (!rate.allowed) return NextResponse.json({ error: "Correction request limit reached. Try again later." }, { status: 429, headers: { ...headers, "Retry-After": String(rate.retryAfterSeconds) } });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) || typeof body.reason !== "string" || body.reason.trim().length < 5 || body.reason.length > 1000) return NextResponse.json({ error: "Provide an attendance date and a reason of at least five characters." }, { status: 400, headers });
  const date = new Date(`${body.date}T00:00:00.000Z`), checkIn = body.checkInAt ? new Date(body.checkInAt) : null, checkOut = body.checkOutAt ? new Date(body.checkOutAt) : null;
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== body.date || date > attendanceDateValue(new Date()) || (checkIn && (!Number.isFinite(checkIn.getTime()) || attendanceDateKey(checkIn) !== body.date)) || (checkOut && (!Number.isFinite(checkOut.getTime()) || attendanceDateKey(checkOut) !== body.date)) || (!checkIn && !checkOut) || (checkIn && checkOut && checkOut <= checkIn)) return NextResponse.json({ error: "The requested attendance times are invalid." }, { status: 400, headers });
  const summaryMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const [summary, finalisedPayroll] = await Promise.all([
    prisma.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: employee.id, month: summaryMonth } }, select: { status: true } }),
    prisma.payrollItem.findFirst({ where: { employeeId: employee.id, preparation: { month: summaryMonth, finalisedAt: { not: null } } }, select: { id: true } }),
  ]);
  if (summary?.status === "LOCKED" || finalisedPayroll) return NextResponse.json({ error: "This attendance month is locked or payroll is finalised. Contact Super Admin for the authorized correction and payroll adjustment workflow." }, { status: 409, headers });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const current = await tx.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: employee.id, attendanceDate: date } } });
      if (checkOut && !checkIn && !current?.checkInAt) throw new Error("CORRECTION_CHECK_IN_REQUIRED");
      const pending = await tx.attendanceCorrectionRequest.findFirst({ where: { employeeId: employee.id, attendanceDate: date, status: "PENDING" }, select: { id: true } });
      if (pending) throw new Error("CORRECTION_DUPLICATE");
      const row = await tx.attendanceCorrectionRequest.create({ data: { employeeId: employee.id, attendanceId: current?.id, attendanceDate: date, requestedCheckInAt: checkIn, requestedCheckOutAt: checkOut, previousCheckInAt: current?.checkInAt, previousCheckOutAt: current?.checkOutAt, reason: body.reason.trim() } });
      await tx.attendanceEvent.create({ data: { employeeId: employee.id, attendanceId: current?.id, actorId: auth.id, eventType: AttendanceEventType.ATTENDANCE_CORRECTION_REQUESTED, details: { correctionRequestId: row.id, date: body.date } } });
      return row;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item }, { status: 201, headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "CORRECTION_DUPLICATE") return NextResponse.json({ error: "A correction request for this date is already awaiting review." }, { status: 409, headers });
    if (code === "CORRECTION_CHECK_IN_REQUIRED") return NextResponse.json({ error: "A check-out correction requires an existing or requested check-in." }, { status: 400, headers });
    throw error;
  }
}
