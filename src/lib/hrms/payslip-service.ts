import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { PayslipGenerationStatus, PayslipPublicationStatus, PayrollPreparationStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { renderHtmlPdf } from "@/lib/pdf/puppeteer";
import { deletePrivatePayslipPdf, uploadPrivatePayslipPdf } from "@/lib/cloudinary";
import { isValidInvoicePdf } from "@/lib/invoice-pdf-storage";
import { getPayrollItemSettlementSnapshot } from "@/lib/hrms/payroll-settlement";
import { stablePayrollJson } from "@/lib/hrms/payroll";
import { PAYSLIP_TEMPLATE_VERSION, renderPayslipHtml, type PayslipViewModel } from "@/lib/hrms/payslip-template";

const json = (value: unknown) => value as Prisma.InputJsonValue;
const d = (value: unknown) => {
  try { return new Prisma.Decimal(typeof value === "string" || typeof value === "number" ? value : 0); }
  catch { return new Prisma.Decimal(0); }
};
const money = (value: unknown) => d(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
const str = (value: unknown) => value === null || value === undefined ? "" : String(value);
const safeObject = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const masked = (value: string | null) => value ? `••••${value.slice(-4)}` : "—";
type PayslipSettlement = { paymentStatus: string; effectivePaidAmount: string; outstandingAmount: string; payments: Array<{ amount: string; paymentDate: string; method: string; paymentReference: string; transactionReference: string | null; reversal: { amount: string; category: string; effectiveDate: string; externalReference: string | null } | null }> };
function safeSettlement(value: Awaited<ReturnType<typeof getPayrollItemSettlementSnapshot>>): PayslipSettlement {
  return { paymentStatus: value.paymentStatus, effectivePaidAmount: value.effectivePaidAmount, outstandingAmount: value.outstandingAmount, payments: value.payments.map((payment) => ({ amount: payment.amount, paymentDate: payment.paymentDate, method: payment.method, paymentReference: masked(payment.paymentReference), transactionReference: masked(payment.transactionReference), reversal: payment.reversal ? { amount: payment.reversal.amount, category: payment.reversal.category, effectiveDate: payment.reversal.effectiveDate, externalReference: masked(payment.reversal.externalReference) } : null })) };
}

function snapshotView(snapshot: Record<string, unknown>, preparation: { month: Date }, settlement: PayslipSettlement, company: Record<string, unknown>, reference: string, version: number, generatedAt: Date): PayslipViewModel {
  const employee = safeObject(snapshot.employee);
  const attendance = safeObject(snapshot.attendance);
  const counts = safeObject(attendance.counts);
  const totals = safeObject(attendance.totals);
  const monthlyPolicy = safeObject(attendance.monthlyPolicy);
  const attendanceSalary = safeObject(attendance.salary);
  const automaticCheckoutPolicy = safeObject(attendance.configurationSnapshot).policyMode === "CHECK_IN_AUTO_CHECKOUT";
  const calculation = safeObject(snapshot.calculation);
  const amounts = safeObject(calculation.amounts);
  const finalised = d(snapshot.finalisedPayableSalary);
  const earned = d(snapshot.earnedFixedSalary);
  const additionalEarnings = d(snapshot.totalAdditionalEarnings);
  const additionalDeductions = d(snapshot.totalAdditionalDeductions);
  const reconciled = earned.plus(additionalEarnings).minus(additionalDeductions).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  if (reconciled.toFixed(2) !== finalised.toFixed(2)) throw new Error("PAYSLIP_SNAPSHOT_INCONSISTENT");
  const incentive = d(snapshot.approvedIncentiveAmount);
  const overtime = d(snapshot.approvedOvertimeAmount);
  const otherEarnings = additionalEarnings.minus(incentive).minus(overtime);
  const late = d(amounts.lateDeduction ?? safeObject(attendance.salary).lateDeduction);
  const early = d(amounts.earlyDepartureDeduction ?? safeObject(attendance.salary).earlyDepartureDeduction);
  const otherDeductions = additionalDeductions.minus(late).minus(early);
  const [year, month] = [preparation.month.getUTCFullYear(), preparation.month.getUTCMonth() + 1];
  const period = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  const payments = settlement.payments.map((payment) => ({ amount: payment.amount, date: payment.paymentDate, method: payment.method, reference: payment.paymentReference !== "—" ? payment.paymentReference : payment.transactionReference ?? "—", reversed: Boolean(payment.reversal), reversalReason: payment.reversal?.category ?? null }));
  return {
    reference, version, generatedAt: generatedAt.toISOString(), period,
    company: { name: str(company.invoiceHeaderName || company.legalBusinessName || company.tradeName), logoUrl: typeof company.logoUrl === "string" ? company.logoUrl : null, address: [company.registeredAddress, company.state, company.pincode, company.country].filter(Boolean).join(", ") || null, phone: typeof company.contactNumber === "string" ? company.contactNumber : null, email: typeof company.officialEmail === "string" ? company.officialEmail : null, website: null, gstin: typeof company.gstin === "string" ? company.gstin : null, pan: typeof company.pan === "string" ? company.pan : null, registrationDetails: typeof company.registrationDetails === "string" ? company.registrationDetails : null },
    employee: { employeeCode: str(employee.employeeCode), name: [employee.firstName, employee.lastName].filter(Boolean).join(" "), department: typeof employee.department === "string" ? employee.department : null, designation: typeof employee.designation === "string" ? employee.designation : null, joiningDate: typeof employee.joiningDate === "string" ? employee.joiningDate : null },
    attendance: { salaryDivisor: str(snapshot.salaryDivisor), calendarDays: str(monthlyPolicy.totalCalendarDays), weeklyOffDays: str(monthlyPolicy.applicableWeeklyOffDays), eligibleWorkingDays: str(monthlyPolicy.eligibleWorkingDays), scheduledDays: str(counts.scheduledWorkingDays ?? totals.scheduledDays ?? 0), presentDays: str(counts.presentDays ?? totals.presentDays ?? 0), absentDays: str(counts.absentDays ?? totals.absentDays ?? 0), halfDays: str(counts.halfDays ?? totals.halfDays ?? 0), paidLeaveDays: str(counts.paidLeaveDays ?? totals.approvedPaidLeaveDays ?? totals.paidLeaveDays ?? 0), unpaidLeaveDays: str(counts.unpaidLeaveDays ?? totals.approvedUnpaidLeaveDays ?? totals.unpaidLeaveDays ?? 0), payableDays: str(snapshot.paidDays), lateMinutes: str(totals.actualLateMinutes ?? totals.lateMinutes ?? totals.lateArrivalMinutes ?? 0), earlyMinutes: automaticCheckoutPolicy ? "Not tracked" : str(totals.actualEarlyDepartureMinutes ?? totals.earlyDepartureMinutes ?? totals.earlyMinutes ?? 0), overtimeMinutes: automaticCheckoutPolicy ? "Not tracked" : str(totals.approvedOvertimeMinutes ?? 0) },
    salary: { monthlyFixedSalary: money(snapshot.monthlyFixedSalary), dailySalaryRate: money(attendanceSalary.dailySalaryRate), perMinuteRate: money(attendanceSalary.perMinuteRate), earnedFixedSalary: money(earned), incentive: money(incentive), overtime: money(overtime), otherEarnings: money(otherEarnings), totalAdditionalEarnings: money(additionalEarnings), totalEarnings: money(earned.plus(additionalEarnings)), lateDeduction: money(late), earlyDeduction: money(early), otherDeductions: money(otherDeductions), totalDeductions: money(additionalDeductions), netPayable: money(finalised) },
    settlement: { status: settlement.paymentStatus, effectivePaidAmount: settlement.effectivePaidAmount, outstandingAmount: settlement.outstandingAmount, payments },
  };
}

function companySnapshot(company: Record<string, unknown>) {
  const name = company.invoiceHeaderName || company.legalBusinessName || company.tradeName;
  if (typeof name !== "string" || !name.trim()) throw new Error("PAYSLIP_COMPANY_NAME_REQUIRED");
  return { invoiceHeaderName: name, legalBusinessName: company.legalBusinessName ?? null, tradeName: company.tradeName ?? null, logoUrl: company.logoUrl ?? null, registeredAddress: company.registeredAddress ?? null, state: company.state ?? null, pincode: company.pincode ?? null, country: company.country ?? null, contactNumber: company.contactNumber ?? null, officialEmail: company.officialEmail ?? null, gstin: company.gstin ?? null, pan: company.pan ?? null, registrationDetails: company.registrationDetails ?? null };
}

async function createOrFindDocument(input: { preparationId: string; itemId: string; actorId: string; force: boolean; reason?: string }) {
  const item = await prisma.payrollItem.findFirst({ where: { id: input.itemId, preparationId: input.preparationId }, include: { preparation: { select: { month: true, status: true } } } });
  if (!item) throw new Error("PAYSLIP_ITEM_NOT_FOUND");
  if ((item.preparation.status !== PayrollPreparationStatus.FINALISED && item.preparation.status !== PayrollPreparationStatus.PAID) || !item.finalisedAt || !item.finalisedSnapshot) throw new Error("PAYSLIP_PAYROLL_NOT_FINALISED");
  const snapshot = item.finalisedSnapshot as Record<string, unknown>;
  const companyCurrent = await prisma.companySettings.findUnique({ where: { id: "main" } });
  if (!companyCurrent) throw new Error("PAYSLIP_COMPANY_SETTINGS_MISSING");
  const company = companySnapshot(companyCurrent as unknown as Record<string, unknown>);
  const settlement = safeSettlement(await getPayrollItemSettlementSnapshot(input.preparationId, input.itemId));
  const employee = safeObject(snapshot.employee);
  const employeeCode = str(employee.employeeCode).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40);
  if (!employeeCode) throw new Error("PAYSLIP_EMPLOYEE_CODE_MISSING");
  const month = item.preparation.month;
  const reference = `PS-${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}-${employeeCode}`;
  const fingerprint = createHash("sha256").update(stablePayrollJson({ snapshot, settlement, company, template: PAYSLIP_TEMPLATE_VERSION })).digest("hex");
  if (!input.force) {
    const existing = await prisma.payslipDocument.findFirst({ where: { payrollItemId: item.id, contentFingerprint: fingerprint, generationStatus: PayslipGenerationStatus.GENERATED }, orderBy: { version: "desc" } });
    if (existing) return { document: existing, reused: true };
    const unfinished = await prisma.payslipDocument.findUnique({ where: { idempotencyKey: `payslip:${item.id}:${fingerprint}` }, select: { id: true, generationStatus: true } });
    if (unfinished?.generationStatus === PayslipGenerationStatus.FAILED) return retryPayslip(unfinished.id, input.actorId);
    if (unfinished?.generationStatus === PayslipGenerationStatus.GENERATING) throw new Error("PAYSLIP_GENERATION_IN_PROGRESS");
  }
  const idempotencyKey = input.force ? `payslip:${item.id}:${randomUUID()}` : `payslip:${item.id}:${fingerprint}`;
  const { document, version } = await prisma.$transaction(async (tx) => {
    const previous = await tx.payslipDocument.findFirst({ where: { payrollItemId: item.id }, orderBy: { version: "desc" }, select: { id: true, version: true } });
    const version = (previous?.version ?? 0) + 1;
    const document = await tx.payslipDocument.create({ data: { preparationId: input.preparationId, payrollItemId: item.id, employeeId: item.employeeId, reference, version, generationStatus: PayslipGenerationStatus.GENERATING, publicationStatus: PayslipPublicationStatus.ADMIN_ONLY, fileName: `${reference}-v${version}.pdf`, sourceSnapshot: json(snapshot), settlementSnapshot: json(settlement), companySnapshot: json(company), contentFingerprint: fingerprint, templateVersion: PAYSLIP_TEMPLATE_VERSION, idempotencyKey, reason: input.reason?.trim() || null, generatedById: input.actorId, previousVersionId: previous?.id ?? null } });
    return { document, version };
  }, { isolationLevel: "Serializable" });
  let uploadedFileId: string | null = null;
  try {
    const model = snapshotView(snapshot, item.preparation, settlement, company, reference, version, new Date());
    const bytes = await renderHtmlPdf(renderPayslipHtml(model));
    if (!isValidInvoicePdf(bytes)) throw new Error("PAYSLIP_RENDER_INVALID");
    const providerFileId = await uploadPrivatePayslipPdf(bytes, document.id);
    uploadedFileId = providerFileId;
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.payslipDocument.update({ where: { id: document.id }, data: { generationStatus: PayslipGenerationStatus.GENERATED, providerFileId, sizeBytes: bytes.length, checksumSha256: createHash("sha256").update(bytes).digest("hex"), generatedAt: new Date() } });
      await tx.payrollAudit.create({ data: { preparationId: input.preparationId, itemId: item.id, actorId: input.actorId, action: input.force ? "PAYSLIP_REGENERATED" : "PAYSLIP_GENERATED", reason: input.reason?.trim() || null, next: { documentId: document.id, version, checksumSha256: saved.checksumSha256, templateVersion: PAYSLIP_TEMPLATE_VERSION } } });
      return saved;
    });
    return { document: updated, reused: false };
  } catch (error) {
    if (uploadedFileId) await deletePrivatePayslipPdf(uploadedFileId).catch(() => undefined);
    await prisma.payslipDocument.update({ where: { id: document.id }, data: { generationStatus: PayslipGenerationStatus.FAILED, generationErrorCode: error instanceof Error && /^PAYSLIP_[A-Z_]+$/.test(error.message) ? error.message : "GENERATION_FAILED" } }).catch(() => undefined);
    await prisma.payrollAudit.create({ data: { preparationId: input.preparationId, itemId: item.id, actorId: input.actorId, action: "PAYSLIP_GENERATION_FAILED", next: { documentId: document.id, version, errorCode: "GENERATION_FAILED" } } }).catch(() => undefined);
    throw error;
  }
}

