import { NextRequest, NextResponse } from "next/server";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { reversePayrollPayment } from "@/lib/hrms/payroll-settlement";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const categories = ["RECORDING_ERROR", "PAYMENT_FAILED", "EXTERNAL_REVERSAL"] as const;

export async function POST(request: NextRequest, context: { params: Promise<{ paymentId: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { paymentId } = await context.params;
  const body = await request.json().catch(() => null);
  const effectiveDate = typeof body?.effectiveDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.effectiveDate) ? new Date(`${body.effectiveDate}T00:00:00.000Z`) : null;
  if (!body || !categories.includes(body.category) || typeof body.reason !== "string" || body.reason.trim().length < 10 || body.reason.trim().length > 1000 || !effectiveDate || Number.isNaN(effectiveDate.getTime()) || effectiveDate.toISOString().slice(0, 10) !== body.effectiveDate || typeof body.idempotencyKey !== "string" || body.idempotencyKey.length < 8 || body.idempotencyKey.length > 100 || (body.externalReference !== undefined && (typeof body.externalReference !== "string" || body.externalReference.length > 160))) return NextResponse.json({ error: "Enter a reversal category, reason, effective date and unique request key." }, { status: 400, headers });
  try {
    const result = await reversePayrollPayment({ paymentId, category: body.category, reason: body.reason.trim(), effectiveDate, externalReference: body.externalReference?.trim() || null, idempotencyKey: body.idempotencyKey, actorId: auth.id });
    return NextResponse.json(result, { status: result.replay ? 200 : 201, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "REVERSAL_FAILED";
    const status = message === "PAYMENT_NOT_FOUND" ? 404 : 409;
    const messages: Record<string, string> = { PAYMENT_NOT_FOUND: "Payment record not found.", PAYMENT_ALREADY_REVERSED: "This payment has already been reversed.", PAYROLL_NOT_FINALISED: "Only finalised payroll payments can be reversed.", IDEMPOTENCY_CONFLICT: "This request key was already used for a different reversal.", INVALID_REVERSAL_DATE: "Reversal date cannot be in the future or before the original payment.", REVERSAL_REFERENCE_REQUIRED: "An external reversal reference is required for this category." };
    return NextResponse.json({ error: messages[message] ?? "Could not record this payment reversal." }, { status, headers });
  }
}
