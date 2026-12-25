import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPayrollItemSettlementSnapshot } from "@/lib/hrms/payroll-settlement";
import { stablePayrollJson } from "@/lib/hrms/payroll";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  const employees = await prisma.employee.findMany({ where: { userId: user.id }, select: { id: true } });
  if (!employees.length) return NextResponse.json({ payslips: [] }, { headers });
  const documents = await prisma.payslipDocument.findMany({ where: { employeeId: { in: employees.map((employee) => employee.id) }, generationStatus: "GENERATED", publicationStatus: "PUBLISHED", providerFileId: { not: null } }, orderBy: [{ createdAt: "desc" }, { version: "desc" }], take: 120, select: { id: true, reference: true, version: true, fileName: true, generatedAt: true, sourceSnapshot: true, settlementSnapshot: true, preparationId: true, payrollItemId: true } });
  const payslips = await Promise.all(documents.map(async (doc) => {
    const source = doc.sourceSnapshot && typeof doc.sourceSnapshot === "object" ? doc.sourceSnapshot as Record<string, unknown> : {};
    const paymentSnapshot = doc.settlementSnapshot && typeof doc.settlementSnapshot === "object" ? doc.settlementSnapshot as Record<string, unknown> : {};
    const calculation = source.calculation && typeof source.calculation === "object" ? source.calculation as Record<string, unknown> : {};
    const amountSnapshot = calculation.amounts && typeof calculation.amounts === "object" ? calculation.amounts as Record<string, unknown> : {};
    const settlement = await getPayrollItemSettlementSnapshot(doc.preparationId, doc.payrollItemId).catch(() => null);
    const capturedPayments = Array.isArray(paymentSnapshot.payments) ? paymentSnapshot.payments.map((payment) => { const row = payment && typeof payment === "object" ? payment as Record<string, unknown> : {}; return { amount: row.amount ?? null, date: row.paymentDate ?? null, method: row.method ?? null, reference: row.paymentReference ?? null, reversed: Boolean(row.reversal) }; }) : [];
    return { id: doc.id, reference: doc.reference, version: doc.version, fileName: doc.fileName, generatedAt: doc.generatedAt, month: source.month ?? null, monthlyFixedSalary: source.monthlyFixedSalary ?? null, salaryDivisor: source.salaryDivisor ?? null, payableDays: source.paidDays ?? null, earnedFixedSalary: source.earnedFixedSalary ?? null, approvedIncentiveAmount: source.approvedIncentiveAmount ?? "0.00", approvedOvertimeAmount: source.approvedOvertimeAmount ?? "0.00", totalAdditionalEarnings: source.totalAdditionalEarnings ?? "0.00", totalAdditionalDeductions: source.totalAdditionalDeductions ?? "0.00", lateDeduction: amountSnapshot.lateDeduction ?? null, earlyDepartureDeduction: amountSnapshot.earlyDepartureDeduction ?? null, netPayable: source.finalisedPayableSalary ?? null, capturedPaymentStatus: paymentSnapshot.paymentStatus ?? null, capturedPaidAmount: paymentSnapshot.effectivePaidAmount ?? "0.00", capturedOutstandingAmount: paymentSnapshot.outstandingAmount ?? source.finalisedPayableSalary ?? null, capturedPaymentDate: capturedPayments.filter((payment) => typeof payment.date === "string").at(-1)?.date ?? null, capturedPayments, currentPaymentStatus: settlement?.paymentStatus ?? null, currentPaidAmount: settlement?.effectivePaidAmount ?? null, currentOutstandingAmount: settlement?.outstandingAmount ?? null, settlementChanged: settlement ? stablePayrollJson({ paymentStatus: settlement.paymentStatus, effectivePaidAmount: settlement.effectivePaidAmount, outstandingAmount: settlement.outstandingAmount, payments: settlement.payments.map((payment) => ({ amount: payment.amount, paymentDate: payment.paymentDate, method: payment.method, paymentReference: payment.paymentReference ? `••••${payment.paymentReference.slice(-4)}` : "—", transactionReference: payment.transactionReference ? `••••${payment.transactionReference.slice(-4)}` : "—", reversal: payment.reversal ? { amount: payment.reversal.amount, category: payment.reversal.category, effectiveDate: payment.reversal.effectiveDate, externalReference: payment.reversal.externalReference ? `••••${payment.reversal.externalReference.slice(-4)}` : "—" } : null })) }) !== stablePayrollJson(doc.settlementSnapshot) : true };
  }));
  return NextResponse.json({ payslips }, { headers });
}