export async function generatePayslip(input: { preparationId: string; itemId: string; actorId: string; force?: boolean; reason?: string }) {
  return createOrFindDocument({ ...input, force: input.force === true });
}

export async function generatePayslipsBulk(preparationId: string, actorId: string) {
  const prep = await prisma.payrollPreparation.findUnique({ where: { id: preparationId }, select: { status: true, items: { select: { id: true }, orderBy: { employeeId: "asc" }, take: 201 } } });
  if (!prep) throw new Error("PAYROLL_NOT_FOUND");
  if (prep.status !== PayrollPreparationStatus.FINALISED && prep.status !== PayrollPreparationStatus.PAID) throw new Error("PAYSLIP_PAYROLL_NOT_FINALISED");
  if (prep.items.length > 200) throw new Error("PAYSLIP_BULK_LIMIT");
  const outcomes: Array<{ itemId: string; status: "generated" | "reused" | "failed" }> = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(3, prep.items.length) }, async () => {
    while (cursor < prep.items.length) {
      const next = prep.items[cursor++];
      try { const result = await generatePayslip({ preparationId, itemId: next.id, actorId }); outcomes.push({ itemId: next.id, status: result.reused ? "reused" : "generated" }); }
      catch { outcomes.push({ itemId: next.id, status: "failed" }); }
    }
  });
  await Promise.all(workers);
  return { total: outcomes.length, generated: outcomes.filter((value) => value.status === "generated").length, reused: outcomes.filter((value) => value.status === "reused").length, failed: outcomes.filter((value) => value.status === "failed").length, outcomes };
}

