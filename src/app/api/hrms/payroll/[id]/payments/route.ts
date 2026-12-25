import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { canRecordPayrollPayments, payrollPaymentSummary, recordPayrollPayment } from "@/lib/hrms/payroll-settlement";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const methods = ["BANK_TRANSFER", "UPI", "CASH", "CHEQUE", "OTHER"] as const;
const date = (value: unknown) => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null; const parsed = new Date(`${value}T00:00:00.000Z`); return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? parsed : null; };

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  if (!(await canRecordPayrollPayments(user.id, user.role))) return NextResponse.json({ error: "Explicit payroll payment permission is required." }, { status: 403, headers });
  const { id } = await context.params;
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(request.nextUrl.searchParams.get("pageSize")) || 50));
  const preparation = await prisma.payrollPreparation.findUnique({ where: { id }, select: { id: true, month: true, status: true, finalisedAt: true, finalisedBy: { select: { firstName: true, lastName: true } }, totalFinalisedPayable: true, totalEffectivePaid: true, totalOutstanding: true, totalReversed: true } });
  if (!preparation) return NextResponse.json({ error: "Payroll run not found." }, { status: 404, headers });
  if (!["FINALISED", "PAID"].includes(preparation.status)) return NextResponse.json({ error: "Payment details are available only after payroll finalisation." }, { status: 409, headers });
  const [items, payments] = await Promise.all([payrollPaymentSummary(id, page, pageSize), prisma.payrollPayment.findMany({ where: { preparationId: id }, orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }], include: { reversal: true, recordedBy: { select: { firstName: true, lastName: true } } } })]);
  const { items: itemRows, ...itemPagination } = items;
  return NextResponse.json({ preparation, items: itemRows, pagination: itemPagination, payments, partialPaymentsAllowed: process.env.HRMS_ALLOW_PARTIAL_PAYROLL_PAYMENTS === "true" }, { headers });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  if (!(await canRecordPayrollPayments(user.id, user.role))) return NextResponse.json({ error: "Explicit payroll payment permission is required." }, { status: 403, headers });
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  const paymentDate = date(body?.paymentDate);
  const amount = typeof body?.amount === "string" ? body.amount.trim() : "";
  if (!body || typeof body.itemId !== "string" || !/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/.test(amount) || !paymentDate || !methods.includes(body.method) || typeof body.paymentReference !== "string" || body.paymentReference.trim().length < 2 || body.paymentReference.trim().length > 160 || typeof body.idempotencyKey !== "string" || body.idempotencyKey.length < 8 || body.idempotencyKey.length > 100 || (body.transactionReference !== undefined && (typeof body.transactionReference !== "string" || body.transactionReference.length > 160)) || (body.remarks !== undefined && (typeof body.remarks !== "string" || body.remarks.length > 1000))) return NextResponse.json({ error: "Enter a valid employee payroll item, amount, payment date, method, reference and request key." }, { status: 400, headers });
  try {
    const result = await recordPayrollPayment({ preparationId: id, itemId: body.itemId, amount, paymentDate, method: body.method, paymentReference: body.paymentReference.trim(), transactionReference: body.transactionReference?.trim() || null, remarks: body.remarks?.trim() || null, idempotencyKey: body.idempotencyKey, actorId: user.id });
    return NextResponse.json(result, { status: result.replay ? 200 : 201, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "PAYMENT_FAILED";
    const status = message === "PAYROLL_NOT_FOUND" ? 404 : message.includes("NOT_FINALISED") || message.includes("CONFLICT") || message.includes("OUTSTANDING") || message.includes("DISABLED") ? 409 : message.includes("FINAL") ? 400 : 400;
    const messages: Record<string, string> = { PAYROLL_NOT_FINALISED: "Only finalised payroll can receive payment records.", PAYROLL_ITEM_NOT_FINALISED: "This employee payroll item is not finalised.", INVALID_PAYMENT_AMOUNT: "Payment amount must be greater than zero.", PAYMENT_EXCEEDS_OUTSTANDING: "Payment exceeds this employee’s outstanding salary.", PARTIAL_PAYMENTS_DISABLED: "Company policy currently allows full settlement only.", INVALID_PAYMENT_DATE: "Payment date cannot be in the future or before payroll finalisation.", IDEMPOTENCY_CONFLICT: "This request key was already used for a different payment." };
    return NextResponse.json({ error: messages[message] ?? "Could not record this salary payment." }, { status, headers });
  }
}
