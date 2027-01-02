import { LeaveApplicationStatus, LeaveLedgerDirection, LeaveLedgerType, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { ACTIVE_LEAVE_STATUSES, allocationPeriodFor, asDate, buildEmployeeContributions, checkLockedPeriods, getLeaveBalanceBuckets, getLeaveBalanceHundredths, indiaToday, invalidateAttendanceSummaries, pendingReservedHundredths, recordLeaveLedger, validateProbationEligibility } from "@/lib/hrms/leave-service";
import { canComplementHalfDayOverlap, leavePeriodStarts, planLeaveConsumption, usesContinuousLeaveBalance } from "@/lib/hrms/leave";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const requiredReason = (value: unknown, label: string) => { const reason = typeof value === "string" ? value.trim() : ""; if (!reason || reason.length > 1000) throw new Error(`${label} is required and must be 1,000 characters or fewer.`); return reason; };

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const item = await prisma.leaveApplication.findUnique({ where: { id }, include: { employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true, department: { select: { name: true } }, designation: { select: { name: true } } } }, leaveType: true, supportingDocument: { select: { id: true, fileName: true } }, histories: { orderBy: { createdAt: "asc" }, include: { actor: { select: { firstName: true, lastName: true } } } }, ledgerEntries: { orderBy: { createdAt: "asc" } } } });
  if (!item) return NextResponse.json({ error: "Leave application not found." }, { status: 404, headers });
  const attendance = await prisma.dailyAttendance.findMany({ where: { employeeId: item.employeeId, attendanceDate: { gte: item.startDate, lte: item.endDate } }, orderBy: { attendanceDate: "asc" }, select: { attendanceDate: true, checkInAt: true, checkOutAt: true, status: true, checkInVerificationStatus: true, checkOutVerificationStatus: true } });
  const months = new Map<string, Date>();
  for (let cursor = new Date(item.startDate); cursor <= item.endDate; cursor = new Date(cursor.getTime() + 86_400_000)) { const date = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1)); months.set(date.toISOString().slice(0, 10), date); }
  const summaries = await prisma.monthlyAttendanceSummary.findMany({ where: { employeeId: item.employeeId, month: { in: [...months.values()] } }, select: { month: true, status: true, calculationStatus: true } });
  return NextResponse.json({ item: { ...item, attendance, summaries } }, { headers });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params; const body = await request.json().catch(() => null);
  if (!body || typeof body.action !== "string") return NextResponse.json({ error: "Choose a leave review action." }, { status: 400, headers });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const application = await tx.leaveApplication.findUnique({ where: { id }, include: { leaveType: true } });
      if (!application) throw new Error("Leave application not found.");
      const action = body.action as string;
      if (action === "reject") {
        if (application.status !== LeaveApplicationStatus.PENDING) throw new Error("Only pending leave applications can be rejected.");
        const reason = requiredReason(body.reason, "A rejection reason");
        const updated = await tx.leaveApplication.updateMany({ where: { id, status: LeaveApplicationStatus.PENDING }, data: { status: LeaveApplicationStatus.REJECTED, reviewedById: auth.id, reviewedAt: new Date(), rejectionReason: reason } });
        if (updated.count !== 1) throw new Error("The application changed while being reviewed. Refresh and try again.");
        await tx.leaveApplicationHistory.create({ data: { applicationId: id, actorId: auth.id, fromStatus: LeaveApplicationStatus.PENDING, toStatus: LeaveApplicationStatus.REJECTED, action: "REJECTED", reason } });
        return tx.leaveApplication.findUniqueOrThrow({ where: { id } });
      }
      if (action === "approve") {
        if (application.status !== LeaveApplicationStatus.PENDING) throw new Error("Only pending leave applications can be approved.");
        const policy = await tx.leavePolicy.findUnique({ where: { id: "default" } });
        const startDate = application.startDate.toISOString().slice(0, 10); const endDate = application.endDate.toISOString().slice(0, 10); const today = indiaToday();
        if (startDate < today && policy?.allowBackdated !== true) throw new Error("Backdated leave applications are not enabled by current company policy.");
        if (startDate > today && policy?.allowAdvanceLeave === false) throw new Error("Advance leave applications are disabled by current company policy.");
        await validateProbationEligibility(tx, application.employeeId, startDate, policy ?? { probationEligible: null, minimumServiceDays: null });
        const noticeDays = Math.max(application.leaveType.minimumNoticeDays ?? 0, policy?.minimumNoticeDays ?? 0);
        if (noticeDays && (new Date(`${startDate}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000 < noticeDays) throw new Error(`Apply at least ${noticeDays} days in advance for this leave type.`);
        const contributions = await buildEmployeeContributions(tx, application.employeeId, startDate, endDate, application.halfDayDate?.toISOString().slice(0, 10) ?? null, { includeWeeklyOffs: policy?.includeWeeklyOffs ?? null, includePublicHolidays: policy?.includePublicHolidays ?? null }, application.leaveType.applicableEmploymentTypes);
        if (!contributions.length) throw new Error("The leave duration could not be recalculated under the current schedule.");
        await checkLockedPeriods(tx, application.employeeId, contributions);
        const dates = contributions.map((row) => asDate(row.date));
        const [attended, pendingCorrections] = await Promise.all([tx.dailyAttendance.findMany({ where: { employeeId: application.employeeId, attendanceDate: { in: dates }, OR: [{ checkInAt: { not: null } }, { checkOutAt: { not: null } }] }, select: { attendanceDate: true } }), tx.attendanceCorrectionRequest.findMany({ where: { employeeId: application.employeeId, attendanceDate: { in: dates }, status: "PENDING" }, select: { attendanceDate: true } })]);
        if (attended.length) throw new Error(`Attendance exists on ${attended.map((row) => row.attendanceDate.toISOString().slice(0, 10)).join(", ")}. Resolve the attendance conflict before approving this leave.`);
        if (pendingCorrections.length) throw new Error("A pending attendance correction overlaps this leave. Resolve the correction first.");
        const overlaps = await tx.leaveApplication.findMany({ where: { id: { not: id }, employeeId: application.employeeId, status: { in: [...ACTIVE_LEAVE_STATUSES] }, startDate: { lte: application.endDate }, endDate: { gte: application.startDate } }, select: { id: true, startDate: true, endDate: true, halfDayDate: true, halfDaySession: true } });
        for (const prior of overlaps) if (!canComplementHalfDayOverlap({ enabled: policy?.allowComplementaryHalfDay === true, startDate, endDate, halfDayDate: application.halfDayDate?.toISOString().slice(0, 10) ?? null, halfDaySession: application.halfDaySession, existingStartDate: prior.startDate.toISOString().slice(0, 10), existingEndDate: prior.endDate.toISOString().slice(0, 10), existingHalfDayDate: prior.halfDayDate?.toISOString().slice(0, 10) ?? null, existingHalfDaySession: prior.halfDaySession })) throw new Error("Another pending or approved leave overlaps these dates.");
        const approvedDays = contributions.reduce((sum, row) => sum + row.days, 0);
        if (application.leaveType.isPaid && application.leaveType.requiresBalance) {
          if (!policy?.allocationPeriod) throw new Error("Configure the leave allocation period before approving balance-based paid leave.");
          const continuous = usesContinuousLeaveBalance(policy.balanceBehavior, application.leaveType.expiryMonths);
          if (continuous) {
            const balance = await getLeaveBalanceHundredths(tx, application.employeeId, application.leaveTypeId);
            const reserved = policy.pendingReservesBalance ? await pendingReservedHundredths(tx, application.employeeId, application.leaveTypeId, null, null, id) : 0;
            const requested = Math.round(contributions.reduce((sum, row) => sum + row.days, 0) * 100);
            if (policy.allowNegativeBalance !== true && balance - reserved < requested) throw new Error(`Insufficient ${application.leaveType.name} balance. Available balance includes all eligible allocation periods.`);
            const buckets = await getLeaveBalanceBuckets(tx, application.employeeId, application.leaveTypeId);
            for (const contribution of contributions) {
              const amount = Math.round(contribution.days * 100);
              const total = buckets.reduce((sum, bucket) => sum + bucket.availableHundredths, 0);
              const allocatable = Math.min(amount, total);
              const plan = allocatable ? planLeaveConsumption(buckets, allocatable) : [];
              let left = amount - allocatable;
              const sources = [...plan];
              if (left > 0 && policy.allowNegativeBalance === true) { const period = allocationPeriodFor(contribution.date, policy.allocationPeriod); sources.push({ allocationPeriod: period, amountHundredths: left }); left = 0; }
              for (const [index, source] of sources.entries()) {
                await recordLeaveLedger(tx, { employeeId: application.employeeId, leaveTypeId: application.leaveTypeId, allocationPeriod: source.allocationPeriod, type: LeaveLedgerType.LEAVE_CONSUMED, direction: LeaveLedgerDirection.DEBIT, amountHundredths: source.amountHundredths, applicationId: id, effectiveDate: contribution.date, reason: `Approved leave application ${id}; consumed from allocation period ${source.allocationPeriod}`, idempotencyKey: `leave:${id}:consume:${contribution.date}:${source.allocationPeriod}:${index}`, actorId: auth.id });
                const bucket = buckets.find((item) => item.allocationPeriod === source.allocationPeriod);
                if (bucket) bucket.availableHundredths = Math.max(0, bucket.availableHundredths - source.amountHundredths);
              }
            }
          } else {
            for (const [period, amount] of leavePeriodStarts(contributions, policy.allocationPeriod)) {
              const balance = await getLeaveBalanceHundredths(tx, application.employeeId, application.leaveTypeId, period);
              const reserved = policy.pendingReservesBalance ? await pendingReservedHundredths(tx, application.employeeId, application.leaveTypeId, period, policy.allocationPeriod, id) : 0;
              if (policy.allowNegativeBalance !== true && balance - reserved < Math.round(amount * 100)) throw new Error(`Insufficient ${application.leaveType.name} balance for allocation period ${period}.`);
            }
            for (const contribution of contributions) {
              const period = allocationPeriodFor(contribution.date, policy.allocationPeriod);
              await recordLeaveLedger(tx, { employeeId: application.employeeId, leaveTypeId: application.leaveTypeId, allocationPeriod: period, type: LeaveLedgerType.LEAVE_CONSUMED, direction: LeaveLedgerDirection.DEBIT, amountHundredths: Math.round(contribution.days * 100), applicationId: id, effectiveDate: contribution.date, reason: `Approved leave application ${id}`, idempotencyKey: `leave:${id}:consume:${contribution.date}`, actorId: auth.id });
            }
          }
        }
        const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) || null : null;
        const updated = await tx.leaveApplication.updateMany({ where: { id, status: LeaveApplicationStatus.PENDING }, data: { status: LeaveApplicationStatus.APPROVED, approvedDays: approvedDays.toFixed(2), approvedIsPaid: application.leaveType.isPaid, approvedContributions: contributions as unknown as Prisma.InputJsonValue, reviewedById: auth.id, reviewedAt: new Date(), policySnapshot: { submission: application.policySnapshot, approvalAllocationPeriod: policy?.allocationPeriod ?? null, approvalIsPaid: application.leaveType.isPaid, approvalRequiresBalance: application.leaveType.requiresBalance } as Prisma.InputJsonValue } });
        if (updated.count !== 1) throw new Error("The application changed while being reviewed. Refresh and try again.");
        await tx.leaveApplicationHistory.create({ data: { applicationId: id, actorId: auth.id, fromStatus: LeaveApplicationStatus.PENDING, toStatus: LeaveApplicationStatus.APPROVED, action: "APPROVED", reason, details: { approvedDays, paid: application.leaveType.isPaid } as Prisma.InputJsonValue } });
        await invalidateAttendanceSummaries(tx, application.employeeId, contributions, auth.id, `Leave application ${id} approved`);
        return tx.leaveApplication.findUniqueOrThrow({ where: { id } });
      }
      if (action === "approve-cancellation" || action === "cancel") {
        const allowedStatus = action === "cancel" ? LeaveApplicationStatus.APPROVED : LeaveApplicationStatus.CANCELLATION_REQUESTED;
        if (application.status !== allowedStatus) throw new Error(action === "cancel" ? "Only approved leave can be cancelled by an administrator." : "No cancellation request is awaiting review.");
        const reason = requiredReason(body.reason, "A cancellation reason");
        const contributions = Array.isArray(application.approvedContributions) ? application.approvedContributions as unknown as Array<{ date: string; days: number }> : [];
        await checkLockedPeriods(tx, application.employeeId, contributions);
        const consumed = await tx.leaveLedgerEntry.findMany({ where: { applicationId: id, type: LeaveLedgerType.LEAVE_CONSUMED }, include: { reversal: { select: { id: true } } }, orderBy: { createdAt: "asc" } });
        for (const entry of consumed) if (!entry.reversal) await recordLeaveLedger(tx, { employeeId: entry.employeeId, leaveTypeId: entry.leaveTypeId, allocationPeriod: entry.allocationPeriod.toISOString().slice(0, 10), type: LeaveLedgerType.LEAVE_RESTORED, direction: LeaveLedgerDirection.CREDIT, amountHundredths: Math.round(Number(entry.amount) * 100), applicationId: id, reversalOfId: entry.id, effectiveDate: new Date().toISOString().slice(0, 10), reason, idempotencyKey: `leave:${id}:restore:${entry.id}`, actorId: auth.id });
        const nextStatus = LeaveApplicationStatus.CANCELLED;
        const updated = await tx.leaveApplication.updateMany({ where: { id, status: allowedStatus }, data: { status: nextStatus, cancellationReviewedById: auth.id, cancellationReviewedAt: new Date(), cancellationDecision: action === "cancel" ? "CANCELLED_BY_ADMIN" : "CANCELLATION_APPROVED", cancellationReason: application.cancellationReason ?? reason } });
        if (updated.count !== 1) throw new Error("The application changed while cancellation was being processed.");
        await tx.leaveApplicationHistory.create({ data: { applicationId: id, actorId: auth.id, fromStatus: allowedStatus, toStatus: nextStatus, action: action === "cancel" ? "CANCELLED_BY_ADMIN" : "CANCELLATION_APPROVED", reason } });
        await invalidateAttendanceSummaries(tx, application.employeeId, contributions, auth.id, `Leave application ${id} cancelled`);
        return tx.leaveApplication.findUniqueOrThrow({ where: { id } });
      }
      if (action === "reject-cancellation") {
        if (application.status !== LeaveApplicationStatus.CANCELLATION_REQUESTED) throw new Error("No cancellation request is awaiting review.");
        const reason = requiredReason(body.reason, "A cancellation rejection reason");
        await tx.leaveApplication.update({ where: { id }, data: { status: LeaveApplicationStatus.APPROVED, cancellationReviewedById: auth.id, cancellationReviewedAt: new Date(), cancellationDecision: "CANCELLATION_REJECTED" } });
        await tx.leaveApplicationHistory.create({ data: { applicationId: id, actorId: auth.id, fromStatus: LeaveApplicationStatus.CANCELLATION_REQUESTED, toStatus: LeaveApplicationStatus.APPROVED, action: "CANCELLATION_REJECTED", reason } });
        return tx.leaveApplication.findUniqueOrThrow({ where: { id } });
      }
      throw new Error("Unsupported leave action.");
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item }, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not process leave review.";
    const conflict = /overlap|locked|attendance|correction|balance|changed|concurrent/i.test(message);
    return NextResponse.json({ error: message }, { status: message.includes("not found") ? 404 : conflict ? 409 : 400, headers });
  }
}