export async function setPayslipPublication(documentId: string, actorId: string, publish: boolean, reason: string) {
  const current = await prisma.payslipDocument.findUnique({ where: { id: documentId }, select: { id: true, preparationId: true, payrollItemId: true, generationStatus: true, publicationStatus: true } });
  if (!current) throw new Error("PAYSLIP_NOT_FOUND");
  if (current.generationStatus !== PayslipGenerationStatus.GENERATED) throw new Error("PAYSLIP_NOT_GENERATED");
  const publicationStatus = publish ? PayslipPublicationStatus.PUBLISHED : PayslipPublicationStatus.ADMIN_ONLY;
  const saved = await prisma.$transaction(async (tx) => {
    const doc = await tx.payslipDocument.update({ where: { id: documentId }, data: { publicationStatus, publishedById: publish ? actorId : null, publishedAt: publish ? new Date() : null } });
    await tx.payrollAudit.create({ data: { preparationId: current.preparationId, itemId: current.payrollItemId, actorId, action: publish ? "PAYSLIP_PUBLISHED" : "PAYSLIP_UNPUBLISHED", reason, previous: { publicationStatus: current.publicationStatus }, next: { documentId, publicationStatus } } });
    return doc;
  });
  return saved;
}

export async function retryPayslip(documentId: string, actorId: string) {
  const existing = await prisma.payslipDocument.findUnique({ where: { id: documentId }, include: { preparation: { select: { month: true } } } });
  if (!existing) throw new Error("PAYSLIP_NOT_FOUND");
  if (existing.generationStatus !== PayslipGenerationStatus.FAILED) throw new Error("PAYSLIP_RETRY_NOT_ALLOWED");
  const snapshot = safeObject(existing.sourceSnapshot);
  const settlement = safeObject(existing.settlementSnapshot) as unknown as PayslipSettlement;
  const company = safeObject(existing.companySnapshot);
  let uploadedFileId: string | null = null;
  try {
    const model = snapshotView(snapshot, existing.preparation, settlement, company, existing.reference, existing.version, new Date());
    const bytes = await renderHtmlPdf(renderPayslipHtml(model));
    if (!isValidInvoicePdf(bytes)) throw new Error("PAYSLIP_RENDER_INVALID");
    uploadedFileId = await uploadPrivatePayslipPdf(bytes, existing.id);
    const saved = await prisma.$transaction(async (tx) => {
      const updated = await tx.payslipDocument.update({ where: { id: existing.id }, data: { generationStatus: PayslipGenerationStatus.GENERATED, providerFileId: uploadedFileId, sizeBytes: bytes.length, checksumSha256: createHash("sha256").update(bytes).digest("hex"), generatedAt: new Date(), generationErrorCode: null } });
      await tx.payrollAudit.create({ data: { preparationId: existing.preparationId, itemId: existing.payrollItemId, actorId, action: "PAYSLIP_GENERATION_RETRIED", next: { documentId, version: existing.version, checksumSha256: updated.checksumSha256 } } });
      return updated;
    });
    return { document: saved, reused: false };
  } catch (error) {
    if (uploadedFileId) await deletePrivatePayslipPdf(uploadedFileId).catch(() => undefined);
    await prisma.payslipDocument.update({ where: { id: documentId }, data: { generationErrorCode: error instanceof Error && /^PAYSLIP_[A-Z_]+$/.test(error.message) ? error.message : "GENERATION_FAILED" } }).catch(() => undefined);
    throw error;
  }
}

