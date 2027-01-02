import { PayrollItemPaymentStatus, PayrollPreparationStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { validatePayrollSources } from "@/lib/hrms/payroll-service";
import { payrollJsonObject } from "@/lib/hrms/payroll";
import { isPayrollItemFinalisable } from "@/lib/hrms/payroll-workflow";

const D = Prisma.Decimal;
const money = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
const json = (value: unknown) => value as Prisma.InputJsonValue;
const partialsAllowed = () => process.env.HRMS_ALLOW_PARTIAL_PAYROLL_PAYMENTS === "true";
const payrollDateKey = (value: Date) => value.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export async function finalisePayroll(preparationId: string, actorId: string, employeeId?: string) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.payrollPreparation.findUnique({ where: { id: preparationId }, include: { items: true } });
    if (!current) throw new Error("PAYROLL_NOT_FOUND");
    if (!new Set<PayrollPreparationStatus>([PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED, PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED]).has(current.status)) throw new Error("PAYROLL_INVALID_TRANSITION");
    const candidates = current.items.filter((item) => isPayrollItemFinalisable(item) && (!employeeId || item.employeeId === employeeId));
    if (employeeId && !current.items.some((item) => item.employeeId === employeeId)) throw new Error("PAYROLL_ITEM_NOT_FOUND");
    if (employeeId && current.items.some((item) => item.employeeId === employeeId && item.finalisedAt)) return { successful: [], skipped: [{ employeeId, reasons: ["This employee's finalised payroll is immutable."] }], failed: [] };
    const successful: Array<{ employeeId: string; employeeCode: string; name: string }> = [];
    const skipped: Array<{ employeeId: string; employeeCode: string; name: string; reasons: string[] }> = [];
    const finalisedAt = new Date();
    for (const item of current.items) {
      const employee = payrollJsonObject(item.employeeSnapshot);
      const label = { employeeId: item.employeeId, employeeCode: String(employee.employeeCode ?? ""), name: `${String(employee.firstName ?? "")} ${String(employee.lastName ?? "")}`.trim() };
      if (!candidates.includes(item)) {
        if (employeeId && item.employeeId === employeeId) skipped.push({ ...label, reasons: [`Employee payroll is ${item.finalisedAt ? "already finalised" : item.status.toLowerCase()} and cannot be finalised at this stage.`] });
        continue;
      }
      let validationError: unknown = null;
      try { await validatePayrollSources(tx, preparationId, item.employeeId); } catch (error) { validationError = error; }
      let skipReason: string[] | null = null;
      if (validationError instanceof Error && validationError.message.startsWith("PAYROLL_BLOCKED:")) skipReason = validationError.message.slice("PAYROLL_BLOCKED:".length).split(" | ").filter(Boolean);
      else if (validationError instanceof Error && validationError.message === "PAYROLL_CONFIG_CHANGED") skipReason = ["Payroll configuration changed; recalculate first."];
      else if (validationError) throw validationError;
      if (!skipReason && (!item.calculatedNetSalary || item.calculatedNetSalary.isNegative())) skipReason = ["Payable salary is missing or negative."];
      if (skipReason) { skipped.push({ ...label, reasons: skipReason }); continue; }
      const snapshot = { month: current.month.toISOString().slice(0, 10), employee, attendance: item.attendanceSnapshot, calculation: item.calculationSnapshot, sourceAttendanceSummaryId: item.sourceAttendanceSummaryId, sourceAttendanceVersion: item.sourceAttendanceVersion, monthlyFixedSalary: item.monthlyFixedSalary?.toFixed(2), salaryDivisor: item.salaryDivisor, paidDays: item.paidDays?.toFixed(4), earnedFixedSalary: item.earnedFixedSalary?.toFixed(8), approvedIncentiveAmount: item.approvedIncentiveAmount.toFixed(2), approvedOvertimeAmount: item.approvedOvertimeAmount.toFixed(2), totalAdditionalEarnings: item.totalAdditionalEarnings.toFixed(2), totalAdditionalDeductions: item.totalAdditionalDeductions.toFixed(8), calculatedNetSalary: item.calculatedNetSalary!.toFixed(2), finalisedPayableSalary: item.calculatedNetSalary!.toFixed(2), currency: "INR", rounding: "Net salary rounded half-up to paise by the attendance-based payroll calculation engine", calculationVersion: item.calculationVersion, payrollCalculationVersion: current.calculationVersion, scope: "Attendance-based salary calculation. Statutory deductions and compliance are managed outside this module." };
      const updated = await tx.payrollItem.updateMany({ where: { id: item.id, preparationId, status: "APPROVED", finalisedAt: null, calculationVersion: item.calculationVersion }, data: { finalisedPayableSalary: item.calculatedNetSalary, finalisedSnapshot: json(snapshot), finalisedAt, finalisedCalculationVersion: item.calculationVersion, paymentStatus: item.calculatedNetSalary!.isZero() ? PayrollItemPaymentStatus.NOT_PAYABLE : PayrollItemPaymentStatus.UNPAID } });
      if (updated.count !== 1) throw new Error("PAYROLL_CONCURRENT");
      successful.push(label);
      await tx.payrollAudit.create({ data: { preparationId, itemId: item.id, actorId, action: "EMPLOYEE_PAYROLL_FINALISED", next: { employeeId: item.employeeId, employeeCode: label.employeeCode, finalisedPayableSalary: item.calculatedNetSalary!.toFixed(2) } as Prisma.InputJsonValue } });
    }
    if (!successful.length) return { successful, skipped, failed: [] };
    const allItems = await tx.payrollItem.findMany({ where: { preparationId }, include: { payments: { include: { reversal: true } } } });
    const finalisedItems = allItems.filter((item) => item.finalisedAt && item.finalisedPayableSalary !== null);
    const payableTotal = money(finalisedItems.reduce((sum, item) => sum.plus(item.finalisedPayableSalary ?? 0), new D(0)));
    const paidTotal = money(finalisedItems.reduce((sum, item) => sum.plus(item.payments.reduce((paid, payment) => paid.plus(payment.amount.minus(payment.reversal?.amount ?? 0)), new D(0))), new D(0)));
    const allSettled = finalisedItems.length === allItems.length && finalisedItems.every((item) => item.finalisedPayableSalary?.isZero() || item.paymentStatus === PayrollItemPaymentStatus.PAID);
    const fullyFinalised = finalisedItems.length === allItems.length;
    const nextStatus = fullyFinalised ? allSettled ? PayrollPreparationStatus.PAID : PayrollPreparationStatus.FINALISED : current.status;
    const outstanding = allSettled ? new D(0) : money(finalisedItems.reduce<Prisma.Decimal>((sum, item) => {
      const employeePaid = item.payments.reduce<Prisma.Decimal>((paid, payment) => paid.plus(payment.amount.minus(payment.reversal?.amount ?? 0)), new D(0));
      return sum.plus((item.finalisedPayableSalary ?? new D(0)).minus(employeePaid));
    }, new D(0)));
    const updated = await tx.payrollPreparation.updateMany({ where: { id: preparationId, calculationVersion: current.calculationVersion, status: current.status }, data: { status: nextStatus, ...(fullyFinalised ? { finalisedById: current.finalisedById ?? actorId, finalisedAt: current.finalisedAt ?? finalisedAt, finalisedCalculationVersion: current.finalisedCalculationVersion ?? current.calculationVersion } : {}), totalFinalisedPayable: payableTotal, totalEffectivePaid: paidTotal, totalOutstanding: outstanding } });
    if (updated.count !== 1) throw new Error("PAYROLL_CONCURRENT");
    await tx.payrollAudit.create({ data: { preparationId, actorId, action: "PAYROLL_FINALISATION_BATCH", next: { successful: successful.length, skipped: skipped.length, totalFinalisedPayable: payableTotal.toFixed(2), status: nextStatus } as Prisma.InputJsonValue } });
    return { successful, skipped, failed: [], item: await tx.payrollPreparation.findUniqueOrThrow({ where: { id: preparationId }, include: { items: true } }) };
  }, { isolationLevel: "Serializable", timeout: 30000 });
}

