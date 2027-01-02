import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceDateValue, ATTENDANCE_TIME_ZONE } from "@/lib/hrms/attendance-policy";
import { AttendanceExceptionType, AttendancePolicyVersion } from "@/generated/prisma/client";
import { isWeeklyOffOn } from "@/lib/hrms/schedule";
import { isDependentMissingCheckoutException, isEffectiveAttendanceRecord, weeklyOffForDate, weeklyOffOutcomeFromEvents } from "@/lib/hrms/weekly-off-attendance";
import { reconcileAutomaticCheckouts } from "@/lib/hrms/automatic-checkout";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
function parseDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return date.toISOString().slice(0, 10) === value ? date : null;
}
function effectiveShiftForDate(employee: { shift: { id: string; name: string; code: string; startTime: string; endTime: string; gracePeriodMinutes: number } | null; history: { effectiveDate: Date; previousShift: string | null; previousShiftId: string | null; previousShiftStartTime: string | null; previousShiftEndTime: string | null; previousShiftGraceMinutes: number | null; newShift: string | null; newShiftId: string | null; newShiftStartTime: string | null; newShiftEndTime: string | null; newShiftGraceMinutes: number | null }[] }, dateKey: string) {
  const events = employee.history.filter((item) => item.previousShiftStartTime || item.newShiftStartTime || item.previousShiftEndTime || item.newShiftEndTime);
  const prior = events.filter((item) => item.effectiveDate.toISOString().slice(0, 10) <= dateKey).at(-1);
  if (prior) return prior.newShiftStartTime && prior.newShiftEndTime && prior.newShiftGraceMinutes !== null ? { id: prior.newShiftId, name: prior.newShift, startTime: prior.newShiftStartTime, endTime: prior.newShiftEndTime, gracePeriodMinutes: prior.newShiftGraceMinutes } : null;
  const future = events.find((item) => item.effectiveDate.toISOString().slice(0, 10) > dateKey);
  if (future) return future.previousShiftStartTime && future.previousShiftEndTime && future.previousShiftGraceMinutes !== null ? { id: future.previousShiftId, name: future.previousShift, startTime: future.previousShiftStartTime, endTime: future.previousShiftEndTime, gracePeriodMinutes: future.previousShiftGraceMinutes } : null;
  return events.length ? null : employee.shift;
}

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  try { await reconcileAutomaticCheckouts(); } catch { return NextResponse.json({ error: "Automatic checkout reconciliation is temporarily unavailable." }, { status: 503, headers }); }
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
    const incomplete = await prisma.dailyAttendance.findMany({ where: { attendanceDate: date, checkInAt: { not: null }, checkOutAt: null, OR: [{ policyVersion: null }, { policyVersion: AttendancePolicyVersion.LEGACY_DURATION_V1 }] }, select: { id: true, employeeId: true, attendanceDate: true, weeklyOffSnapshot: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } }, employee: { select: { history: { orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }], select: { effectiveDate: true, createdAt: true, previousWeeklyOffDay: true, newWeeklyOffDay: true } } } } } });
    const missingCheckoutCandidates = incomplete.filter((row) => {
      const key = row.attendanceDate.toISOString().slice(0, 10);
      const weeklyOffDay = weeklyOffForDate(key, row.employee.history, row.weeklyOffSnapshot);
      return !(isWeeklyOffOn(date, weeklyOffDay) && weeklyOffOutcomeFromEvents(row.events) === "ACCIDENTAL_NO_WORK");
    });
    if (missingCheckoutCandidates.length) await prisma.attendanceException.createMany({ data: missingCheckoutCandidates.map((row) => ({ employeeId: row.employeeId, attendanceId: row.id, type: AttendanceExceptionType.MISSING_CHECK_OUT, message: "A check-out was not recorded by office closing time." })), skipDuplicates: true });
  }
  const query = (request.nextUrl.searchParams.get("q") || "").trim();
  const [employees, records, events, exceptions, pendingCorrections] = await Promise.all([
    prisma.employee.findMany({
      where: { status: "ACTIVE", archivedAt: null, exit: null, ...(query ? { OR: [{ employeeCode: { contains: query, mode: "insensitive" as const } }, { firstName: { contains: query, mode: "insensitive" as const } }, { lastName: { contains: query, mode: "insensitive" as const } }] } : {}) },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: {
        id: true, employeeCode: true, firstName: true, lastName: true, joiningDate: true,
        departmentId: true, designationId: true, shift: { select: { id: true, name: true, code: true, startTime: true, endTime: true, gracePeriodMinutes: true } },
        department: { select: { name: true } }, designation: { select: { name: true } }, weeklyOffDay: true,
        history: { orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }], select: { effectiveDate: true, createdAt: true, previousShift: true, previousShiftId: true, previousShiftStartTime: true, previousShiftEndTime: true, previousShiftGraceMinutes: true, newShift: true, newShiftId: true, newShiftStartTime: true, newShiftEndTime: true, newShiftGraceMinutes: true, previousWeeklyOffDay: true, newWeeklyOffDay: true } },
        attendance: { where: { attendanceDate: date }, select: { id: true, attendanceDate: true, checkInAt: true, checkOutAt: true, automaticCheckoutProcessedAt: true, lateMinutes: true, status: true, policyVersion: true, checkoutSource: true, checkInVerificationStatus: true, checkOutVerificationStatus: true, weeklyOffSnapshot: true, shiftId: true, shiftCodeSnapshot: true, shiftNameSnapshot: true, shiftStartTimeSnapshot: true, shiftEndTimeSnapshot: true, shiftGracePeriodMinutesSnapshot: true, attempts: { orderBy: { createdAt: "desc" }, take: 2, select: { status: true, score: true, threshold: true, reasonCode: true, createdAt: true } }, evidence: { select: { id: true, type: true, createdAt: true } }, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } } } },
      },
    }),
    prisma.dailyAttendance.findMany({ where: { attendanceDate: date }, select: { employeeId: true, checkInAt: true, checkOutAt: true, status: true, lateMinutes: true, policyVersion: true } }),
    prisma.attendanceEvent.findMany({ where: { occurredAt: { gte: localDayStart, lt: localDayEnd }, eventType: { in: ["FACE_VERIFICATION_FAILED", "CAMERA_CAPTURE_FAILED", "DUPLICATE_ATTEMPT", "ATTENDANCE_EXCEPTION", "SYSTEM_AUTO_CHECKOUT", "EVIDENCE_VIEWED", "ATTENDANCE_CORRECTION_REQUESTED", "ATTENDANCE_CORRECTION_APPROVED", "ATTENDANCE_CORRECTION_REJECTED"] } }, orderBy: { occurredAt: "desc" }, take: 300, select: { id: true, employeeId: true, eventType: true, occurredAt: true, details: true, attempt: { select: { status: true, score: true, threshold: true, reasonCode: true, durationMs: true } }, employee: { select: { employeeCode: true, firstName: true, lastName: true } } } }),
    prisma.attendanceException.findMany({
      where: {
        resolvedAt: null,
        OR: [
          { attendance: { attendanceDate: date } },
          { attendanceId: null, createdAt: { gte: localDayStart, lt: localDayEnd } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: {
        id: true,
        employeeId: true,
        attendanceId: true,
        type: true,
        message: true,
        leaveApplicationId: true,
        createdAt: true,
        employee: { select: { employeeCode: true, firstName: true, lastName: true } },
        attendance: {
          select: {
            attendanceDate: true,
            weeklyOffSnapshot: true,
            events: {
              where: { eventType: "ATTENDANCE_EXCEPTION" },
              orderBy: { createdAt: "desc" },
              select: { details: true },
            },
            employee: {
              select: {
                history: {
                  orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }],
                  select: { effectiveDate: true, createdAt: true, previousWeeklyOffDay: true, newWeeklyOffDay: true },
                },
              },
            },
          },
        },
      },
    }),
    prisma.attendanceCorrectionRequest.count({ where: { status: "PENDING" } }),
  ]);
  const rows = employees.map(({ attendance, history, ...employee }) => {
    const record = attendance[0] || null;
    const weeklyOffDay = weeklyOffForDate(date.toISOString().slice(0, 10), history, record?.weeklyOffSnapshot);
    const effectiveSchedule = effectiveShiftForDate({ shift: employee.shift, history }, date.toISOString().slice(0, 10));
    return { ...employee, joiningDate: employee.joiningDate.toISOString().slice(0, 10), schedule: effectiveSchedule, weeklyOffDay, attendance: record ? { ...record, weeklyOffOutcome: weeklyOffOutcomeFromEvents(record.events) } : null, isWeeklyOff: isWeeklyOffOn(date, weeklyOffDay) };
  });
  const visibleExceptions = exceptions.filter((exception) => {
    if (!exception.attendance) return true;
    const attendanceDate = exception.attendance.attendanceDate.toISOString().slice(0, 10);
    const weeklyOffDay = weeklyOffForDate(attendanceDate, exception.attendance.employee.history, exception.attendance.weeklyOffSnapshot);
    return !isDependentMissingCheckoutException({ type: exception.type, attendanceId: exception.attendanceId, attendanceDate, selectedDate: date.toISOString().slice(0, 10), isWeeklyOff: isWeeklyOffOn(date, weeklyOffDay), outcome: weeklyOffOutcomeFromEvents(exception.attendance.events) });
  });
  const effectiveRecords = records.filter((record) => {
    const row = rows.find((candidate) => candidate.id === record.employeeId);
    return !row || isEffectiveAttendanceRecord({ isWeeklyOff: row.isWeeklyOff, outcome: row.attendance?.weeklyOffOutcome ?? null });
  });
  const weeklyOffEmployees = rows.filter((employee) => employee.isWeeklyOff).length;
  const expectedWorkdays = rows.length - weeklyOffEmployees;
  const workedScheduledDay = rows.filter((employee) => !employee.isWeeklyOff && employee.attendance).length;
  const counts = { active: employees.length, expectedWorkdays, weeklyOff: weeklyOffEmployees, present: effectiveRecords.length, absent: Math.max(0, expectedWorkdays - workedScheduledDay), late: effectiveRecords.filter((record) => record.lateMinutes > 0).length, currentlyCheckedIn: effectiveRecords.filter((record) => record.checkInAt && !record.checkOutAt).length, missingCheckOut: effectiveRecords.filter((record) => record.policyVersion !== AttendancePolicyVersion.CHECK_IN_LATE_DEDUCTION_V1 && record.checkInAt && !record.checkOutAt && date < today).length, failures: events.filter((event) => event.eventType === "FACE_VERIFICATION_FAILED").length, cameraFailures: events.filter((event) => event.eventType === "CAMERA_CAPTURE_FAILED").length, exceptions: visibleExceptions.length, pendingCorrections };
  return NextResponse.json({ date: date.toISOString().slice(0, 10), counts, employees: rows, events, exceptions: visibleExceptions }, { headers });
}
