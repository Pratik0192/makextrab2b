import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { AttendancePolicyVersion } from "@/generated/prisma/client";
import { reconcileAutomaticCheckouts } from "@/lib/hrms/automatic-checkout";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  try { await reconcileAutomaticCheckouts(); } catch { return NextResponse.json({ error: "Automatic checkout reconciliation is temporarily unavailable." }, { status: 503, headers }); }
  const month = request.nextUrl.searchParams.get("month") || "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Choose a valid month." }, { status: 400, headers });
  const [year, monthNumber] = month.split("-").map(Number), from = new Date(Date.UTC(year, monthNumber - 1, 1)), to = new Date(Date.UTC(year, monthNumber, 1));
  const localStart = new Date(from.getTime() - 330 * 60_000), localEnd = new Date(to.getTime() - 330 * 60_000);
  const [employees, records, exceptions, pendingCorrections] = await Promise.all([
    prisma.employee.findMany({ where: { status: "ACTIVE", archivedAt: null, exit: null }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, employeeCode: true, firstName: true, lastName: true, attendance: { where: { attendanceDate: { gte: from, lt: to } }, orderBy: { attendanceDate: "asc" }, select: { attendanceDate: true, checkInAt: true, checkOutAt: true, lateMinutes: true, status: true, policyVersion: true, checkoutSource: true } } } }),
    prisma.dailyAttendance.findMany({ where: { attendanceDate: { gte: from, lt: to } }, select: { status: true, lateMinutes: true, checkInAt: true, checkOutAt: true, policyVersion: true } }),
    prisma.attendanceException.count({ where: { createdAt: { gte: localStart, lt: localEnd }, resolvedAt: null } }),
    prisma.attendanceCorrectionRequest.count({ where: { status: "PENDING" } }),
  ]);
  const today = attendanceDateValue(new Date());
  return NextResponse.json({ month, counts: { activeEmployees: employees.length, recordedEmployeeDays: records.length, lateEmployeeDays: records.filter((record) => record.lateMinutes > 0).length, checkedInWithoutCheckout: records.filter((record) => record.policyVersion !== AttendancePolicyVersion.CHECK_IN_LATE_DEDUCTION_V1 && record.checkInAt && !record.checkOutAt && from < today).length, openExceptions: exceptions, pendingCorrections }, employees }, { headers });
}
