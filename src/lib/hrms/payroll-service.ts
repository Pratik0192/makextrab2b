import { AttendanceSummaryStatus, EmployeeStatus, PayrollPreparationStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { calculatePayrollItem, currentPayrollConfiguration, payrollJsonObject, payrollMonth, stablePayrollJson } from "@/lib/hrms/payroll";
import { attendanceConfigurationMatchesSnapshot } from "@/lib/hrms/attendance-calculation";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { blockingMonthlyReviewExceptions, weeklyOffOutcomeFromEvents } from "@/lib/hrms/weekly-off-attendance";
import { derivePayrollProgress, type PayrollProgressItem } from "@/lib/hrms/payroll-workflow";

const dayKey = (value: Date) => value.toISOString().slice(0, 10);
const jsonInput = (value: unknown) => value as Prisma.InputJsonValue;

export function employeePayrollSnapshot(employee: { id: string; employeeCode: string; firstName: string; lastName: string; status: EmployeeStatus; joiningDate: Date; employmentType: string; department: { name: string } | null; designation: { name: string } | null; exit: { lastWorkingDate: Date; status: string } | null }, activationDate: Date | null) {
  return { id: employee.id, employeeCode: employee.employeeCode, firstName: employee.firstName, lastName: employee.lastName, status: employee.status, employmentType: employee.employmentType, department: employee.department?.name ?? null, designation: employee.designation?.name ?? null, joiningDate: dayKey(employee.joiningDate), activationDate: activationDate ? dayKey(activationDate) : null, effectiveExitDate: employee.exit ? dayKey(employee.exit.lastWorkingDate) : null, exitStatus: employee.exit?.status ?? null };
}

export async function createPayrollPreparation(monthValue: unknown, actorId: string) {
  const period = payrollMonth(monthValue);
  const config = currentPayrollConfiguration();
  const employees = await prisma.employee.findMany({ where: { status: { not: EmployeeStatus.ONBOARDING }, joiningDate: { lt: period.end } }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, employeeCode: true, firstName: true, lastName: true, status: true, joiningDate: true, employmentType: true, department: { select: { name: true } }, designation: { select: { name: true } }, exit: { select: { lastWorkingDate: true, status: true } }, lifecycleEvents: { where: { action: "ONBOARDING_STATUS_CHANGED" }, orderBy: { createdAt: "asc" }, select: { createdAt: true, details: true } } } });
  const eligible = employees.filter((employee) => {
    const activated = employee.lifecycleEvents.find((event) => payrollJsonObject(event.details).status === "COMPLETED")?.createdAt;
    const effectiveStart = activated && activated > employee.joiningDate ? activated : employee.joiningDate;
    return effectiveStart < period.end && (!employee.exit || employee.exit.lastWorkingDate >= period.start);
  });
  return prisma.$transaction(async (tx) => {
    const existing = await tx.payrollPreparation.findUnique({ where: { month: period.start }, select: { id: true, status: true } });
    if (existing) return { item: existing, created: false };
    const preparation = await tx.payrollPreparation.create({ data: { month: period.start, status: PayrollPreparationStatus.DRAFT, totalEligibleEmployees: eligible.length, createdById: actorId, salaryConfiguration: jsonInput(config) } });
    for (const employee of eligible) {
      const completed = employee.lifecycleEvents.find((event) => payrollJsonObject(event.details).status === "COMPLETED");
      const activationDate = completed?.createdAt ?? null;
      const employeeSnapshot = employeePayrollSnapshot(employee, activationDate);
      const effectiveStart = activationDate && activationDate > employee.joiningDate ? activationDate : employee.joiningDate;
      if (effectiveStart >= period.end || (employee.exit && employee.exit.lastWorkingDate < period.start)) continue;
      await tx.payrollItem.create({ data: { preparationId: preparation.id, employeeId: employee.id, status: "NOT_CALCULATED", employeeSnapshot: jsonInput(employeeSnapshot), blockingIssues: [], warnings: activationDate ? [] : ["No recorded onboarding activation timestamp; joining date is used as the effective payroll start."], } });
    }
    await tx.payrollAudit.create({ data: { preparationId: preparation.id, actorId, action: "PREPARATION_CREATED", next: { month: period.key, eligibleEmployees: eligible.length, configuration: config } as Prisma.InputJsonValue } });
    return { item: preparation, created: true };
  }, { isolationLevel: "Serializable" });
}

