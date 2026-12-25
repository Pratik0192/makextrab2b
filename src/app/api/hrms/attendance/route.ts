import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceDateValue, ATTENDANCE_TIME_ZONE } from "@/lib/hrms/attendance-policy";
import { AttendanceExceptionType } from "@/generated/prisma/client";
import { isWeeklyOffOn } from "@/lib/hrms/schedule";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
function parseDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.toISOString().slice(0, 10) === value ? date : null;
}

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const dateQuery = request.nextUrl.searchParams.get("date"), requested = parseDate(dateQuery);
  if (dateQuery && !requested) return NextResponse.json({ error: "Choose a valid attendance date." }, { status: 400, headers });
  const today = attendanceDateValue(new Date());
  const date = requested || today;
  if (date > today) return NextResponse.json({ error: "Attendance is not available for a future date." }, { status: 400, headers });
  const localDayStart = new Date(date.getTime() - 330 * 60_000);
  const localDayEnd = new Date(localDayStart.getTime() + 86_400_000);
  const now = new Date();
  const localTime = new Intl.DateTimeFormat("en-GB", { timeZone: ATTENDANCE_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  if (date < today || (date.getTime() === today.getTime() && localTime >= "20:00")) {
    const incomplete = await prisma.dailyAttendance.findMany({ where: { attendanceDate: date, checkInAt: { not: null }, checkOutAt: null }, select: { id: true, employeeId: true } });
    if (incomplete.length) await prisma.attendanceException.createMany({ data: incomplete.map((row) => ({ employeeId: row.employeeId, attendanceId: row.id, type: AttendanceExceptionType.MISSING_CHECK_OUT, message: "A check-out was not recorded by office closing time." })), skipDuplicates: true });
  }
  const query = (request.nextUrl.searchParams.get("q") || "").trim();
  const [employees, records, events, exceptions, pendingCorrections] = await Promise.all([
    prisma.employee.findMany({ where: { status: "ACTIVE", archivedAt: null, exit: null, ...(query ? { OR: [{ employeeCode: { contains: query, mode: "insensitive" as const } }, { firstName: { contains: query, mode: "insensitive" as const } }, { lastName: { contains: query, mode: "insensitive" as const } }] } : {}) }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, employeeCode: true, firstName: true, lastName: true, weeklyOffDay: true, attendance: { where: { attendanceDate: date }, select: { id: true, attendanceDate: true, checkInAt: true, checkOutAt: true, lateMinutes: true, status: true, checkInVerificationStatus: true, checkOutVerificationStatus: true, attempts: { orderBy: { createdAt: "desc" }, take: 2, select: { status: true, score: true, threshold: true, reasonCode: true, createdAt: true } }, evidence: { select: { id: true, type: true, createdAt: true } } } } } }),
    prisma.dailyAttendance.findMany({ where: { attendanceDate: date }, select: { checkInAt: true, checkOutAt: true, status: true, lateMinutes: true } }),
    prisma.attendanceEvent.findMany({ where: { occurredAt: { gte: localDayStart, lt: localDayEnd }, eventType: { in: ["FACE_VERIFICATION_FAILED", "CAMERA_CAPTURE_FAILED", "DUPLICATE_ATTEMPT", "ATTENDANCE_EXCEPTION", "EVIDENCE_VIEWED", "ATTENDANCE_CORRECTION_REQUESTED", "ATTENDANCE_CORRECTION_APPROVED", "ATTENDANCE_CORRECTION_REJECTED"] } }, orderBy: { occurredAt: "desc" }, take: 300, select: { id: true, employeeId: true, eventType: true, occurredAt: true, details: true, attempt: { select: { status: true, score: true, threshold: true, reasonCode: true, durationMs: true } }, employee: { select: { employeeCode: true, firstName: true, lastName: true } } } }),
    prisma.attendanceException.findMany({ where: { createdAt: { gte: localDayStart, lt: localDayEnd }, resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 300, select: { id: true, employeeId: true, type: true, message: true, leaveApplicationId: true, createdAt: true, employee: { select: { employeeCode: true, firstName: true, lastName: true } } } }),
    prisma.attendanceCorrectionRequest.count({ where: { status: "PENDING" } }),
  ]);
  const rows = employees.map(({ attendance, ...employee }) => ({ ...employee, attendance: attendance[0] || null, isWeeklyOff: isWeeklyOffOn(date, employee.weeklyOffDay) }));
  const weeklyOffEmployees = rows.filter((employee) => employee.isWeeklyOff).length;
  const expectedWorkdays = rows.length - weeklyOffEmployees;
  const workedScheduledDay = rows.filter((employee) => !employee.isWeeklyOff && employee.attendance).length;
  const counts = { active: employees.length, expectedWorkdays, weeklyOff: weeklyOffEmployees, present: records.length, absent: Math.max(0, expectedWorkdays - workedScheduledDay), late: records.filter((record) => record.lateMinutes > 0).length, currentlyCheckedIn: records.filter((record) => record.checkInAt && !record.checkOutAt).length, missingCheckOut: records.filter((record) => record.checkInAt && !record.checkOutAt && date < today).length, failures: events.filter((event) => event.eventType === "FACE_VERIFICATION_FAILED").length, cameraFailures: events.filter((event) => event.eventType === "CAMERA_CAPTURE_FAILED").length, exceptions: exceptions.length, pendingCorrections };
  return NextResponse.json({ date: date.toISOString().slice(0, 10), counts, employees: rows, events, exceptions }, { headers });
}
