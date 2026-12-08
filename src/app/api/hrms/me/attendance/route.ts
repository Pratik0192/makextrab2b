import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const today = attendanceDateValue(new Date());
  const [todayRecord, history] = await Promise.all([
    prisma.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: employee.id, attendanceDate: today } }, select: { id: true, attendanceDate: true, checkInAt: true, checkOutAt: true, lateMinutes: true, status: true, checkInVerificationStatus: true, checkOutVerificationStatus: true } }),
    prisma.dailyAttendance.findMany({ where: { employeeId: employee.id }, orderBy: { attendanceDate: "desc" }, take: 31, select: { attendanceDate: true, checkInAt: true, checkOutAt: true, lateMinutes: true, status: true } }),
  ]);
  return NextResponse.json({ today: todayRecord, history }, { headers });
}