export async function calculatePayrollPreparation(preparationId: string, actorId: string, employeeId?: string) {
  const currentConfig = currentPayrollConfiguration();
  return prisma.$transaction(async (tx) => {
    const preparation = await tx.payrollPreparation.findUnique({ where: { id: preparationId }, include: { items: { orderBy: { employeeId: "asc" } } } });
    if (!preparation) throw new Error("PAYROLL_NOT_FOUND");
    if (preparation.status === PayrollPreparationStatus.PAID || new Set<PayrollPreparationStatus>([PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED]).has(preparation.status) && !employeeId) throw new Error("PAYROLL_APPROVED");
    const monthStart = new Date(preparation.month);
    const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
    const exceptionCreatedFrom = new Date(monthStart.getTime() - 330 * 60_000);
    const exceptionCreatedTo = new Date(monthEnd.getTime() - 330 * 60_000);
    const priorStatus = preparation.status;
    const knownEmployeeIds = new Set(preparation.items.map((item) => item.employeeId));
    const canAddEmployees = !preparation.items.some((item) => item.finalisedAt);
    const candidates = await tx.employee.findMany({ where: { status: { not: EmployeeStatus.ONBOARDING }, joiningDate: { lt: monthEnd } }, select: { id: true, employeeCode: true, firstName: true, lastName: true, status: true, joiningDate: true, employmentType: true, department: { select: { name: true } }, designation: { select: { name: true } }, exit: { select: { lastWorkingDate: true, status: true } }, lifecycleEvents: { where: { action: "ONBOARDING_STATUS_CHANGED" }, orderBy: { createdAt: "asc" }, select: { createdAt: true, details: true } } } });
    for (const employee of candidates) {
      if (!canAddEmployees) break;
      if (knownEmployeeIds.has(employee.id)) continue;
      const activation = employee.lifecycleEvents.find((event) => payrollJsonObject(event.details).status === "COMPLETED")?.createdAt ?? null;
      const effectiveStart = activation && activation > employee.joiningDate ? activation : employee.joiningDate;
      if (effectiveStart >= monthEnd || (employee.exit && employee.exit.lastWorkingDate < monthStart)) continue;
      const employeeSnapshot = employeePayrollSnapshot(employee, activation);
      await tx.payrollItem.create({ data: { preparationId, employeeId: employee.id, status: "NOT_CALCULATED", employeeSnapshot: jsonInput(employeeSnapshot), blockingIssues: [], warnings: activation ? [] : ["No recorded onboarding activation timestamp; joining date is used for historical payroll eligibility."] } });
    }
    const mutableItems = await tx.payrollItem.findMany({ where: { preparationId, finalisedAt: null }, orderBy: { employeeId: "asc" } });
    const configChanged = stablePayrollJson(preparation.salaryConfiguration) !== stablePayrollJson(currentConfig);
    const items = employeeId ? mutableItems.filter((item) => item.employeeId === employeeId) : mutableItems.filter((item) => configChanged || ["NOT_CALCULATED", "BLOCKED", "STALE"].includes(item.status));
    if (employeeId && !items.length) {
      const exists = await tx.payrollItem.findUnique({ where: { preparationId_employeeId: { preparationId, employeeId } }, select: { id: true, finalisedAt: true } });
      if (!exists) throw new Error("PAYROLL_ITEM_NOT_FOUND");
      if (exists.finalisedAt) throw new Error("PAYROLL_ITEM_FINALISED");
    }
    if (!employeeId && !items.length) return preparation;
    for (const item of items) {
      if (item.finalisedAt) throw new Error("PAYROLL_ITEM_FINALISED");
      const employee = await tx.employee.findUnique({ where: { id: item.employeeId }, select: { id: true, employeeCode: true, firstName: true, lastName: true, status: true, joiningDate: true, employmentType: true, department: { select: { name: true } }, designation: { select: { name: true } }, exit: { select: { lastWorkingDate: true, status: true } }, lifecycleEvents: { where: { action: "ONBOARDING_STATUS_CHANGED" }, orderBy: { createdAt: "asc" }, select: { createdAt: true, details: true } } } });
      if (!employee) throw new Error("PAYROLL_EMPLOYEE_MISSING");
      if (employee.status === EmployeeStatus.ONBOARDING) throw new Error("PAYROLL_EMPLOYEE_ONBOARDING");
      const activation = employee.lifecycleEvents.find((event) => payrollJsonObject(event.details).status === "COMPLETED")?.createdAt ?? null;
      const employeeSnapshot = employeePayrollSnapshot(employee, activation);
      const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: employee.id, month: monthStart } } });
      const [pendingLeaveCount, pendingCorrectionCount, unresolvedExceptions, adjustments, leaveApplications] = await Promise.all([
        tx.leaveApplication.count({ where: { employeeId: employee.id, status: { in: ["PENDING", "CANCELLATION_REQUESTED"] }, startDate: { lt: monthEnd }, endDate: { gte: monthStart } } }),
        tx.attendanceCorrectionRequest.count({ where: { employeeId: employee.id, status: "PENDING", attendanceDate: { gte: monthStart, lt: monthEnd } } }),
        tx.attendanceException.findMany({ where: { employeeId: employee.id, resolvedAt: null, OR: [{ attendance: { attendanceDate: { gte: monthStart, lt: monthEnd } } }, { attendanceId: null, createdAt: { gte: exceptionCreatedFrom, lt: exceptionCreatedTo } }] }, select: { employeeId: true, attendanceId: true, type: true, createdAt: true, attendance: { select: { attendanceDate: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } } } } } }),
        tx.payrollAdjustment.findMany({ where: { preparationId, employeeId: employee.id, postFinalisation: false, status: "APPROVED" }, orderBy: { createdAt: "asc" }, select: { direction: true, amount: true, reason: true, reference: true, createdAt: true } }),
        tx.leaveApplication.findMany({ where: { employeeId: employee.id, status: { in: ["APPROVED", "CANCELLATION_REQUESTED", "PENDING"] }, startDate: { lt: monthEnd }, endDate: { gte: monthStart } }, select: { id: true, status: true, startDate: true, endDate: true, halfDayDate: true, approvedDays: true, approvedIsPaid: true, approvedContributions: true, leaveType: { select: { name: true, code: true, isPaid: true } } } }),
      ]);
      const summaryResult = payrollJsonObject(summary?.result);
      const monthlyPolicy = payrollJsonObject(summaryResult.monthlyPolicy);
      const weeklyOffDates = new Set(Array.isArray(monthlyPolicy.weeklyOffDates) ? monthlyPolicy.weeklyOffDates.filter((date): date is string => typeof date === "string") : []);
      const reviewExceptions = unresolvedExceptions.map((exception) => {
        const exceptionDate = exception.attendance?.attendanceDate ? dayKey(exception.attendance.attendanceDate) : dayKey(attendanceDateValue(exception.createdAt));
        return { employeeId: exception.employeeId, type: exception.type, attendanceId: exception.attendanceId, attendanceDate: exception.attendance?.attendanceDate ? exceptionDate : null, selectedDate: exceptionDate, isWeeklyOff: weeklyOffDates.has(exceptionDate), outcome: exception.attendance ? weeklyOffOutcomeFromEvents(exception.attendance.events) : null };
      });
      const openExceptionCount = blockingMonthlyReviewExceptions(reviewExceptions, employee.id).length;
      const leaveSnapshot = leaveApplications.map((application) => ({ ...application, startDate: dayKey(application.startDate), endDate: dayKey(application.endDate), halfDayDate: application.halfDayDate ? dayKey(application.halfDayDate) : null, approvedDays: application.approvedDays?.toFixed(2) ?? null }));
      const calculation = calculatePayrollItem({ employee: employeeSnapshot, summary: summary as unknown as Record<string, unknown> | null, currentConfig, pendingLeaveCount, pendingCorrectionCount, openExceptionCount, adjustments: adjustments.map((adjustment) => ({ direction: adjustment.direction, amount: adjustment.amount.toFixed(2) })), leaveApplications: leaveSnapshot });
      const activationDay = activation ? dayKey(activation) : null;
      if (activationDay && activationDay > dayKey(employee.joiningDate) && activationDay < dayKey(monthEnd)) calculation.blockingIssues.push("Attendance summary may count dates before onboarding activation; recalculate/resolve eligibility through the attendance workflow.");
      if (employee.status === EmployeeStatus.RESIGNED || employee.status === EmployeeStatus.TERMINATED) {
        if (!employee.exit) calculation.blockingIssues.push("Exited employee has no recorded effective last working date.");
      }
      if (calculation.blockingIssues.length) calculation.status = "BLOCKED";
      const previous = await tx.payrollItem.findUnique({ where: { preparationId_employeeId: { preparationId, employeeId: employee.id } }, select: { calculationSnapshot: true, calculationVersion: true, blockingIssues: true } });
      await tx.payrollItem.update({ where: { preparationId_employeeId: { preparationId, employeeId: employee.id } }, data: { ...calculation, employeeSnapshot: jsonInput(employeeSnapshot), attendanceSnapshot: calculation.attendanceSnapshot ? jsonInput(calculation.attendanceSnapshot) : Prisma.JsonNull, calculationSnapshot: calculation.calculationSnapshot ? jsonInput({ ...calculation.calculationSnapshot, adjustments }) : Prisma.JsonNull, calculationVersion: (previous?.calculationVersion ?? 0) + 1, reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, calculatedAt: new Date() } });
      await tx.payrollAudit.create({ data: { preparationId, itemId: item.id, actorId, action: "EMPLOYEE_CALCULATED", previous: previous?.calculationSnapshot ?? Prisma.JsonNull, next: jsonInput(calculation.calculationSnapshot ?? { blockingIssues: calculation.blockingIssues }), reason: previous ? "Recalculation replaced the previous employee snapshot." : null } });
    }
    const allItems = await tx.payrollItem.findMany({ where: { preparationId }, select: { status: true, blockingIssues: true, earnedFixedSalary: true, totalAdditionalEarnings: true, totalAdditionalDeductions: true, calculatedNetSalary: true } });
    const sum = (select: (row: typeof allItems[number]) => Prisma.Decimal | null) => allItems.reduce((total, row) => total.plus(select(row) ?? new Prisma.Decimal(0)), new Prisma.Decimal(0)).toDecimalPlaces(2).toFixed(2);
    const progress = payrollProgress(allItems);
    const calculated = progress.calculated;
    const exceptions = allItems.filter((item) => item.status === "BLOCKED" || (Array.isArray(item.blockingIssues) && item.blockingIssues.length > 0)).length;
    const nextStatus = progress.nextStatus;
    const changed = await tx.payrollPreparation.updateMany({ where: { id: preparationId, calculationVersion: preparation.calculationVersion, status: { in: [PayrollPreparationStatus.DRAFT, PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED, PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED] } }, data: { status: nextStatus, salaryConfiguration: jsonInput(currentConfig), calculationVersion: { increment: 1 }, totalEligibleEmployees: allItems.length, totalCalculatedEmployees: calculated, totalExceptionEmployees: exceptions, totalReviewedEmployees: progress.reviewed, totalApprovedEmployees: progress.approved, totalEarnedFixedSalary: sum((row) => row.earnedFixedSalary), totalAdditionalEarnings: sum((row) => row.totalAdditionalEarnings), totalAdditionalDeductions: sum((row) => row.totalAdditionalDeductions), totalCalculatedNetSalary: sum((row) => row.calculatedNetSalary), calculatedAt: new Date(), reviewedById: progress.reviewed === allItems.length ? preparation.reviewedById : null, reviewedAt: progress.reviewed === allItems.length ? preparation.reviewedAt : null, approvedById: progress.approved === allItems.length ? preparation.approvedById : null, approvedAt: progress.approved === allItems.length ? preparation.approvedAt : null } });
    if (changed.count !== 1) throw new Error("PAYROLL_CONCURRENT");
    await tx.payrollAudit.create({ data: { preparationId, actorId, action: employeeId ? "EMPLOYEE_RECALCULATED" : "PAYROLL_CALCULATED", previous: { status: priorStatus, version: preparation.calculationVersion }, next: { status: nextStatus, version: preparation.calculationVersion + 1, calculatedEmployees: calculated, exceptionEmployees: exceptions } } });
    return tx.payrollPreparation.findUniqueOrThrow({ where: { id: preparationId }, include: { items: true } });
  }, { isolationLevel: "Serializable" });
}

