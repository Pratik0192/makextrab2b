import { AttendanceEventType, AttendancePolicyVersion, AttendanceVerificationStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { automaticCheckoutEligibility, canReconcileAutomaticCheckout } from "@/lib/hrms/automatic-checkout-policy";
import { isWeeklyOffOn } from "@/lib/hrms/schedule";

const dateKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Reconciles only rows explicitly stamped with the automatic-checkout policy.
 * The scheduled shift end is the effective checkout; processing time is stored
 * separately. No employee verification, image or verification attempt is made.
 */
export async function reconcileAutomaticCheckouts(now = new Date()) {
  const rows = await prisma.dailyAttendance.findMany({
    where: { policyVersion: AttendancePolicyVersion.CHECK_IN_LATE_DEDUCTION_V1, checkInAt: { not: null }, checkInVerificationStatus: AttendanceVerificationStatus.PASSED, checkOutAt: null },
    orderBy: [{ attendanceDate: "asc" }, { createdAt: "asc" }],
    select: {
      id: true, employeeId: true, attendanceDate: true, checkInAt: true,
      shiftStartTimeSnapshot: true, shiftEndTimeSnapshot: true, weeklyOffSnapshot: true,
      events: { where: { eventType: AttendanceEventType.ATTENDANCE_EXCEPTION }, orderBy: { createdAt: "desc" }, select: { details: true } },
      exceptions: { where: { resolvedAt: null }, select: { id: true } },
      corrections: { where: { status: "PENDING" }, select: { id: true } },
    },
  });
  let closed = 0;
  let skipped = 0;
  for (const row of rows) {
    const date = dateKey(row.attendanceDate);
    if (!row.weeklyOffSnapshot) { skipped++; continue; }
    const isWeeklyOff = isWeeklyOffOn(new Date(`${date}T00:00:00.000Z`), row.weeklyOffSnapshot);
    const decision = automaticCheckoutEligibility({ date, checkInAt: row.checkInAt, shiftStartTime: row.shiftStartTimeSnapshot, shiftEndTime: row.shiftEndTimeSnapshot, now, isWeeklyOff, hasUnresolvedException: row.exceptions.length > 0, hasPendingCorrection: row.corrections.length > 0 });
    if (!decision.due || !decision.end) { skipped++; continue; }
    const end = decision.end;
    try {
      const didClose = await prisma.$transaction(async (tx) => {
        const month = new Date(Date.UTC(row.attendanceDate.getUTCFullYear(), row.attendanceDate.getUTCMonth(), 1));
        const existingSummary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: row.employeeId, month } }, select: { id: true, status: true } });
        const finalisedPayroll = await tx.payrollItem.findFirst({ where: { employeeId: row.employeeId, preparation: { month, finalisedAt: { not: null } } }, select: { id: true } });
        if (!canReconcileAutomaticCheckout({ summaryStatus: existingSummary?.status ?? null, payrollFinalised: Boolean(finalisedPayroll) })) return false;
        const changed = await tx.dailyAttendance.updateMany({
          where: { id: row.id, checkInAt: { not: null }, checkOutAt: null, policyVersion: AttendancePolicyVersion.CHECK_IN_LATE_DEDUCTION_V1 },
          data: { checkOutAt: end, checkoutSource: "SYSTEM_AUTO_CHECKOUT", automaticCheckoutProcessedAt: now, checkOutVerificationStatus: AttendanceVerificationStatus.NOT_PERFORMED },
        });
        if (changed.count !== 1) return false;
        await tx.attendanceEvent.create({
          data: {
            employeeId: row.employeeId,
            attendanceId: row.id,
            eventType: AttendanceEventType.SYSTEM_AUTO_CHECKOUT,
            occurredAt: now,
            idempotencyKey: `auto-checkout:${row.id}`,
            details: { source: "SYSTEM_AUTO_CHECKOUT", policyVersion: "CHECK_IN_LATE_DEDUCTION_V1", effectiveCheckoutAt: end.toISOString(), processedAt: now.toISOString() },
          },
        });
        const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: row.employeeId, month } } });
        if (summary && summary.status !== "LOCKED") {
          const changedSummary = await tx.monthlyAttendanceSummary.updateMany({ where: { id: summary.id, version: summary.version, status: { not: "LOCKED" } }, data: { status: "DRAFT", calculationStatus: "BLOCKED", blockingIssues: [...(Array.isArray(summary.blockingIssues) ? summary.blockingIssues : []), "Attendance changed after summary calculation."], reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, version: { increment: 1 } } });
          if (changedSummary.count !== 1) throw new Error("SUMMARY_CHANGED_CONCURRENTLY");
          await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: summary.id, action: "SOURCE_ATTENDANCE_CHANGED", fromStatus: summary.status, toStatus: "DRAFT", version: summary.version + 1, reason: "System automatic checkout reconciled.", snapshot: { previousResult: summary.result, previousConfiguration: summary.configurationSnapshot, previousBlockingIssues: summary.blockingIssues } } });
        }
        return true;
      }, { isolationLevel: "Serializable" });
      if (didClose) closed++;
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) { skipped++; continue; }
      throw error;
    }
  }
  return { examined: rows.length, closed, skipped };
}

