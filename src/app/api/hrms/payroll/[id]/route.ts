import { AttendanceSummaryStatus, PayrollPreparationStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { calculatePayrollPreparation, invalidateUnapprovedPayroll, reviewOrApprovePayroll } from "@/lib/hrms/payroll-service";
import { finalisePayroll } from "@/lib/hrms/payroll-settlement";
import { currentPayrollConfiguration, stablePayrollJson } from "@/lib/hrms/payroll";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { blockingMonthlyReviewExceptions, weeklyOffOutcomeFromEvents } from "@/lib/hrms/weekly-off-attendance";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(request.nextUrl.searchParams.get("pageSize")) || 50));
  const preparation = await prisma.payrollPreparation.findUnique({ where: { id }, include: { _count: { select: { items: true } }, audits: { orderBy: { createdAt: "desc" }, take: 50, select: { id: true, action: true, reason: true, previous: true, next: true, createdAt: true, actor: { select: { firstName: true, lastName: true } } } } } });
  if (!preparation) return NextResponse.json({ error: "Payroll preparation not found." }, { status: 404, headers });
  const [items, config] = await Promise.all([prisma.payrollItem.findMany({ where: { preparationId: id }, orderBy: { employeeId: "asc" }, skip: (page - 1) * pageSize, take: pageSize }), Promise.resolve(currentPayrollConfiguration())]);
  const currentByEmployee = new Map<string, { id: string; status: string; calculationStatus: string; version: number; approvedAt: Date | null }>();
  const sourceIds = items.map((item) => item.sourceAttendanceSummaryId).filter((value): value is string => Boolean(value));
  const currentSummaries = sourceIds.length ? await prisma.monthlyAttendanceSummary.findMany({ where: { id: { in: sourceIds } }, select: { id: true, status: true, calculationStatus: true, version: true, approvedAt: true, employeeId: true } }) : [];
  for (const summary of currentSummaries) currentByEmployee.set(summary.employeeId, summary);
  const start = new Date(preparation.month); const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  const exceptionCreatedFrom = new Date(start.getTime() - 330 * 60_000); const exceptionCreatedTo = new Date(end.getTime() - 330 * 60_000);
  const registerItems = await Promise.all(items.map(async (item) => {
    const latest = currentByEmployee.get(item.employeeId);
    const attendanceSnapshot = item.attendanceSnapshot && typeof item.attendanceSnapshot === "object" && !Array.isArray(item.attendanceSnapshot) ? item.attendanceSnapshot as Record<string, unknown> : {};
    const monthlyPolicy = attendanceSnapshot.monthlyPolicy && typeof attendanceSnapshot.monthlyPolicy === "object" && !Array.isArray(attendanceSnapshot.monthlyPolicy) ? attendanceSnapshot.monthlyPolicy as Record<string, unknown> : {};
    const weeklyOffDates = new Set(Array.isArray(monthlyPolicy.weeklyOffDates) ? monthlyPolicy.weeklyOffDates.filter((date): date is string => typeof date === "string") : []);
    const effectiveIssues = Array.isArray(item.blockingIssues) ? [...item.blockingIssues] : [];
    if (preparation.finalisedAt) {
      const sourceDiscrepancy = Boolean(item.sourceAttendanceSummaryId && (!latest || latest.version !== item.sourceAttendanceVersion));
      return { ...item, stale: false, sourceDiscrepancy, sourceDiscrepancyReason: sourceDiscrepancy ? "Source attendance summary changed after payroll finalisation. Original finalised snapshot is preserved; review an authorized adjustment if needed." : null, currentAttendanceStatus: latest?.status ?? "MISSING", effectiveBlockingIssues: effectiveIssues };
    }
    let stale = item.status === "STALE";
    if (item.sourceAttendanceSummaryId && (!latest || latest.version !== item.sourceAttendanceVersion)) { stale = true; effectiveIssues.push("Source attendance summary changed since payroll calculation."); }
    if (item.sourceAttendanceSummaryId && latest && (latest.status !== AttendanceSummaryStatus.LOCKED || latest.approvedAt === null || latest.calculationStatus !== "READY")) { stale = true; effectiveIssues.push("Source attendance summary is no longer approved, locked and ready."); }
    if (stablePayrollJson(preparation.salaryConfiguration) !== stablePayrollJson(config)) { stale = true; effectiveIssues.push("Current salary or attendance configuration differs from this preparation."); }
    const [pendingLeave, pendingCorrection, unresolvedExceptions] = await Promise.all([
      prisma.leaveApplication.count({ where: { employeeId: item.employeeId, status: { in: ["PENDING", "CANCELLATION_REQUESTED"] }, startDate: { lt: end }, endDate: { gte: start } } }),
      prisma.attendanceCorrectionRequest.count({ where: { employeeId: item.employeeId, status: "PENDING", attendanceDate: { gte: start, lt: end } } }),
      prisma.attendanceException.findMany({ where: { employeeId: item.employeeId, resolvedAt: null, OR: [{ attendance: { attendanceDate: { gte: start, lt: end } } }, { attendanceId: null, createdAt: { gte: exceptionCreatedFrom, lt: exceptionCreatedTo } }] }, select: { employeeId: true, attendanceId: true, type: true, createdAt: true, attendance: { select: { attendanceDate: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } } } } } }),
    ]);
    const reviewExceptions = unresolvedExceptions.map((exception) => {
      const exceptionDate = exception.attendance?.attendanceDate ? exception.attendance.attendanceDate.toISOString().slice(0, 10) : attendanceDateValue(exception.createdAt).toISOString().slice(0, 10);
      return { employeeId: exception.employeeId, type: exception.type, attendanceId: exception.attendanceId, attendanceDate: exception.attendance?.attendanceDate ? exceptionDate : null, selectedDate: exceptionDate, isWeeklyOff: weeklyOffDates.has(exceptionDate), outcome: exception.attendance ? weeklyOffOutcomeFromEvents(exception.attendance.events) : null };
    });
    const openException = blockingMonthlyReviewExceptions(reviewExceptions, item.employeeId).length;
    if (pendingLeave) { stale = true; effectiveIssues.push("Pending leave or cancellation request affects this payroll period."); }
    if (pendingCorrection) { stale = true; effectiveIssues.push("Pending attendance correction affects this payroll period."); }
    if (openException) { stale = true; effectiveIssues.push("Unresolved attendance exception affects this payroll period."); }
    return { ...item, stale, currentAttendanceStatus: latest?.status ?? "MISSING", effectiveBlockingIssues: [...new Set(effectiveIssues)] };
  }));
  return NextResponse.json({ item: { ...preparation, items: registerItems, pagination: { page, pageSize, total: preparation._count.items, pages: Math.max(1, Math.ceil(preparation._count.items / pageSize)) } } }, { headers });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "Choose a payroll action." }, { status: 400, headers });
  try {
    if (body.action === "statutory_review") {
      if (typeof body.reason !== "string" || body.reason.trim().length < 20 || body.reason.trim().length > 2000) return NextResponse.json({ error: "Record at least 20 characters describing the statutory review and its resolution." }, { status: 400, headers });
      const prep = await prisma.payrollPreparation.findUnique({ where: { id }, select: { status: true, calculationVersion: true } });
      if (!prep) return NextResponse.json({ error: "Payroll preparation not found." }, { status: 404, headers });
      if (prep.status !== PayrollPreparationStatus.APPROVED) return NextResponse.json({ error: "Statutory review can be recorded only for approved payroll." }, { status: 409, headers });
      await prisma.$transaction(async (tx) => {
        const updated = await tx.payrollPreparation.updateMany({ where: { id, status: PayrollPreparationStatus.APPROVED, calculationVersion: prep.calculationVersion }, data: { statutoryReviewReason: body.reason.trim(), statutoryReviewedAt: new Date(), statutoryReviewedById: auth.id } });
        if (updated.count !== 1) throw new Error("PAYROLL_CONCURRENT");
        await tx.payrollAudit.create({ data: { preparationId: id, actorId: auth.id, action: "STATUTORY_REVIEW_RECORDED", reason: body.reason.trim(), next: { reviewed: true } } });
      }, { isolationLevel: "Serializable" });
      return NextResponse.json({ ok: true }, { headers });
    }
    if (body.action === "finalise") {
      const item = await finalisePayroll(id, auth.id);
      return NextResponse.json({ item }, { headers });
    }
    if (body.action === "calculate") {
      if (body.employeeId !== undefined && (typeof body.employeeId !== "string" || !body.employeeId)) return NextResponse.json({ error: "Choose a valid employee payroll item." }, { status: 400, headers });
      const item = await calculatePayrollPreparation(id, auth.id, body.employeeId);
      return NextResponse.json({ item }, { headers });
    }
    if (body.action === "review" || body.action === "approve") {
      const current = await prisma.payrollPreparation.findUnique({ where: { id }, select: { status: true } });
      if (body.action === "approve" && current?.status !== PayrollPreparationStatus.REVIEWED) return NextResponse.json({ error: "Review this calculated payroll preparation before approving it." }, { status: 409, headers });
      const item = await reviewOrApprovePayroll(id, auth.id, body.action);
      return NextResponse.json({ item }, { headers });
    }
    return NextResponse.json({ error: "Unsupported payroll action." }, { status: 400, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not update payroll preparation.";
    if (message.startsWith("PAYROLL_BLOCKED:") || message === "PAYROLL_CONFIG_CHANGED") await invalidateUnapprovedPayroll(id, auth.id, message.startsWith("PAYROLL_BLOCKED:") ? message.slice("PAYROLL_BLOCKED:".length) : "Server salary or attendance configuration changed; recalculate payroll.");
    const status = message === "PAYROLL_NOT_FOUND" ? 404 : message.startsWith("PAYROLL_BLOCKED:") || message.includes("CHANGED") || message.includes("CONCURRENT") || message.includes("APPROVED") || message.includes("TRANSITION") || message === "STATUTORY_REVIEW_REQUIRED" ? 409 : message.includes("HRMS_") || message.toLowerCase().includes("configuration") ? 503 : 400;
    const known: Record<string, string> = { STATUTORY_REVIEW_REQUIRED: "Record the required statutory review before finalisation.", NEGATIVE_OR_MISSING_PAYABLE: "A payroll item has a missing or negative payable amount; resolve it before finalisation.", PAYROLL_TOTAL_MISMATCH: "Payroll totals do not reconcile. Recalculate and review the payroll." };
    const clean = message.startsWith("PAYROLL_BLOCKED:") ? message.slice("PAYROLL_BLOCKED:".length) : known[message] ?? (message.startsWith("PAYROLL_") ? message.replaceAll("_", " ").toLowerCase() : message);
    return NextResponse.json({ error: clean }, { status, headers });
  }
}
