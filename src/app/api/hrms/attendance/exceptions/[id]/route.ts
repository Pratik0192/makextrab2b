import { AttendanceEventType, AttendanceExceptionType, LeaveApplicationStatus, LeaveLedgerDirection, LeaveLedgerType, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { recordLeaveLedger } from "@/lib/hrms/leave-service";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
class ExceptionActionError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (body?.action !== "resolve" || !reason || reason.length > 1000) return NextResponse.json({ error: "Provide a resolution reason up to 1000 characters." }, { status: 400, headers });
  const leaveResolution = body?.leaveResolution;
  if (leaveResolution !== undefined && leaveResolution !== "ATTENDANCE_PREVAILS" && leaveResolution !== "LEAVE_PREVAILS") return NextResponse.json({ error: "Choose whether attendance or approved leave prevails." }, { status: 400, headers });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.attendanceException.findUnique({ where: { id }, include: { attendance: { select: { id: true, attendanceDate: true } } } });
      if (!current) throw new ExceptionActionError("Attendance exception not found.", 404);
      if (current.resolvedAt) throw new ExceptionActionError("This exception has already been resolved.", 409);
      if (current.type === AttendanceExceptionType.LEAVE_ATTENDANCE_CONFLICT && (!current.leaveApplicationId || !current.attendance || !leaveResolution)) throw new ExceptionActionError("Choose whether attendance or approved leave prevails for this leave conflict.", 400);
      if (current.type !== AttendanceExceptionType.LEAVE_ATTENDANCE_CONFLICT && leaveResolution) throw new ExceptionActionError("A leave resolution is only valid for a leave-attendance conflict.", 400);
      const at = new Date();
      const monthDate = current.attendance?.attendanceDate ?? attendanceDateValue(current.createdAt);
      const summaryMonth = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth(), 1));
      const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: current.employeeId, month: summaryMonth } } });
      if (summary?.status === "LOCKED") throw new ExceptionActionError("Reopen the locked monthly summary before resolving an exception.", 409);
      if (current.type === AttendanceExceptionType.LEAVE_ATTENDANCE_CONFLICT && current.leaveApplicationId && current.attendance) {
        const date = current.attendance.attendanceDate;
        const candidates = await tx.leaveApplication.findMany({ where: { employeeId: current.employeeId, status: { in: [LeaveApplicationStatus.APPROVED, LeaveApplicationStatus.CANCELLATION_REQUESTED] }, startDate: { lte: date }, endDate: { gte: date } }, select: { id: true, leaveTypeId: true, status: true, approvedIsPaid: true, approvedContributions: true } });
        const effective = candidates.filter((application) => Array.isArray(application.approvedContributions) && application.approvedContributions.some((item) => item && typeof item === "object" && "date" in item && item.date === date.toISOString().slice(0, 10)));
        if (!effective.length) throw new ExceptionActionError("No effective approved leave remains for this attendance date.", 409);
        for (const application of effective) {
          await tx.leaveAttendanceResolution.create({ data: { applicationId: application.id, attendanceId: current.attendance.id, date, resolution: leaveResolution, reason, reviewedById: auth.id } });
          await tx.leaveApplicationHistory.create({ data: { applicationId: application.id, actorId: auth.id, fromStatus: application.status, toStatus: application.status, action: "ATTENDANCE_CONFLICT_RESOLVED", reason, details: { date: date.toISOString().slice(0, 10), resolution: leaveResolution, attendanceExceptionId: id } as Prisma.InputJsonValue } });
          if (leaveResolution === "ATTENDANCE_PREVAILS" && application.approvedIsPaid) {
            const original = await tx.leaveLedgerEntry.findFirst({ where: { applicationId: application.id, type: LeaveLedgerType.LEAVE_CONSUMED, effectiveDate: date }, include: { reversal: { select: { id: true } } } });
            if (original && !original.reversal) await recordLeaveLedger(tx, { employeeId: original.employeeId, leaveTypeId: original.leaveTypeId, allocationPeriod: original.allocationPeriod.toISOString().slice(0, 10), type: LeaveLedgerType.LEAVE_RESTORED, direction: LeaveLedgerDirection.CREDIT, amountHundredths: Math.round(Number(original.amount) * 100), applicationId: application.id, reversalOfId: original.id, effectiveDate: date.toISOString().slice(0, 10), reason: `Attendance prevailed for leave conflict ${id}: ${reason}`, idempotencyKey: `leave:${application.id}:conflict-restore:${date.toISOString().slice(0, 10)}`, actorId: auth.id });
          }
        }
      }
      const changed = await tx.attendanceException.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: at } });
      if (changed.count !== 1) throw new ExceptionActionError("This exception changed. Refresh and try again.", 409);
      await tx.attendanceEvent.create({ data: { employeeId: current.employeeId, attendanceId: current.attendanceId, actorId: auth.id, eventType: AttendanceEventType.ATTENDANCE_EXCEPTION, occurredAt: at, details: { action: "EXCEPTION_RESOLVED", exceptionId: id, type: current.type, reason, leaveResolution: leaveResolution ?? null } as Prisma.InputJsonValue } });
      if (summary) {
        const issues = Array.isArray(summary.blockingIssues) ? summary.blockingIssues : [];
        const summaryChanged = await tx.monthlyAttendanceSummary.updateMany({ where: { id: summary.id, version: summary.version, status: { not: "LOCKED" } }, data: { status: "DRAFT", calculationStatus: "BLOCKED", blockingIssues: [...issues, "An attendance exception was resolved; recalculate before review."], reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, version: { increment: 1 } } });
        if (summaryChanged.count !== 1) throw new ExceptionActionError("The summary changed. Refresh and resolve the exception again.", 409);
        await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: summary.id, actorId: auth.id, action: "EXCEPTION_RESOLVED_SUMMARY_INVALIDATED", fromStatus: summary.status, toStatus: "DRAFT", version: summary.version + 1, reason, snapshot: { exceptionId: id, previousResult: summary.result, previousConfiguration: summary.configurationSnapshot, previousBlockingIssues: summary.blockingIssues } } });
      }
      return tx.attendanceException.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item: result }, { headers });
  } catch (error) {
    if (error instanceof ExceptionActionError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") return NextResponse.json({ error: "Attendance exception changed concurrently. Refresh and retry." }, { status: 409, headers });
    throw error;
  }
}
