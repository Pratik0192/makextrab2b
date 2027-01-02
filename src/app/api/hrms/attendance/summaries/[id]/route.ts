import { AttendanceCalculationStatus, AttendanceSummaryStatus, PayrollPreparationStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceConfigurationMatchesSnapshot, getAttendanceCalculationConfig, summaryTransitionError } from "@/lib/hrms/attendance-calculation";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { approveAndLockAttendanceSummary, completeLegacyApprovalProtection } from "@/lib/hrms/attendance-summary-workflow";
import { blockingMonthlyReviewExceptions, weeklyOffOutcomeFromEvents } from "@/lib/hrms/weekly-off-attendance";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const actions = ["review", "approve", "lock", "reopen", "protect"] as const;

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const item = await prisma.monthlyAttendanceSummary.findUnique({ where: { id }, include: { employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true, department: { select: { name: true } }, designation: { select: { name: true } } } }, audits: { orderBy: { createdAt: "desc" }, take: 50, select: { id: true, action: true, fromStatus: true, toStatus: true, version: true, reason: true, createdAt: true, actor: { select: { firstName: true, lastName: true } } } } } });
  if (!item) return NextResponse.json({ error: "Attendance summary not found." }, { status: 404, headers });
  return NextResponse.json({ item }, { headers });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || !actions.includes(body.action) || !Number.isSafeInteger(body.version) || body.version < 1) return NextResponse.json({ error: "Provide a valid summary action and version." }, { status: 400, headers });
  const action = body.action as (typeof actions)[number];
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (action === "reopen" && (!reason || reason.length > 1000)) return NextResponse.json({ error: "A reopening reason up to 1000 characters is required." }, { status: 400, headers });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const current = await tx.monthlyAttendanceSummary.findUnique({ where: { id } });
      if (!current) throw new Error("NOT_FOUND");
      if (current.version !== body.version) throw new Error("STALE_VERSION");
      if (action === "approve") return await approveAndLockAttendanceSummary(tx, id, current.version, auth.id);
      if (action === "protect") return await completeLegacyApprovalProtection(tx, id, current.version, auth.id);
      if (action === "reopen") {
        const finalizedPayroll = await tx.payrollItem.findFirst({ where: { sourceAttendanceSummaryId: current.id, OR: [{ finalisedAt: { not: null } }, { preparation: { status: { in: [PayrollPreparationStatus.FINALISED, PayrollPreparationStatus.PAID] } } }] }, select: { id: true } });
        if (finalizedPayroll) throw new Error("FINALIZED_PAYROLL");
      }
      if (action !== "reopen") {
        let activeConfiguration;
        try { activeConfiguration = getAttendanceCalculationConfig(); } catch { throw new Error("CONFIG_INVALID"); }
        if (!attendanceConfigurationMatchesSnapshot(current.configurationSnapshot, activeConfiguration)) throw new Error("CONFIG_CHANGED");
      }
      const transitionError = summaryTransitionError(current.status, current.calculationStatus, action);
      if (transitionError) throw new Error(transitionError);
      if (action === "review" || action === "lock") {
        const monthEnd = new Date(Date.UTC(current.month.getUTCFullYear(), current.month.getUTCMonth() + 1, 1));
        const [pendingCorrections, unresolvedExceptions] = await Promise.all([
          tx.attendanceCorrectionRequest.count({ where: { employeeId: current.employeeId, status: "PENDING", attendanceDate: { gte: current.month, lt: monthEnd } } }),
          tx.attendanceException.findMany({ where: { employeeId: current.employeeId, resolvedAt: null, OR: [{ attendance: { attendanceDate: { gte: current.month, lt: monthEnd } } }, { attendanceId: null, createdAt: { gte: new Date(current.month.getTime() - 330 * 60_000), lt: new Date(monthEnd.getTime() - 330 * 60_000) } }] }, select: { employeeId: true, attendanceId: true, type: true, createdAt: true, attendance: { select: { attendanceDate: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } } } } } }),
        ]);
        const result = current.result && typeof current.result === "object" && !Array.isArray(current.result) ? current.result as Record<string, unknown> : {};
        const monthlyPolicy = result.monthlyPolicy && typeof result.monthlyPolicy === "object" && !Array.isArray(result.monthlyPolicy) ? result.monthlyPolicy as Record<string, unknown> : {};
        const weeklyOffDates = new Set(Array.isArray(monthlyPolicy.weeklyOffDates) ? monthlyPolicy.weeklyOffDates.filter((date): date is string => typeof date === "string") : []);
        const reviewExceptions = unresolvedExceptions.map((exception) => {
          const exceptionDate = exception.attendance?.attendanceDate ? exception.attendance.attendanceDate.toISOString().slice(0, 10) : attendanceDateValue(exception.createdAt).toISOString().slice(0, 10);
          return { employeeId: exception.employeeId, type: exception.type, attendanceId: exception.attendanceId, attendanceDate: exception.attendance?.attendanceDate ? exceptionDate : null, selectedDate: exceptionDate, isWeeklyOff: weeklyOffDates.has(exceptionDate), outcome: exception.attendance ? weeklyOffOutcomeFromEvents(exception.attendance.events) : null };
        });
        const blockingExceptions = blockingMonthlyReviewExceptions(reviewExceptions, current.employeeId);
        if (pendingCorrections || blockingExceptions.length) {
          const reasons = [pendingCorrections ? `${pendingCorrections} pending attendance correction(s) remain for this employee in the selected month.` : "", blockingExceptions.length ? `Unresolved attendance exception(s): ${blockingExceptions.map((item) => `${item.selectedDate} (${item.type.replaceAll("_", " ").toLowerCase()})`).join(", ")}.` : ""].filter(Boolean);
          throw new Error(`ATTENDANCE_BLOCKED:${reasons.join(" ")}`);
        }
      }
      const nextStatus = action === "review" ? AttendanceSummaryStatus.REVIEWED : action === "lock" ? AttendanceSummaryStatus.LOCKED : AttendanceSummaryStatus.DRAFT;
      const nextVersion = action === "reopen" ? current.version + 1 : current.version;
      const previousIssues = Array.isArray(current.blockingIssues) ? current.blockingIssues : [];
      const changed = await tx.monthlyAttendanceSummary.updateMany({ where: { id, version: current.version, status: current.status }, data: { status: nextStatus, version: nextVersion, ...(action === "review" ? { reviewedById: auth.id, reviewedAt: new Date() } : {}), ...(action === "lock" ? { lockedById: auth.id, lockedAt: new Date() } : {}), ...(action === "reopen" ? { reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, lockedById: null, lockedAt: null, calculationStatus: AttendanceCalculationStatus.BLOCKED, blockingIssues: [...previousIssues, "Summary was reopened and must be recalculated before review."] } : {}) } });
      if (changed.count !== 1) throw new Error("STALE_VERSION");
      await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: current.id, actorId: auth.id, action: action.toUpperCase(), fromStatus: current.status, toStatus: nextStatus, version: nextVersion, reason: action === "reopen" ? reason : null, snapshot: { previousResult: current.result, previousConfiguration: current.configurationSnapshot, previousBlockingIssues: current.blockingIssues } as Prisma.InputJsonValue } });
      return tx.monthlyAttendanceSummary.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item }, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "NOT_FOUND") return NextResponse.json({ error: "Attendance summary not found." }, { status: 404, headers });
    if (message === "STALE_VERSION") return NextResponse.json({ error: "This summary changed. Refresh it before continuing." }, { status: 409, headers });
    if (message === "CONFIG_CHANGED") return NextResponse.json({ error: "Attendance policy configuration changed. Recalculate and review this summary again." }, { status: 409, headers });
    if (message === "CONFIG_INVALID") return NextResponse.json({ error: "Attendance calculation configuration is invalid. Contact a Super Admin." }, { status: 503, headers });
    if (message === "FINALIZED_PAYROLL") return NextResponse.json({ error: "This attendance summary is used by finalized or paid payroll and cannot be reopened through this workflow." }, { status: 409, headers });
    if (message === "LOCKED") return NextResponse.json({ error: "Locked summaries cannot be changed. Reopen with a reason first." }, { status: 409, headers });
    if (message.startsWith("ATTENDANCE_BLOCKED:")) return NextResponse.json({ error: message.slice("ATTENDANCE_BLOCKED:".length) }, { status: 409, headers });
    if (message === "INVALID_TRANSITION") return NextResponse.json({ error: "This action is not available in the summary's current status." }, { status: 409, headers });
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2034") return NextResponse.json({ error: "Another administrator changed this summary. Refresh and retry." }, { status: 409, headers });
    throw error;
  }
}