export async function validatePayrollSources(tx: Prisma.TransactionClient, preparationId: string, employeeId?: string) {
  const preparation = await tx.payrollPreparation.findUnique({ where: { id: preparationId }, include: { items: true } });
  if (!preparation) throw new Error("PAYROLL_NOT_FOUND");
  const currentConfig = currentPayrollConfiguration();
  const currentMonth = attendanceDateValue(new Date());
  if (preparation.month >= new Date(Date.UTC(currentMonth.getUTCFullYear(), currentMonth.getUTCMonth(), 1))) throw new Error("PAYROLL_BLOCKED:Payroll period is incomplete; only a previous closed month may be approved.");
  const monthStart = new Date(preparation.month);
  const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1));
  const exceptionCreatedFrom = new Date(monthStart.getTime() - 330 * 60_000);
  const exceptionCreatedTo = new Date(monthEnd.getTime() - 330 * 60_000);
  if (stablePayrollJson(preparation.salaryConfiguration) !== stablePayrollJson(currentConfig)) throw new Error("PAYROLL_CONFIG_CHANGED");
  const scopedItems = employeeId ? preparation.items.filter((item) => item.employeeId === employeeId) : preparation.items;
  if (employeeId && !scopedItems.length) throw new Error("PAYROLL_ITEM_NOT_FOUND");
  const blockers: string[] = [];
  for (const item of scopedItems) {
    const issues = Array.isArray(item.blockingIssues) ? item.blockingIssues : [];
    if (!["CALCULATED", "REVIEWED", "APPROVED"].includes(item.status) || item.calculatedNetSalary === null || issues.length) blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: payroll calculation is blocked or incomplete.`);
    const employee = await tx.employee.findUnique({ where: { id: item.employeeId }, select: { id: true, employeeCode: true, firstName: true, lastName: true, status: true, joiningDate: true, employmentType: true, department: { select: { name: true } }, designation: { select: { name: true } }, exit: { select: { lastWorkingDate: true, status: true } }, lifecycleEvents: { where: { action: "ONBOARDING_STATUS_CHANGED" }, orderBy: { createdAt: "asc" }, select: { createdAt: true, details: true } } } });
    if (!employee) blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: employee record is missing.`);
    else {
      const activation = employee.lifecycleEvents.find((event) => payrollJsonObject(event.details).status === "COMPLETED")?.createdAt ?? null;
      if (stablePayrollJson(item.employeeSnapshot) !== stablePayrollJson(employeePayrollSnapshot(employee, activation))) blockers.push(`${employee.employeeCode}: employee profile or eligibility changed since payroll calculation.`);
      if (employee.status === EmployeeStatus.ONBOARDING) blockers.push(`${employee.employeeCode}: employee is not activated.`);
    }
    const [pendingLeave, pendingCorrection, unresolvedExceptions] = await Promise.all([
      tx.leaveApplication.count({ where: { employeeId: item.employeeId, status: { in: ["PENDING", "CANCELLATION_REQUESTED"] }, startDate: { lt: monthEnd }, endDate: { gte: monthStart } } }),
      tx.attendanceCorrectionRequest.count({ where: { employeeId: item.employeeId, status: "PENDING", attendanceDate: { gte: monthStart, lt: monthEnd } } }),
      tx.attendanceException.findMany({ where: { employeeId: item.employeeId, resolvedAt: null, OR: [{ attendance: { attendanceDate: { gte: monthStart, lt: monthEnd } } }, { attendanceId: null, createdAt: { gte: exceptionCreatedFrom, lt: exceptionCreatedTo } }] }, select: { employeeId: true, attendanceId: true, type: true, createdAt: true, attendance: { select: { attendanceDate: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } } } } } }),
    ]);
    if (pendingLeave) blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: pending leave/cancellation request affects the period.`);
    if (pendingCorrection) blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: pending attendance correction affects the period.`);
    if (item.sourceAttendanceSummaryId) {
      const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { id: item.sourceAttendanceSummaryId }, select: { version: true, status: true, calculationStatus: true, approvedAt: true, configurationSnapshot: true, result: true } });
      const summaryResult = payrollJsonObject(summary?.result);
      const monthlyPolicy = payrollJsonObject(summaryResult.monthlyPolicy);
      const weeklyOffDates = new Set(Array.isArray(monthlyPolicy.weeklyOffDates) ? monthlyPolicy.weeklyOffDates.filter((date): date is string => typeof date === "string") : []);
      const reviewExceptions = unresolvedExceptions.map((exception) => {
        const exceptionDate = exception.attendance?.attendanceDate ? dayKey(exception.attendance.attendanceDate) : dayKey(attendanceDateValue(exception.createdAt));
        return { employeeId: exception.employeeId, type: exception.type, attendanceId: exception.attendanceId, attendanceDate: exception.attendance?.attendanceDate ? exceptionDate : null, selectedDate: exceptionDate, isWeeklyOff: weeklyOffDates.has(exceptionDate), outcome: exception.attendance ? weeklyOffOutcomeFromEvents(exception.attendance.events) : null };
      });
      const openException = blockingMonthlyReviewExceptions(reviewExceptions, item.employeeId).length;
      if (openException) blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: ${openException} unresolved attendance exception(s) affect the period.`);
      if (!summary || summary.version !== item.sourceAttendanceVersion) blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: source attendance summary is stale.`);
      else if (summary.status !== AttendanceSummaryStatus.LOCKED || summary.approvedAt === null || summary.calculationStatus !== "READY") blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: source attendance is not approved and locked.`);
      else if (!attendanceConfigurationMatchesSnapshot(summary.configurationSnapshot, currentConfig)) blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: attendance configuration changed.`);
    } else blockers.push(`${String(payrollJsonObject(item.employeeSnapshot).employeeCode)}: source attendance summary is missing.`);
  }
  if (!scopedItems.length) blockers.push("No eligible employee payroll items exist.");
  if (blockers.length) throw new Error(`PAYROLL_BLOCKED:${blockers.slice(0, 30).join(" | ")}`);
  return { ...preparation, items: scopedItems };
}

