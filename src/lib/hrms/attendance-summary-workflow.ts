import { AttendanceSummaryStatus, Prisma } from "@/generated/prisma/client";
import { attendanceConfigurationMatchesSnapshot, getAttendanceCalculationConfig } from "@/lib/hrms/attendance-calculation";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { blockingMonthlyReviewExceptions, weeklyOffOutcomeFromEvents } from "@/lib/hrms/weekly-off-attendance";

type Summary = {
  id: string;
  employeeId: string;
  month: Date;
  version: number;
  status: AttendanceSummaryStatus;
  calculationStatus: string;
  configurationSnapshot: Prisma.JsonValue;
  result: Prisma.JsonValue;
  blockingIssues: Prisma.JsonValue;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function attendanceSummaryApprovalBlockers(tx: Prisma.TransactionClient, summary: Summary): Promise<string[]> {
  const blockers: string[] = [];
  if (summary.status !== AttendanceSummaryStatus.CALCULATED && summary.status !== AttendanceSummaryStatus.REVIEWED) {
    blockers.push("The summary is not awaiting approval.");
  }
  if (summary.calculationStatus !== "READY") {
    const saved = Array.isArray(summary.blockingIssues) ? summary.blockingIssues.filter((item): item is string => typeof item === "string") : [];
    blockers.push(...(saved.length ? saved : ["The attendance calculation is blocked and must be recalculated."]));
  }
  let configuration;
  try { configuration = getAttendanceCalculationConfig(); }
  catch { blockers.push("Attendance calculation configuration is invalid."); }
  if (configuration && !attendanceConfigurationMatchesSnapshot(summary.configurationSnapshot, configuration)) {
    blockers.push("Attendance policy configuration changed; recalculate this summary.");
  }

  const monthEnd = new Date(Date.UTC(summary.month.getUTCFullYear(), summary.month.getUTCMonth() + 1, 1));
  const [pendingCorrections, unresolvedExceptions] = await Promise.all([
    tx.attendanceCorrectionRequest.count({ where: { employeeId: summary.employeeId, status: "PENDING", attendanceDate: { gte: summary.month, lt: monthEnd } } }),
    tx.attendanceException.findMany({
      where: {
        employeeId: summary.employeeId,
        resolvedAt: null,
        OR: [
          { attendance: { attendanceDate: { gte: summary.month, lt: monthEnd } } },
          { attendanceId: null, createdAt: { gte: new Date(summary.month.getTime() - 330 * 60_000), lt: new Date(monthEnd.getTime() - 330 * 60_000) } },
        ],
      },
      select: { employeeId: true, attendanceId: true, type: true, createdAt: true, attendance: { select: { attendanceDate: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } } } } },
    }),
  ]);
  const result = record(summary.result);
  const monthlyPolicy = record(result.monthlyPolicy);
  const weeklyOffDates = new Set(Array.isArray(monthlyPolicy.weeklyOffDates) ? monthlyPolicy.weeklyOffDates.filter((date): date is string => typeof date === "string") : []);
  const exceptions = unresolvedExceptions.map((exception) => {
    const date = exception.attendance?.attendanceDate
      ? exception.attendance.attendanceDate.toISOString().slice(0, 10)
      : attendanceDateValue(exception.createdAt).toISOString().slice(0, 10);
    return { employeeId: exception.employeeId, type: exception.type, attendanceId: exception.attendanceId, attendanceDate: exception.attendance?.attendanceDate ? date : null, selectedDate: date, isWeeklyOff: weeklyOffDates.has(date), outcome: exception.attendance ? weeklyOffOutcomeFromEvents(exception.attendance.events) : null };
  });
  const blocking = blockingMonthlyReviewExceptions(exceptions, summary.employeeId);
  if (pendingCorrections) blockers.push(`${pendingCorrections} pending attendance correction(s) remain for this employee in the selected month.`);
  if (blocking.length) blockers.push(`Unresolved attendance exception(s): ${blocking.map((item) => `${item.selectedDate} (${item.type.replaceAll("_", " ").toLowerCase()})`).join(", ")}.`);
  return [...new Set(blockers)];
}

export async function approveAndLockAttendanceSummary(tx: Prisma.TransactionClient, id: string, version: number, actorId: string) {
  const current = await tx.monthlyAttendanceSummary.findUnique({ where: { id } });
  if (!current) throw new Error("NOT_FOUND");
  if (current.version !== version) throw new Error("STALE_VERSION");
  const blockers = await attendanceSummaryApprovalBlockers(tx, current);
  if (blockers.length) throw new Error(`ATTENDANCE_BLOCKED:${blockers.join(" ")}`);
  const approvedAt = new Date();
  const changed = await tx.monthlyAttendanceSummary.updateMany({
    where: { id, version, status: current.status },
    data: { status: AttendanceSummaryStatus.LOCKED, approvedById: actorId, approvedAt, lockedById: actorId, lockedAt: approvedAt },
  });
  if (changed.count !== 1) throw new Error("STALE_VERSION");
  await tx.monthlyAttendanceSummaryAudit.create({
    data: {
      summaryId: id,
      actorId,
      action: "APPROVED_AND_LOCKED",
      fromStatus: current.status,
      toStatus: AttendanceSummaryStatus.LOCKED,
      version,
      snapshot: { previousResult: current.result, previousConfiguration: current.configurationSnapshot, previousBlockingIssues: current.blockingIssues, administratorTransition: "APPROVED", automaticTransitions: ["LOCKED"] } as Prisma.InputJsonValue,
    },
  });
  return tx.monthlyAttendanceSummary.findUniqueOrThrow({ where: { id } });
}

export async function completeLegacyApprovalProtection(tx: Prisma.TransactionClient, id: string, version: number, actorId: string) {
  const current = await tx.monthlyAttendanceSummary.findUnique({ where: { id } });
  if (!current) throw new Error("NOT_FOUND");
  if (current.version !== version) throw new Error("STALE_VERSION");
  if (current.status !== AttendanceSummaryStatus.APPROVED || !current.approvedAt || current.lockedAt) throw new Error("INVALID_TRANSITION");
  const blockers = await attendanceSummaryApprovalBlockers(tx, { ...current, status: AttendanceSummaryStatus.CALCULATED });
  if (blockers.length) throw new Error(`ATTENDANCE_BLOCKED:${blockers.join(" ")}`);
  const lockedAt = new Date();
  const changed = await tx.monthlyAttendanceSummary.updateMany({ where: { id, version, status: AttendanceSummaryStatus.APPROVED, lockedAt: null }, data: { status: AttendanceSummaryStatus.LOCKED, lockedById: actorId, lockedAt } });
  if (changed.count !== 1) throw new Error("STALE_VERSION");
  await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: id, actorId, action: "LEGACY_APPROVAL_PROTECTED", fromStatus: AttendanceSummaryStatus.APPROVED, toStatus: AttendanceSummaryStatus.LOCKED, version, snapshot: { originalApprovedById: current.approvedById, originalApprovedAt: current.approvedAt, automaticTransition: "LOCKED", previousResult: current.result, previousConfiguration: current.configurationSnapshot } as Prisma.InputJsonValue } });
  return tx.monthlyAttendanceSummary.findUniqueOrThrow({ where: { id } });
}
