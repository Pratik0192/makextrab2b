import { AttendanceEventType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { attendanceDateKey, attendanceDateValue } from "@/lib/hrms/attendance-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const items = await prisma.attendanceCorrectionRequest.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, attendanceDate: true, requestedCheckInAt: true, requestedCheckOutAt: true, reason: true, status: true, reviewedAt: true, reviewRemarks: true, createdAt: true } });
  return NextResponse.json({ items }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) || typeof body.reason !== "string" || body.reason.trim().length < 5 || body.reason.length > 1000) return NextResponse.json({ error: "Provide an attendance date and a reason of at least five characters." }, { status: 400, headers });
  const date = new Date(`${body.date}T00:00:00.000Z`), checkIn = body.checkInAt ? new Date(body.checkInAt) : null, checkOut = body.checkOutAt ? new Date(body.checkOutAt) : null;
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== body.date || date > attendanceDateValue(new Date()) || (checkIn && (!Number.isFinite(checkIn.getTime()) || attendanceDateKey(checkIn) !== body.date)) || (checkOut && (!Number.isFinite(checkOut.getTime()) || attendanceDateKey(checkOut) !== body.date)) || (!checkIn && !checkOut) || (checkIn && checkOut && checkOut <= checkIn)) return NextResponse.json({ error: "The requested attendance times are invalid." }, { status: 400, headers });
  const current = await prisma.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: employee.id, attendanceDate: date } } });
  if (checkOut && !checkIn && !current?.checkInAt) return NextResponse.json({ error: "A check-out correction requires an existing or requested check-in." }, { status: 400, headers });
  const pending = await prisma.attendanceCorrectionRequest.findFirst({ where: { employeeId: employee.id, attendanceDate: date, status: "PENDING" }, select: { id: true } });
  if (pending) return NextResponse.json({ error: "A correction request for this date is already awaiting review." }, { status: 409, headers });
  const item = await prisma.$transaction(async (tx) => {
    const row = await tx.attendanceCorrectionRequest.create({ data: { employeeId: employee.id, attendanceId: current?.id, attendanceDate: date, requestedCheckInAt: checkIn, requestedCheckOutAt: checkOut, previousCheckInAt: current?.checkInAt, previousCheckOutAt: current?.checkOutAt, reason: body.reason.trim() } });
    await tx.attendanceEvent.create({ data: { employeeId: employee.id, attendanceId: current?.id, actorId: auth.id, eventType: AttendanceEventType.ATTENDANCE_CORRECTION_REQUESTED, details: { correctionRequestId: row.id, date: body.date } } });
    return row;
  });
  return NextResponse.json({ item }, { status: 201, headers });
}
