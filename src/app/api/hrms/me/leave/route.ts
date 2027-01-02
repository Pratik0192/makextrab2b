import { LeaveApplicationStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { ACTIVE_LEAVE_STATUSES, buildEmployeeContributions, checkLockedPeriods, getLeaveBalanceHundredths, allocationPeriodFor, pendingReservedHundredths, asDate, dateKey, validateProbationEligibility } from "@/lib/hrms/leave-service";
import { canComplementHalfDayOverlap, leavePeriodStarts, leaveQuantityFromHundredths, usesContinuousLeaveBalance } from "@/lib/hrms/leave";
import { validateApplicationDates } from "@/lib/hrms/leave-service";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "An active employee profile linked to this account is required." }, { status: 404, headers });
  const [leaveTypes, applications, ledger, policy] = await Promise.all([
    prisma.leaveType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true, description: true, isPaid: true, requiresBalance: true, allowsHalfDay: true, requiresDocument: true, minimumNoticeDays: true, maximumConsecutiveDays: true, expiryMonths: true } }),
    prisma.leaveApplication.findMany({ where: { employeeId: employee.id }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }], take: 100, include: { leaveType: { select: { name: true, code: true } }, supportingDocument: { select: { id: true, fileName: true } }, histories: { orderBy: { createdAt: "asc" }, select: { action: true, fromStatus: true, toStatus: true, reason: true, createdAt: true } } } }),
    prisma.leaveLedgerEntry.findMany({ where: { employeeId: employee.id }, orderBy: { createdAt: "desc" }, take: 100, include: { leaveType: { select: { name: true, code: true } } } }),
    prisma.leavePolicy.findUnique({ where: { id: "default" } }),
  ]);
  const monthParam = request.nextUrl.searchParams.get("month");
  const month = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : dateKey(attendanceDateValue(new Date())).slice(0, 7);
  const monthFrom = new Date(`${month}-01T00:00:00.000Z`); const monthTo = new Date(Date.UTC(monthFrom.getUTCFullYear(), monthFrom.getUTCMonth() + 1, 1));
  const [monthApplications, attendanceSummary] = await Promise.all([prisma.leaveApplication.findMany({ where: { employeeId: employee.id, startDate: { lt: monthTo }, endDate: { gte: monthFrom } }, select: { status: true, approvedIsPaid: true, approvedContributions: true } }), prisma.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: employee.id, month: monthFrom } }, select: { status: true, calculationStatus: true, version: true } })]);
  const monthlySummary = { month, applicationCounts: Object.fromEntries(["PENDING", "APPROVED", "REJECTED", "WITHDRAWN", "CANCELLED", "CANCELLATION_REQUESTED"].map((status) => [status, monthApplications.filter((item) => item.status === status).length])), approvedPaidDays: 0, approvedUnpaidDays: 0, approvedHalfDays: 0, attendanceSummary };
  for (const application of monthApplications) if (application.status === "APPROVED" || application.status === "CANCELLATION_REQUESTED") {
    const contributions = Array.isArray(application.approvedContributions) ? application.approvedContributions as Array<{ date: string; days: number }> : [];
    for (const contribution of contributions) if (contribution.date >= `${month}-01` && contribution.date < monthTo.toISOString().slice(0, 10)) { const days = typeof contribution.days === "number" ? contribution.days : 0; if (application.approvedIsPaid) monthlySummary.approvedPaidDays += days; else monthlySummary.approvedUnpaidDays += days; if (days === 0.5) monthlySummary.approvedHalfDays += 1; }
  }
  const today = dateKey(attendanceDateValue(new Date()));
  const balances = await Promise.all(leaveTypes.filter((type) => type.isPaid && type.requiresBalance).map(async (type) => {
    if (!policy?.allocationPeriod) return { leaveTypeId: type.id, leaveType: type.name, allocationPeriod: null, available: null, pending: "0.00", policyRequired: true };
    const period = allocationPeriodFor(today, policy.allocationPeriod);
    const continuous = usesContinuousLeaveBalance(policy.balanceBehavior, type.expiryMonths);
    const current = await getLeaveBalanceHundredths(prisma, employee.id, type.id, continuous ? null : period);
    const pending = policy.pendingReservesBalance ? await pendingReservedHundredths(prisma, employee.id, type.id, continuous ? null : period, continuous ? null : policy.allocationPeriod) : 0;
    return { leaveTypeId: type.id, leaveType: type.name, allocationPeriod: continuous ? null : period, balanceBehavior: continuous ? "CONTINUOUS" : "PERIOD_BASED", available: leaveQuantityFromHundredths(current - pending), pending: leaveQuantityFromHundredths(pending), policyRequired: false };
  }));
  return NextResponse.json({ employeeId: employee.id, leaveTypes, balances, applications, ledger, policy, monthlySummary }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "An active employee profile linked to this account is required." }, { status: 404, headers });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof body.leaveTypeId !== "string") return NextResponse.json({ error: "Choose a leave type." }, { status: 400, headers });
  if (typeof body.idempotencyKey !== "string" || body.idempotencyKey.length < 8 || body.idempotencyKey.length > 100) return NextResponse.json({ error: "A unique submission key is required. Please retry the application." }, { status: 400, headers });
  try {
    const dates = validateApplicationDates(body);
    const item = await prisma.$transaction(async (tx) => {
      const existingKey = await tx.leaveApplication.findUnique({ where: { submissionKey: body.idempotencyKey as string } });
      if (existingKey) { if (existingKey.employeeId !== employee.id) throw new Error("Submission key conflict."); return existingKey; }
      const [leaveType, policy] = await Promise.all([tx.leaveType.findUnique({ where: { id: body.leaveTypeId as string } }), tx.leavePolicy.findUnique({ where: { id: "default" } })]);
      if (!leaveType || !leaveType.isActive) throw new Error("This leave type is unavailable.");
      await validateProbationEligibility(tx, employee.id, dates.startDate, policy ?? { probationEligible: null, minimumServiceDays: null });
      if (dates.halfDayDate && !leaveType.allowsHalfDay) throw new Error("Half-day leave is not allowed for this leave type.");
      const today = dateKey(attendanceDateValue(new Date()));
      if (dates.startDate < today && policy?.allowBackdated !== true) throw new Error("Backdated leave applications are not enabled by company policy.");
      if (dates.startDate > today && policy?.allowAdvanceLeave === false) throw new Error("Advance leave applications are disabled by company policy.");
      const noticeDays = Math.max(leaveType.minimumNoticeDays ?? 0, policy?.minimumNoticeDays ?? 0);
      if (noticeDays && (new Date(`${dates.startDate}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000 < noticeDays) throw new Error(`Apply at least ${noticeDays} days in advance for this leave type.`);
      const maximumDays = [leaveType.maximumConsecutiveDays, policy?.maximumConsecutiveDays].filter((value): value is number => value !== null && value !== undefined).reduce((minimum, value) => Math.min(minimum, value), Number.POSITIVE_INFINITY);
      if (Number.isFinite(maximumDays) && (new Date(`${dates.endDate}T00:00:00Z`).getTime() - new Date(`${dates.startDate}T00:00:00Z`).getTime()) / 86_400_000 + 1 > maximumDays) throw new Error(`The request exceeds the configured maximum of ${maximumDays} consecutive calendar days.`);
      const contributions = await buildEmployeeContributions(tx, employee.id, dates.startDate, dates.endDate, dates.halfDayDate, { includeWeeklyOffs: policy?.includeWeeklyOffs ?? null, includePublicHolidays: policy?.includePublicHolidays ?? null }, leaveType.applicableEmploymentTypes);
      if (!contributions.length) throw new Error("The selected dates contain no eligible leave days under the current schedule and holiday policy.");
      await checkLockedPeriods(tx, employee.id, contributions);
      const affectedDates = contributions.map((item) => asDate(item.date));
      const [attendanceConflict, correctionConflict] = await Promise.all([tx.dailyAttendance.findFirst({ where: { employeeId: employee.id, attendanceDate: { in: affectedDates }, OR: [{ checkInAt: { not: null } }, { checkOutAt: { not: null } }] }, select: { attendanceDate: true } }), tx.attendanceCorrectionRequest.findFirst({ where: { employeeId: employee.id, attendanceDate: { in: affectedDates }, status: "PENDING" }, select: { attendanceDate: true } })]);
      if (attendanceConflict) throw new Error(`Attendance is already recorded for ${attendanceConflict.attendanceDate.toISOString().slice(0, 10)}.`);
      if (correctionConflict) throw new Error(`A pending attendance correction exists for ${correctionConflict.attendanceDate.toISOString().slice(0, 10)}.`);
      const overlap = await tx.leaveApplication.findMany({ where: { employeeId: employee.id, status: { in: [...ACTIVE_LEAVE_STATUSES] }, startDate: { lte: asDate(dates.endDate) }, endDate: { gte: asDate(dates.startDate) } }, select: { id: true, startDate: true, endDate: true, halfDayDate: true, halfDaySession: true } });
      for (const prior of overlap) if (!canComplementHalfDayOverlap({ enabled: policy?.allowComplementaryHalfDay === true, startDate: dates.startDate, endDate: dates.endDate, halfDayDate: dates.halfDayDate, halfDaySession: dates.halfDaySession, existingStartDate: dateKey(prior.startDate), existingEndDate: dateKey(prior.endDate), existingHalfDayDate: prior.halfDayDate ? dateKey(prior.halfDayDate) : null, existingHalfDaySession: prior.halfDaySession })) throw new Error("Requested dates overlap another pending or approved leave application.");
      const requiresDocument = leaveType.requiresDocument;
      const supportingDocumentId = typeof body.supportingDocumentId === "string" ? body.supportingDocumentId : null;
      if (requiresDocument && !supportingDocumentId) throw new Error("A supporting document is required for this leave type.");
      if (supportingDocumentId) {
        const document = await tx.employeeDocument.findUnique({ where: { id: supportingDocumentId }, select: { employeeId: true, type: true, leaveApplication: { select: { id: true } } } });
        if (!document || document.employeeId !== employee.id || document.type !== "LEAVE_SUPPORTING" || document.leaveApplication) throw new Error("Choose a valid, unused private leave supporting document.");
      }
      const requestedDays = contributions.reduce((sum, row) => sum + row.days, 0);
      if (leaveType.isPaid && leaveType.requiresBalance) {
        const period = policy?.allocationPeriod;
        if (!period) throw new Error("Configure the leave allocation period before applying for balance-based paid leave.");
        const continuous = usesContinuousLeaveBalance(policy.balanceBehavior, leaveType.expiryMonths);
        if (continuous) {
          const balance = await getLeaveBalanceHundredths(tx, employee.id, leaveType.id);
          const reserved = policy.pendingReservesBalance ? await pendingReservedHundredths(tx, employee.id, leaveType.id, null, null) : 0;
          const requested = Math.round(contributions.reduce((sum, row) => sum + row.days, 0) * 100);
          if (policy.allowNegativeBalance !== true && balance - reserved < requested) throw new Error(`Insufficient ${leaveType.name} balance. Available balance includes all eligible allocation periods.`);
        } else {
          const totals = leavePeriodStarts(contributions, period);
          for (const [allocationPeriod, days] of totals) {
            const balance = await getLeaveBalanceHundredths(tx, employee.id, leaveType.id, allocationPeriod);
            const reserved = policy.pendingReservesBalance ? await pendingReservedHundredths(tx, employee.id, leaveType.id, allocationPeriod, period) : 0;
            if (policy.allowNegativeBalance !== true && balance - reserved < Math.round(days * 100)) throw new Error(`Insufficient ${leaveType.name} balance for allocation period ${allocationPeriod}.`);
          }
        }
      }
      const application = await tx.leaveApplication.create({ data: { employeeId: employee.id, leaveTypeId: leaveType.id, status: LeaveApplicationStatus.PENDING, submissionKey: body.idempotencyKey as string, startDate: asDate(dates.startDate), endDate: asDate(dates.endDate), halfDayDate: dates.halfDayDate ? asDate(dates.halfDayDate) : null, halfDaySession: dates.halfDaySession, requestedDays: requestedDays.toFixed(2), requestedContributions: contributions as unknown as Prisma.InputJsonValue, reason: dates.reason, supportingDocumentId, submittedById: auth.id, policySnapshot: { allocationPeriod: policy?.allocationPeriod ?? null, allowBackdated: policy?.allowBackdated ?? null, allowAdvanceLeave: policy?.allowAdvanceLeave ?? null, includeWeeklyOffs: policy?.includeWeeklyOffs ?? false, includePublicHolidays: policy?.includePublicHolidays ?? false, pendingReservesBalance: policy?.pendingReservesBalance ?? false, leaveTypeIsPaidAtSubmission: leaveType.isPaid, requiresBalanceAtSubmission: leaveType.requiresBalance } as Prisma.InputJsonValue } });
      await tx.leaveApplicationHistory.create({ data: { applicationId: application.id, actorId: auth.id, toStatus: LeaveApplicationStatus.PENDING, action: "SUBMITTED", reason: dates.reason, details: { requestedDays, leaveTypeCode: leaveType.code, supportingDocumentId } as Prisma.InputJsonValue } });
      return application;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item }, { status: item.createdAt.getTime() === item.updatedAt.getTime() ? 201 : 200, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not submit leave application.";
    const conflict = /overlap|locked|concurrent|conflict|Insufficient|allocation period/i.test(message);
    return NextResponse.json({ error: message }, { status: conflict ? 409 : 400, headers });
  }
}
