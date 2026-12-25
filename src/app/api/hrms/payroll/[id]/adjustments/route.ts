import { PayrollPreparationStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id: preparationId } = await context.params;
  const body = await request.json().catch(() => null);
  const amount = typeof body?.amount === "string" ? body.amount.trim() : typeof body?.amount === "number" && Number.isFinite(body.amount) ? String(body.amount) : "";
  if (!body || typeof body.employeeId !== "string" || !["EARNING", "DEDUCTION"].includes(body.direction) || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || typeof body.reason !== "string" || !body.reason.trim() || body.reason.trim().length > 1000 || (body.reference !== undefined && (typeof body.reference !== "string" || body.reference.length > 200)) || typeof body.idempotencyKey !== "string" || body.idempotencyKey.length < 8 || body.idempotencyKey.length > 100) return NextResponse.json({ error: "Enter a valid employee, earning or deduction direction, positive amount, reason and unique request key." }, { status: 400, headers });
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const preparation = await tx.payrollPreparation.findUnique({ where: { id: preparationId }, select: { id: true, status: true, calculationVersion: true } });
      if (!preparation) throw new Error("NOT_FOUND");
      if (new Set<PayrollPreparationStatus>([PayrollPreparationStatus.APPROVED, PayrollPreparationStatus.FINALISED, PayrollPreparationStatus.PAID]).has(preparation.status)) throw new Error("APPROVED");
      const item = await tx.payrollItem.findUnique({ where: { preparationId_employeeId: { preparationId, employeeId: body.employeeId as string } }, select: { id: true } });
      if (!item) throw new Error("EMPLOYEE_NOT_IN_PREPARATION");
      const existing = await tx.payrollAdjustment.findUnique({ where: { idempotencyKey: body.idempotencyKey as string } });
      if (existing) {
        if (existing.preparationId !== preparationId || existing.employeeId !== body.employeeId || existing.direction !== body.direction || existing.amount.toFixed(2) !== new Prisma.Decimal(amount).toFixed(2)) throw new Error("IDEMPOTENCY_CONFLICT");
        return { adjustment: existing, replay: true };
      }
      const normalizedReason = body.reason.trim();
      const normalizedReference = typeof body.reference === "string" && body.reference.trim() ? body.reference.trim() : null;
      const duplicate = await tx.payrollAdjustment.findFirst({ where: { preparationId, employeeId: body.employeeId as string, direction: body.direction, amount: new Prisma.Decimal(amount), reason: normalizedReason, reference: normalizedReference } });
      if (duplicate) return { adjustment: duplicate, replay: true };
      const adjustment = await tx.payrollAdjustment.create({ data: { preparationId, employeeId: body.employeeId as string, direction: body.direction, amount: new Prisma.Decimal(amount), reason: normalizedReason, reference: normalizedReference, idempotencyKey: body.idempotencyKey as string, createdById: auth.id } });
      const updated = await tx.payrollPreparation.updateMany({ where: { id: preparationId, calculationVersion: preparation.calculationVersion, status: { in: [PayrollPreparationStatus.DRAFT, PayrollPreparationStatus.CALCULATED, PayrollPreparationStatus.REVIEWED] } }, data: { status: PayrollPreparationStatus.DRAFT, reviewedById: null, reviewedAt: null, totalReviewedEmployees: 0 } });
      if (updated.count !== 1) throw new Error("CONCURRENT");
      await tx.payrollItem.updateMany({ where: { preparationId, employeeId: body.employeeId as string }, data: { status: "STALE", blockingIssues: ["An authorized adjustment was added; recalculate payroll before review."], reviewedById: null, reviewedAt: null } });
      await tx.payrollAudit.create({ data: { preparationId, itemId: item.id, actorId: auth.id, action: "ADJUSTMENT_CREATED", reason: normalizedReason, next: { adjustmentId: adjustment.id, employeeId: body.employeeId, direction: body.direction, amount: adjustment.amount.toFixed(2), reference: adjustment.reference } as Prisma.InputJsonValue } });
      return { adjustment, replay: false };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item: outcome.adjustment, replay: outcome.replay }, { status: outcome.replay ? 200 : 201, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save payroll adjustment.";
    const status = message === "NOT_FOUND" ? 404 : message === "APPROVED" || message === "CONCURRENT" || message === "IDEMPOTENCY_CONFLICT" ? 409 : message === "EMPLOYEE_NOT_IN_PREPARATION" ? 400 : 503;
    return NextResponse.json({ error: message === "NOT_FOUND" ? "Payroll preparation not found." : message === "APPROVED" ? "Approved payroll is immutable; adjustments require a future authorized revision workflow." : message === "EMPLOYEE_NOT_IN_PREPARATION" ? "Choose an employee in this payroll preparation." : message === "IDEMPOTENCY_CONFLICT" ? "This request key was already used for a different adjustment." : "Could not save payroll adjustment." }, { status, headers });
  }
}