export async function recordPayrollPayment(input: { preparationId: string; itemId: string; amount: string; paymentDate: Date; method: "BANK_TRANSFER" | "UPI" | "CASH" | "CHEQUE" | "OTHER"; paymentReference: string; transactionReference?: string | null; remarks?: string | null; idempotencyKey: string; actorId: string }) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.payrollPayment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      if (existing.preparationId !== input.preparationId || existing.itemId !== input.itemId || existing.amount.toFixed(2) !== new D(input.amount).toFixed(2) || existing.method !== input.method || existing.paymentReference !== input.paymentReference || existing.paymentDate.toISOString().slice(0, 10) !== input.paymentDate.toISOString().slice(0, 10)) throw new Error("IDEMPOTENCY_CONFLICT");
      return { payment: existing, replay: true };
    }
    const prep = await tx.payrollPreparation.findUnique({ where: { id: input.preparationId }, select: { id: true, month: true, status: true, finalisedAt: true } });
    if (!prep) throw new Error("PAYROLL_NOT_FOUND");
    if (!new Set<PayrollPreparationStatus>([PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED, PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED, PayrollPreparationStatus.PAID]).has(prep.status)) throw new Error("PAYROLL_NOT_FINALISED");
    const item = await tx.payrollItem.findFirst({ where: { id: input.itemId, preparationId: input.preparationId }, include: { payments: { include: { reversal: true } } } });
    if (!item || !item.finalisedPayableSalary || !item.finalisedAt) throw new Error("PAYROLL_ITEM_NOT_FINALISED");
    const reversed = item.payments.reduce((s, p) => s.plus(p.reversal?.amount ?? 0), new D(0));
    const paid = item.payments.reduce((s, p) => s.plus(p.amount), new D(0)).minus(reversed);
    const outstanding = money(item.finalisedPayableSalary.minus(paid));
    const amount = money(new D(input.amount));
    if (!amount.isPositive()) throw new Error("INVALID_PAYMENT_AMOUNT");
    if (amount.gt(outstanding)) throw new Error("PAYMENT_EXCEEDS_OUTSTANDING");
    if (!partialsAllowed() && !amount.equals(outstanding)) throw new Error("PARTIAL_PAYMENTS_DISABLED");
    const paymentDateKey = input.paymentDate.toISOString().slice(0, 10);
    if (paymentDateKey > payrollDateKey(new Date()) || paymentDateKey < payrollDateKey(item.finalisedAt)) throw new Error("INVALID_PAYMENT_DATE");
    const payment = await tx.payrollPayment.create({ data: { preparationId: input.preparationId, itemId: item.id, employeeId: item.employeeId, amount, paymentDate: input.paymentDate, method: input.method, paymentReference: input.paymentReference, transactionReference: input.transactionReference || null, remarks: input.remarks || null, idempotencyKey: input.idempotencyKey, recordedById: input.actorId } });
    const allItems = await tx.payrollItem.findMany({ where: { preparationId: input.preparationId }, include: { payments: { include: { reversal: true } } } });
    let effectivePaid = new D(0); let totalReversed = new D(0); let totalOutstanding = new D(0); let allSettled = true;
    for (const row of allItems) {
      if (!row.finalisedAt || !row.finalisedPayableSalary) { allSettled = false; continue; }
      if (row.finalisedPayableSalary.isZero()) { await tx.payrollItem.update({ where: { id: row.id }, data: { paymentStatus: PayrollItemPaymentStatus.NOT_PAYABLE } }); continue; }
      const gross = row.payments.reduce((s, p) => s.plus(p.amount), new D(0));
      const reversals = row.payments.reduce((s, p) => s.plus(p.reversal?.amount ?? 0), new D(0));
      const net = money(gross.minus(reversals)); const due = money(row.finalisedPayableSalary.minus(net));
      effectivePaid = effectivePaid.plus(net); totalReversed = totalReversed.plus(reversals); totalOutstanding = totalOutstanding.plus(due);
      const status = due.isZero() ? PayrollItemPaymentStatus.PAID : net.isZero() ? PayrollItemPaymentStatus.UNPAID : PayrollItemPaymentStatus.PARTIALLY_PAID;
      if (!due.isZero()) allSettled = false;
      await tx.payrollItem.update({ where: { id: row.id }, data: { paymentStatus: status } });
    }
    const allFinalised = allItems.every((row) => Boolean(row.finalisedAt));
    const nextStatus = allFinalised ? allSettled ? PayrollPreparationStatus.PAID : PayrollPreparationStatus.FINALISED : prep.status;
    await tx.payrollPreparation.update({ where: { id: input.preparationId }, data: { totalEffectivePaid: money(effectivePaid), totalOutstanding: money(totalOutstanding), totalReversed: money(totalReversed), status: nextStatus } });
    await tx.payrollAudit.create({ data: { preparationId: input.preparationId, itemId: item.id, actorId: input.actorId, action: "SALARY_PAYMENT_RECORDED", next: { paymentId: payment.id, employeeId: item.employeeId, amount: amount.toFixed(2), paymentDate: input.paymentDate.toISOString().slice(0, 10), method: input.method, paymentReference: input.paymentReference, status: nextStatus } } });
    return { payment, replay: false };
  }, { isolationLevel: "Serializable", timeout: 30000 });
}