export async function getPayslipRegister(preparationId: string, page = 1, pageSize = 50) {
  const preparation = await prisma.payrollPreparation.findUnique({ where: { id: preparationId }, select: { id: true, month: true, status: true, _count: { select: { items: true } } } });
  if (!preparation) throw new Error("PAYROLL_NOT_FOUND");
  const items = await prisma.payrollItem.findMany({ where: { preparationId }, orderBy: { employeeId: "asc" }, skip: (page - 1) * pageSize, take: pageSize, select: { id: true, employeeId: true, employeeSnapshot: true, finalisedPayableSalary: true, finalisedAt: true, payslips: { orderBy: { version: "desc" }, take: 10, select: { id: true, reference: true, version: true, generationStatus: true, publicationStatus: true, sizeBytes: true, generatedAt: true, reason: true, generationErrorCode: true, settlementSnapshot: true, sourceSnapshot: true, companySnapshot: true } } } });
  const rows = await Promise.all(items.map(async (item) => {
    const latest = item.payslips[0];
    let settlementChanged = false;
    if (latest?.generationStatus === PayslipGenerationStatus.GENERATED) {
      const current = safeSettlement(await getPayrollItemSettlementSnapshot(preparationId, item.id));
      settlementChanged = stablePayrollJson(current) !== stablePayrollJson(latest.settlementSnapshot);
    }
    return { itemId: item.id, employeeId: item.employeeId, employee: item.employeeSnapshot, finalisedPayableSalary: item.finalisedPayableSalary, finalisedAt: item.finalisedAt, documents: item.payslips.map((doc) => ({ id: doc.id, reference: doc.reference, version: doc.version, generationStatus: doc.generationStatus, publicationStatus: doc.publicationStatus, sizeBytes: doc.sizeBytes, generatedAt: doc.generatedAt, reason: doc.reason, generationErrorCode: doc.generationErrorCode })), settlementChanged };
  }));
  const total = preparation._count.items;
  return { preparation, items: rows, pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } };
}
