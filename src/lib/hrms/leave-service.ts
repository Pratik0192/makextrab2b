import { AttendanceSummaryStatus, LeaveAllocationPeriod, LeaveApplicationStatus, LeaveLedgerDirection, LeaveLedgerType, Prisma } from "@/generated/prisma/client";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { calculateLeaveContributions, leaveAggregateHundredths, leaveAllocationPeriodStart, leaveBalanceHundredths, leaveDateRange, leavePeriodStarts, leaveQuantityFromHundredths, parseLeaveDate, type LeaveAllocationPeriodValue, type LeaveContribution } from "@/lib/hrms/leave";

export type LeaveDb = Pick<Prisma.TransactionClient, "employee" | "leaveLedgerEntry" | "monthlyAttendanceSummary" | "monthlyAttendanceSummaryAudit" | "leaveApplication" | "leaveType" | "leavePolicy" | "dailyAttendance" | "attendanceCorrectionRequest" | "leaveApplicationHistory" | "employeeDocument">;
export const ACTIVE_LEAVE_STATUSES = [LeaveApplicationStatus.PENDING, LeaveApplicationStatus.APPROVED, LeaveApplicationStatus.CANCELLATION_REQUESTED] as const;
export const asDate = (date: string) => new Date(`${date}T00:00:00.000Z`);
export const dateKey = (date: Date) => date.toISOString().slice(0, 10);
export const leaveMonthStart = (date: string) => `${date.slice(0, 7)}-01`;
export const monthStartsForContributions = (items: LeaveContribution[]) => [...new Set(items.map((item) => leaveMonthStart(item.date)))];

export function readPublicHolidays(): Set<string> {
  const raw = process.env.HRMS_PUBLIC_HOLIDAYS_JSON;
  if (!raw?.trim()) return new Set();
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new Error("HRMS_PUBLIC_HOLIDAYS_JSON must be a JSON array of YYYY-MM-DD dates."); }
  if (!Array.isArray(parsed) || parsed.some((item) => !parseLeaveDate(item))) throw new Error("HRMS_PUBLIC_HOLIDAYS_JSON must contain valid YYYY-MM-DD dates.");
  return new Set(parsed as string[]);
}

export async function buildEmployeeContributions(db: LeaveDb, employeeId: string, startDate: string, endDate: string, halfDayDate: string | null, policy: { includeWeeklyOffs: boolean | null; includePublicHolidays: boolean | null }, applicableEmploymentTypes: string[] = []) {
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true, employmentType: true, joiningDate: true, weeklyOffDay: true, status: true, archivedAt: true, exit: { select: { lastWorkingDate: true } }, history: { where: { effectiveDate: { lte: asDate(endDate) } }, orderBy: { effectiveDate: "asc" }, select: { effectiveDate: true, previousWeeklyOffDay: true, newWeeklyOffDay: true } } } });
  if (!employee) throw new Error("Employee not found.");
  if (employee.status !== "ACTIVE" || employee.archivedAt) throw new Error("Only active employees can apply for leave.");
  if (applicableEmploymentTypes.length && !applicableEmploymentTypes.includes(employee.employmentType)) throw new Error("This leave type is not available for your employment type.");
  const join = dateKey(employee.joiningDate);
  const last = employee.exit?.lastWorkingDate ? dateKey(employee.exit.lastWorkingDate) : null;
  if (startDate < join || (last && endDate > last)) throw new Error("Requested leave must fall within the employee's eligible employment dates.");
  let baselineWeeklyOff: string | null = employee.weeklyOffDay;
  if (employee.history.length) baselineWeeklyOff = employee.history[0].previousWeeklyOffDay;
  const weeklyOffDates = new Set<string>();
  const history = employee.history;
  for (const date of leaveDateRange(startDate, endDate)) {
    let weekday = baselineWeeklyOff;
    for (const event of history) {
      if (dateKey(event.effectiveDate) > date) break;
      weekday = event.newWeeklyOffDay;
    }
    if (weekday && ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].includes(weekday) && new Date(`${date}T00:00:00.000Z`).getUTCDay() === ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].indexOf(weekday)) weeklyOffDates.add(date);
  }
  return calculateLeaveContributions({ startDate, endDate, halfDayDate, weeklyOffDates, publicHolidayDates: readPublicHolidays(), includeWeeklyOffs: policy.includeWeeklyOffs, includePublicHolidays: policy.includePublicHolidays });
}

