import { AttendanceEventType, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { isWeeklyOffOn } from "@/lib/hrms/schedule";
import { weeklyOffForDate, weeklyOffOutcomeFromEvents, weeklyOffOutcomeProtectionError, WEEKLY_OFF_OUTCOME_ACTION } from "@/lib/hrms/weekly-off-attendance";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
class OutcomeError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const outcome = body?.outcome;
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (!(["ACCIDENTAL_NO_WORK", "ACTUAL_WORK", "REOPEN_REVIEW"] as const).includes(outcome) || !reason || reason.length > 1000) return NextResponse.json({ error: "Choose an attendance outcome and provide a reason up to 1000 characters." }, { status: 400, headers });

  try {
    const item = await prisma.$transaction(async (tx) => {
      const attendance = await tx.dailyAttendance.findUnique({
        where: { id },
        select: {
          id: true,
          employeeId: true,
          attendanceDate: true,
          checkInAt: true,
          weeklyOffSnapshot: true,
          employee: {
            select: {
              history: {
                orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }],
                select: { effectiveDate: true, createdAt: true, previousWeeklyOffDay: true, newWeeklyOffDay: true },
              },
            },
          },
        },
      });
      if (!attendance) throw new OutcomeError("Attendance record not found.", 404);
      if (!attendance.checkInAt) throw new OutcomeError("Only an attendance record with a check-in can receive a weekly-off outcome.", 409);
      const date = attendanceDateValue(attendance.attendanceDate);
      const weeklyOffDay = weeklyOffForDate(date.toISOString().slice(0, 10), attendance.employee.history, attendance.weeklyOffSnapshot);
      if (!isWeeklyOffOn(date, weeklyOffDay)) throw new OutcomeError("This attendance date is not an effective-dated weekly off for the employee.", 409);
      const summaryMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
      const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: attendance.employeeId, month: summaryMonth } }, select: { id: true, status: true, version: true, result: true, configurationSnapshot: true, blockingIssues: true } });
      const finalisedPayroll = await tx.payrollItem.findFirst({ where: { employeeId: attendance.employeeId, preparation: { month: summaryMonth, finalisedAt: { not: null } } }, select: { id: true } });
      const pendingCorrection = await tx.attendanceCorrectionRequest.findFirst({ where: { employeeId: attendance.employeeId, attendanceDate: date, status: "PENDING" }, select: { id: true } });
      const protectionError = weeklyOffOutcomeProtectionError({ summaryStatus: summary?.status ?? null, payrollFinalised: Boolean(finalisedPayroll), pendingCorrection: Boolean(pendingCorrection) });
      if (protectionError) throw new OutcomeError(protectionError, 409);
      const priorEvents = await tx.attendanceEvent.findMany({ where: { attendanceId: id, eventType: AttendanceEventType.ATTENDANCE_EXCEPTION }, orderBy: { createdAt: "desc" }, select: { details: true }, take: 50 });
      const priorOutcome = weeklyOffOutcomeFromEvents(priorEvents);
      if (outcome === "REOPEN_REVIEW" && !priorOutcome) throw new OutcomeError("There is no prior Super Admin weekly-off outcome to reopen.", 409);
      if (outcome !== "REOPEN_REVIEW" && outcome === priorOutcome) throw new OutcomeError("This weekly-off attendance outcome is already recorded.", 409);
      const now = new Date();
      await tx.attendanceEvent.create({ data: { employeeId: attendance.employeeId, attendanceId: id, actorId: auth.id, eventType: AttendanceEventType.ATTENDANCE_EXCEPTION, occurredAt: now, details: { action: WEEKLY_OFF_OUTCOME_ACTION, outcome, reason, attendanceDate: date.toISOString().slice(0, 10) } as Prisma.InputJsonValue } });
      if (summary) {
        const previousIssues = Array.isArray(summary.blockingIssues) ? summary.blockingIssues : [];
        const changed = await tx.monthlyAttendanceSummary.updateMany({ where: { id: summary.id, version: summary.version, status: { not: "LOCKED" } }, data: { status: "DRAFT", calculationStatus: "BLOCKED", blockingIssues: [...previousIssues, "Weekly-off attendance outcome changed; recalculate before review."], reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, version: { increment: 1 } } });
        if (changed.count !== 1) throw new OutcomeError("The attendance summary changed. Refresh and retry the outcome review.", 409);
        await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: summary.id, actorId: auth.id, action: "WEEKLY_OFF_ATTENDANCE_OUTCOME_RECORDED", fromStatus: summary.status, toStatus: "DRAFT", version: summary.version + 1, reason, snapshot: { outcome, attendanceId: id, attendanceDate: date.toISOString().slice(0, 10), previousResult: summary.result, previousConfiguration: summary.configurationSnapshot, previousBlockingIssues: summary.blockingIssues } as Prisma.InputJsonValue } });
      }
      return { attendanceId: id, outcome, recordedAt: now };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item }, { headers });
  } catch (error) {
    if (error instanceof OutcomeError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") return NextResponse.json({ error: "The attendance record changed concurrently. Refresh and retry." }, { status: 409, headers });
    throw error;
  }
}