export async function reversePayrollPayment(input: { paymentId: string; category: "RECORDING_ERROR" | "PAYMENT_FAILED" | "EXTERNAL_REVERSAL"; reason: string; effectiveDate: Date; externalReference?: string | null; idempotencyKey: string; actorId: string }) {
  return prisma.$transaction(async (tx) => {
    const replay = await tx.payrollPaymentReversal.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (replay) { if (replay.paymentId !== input.paymentId || replay.category !== input.category || replay.reason !== input.reason || replay.effectiveDate.toISOString().slice(0, 10) !== input.effectiveDate.toISOString().slice(0, 10)) throw new Error("IDEMPOTENCY_CONFLICT"); return { reversal: replay, replay: true }; }
    const payment = await tx.payrollPayment.findUnique({ where: { id: input.paymentId }, include: { reversal: true, preparation: true, item: true } });
    if (!payment) throw new Error("PAYMENT_NOT_FOUND");
    if (payment.reversal) throw new Error("PAYMENT_ALREADY_REVERSED");
    if (!new Set<PayrollPreparationStatus>([PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED, PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED, PayrollPreparationStatus.PAID]).has(payment.preparation.status) || !payment.item.finalisedAt) throw new Error("PAYROLL_NOT_FINALISED");
    const effectiveDateKey = input.effectiveDate.toISOString().slice(0, 10);
    if (effectiveDateKey > payrollDateKey(new Date()) || effectiveDateKey < payment.paymentDate.toISOString().slice(0, 10)) throw new Error("INVALID_REVERSAL_DATE");
    if (input.category === "EXTERNAL_REVERSAL" && !input.externalReference?.trim()) throw new Error("REVERSAL_REFERENCE_REQUIRED");
    const reversal = await tx.payrollPaymentReversal.create({ data: { paymentId: payment.id, preparationId: payment.preparationId, itemId: payment.itemId, amount: payment.amount, category: input.category, reason: input.reason, effectiveDate: input.effectiveDate, externalReference: input.externalReference || null, idempotencyKey: input.idempotencyKey, authorizedById: input.actorId } });
    const rows = await tx.payrollItem.findMany({ where: { preparationId: payment.preparationId }, include: { payments: { include: { reversal: true } } } });
    let totalPaid = new D(0); let totalReversed = new D(0); let totalDue = new D(0);
    for (const row of rows) {
      if (!row.finalisedAt || !row.finalisedPayableSalary) continue;
      const gross = row.payments.reduce((s, p) => s.plus(p.amount), new D(0));
      const reversed = row.payments.reduce((s, p) => s.plus(p.reversal?.amount ?? 0), new D(0));
      const net = money(gross.minus(reversed)); const due = money((row.finalisedPayableSalary ?? new D(0)).minus(net));
      if (row.finalisedPayableSalary?.isZero()) { await tx.payrollItem.update({ where: { id: row.id }, data: { paymentStatus: PayrollItemPaymentStatus.NOT_PAYABLE } }); continue; }
      totalPaid = totalPaid.plus(net); totalReversed = totalReversed.plus(reversed); totalDue = totalDue.plus(due);
      await tx.payrollItem.update({ where: { id: row.id }, data: { paymentStatus: due.isZero() ? PayrollItemPaymentStatus.PAID : net.isZero() ? PayrollItemPaymentStatus.UNPAID : PayrollItemPaymentStatus.PARTIALLY_PAID } });
    }
    const allFinalised = rows.every((row) => Boolean(row.finalisedAt));
    await tx.payrollPreparation.update({ where: { id: payment.preparationId }, data: { status: allFinalised ? PayrollPreparationStatus.FINALISED : payment.preparation.status, totalEffectivePaid: money(totalPaid), totalOutstanding: money(totalDue), totalReversed: money(totalReversed) } });
    await tx.payrollAudit.create({ data: { preparationId: payment.preparationId, itemId: payment.itemId, actorId: input.actorId, action: "SALARY_PAYMENT_REVERSED", reason: input.reason, previous: { paymentId: payment.id, amount: payment.amount.toFixed(2) }, next: { reversalId: reversal.id, amount: reversal.amount.toFixed(2), category: input.category, effectiveDate: input.effectiveDate.toISOString().slice(0, 10) } } });
    return { reversal, replay: false };
  }, { isolationLevel: "Serializable", timeout: 30000 });
}

