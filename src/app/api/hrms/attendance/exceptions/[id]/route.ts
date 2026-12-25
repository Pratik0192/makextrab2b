import { AttendanceEventType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
class ExceptionActionError extends Error { constructor(message: string, readonly status: number) { super(message); } }

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (body?.action !== "resolve" || !reason || reason.length > 1000) return NextResponse.json({ error: "Provide a resolution reason up to 1000 characters." }, { status: 400, headers });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.attendanceException.findUnique({ where: { id }, include: { attendance: { select: { attendanceDate: true } } } });
      if (!current) throw new ExceptionActionError("Attendance exception not found.", 404);
      if (current.resolvedAt) throw new ExceptionActionError("This exception has already been resolved.", 409);
      const at = new Date();
      const monthDate = current.attendance?.attendanceDate ?? attendanceDateValue(current.createdAt);
      const summaryMonth = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth(), 1));
      const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: current.employeeId, month: summaryMonth } } });
      if (summary?.status === "LOCKED") throw new ExceptionActionError("Reopen the locked monthly summary before resolving an exception.", 409);
      const changed = await tx.attendanceException.updateMany({ where: { id, resolvedAt: null }, data: { resolvedAt: at } });
      if (changed.count !== 1) throw new ExceptionActionError("This exception changed. Refresh and try again.", 409);
      await tx.attendanceEvent.create({ data: { employeeId: current.employeeId, attendanceId: current.attendanceId, actorId: auth.id, eventType: AttendanceEventType.ATTENDANCE_EXCEPTION, occurredAt: at, details: { action: "EXCEPTION_RESOLVED", exceptionId: id, type: current.type, reason } } });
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
