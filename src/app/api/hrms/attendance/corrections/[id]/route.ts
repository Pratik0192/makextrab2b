import { AttendanceCorrectionStatus, AttendanceEventType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { lateMinutesAtShift } from "@/lib/hrms/schedule";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
class ReviewError extends Error { constructor(message: string, readonly status: number) { super(message); } }
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params, body = await request.json().catch(() => null);
  if (!body || !["approve", "reject"].includes(body.action) || (body.action === "reject" && (typeof body.remarks !== "string" || !body.remarks.trim())) || String(body.remarks || "").length > 1000) return NextResponse.json({ error: "Choose approve or reject and provide valid review remarks." }, { status: 400, headers });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.attendanceCorrectionRequest.findUnique({ where: { id } });
      if (!current) throw new ReviewError("Correction request not found.", 404);
      if (current.status !== AttendanceCorrectionStatus.PENDING) throw new ReviewError("This correction has already been reviewed.", 409);
      const approved = body.action === "approve", reviewedAt = new Date();
      if (approved) {
        const month = new Date(Date.UTC(current.attendanceDate.getUTCFullYear(), current.attendanceDate.getUTCMonth(), 1));
        const finalisedPayroll = await tx.payrollItem.findFirst({ where: { employeeId: current.employeeId, preparation: { month, finalisedAt: { not: null } } }, select: { id: true } });
        if (finalisedPayroll) throw new ReviewError("Payroll for this month is finalised. Use the authorized post-finalisation adjustment workflow; attendance cannot be changed here.", 409);
      }
      let attendanceId = current.attendanceId;
      let approvedCheckOutAt: Date | null = null;
      if (approved) {
        const checkInAt = current.requestedCheckInAt ?? current.previousCheckInAt;
        const checkOutAt = current.requestedCheckOutAt ?? current.previousCheckOutAt;
        approvedCheckOutAt = checkOutAt;
        const existingAttendance = await tx.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: current.employeeId, attendanceDate: current.attendanceDate } } });
        const shiftId = existingAttendance?.shiftId ?? null;
        const startTime = existingAttendance?.shiftStartTimeSnapshot ?? null;
        const endTime = existingAttendance?.shiftEndTimeSnapshot ?? null;
        const gracePeriodMinutes = existingAttendance?.shiftGracePeriodMinutesSnapshot ?? null;
        if (checkInAt && (!startTime || !endTime || gracePeriodMinutes === null)) {
          throw new ReviewError("This attendance date has no saved shift schedule. Assignments cannot be inferred for historical attendance; review the schedule before approving.", 409);
        }
        const lateMinutes = checkInAt && startTime && gracePeriodMinutes !== null
          ? lateMinutesAtShift(checkInAt, startTime, gracePeriodMinutes, current.attendanceDate)
          : 0;
        const attendance = await tx.dailyAttendance.upsert({ where: { employeeId_attendanceDate: { employeeId: current.employeeId, attendanceDate: current.attendanceDate } }, create: { employeeId: current.employeeId, attendanceDate: current.attendanceDate, shiftId, shiftCodeSnapshot: null, shiftNameSnapshot: null, shiftStartTimeSnapshot: startTime, shiftEndTimeSnapshot: endTime, shiftGracePeriodMinutesSnapshot: gracePeriodMinutes, weeklyOffSnapshot: null, checkInAt, checkOutAt, checkoutSource: checkOutAt ? "ADMIN_CORRECTION" : null, lateMinutes, status: lateMinutes > 0 ? "LATE" : "PRESENT" }, update: { checkInAt, checkOutAt, checkoutSource: checkOutAt ? "ADMIN_CORRECTION" : null, automaticCheckoutProcessedAt: null, lateMinutes, status: lateMinutes > 0 ? "LATE" : "PRESENT" } });
        attendanceId = attendance.id;
      }
      const changed = await tx.attendanceCorrectionRequest.updateMany({ where: { id, status: AttendanceCorrectionStatus.PENDING }, data: { attendanceId, status: approved ? AttendanceCorrectionStatus.APPROVED : AttendanceCorrectionStatus.REJECTED, reviewerId: auth.id, reviewedAt, reviewRemarks: String(body.remarks || "").trim(), approvedCheckInAt: approved ? current.requestedCheckInAt : null, approvedCheckOutAt: approved ? current.requestedCheckOutAt : null } });
      if (changed.count !== 1) throw new ReviewError("This correction has already been reviewed.", 409);
      const updated = await tx.attendanceCorrectionRequest.findUniqueOrThrow({ where: { id } });
      if (approved && approvedCheckOutAt) await tx.attendanceException.updateMany({ where: { attendanceId, type: "MISSING_CHECK_OUT", resolvedAt: null }, data: { resolvedAt: reviewedAt } });
      if (approved) {
        const summaryMonth = new Date(Date.UTC(current.attendanceDate.getUTCFullYear(), current.attendanceDate.getUTCMonth(), 1));
        const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: current.employeeId, month: summaryMonth } } });
        if (summary?.status === "LOCKED") throw new ReviewError("This attendance month is locked. Reopen its summary before approving a correction.", 409);
        if (summary) {
          const issues = Array.isArray(summary.blockingIssues) ? summary.blockingIssues : [];
          const changedSummary = await tx.monthlyAttendanceSummary.updateMany({ where: { id: summary.id, version: summary.version, status: { not: "LOCKED" } }, data: { status: "DRAFT", calculationStatus: "BLOCKED", blockingIssues: [...issues, "Approved attendance correction requires recalculation."], reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, version: { increment: 1 } } });
          if (changedSummary.count !== 1) throw new ReviewError("The attendance summary changed. Refresh before approving this correction.", 409);
          await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: summary.id, actorId: auth.id, action: "CORRECTION_INVALIDATED_SUMMARY", fromStatus: summary.status, toStatus: "DRAFT", version: summary.version + 1, reason: `Attendance correction ${id} approved.`, snapshot: { previousResult: summary.result, previousConfiguration: summary.configurationSnapshot, previousBlockingIssues: summary.blockingIssues } } });
        }
      }
      await tx.attendanceEvent.create({ data: { employeeId: current.employeeId, attendanceId, actorId: auth.id, eventType: approved ? AttendanceEventType.ATTENDANCE_CORRECTION_APPROVED : AttendanceEventType.ATTENDANCE_CORRECTION_REJECTED, details: { correctionRequestId: id, remarks: String(body.remarks || "").trim() } } });
      return updated;
    });
    return NextResponse.json({ item: result }, { headers });
  } catch (error) { if (error instanceof ReviewError) return NextResponse.json({ error: error.message }, { status: error.status, headers }); throw error; }
}