export function payrollProgress(items: PayrollProgressItem[]) { return derivePayrollProgress(items); }

function employeeLabel(item: { employeeSnapshot: Prisma.JsonValue }) {
  const employee = payrollJsonObject(item.employeeSnapshot);
  return { employeeId: String(employee.id ?? ""), employeeCode: String(employee.employeeCode ?? ""), name: `${String(employee.firstName ?? "")} ${String(employee.lastName ?? "")}`.trim() };
}

function payrollValidationSkipReasons(error: unknown): string[] | null {
  if (!(error instanceof Error)) return null;
  if (error.message.startsWith("PAYROLL_BLOCKED:")) return error.message.slice("PAYROLL_BLOCKED:".length).split(" | ").filter(Boolean);
  if (error.message === "PAYROLL_CONFIG_CHANGED") return ["Payroll configuration changed; recalculate first."];
  return null;
}

export async function previewPayrollAction(preparationId: string, action: "review" | "approve") {
  const preparation = await prisma.payrollPreparation.findUnique({ where: { id: preparationId }, include: { items: { orderBy: { employeeId: "asc" } } } });
  if (!preparation) throw new Error("PAYROLL_NOT_FOUND");
  const expected = action === "review" ? "CALCULATED" : "REVIEWED";
  const eligible: Array<{ id: string; employeeId: string; employeeCode: string; name: string; netSalary: string }> = [];
  const skipped: Array<{ employeeId: string; employeeCode: string; name: string; reasons: string[] }> = [];
  for (const item of preparation.items) {
    const label = employeeLabel(item);
    if (item.status !== expected) {
      const reasons = item.status === "BLOCKED" || item.status === "STALE" || item.status === "NOT_CALCULATED" ? (Array.isArray(item.blockingIssues) && item.blockingIssues.length ? item.blockingIssues.filter((value): value is string => typeof value === "string") : [item.status === "NOT_CALCULATED" ? "Payroll has not been calculated." : `Payroll is ${item.status.toLowerCase()}.`]) : [`Payroll is already ${item.status.toLowerCase()} or is not at the ${action} stage.`];
      skipped.push({ ...label, reasons });
      continue;
    }
    try {
      await prisma.$transaction((tx) => validatePayrollSources(tx, preparationId, item.employeeId), { isolationLevel: "Serializable" });
      eligible.push({ id: item.id, employeeId: item.employeeId, employeeCode: label.employeeCode, name: label.name, netSalary: item.calculatedNetSalary?.toFixed(2) ?? "0.00" });
    } catch (error) {
      const details = payrollValidationSkipReasons(error);
      if (!details) throw error;
      skipped.push({ ...label, reasons: details });
    }
  }
  return { preparationId, month: preparation.month.toISOString().slice(0, 7), action, totalEmployees: preparation.items.length, eligible, skipped };
}