export async function validateProbationEligibility(db: LeaveDb, employeeId: string, requestedStart: string, policy: { probationEligible: boolean | null; minimumServiceDays: number | null }) {
  if (policy.probationEligible !== false) return;
  if (policy.minimumServiceDays === null) throw new Error("Configure the minimum service period for employees who are not eligible during probation.");
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { joiningDate: true } });
  if (!employee) throw new Error("Employee not found.");
  const minimumDate = new Date(employee.joiningDate);
  minimumDate.setUTCDate(minimumDate.getUTCDate() + policy.minimumServiceDays);
  if (requestedStart < dateKey(minimumDate)) throw new Error(`Leave eligibility begins after ${policy.minimumServiceDays} completed service days.`);
}

export async function getLeaveBalanceHundredths(db: LeaveDb, employeeId: string, leaveTypeId: string, allocationPeriod?: string | null) {
  const entries = await db.leaveLedgerEntry.findMany({ where: { employeeId, leaveTypeId, ...(allocationPeriod ? { allocationPeriod: asDate(allocationPeriod) } : {}) }, select: { amount: true, direction: true } });
  return leaveBalanceHundredths(entries.map((entry) => ({ amount: entry.amount.toFixed(2), direction: entry.direction })));
}

export async function getLeaveBalanceBuckets(db: LeaveDb, employeeId: string, leaveTypeId: string) {
  const rows = await db.leaveLedgerEntry.groupBy({ by: ["allocationPeriod", "direction"], where: { employeeId, leaveTypeId }, _sum: { amount: true } });
  const buckets = new Map<string, { allocationPeriod: string; availableHundredths: number }>();
  for (const row of rows) {
    const allocationPeriod = dateKey(row.allocationPeriod);
    const bucket = buckets.get(allocationPeriod) ?? { allocationPeriod, availableHundredths: 0 };
    const amount = leaveAggregateHundredths(row._sum.amount?.toFixed(2) ?? "0.00");
    bucket.availableHundredths += row.direction === LeaveLedgerDirection.CREDIT ? amount : -amount;
    buckets.set(allocationPeriod, bucket);
  }
  return [...buckets.values()].filter((bucket) => bucket.availableHundredths > 0).sort((a, b) => a.allocationPeriod.localeCompare(b.allocationPeriod));
}

export async function checkLockedPeriods(db: LeaveDb, employeeId: string, contributions: LeaveContribution[]) {
  const months = monthStartsForContributions(contributions);
  if (!months.length) return;
  const locked = await db.monthlyAttendanceSummary.findFirst({ where: { employeeId, month: { in: months.map(asDate) }, status: AttendanceSummaryStatus.LOCKED }, select: { month: true } });
  if (locked) throw new Error(`Leave affects locked attendance month ${dateKey(locked.month).slice(0, 7)}. Reopen it through the authorized attendance workflow before changing leave.`);
}

export async function invalidateAttendanceSummaries(db: LeaveDb, employeeId: string, contributions: LeaveContribution[], actorId: string, reason: string) {
  await checkLockedPeriods(db, employeeId, contributions);
  for (const month of monthStartsForContributions(contributions)) {
    const summary = await db.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId, month: asDate(month) } } });
    if (!summary) continue;
    const version = summary.version + 1;
    const priorIssues = Array.isArray(summary.blockingIssues) ? summary.blockingIssues : [];
    const blockingIssues = [...priorIssues.filter((item) => typeof item === "string" && !item.startsWith("Leave changed:")), `Leave changed: ${reason}. Recalculate this month before review.`];
    const result = { ...(typeof summary.result === "object" && summary.result !== null && !Array.isArray(summary.result) ? summary.result : {}), leaveIntegrationStatus: "RECALCULATION_REQUIRED" };
    const changed = await db.monthlyAttendanceSummary.updateMany({ where: { id: summary.id, version: summary.version, status: { not: AttendanceSummaryStatus.LOCKED } }, data: { status: AttendanceSummaryStatus.DRAFT, calculationStatus: "BLOCKED", blockingIssues: blockingIssues as Prisma.InputJsonValue, result: result as Prisma.InputJsonValue, reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, version } });
    if (changed.count !== 1) throw new Error("Attendance summary changed concurrently. Retry leave review.");
    await db.monthlyAttendanceSummaryAudit.create({ data: { summaryId: summary.id, actorId, action: "LEAVE_INVALIDATED", fromStatus: summary.status, toStatus: AttendanceSummaryStatus.DRAFT, version, reason, snapshot: { priorResult: summary.result, priorBlockingIssues: summary.blockingIssues } as Prisma.InputJsonValue } });
  }
}