export async function grantPayrollPaymentPermission(userId: string, actorId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true, isActive: true } });
    if (!user || user.role !== "ACCOUNTS" || !user.isActive) throw new Error("ACCOUNTS_USER_REQUIRED");
    const active = await tx.payrollPaymentPermission.findFirst({ where: { userId, revokedAt: null } });
    if (active) return active;
    return tx.payrollPaymentPermission.create({ data: { userId, grantedById: actorId, reason } });
  }, { isolationLevel: "Serializable" });
}

export async function canRecordPayrollPayments(userId: string, role: string) {
  if (role === "SUPER_ADMIN") return true;
  if (role !== "ACCOUNTS") return false;
  const permission = await prisma.payrollPaymentPermission.findFirst({ where: { userId, revokedAt: null, user: { role: "ACCOUNTS", isActive: true } }, select: { id: true } });
  return Boolean(permission);
}

export async function payrollPaymentSummary(preparationId: string, page = 1, pageSize = 100) {
  const where = { preparationId };
  const [items, total] = await Promise.all([prisma.payrollItem.findMany({ where, include: { payments: { include: { reversal: true } } }, orderBy: { employeeId: "asc" }, skip: (page - 1) * pageSize, take: pageSize }), prisma.payrollItem.count({ where })]);
  return { items: items.map((item) => {
    const paid = item.payments.reduce((sum, p) => sum.plus(p.amount.minus(p.reversal?.amount ?? 0)), new D(0));
    const due = money((item.finalisedPayableSalary ?? new D(0)).minus(paid));
    return { id: item.id, employeeId: item.employeeId, employeeSnapshot: item.employeeSnapshot, finalisedPayableSalary: item.finalisedPayableSalary, effectivePaidAmount: money(paid), outstandingAmount: due, paymentStatus: item.finalisedPayableSalary?.isZero() ? PayrollItemPaymentStatus.NOT_PAYABLE : due.isZero() ? PayrollItemPaymentStatus.PAID : paid.isZero() ? PayrollItemPaymentStatus.UNPAID : PayrollItemPaymentStatus.PARTIALLY_PAID, payments: item.payments };
  }), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getPayrollItemSettlementSnapshot(preparationId: string, itemId: string) {
  const item = await prisma.payrollItem.findFirst({ where: { id: itemId, preparationId }, select: { finalisedPayableSalary: true, paymentStatus: true, payments: { orderBy: [{ paymentDate: "asc" }, { createdAt: "asc" }], select: { amount: true, paymentDate: true, method: true, paymentReference: true, transactionReference: true, reversal: { select: { amount: true, category: true, effectiveDate: true, externalReference: true } } } } } });
  if (!item?.finalisedPayableSalary) throw new Error("PAYROLL_ITEM_NOT_FINALISED");
  const gross = item.payments.reduce((sum, payment) => sum.plus(payment.amount), new D(0));
  const reversed = item.payments.reduce((sum, payment) => sum.plus(payment.reversal?.amount ?? 0), new D(0));
  const effectivePaidAmount = money(gross.minus(reversed));
  const outstandingAmount = money(item.finalisedPayableSalary.minus(effectivePaidAmount));
  const paymentStatus = item.finalisedPayableSalary.isZero() ? PayrollItemPaymentStatus.NOT_PAYABLE : outstandingAmount.isZero() ? PayrollItemPaymentStatus.PAID : effectivePaidAmount.isZero() ? PayrollItemPaymentStatus.UNPAID : PayrollItemPaymentStatus.PARTIALLY_PAID;
  return { paymentStatus, effectivePaidAmount: effectivePaidAmount.toFixed(2), outstandingAmount: outstandingAmount.toFixed(2), payments: item.payments.map((payment) => ({ amount: payment.amount.toFixed(2), paymentDate: payment.paymentDate.toISOString().slice(0, 10), method: payment.method, paymentReference: payment.paymentReference, transactionReference: payment.transactionReference, reversal: payment.reversal ? { amount: payment.reversal.amount.toFixed(2), category: payment.reversal.category, effectiveDate: payment.reversal.effectiveDate.toISOString().slice(0, 10), externalReference: payment.reversal.externalReference } : null })) };
}

export const payrollPartialPaymentsAllowed = partialsAllowed;