export async function reviewOrApprovePayroll(preparationId: string, actorId: string, action: "review" | "approve") {
  return prisma.$transaction(async (tx) => {
    const current = await tx.payrollPreparation.findUnique({ where: { id: preparationId }, include: { items: true } });
    if (!current) throw new Error("PAYROLL_NOT_FOUND");
    if (action === "review" && !new Set<PayrollPreparationStatus>([PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED, PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED, PayrollPreparationStatus.PAID]).has(current.status)) throw new Error("PAYROLL_INVALID_TRANSITION");
    if (action === "approve" && !new Set<PayrollPreparationStatus>([PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED, PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED, PayrollPreparationStatus.PAID]).has(current.status)) throw new Error("PAYROLL_INVALID_TRANSITION");
    const expected = action === "review" ? "CALCULATED" : "REVIEWED";
    const successful: Array<{ employeeId: string; employeeCode: string; name: string }> = [];
    const skipped: Array<{ employeeId: string; employeeCode: string; name: string; reasons: string[] }> = [];
    for (const item of current.items) {
      if (item.status !== expected) {
        const label = employeeLabel(item);
        const reasons = item.status === "BLOCKED" || item.status === "STALE" || item.status === "NOT_CALCULATED"
          ? Array.isArray(item.blockingIssues) && item.blockingIssues.length ? item.blockingIssues.filter((value): value is string => typeof value === "string") : [item.status === "NOT_CALCULATED" ? "Payroll has not been calculated." : `Payroll is ${item.status.toLowerCase()}.`]
          : [`Payroll is already ${item.status.toLowerCase()} or is not at the ${action} stage.`];
        skipped.push({ ...label, reasons });
        continue;
      }
      let validationError: unknown = null;
      try { await validatePayrollSources(tx, preparationId, item.employeeId); } catch (error) { validationError = error; }
      if (validationError) {
        const reasons = payrollValidationSkipReasons(validationError);
        if (!reasons) throw validationError;
        const label = employeeLabel(item);
        skipped.push({ ...label, reasons });
        continue;
      }
      const now = new Date();
      if (action === "review") await tx.payrollItem.update({ where: { id: item.id }, data: { status: "REVIEWED", reviewedById: actorId, reviewedAt: now } });
      else await tx.payrollItem.update({ where: { id: item.id }, data: { status: "APPROVED", approvedById: actorId, approvedAt: now } });
      item.status = action === "review" ? "REVIEWED" : "APPROVED";
      const label = employeeLabel(item);
      successful.push({ employeeId: item.employeeId, employeeCode: label.employeeCode, name: label.name });
      await tx.payrollAudit.create({ data: { preparationId, itemId: item.id, actorId, action: action === "review" ? "EMPLOYEE_PAYROLL_REVIEWED" : "EMPLOYEE_PAYROLL_APPROVED", next: { employeeId: item.employeeId, employeeCode: label.employeeCode, status: action === "review" ? "REVIEWED" : "APPROVED" } as Prisma.InputJsonValue } });
    }
    const progress = payrollProgress(current.items);
    if (!successful.length) return { action, successful, skipped, failed: [], progress, item: current };
    const updated = await tx.payrollPreparation.updateMany({ where: { id: preparationId, calculationVersion: current.calculationVersion, status: current.status }, data: { status: progress.nextStatus, totalReviewedEmployees: progress.reviewed, totalApprovedEmployees: progress.approved, ...(progress.reviewed === progress.total && progress.total > 0 ? { reviewedById: actorId, reviewedAt: new Date() } : {}), ...(progress.approved === progress.total && progress.total > 0 ? { approvedById: actorId, approvedAt: new Date() } : {}) } });
    if (updated.count !== 1) throw new Error("PAYROLL_CONCURRENT");
    await tx.payrollAudit.create({ data: { preparationId, actorId, action: action === "review" ? "PAYROLL_REVIEW_BATCH" : "PAYROLL_APPROVAL_BATCH", next: { successful: successful.length, skipped: skipped.length, status: progress.nextStatus } as Prisma.InputJsonValue } });
    return { action, successful, skipped, failed: [], progress, item: await tx.payrollPreparation.findUniqueOrThrow({ where: { id: preparationId }, include: { items: true } }) };
  }, { isolationLevel: "Serializable", timeout: 30000 });
}

export async function invalidateUnapprovedPayroll(preparationId: string, actorId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.payrollPreparation.findUnique({ where: { id: preparationId }, select: { status: true, calculationVersion: true } });
    if (!current || current.status === PayrollPreparationStatus.APPROVED) return;
    const changed = await tx.payrollPreparation.updateMany({ where: { id: preparationId, status: { in: [PayrollPreparationStatus.DRAFT, PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED] }, calculationVersion: current.calculationVersion }, data: { status: PayrollPreparationStatus.DRAFT, reviewedById: null, reviewedAt: null, totalReviewedEmployees: 0 } });
    if (changed.count !== 1) return;
    await tx.payrollItem.updateMany({ where: { preparationId, status: { not: "NOT_CALCULATED" } }, data: { status: "STALE", blockingIssues: [reason], reviewedById: null, reviewedAt: null } });
    await tx.payrollAudit.create({ data: { preparationId, actorId, action: "PAYROLL_INVALIDATED", reason, previous: { status: current.status, version: current.calculationVersion }, next: { status: PayrollPreparationStatus.DRAFT, version: current.calculationVersion } } });
  }, { isolationLevel: "Serializable" });
}

export function payrollSnapshotJson(value: unknown) { return jsonInput(value); }