export function allocationPeriodFor(date: string, policyPeriod: LeaveAllocationPeriod | null): string {
  if (!policyPeriod) throw new Error("Configure the leave allocation period before allocating or approving balance-based leave.");
  return leaveAllocationPeriodStart(date, policyPeriod as LeaveAllocationPeriodValue);
}

export async function pendingReservedHundredths(db: LeaveDb, employeeId: string, leaveTypeId: string, periodStart: string | null, period: LeaveAllocationPeriodValue | null, excludingApplicationId?: string) {
  const pending = await db.leaveApplication.findMany({ where: { employeeId, leaveTypeId, status: LeaveApplicationStatus.PENDING, ...(excludingApplicationId ? { id: { not: excludingApplicationId } } : {}) }, select: { requestedContributions: true } });
  let total = 0;
  for (const item of pending) {
    const contributions = Array.isArray(item.requestedContributions) ? item.requestedContributions as unknown as LeaveContribution[] : [];
    if (contributions.length && periodStart && period) {
      total += Math.round((leavePeriodStarts(contributions, period).get(periodStart) ?? 0) * 100);
      continue;
    }
    if (contributions.length) total += Math.round(contributions.reduce((sum, contribution) => sum + contribution.days, 0) * 100);
  }
  return total;
}

export function validateApplicationDates(body: Record<string, unknown>) {
  const startDate = parseLeaveDate(body.startDate);
  const endDate = parseLeaveDate(body.endDate);
  if (!startDate || !endDate) throw new Error("Choose valid start and end dates.");
  if (endDate < startDate) throw new Error("End date cannot be before start date.");
  const halfDayDate = body.halfDayDate === null || body.halfDayDate === undefined || body.halfDayDate === "" ? null : parseLeaveDate(body.halfDayDate);
  if (body.halfDayDate && !halfDayDate) throw new Error("Choose a valid half-day date.");
  if (halfDayDate && (halfDayDate < startDate || halfDayDate > endDate)) throw new Error("Half-day date must fall within the requested date range.");
  const halfDaySession = body.halfDaySession === "MORNING" || body.halfDaySession === "AFTERNOON" ? body.halfDaySession : null;
  if (halfDayDate && !halfDaySession) throw new Error("Choose a morning or afternoon half-day session.");
  if (!halfDayDate && body.halfDaySession) throw new Error("A half-day session requires a half-day date.");
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason || reason.length > 2000) throw new Error("Enter a leave reason of up to 2,000 characters.");
  return { startDate, endDate, halfDayDate, halfDaySession, reason };
}

export async function recordLeaveLedger(db: LeaveDb, input: { employeeId: string; leaveTypeId: string; allocationPeriod: string; type: LeaveLedgerType; direction: LeaveLedgerDirection; amountHundredths: number; applicationId?: string; reversalOfId?: string; effectiveDate: string; reason: string; idempotencyKey: string; actorId: string }) {
  if (input.amountHundredths <= 0) throw new Error("Ledger quantity must be greater than zero.");
  const current = await getLeaveBalanceHundredths(db, input.employeeId, input.leaveTypeId, input.allocationPeriod);
  const next = current + (input.direction === LeaveLedgerDirection.CREDIT ? input.amountHundredths : -input.amountHundredths);
  return db.leaveLedgerEntry.create({ data: { employeeId: input.employeeId, leaveTypeId: input.leaveTypeId, allocationPeriod: asDate(input.allocationPeriod), type: input.type, direction: input.direction, amount: leaveQuantityFromHundredths(input.amountHundredths), balanceBefore: leaveQuantityFromHundredths(current), balanceAfter: leaveQuantityFromHundredths(next), applicationId: input.applicationId, reversalOfId: input.reversalOfId, effectiveDate: asDate(input.effectiveDate), reason: input.reason, idempotencyKey: input.idempotencyKey, performedById: input.actorId } });
}

export function indiaToday(): string {
  return dateKey(attendanceDateValue(new Date()));
}
