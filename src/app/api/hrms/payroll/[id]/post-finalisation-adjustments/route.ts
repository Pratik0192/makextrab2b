import { NextRequest, NextResponse } from "next/server";
import { PayrollAdjustmentStatus, PayrollPreparationStatus, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const adjustments = await prisma.payrollAdjustment.findMany({ where: { preparationId: id, postFinalisation: true }, include: { employee: { select: { employeeCode: true, firstName: true, lastName: true } }, createdBy: { select: { firstName: true, lastName: true } }, reviewedBy: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ adjustments }, { headers });
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "create") {
      const amount = typeof body.amount === "string" ? body.amount.trim() : "";
      if (typeof body.employeeId !== "string" || !["EARNING", "DEDUCTION"].includes(body.direction) || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || typeof body.reason !== "string" || body.reason.trim().length < 10 || body.reason.trim().length > 1000 || typeof body.idempotencyKey !== "string" || body.idempotencyKey.length < 8 || body.idempotencyKey.length > 100 || (body.reference !== undefined && (typeof body.reference !== "string" || body.reference.length > 200))) return NextResponse.json({ error: "Enter an employee, direction, positive amount, reason, reference and unique request key." }, { status: 400, headers });
      const result = await prisma.$transaction(async (tx) => {
        const prep = await tx.payrollPreparation.findUnique({ where: { id }, select: { status: true } });
        if (!prep) throw new Error("NOT_FOUND");
        if (!new Set<PayrollPreparationStatus>([PayrollPreparationStatus.FINALISED, PayrollPreparationStatus.PAID]).has(prep.status)) throw new Error("NOT_FINALISED");
        const item = await tx.payrollItem.findFirst({ where: { preparationId: id, employeeId: body.employeeId }, select: { id: true } });
        if (!item) throw new Error("ITEM_NOT_FOUND");
        const old = await tx.payrollAdjustment.findUnique({ where: { idempotencyKey: body.idempotencyKey } });
        if (old) { if (old.preparationId !== id || old.employeeId !== body.employeeId || old.amount.toFixed(2) !== new Prisma.Decimal(amount).toFixed(2)) throw new Error("IDEMPOTENCY_CONFLICT"); return { adjustment: old, replay: true }; }
        const adjustment = await tx.payrollAdjustment.create({ data: { preparationId: id, employeeId: body.employeeId, direction: body.direction, amount: new Prisma.Decimal(amount), reason: body.reason.trim(), reference: body.reference?.trim() || null, idempotencyKey: body.idempotencyKey, createdById: auth.id, postFinalisation: true, status: PayrollAdjustmentStatus.PENDING } });
        await tx.payrollAudit.create({ data: { preparationId: id, itemId: item.id, actorId: auth.id, action: "POST_FINALISATION_ADJUSTMENT_CREATED", reason: body.reason.trim(), next: { adjustmentId: adjustment.id, employeeId: body.employeeId, direction: body.direction, amount: adjustment.amount.toFixed(2), status: adjustment.status } } });
        return { adjustment, replay: false };
      }, { isolationLevel: "Serializable" });
      return NextResponse.json(result, { status: result.replay ? 200 : 201, headers });
    }
    if (body?.action === "review" && typeof body.adjustmentId === "string" && ["APPROVED", "REJECTED", "CANCELLED"].includes(body.status) && typeof body.reason === "string" && body.reason.trim().length >= 5 && body.reason.length <= 1000) {
      const result = await prisma.$transaction(async (tx) => {
        const adjustment = await tx.payrollAdjustment.findFirst({ where: { id: body.adjustmentId, preparationId: id, postFinalisation: true } });
        if (!adjustment) throw new Error("NOT_FOUND");
        if (adjustment.status !== PayrollAdjustmentStatus.PENDING) throw new Error("ALREADY_REVIEWED");
        const updated = await tx.payrollAdjustment.updateMany({ where: { id: adjustment.id, status: PayrollAdjustmentStatus.PENDING }, data: { status: body.status, reviewedById: auth.id, reviewedAt: new Date(), reviewReason: body.reason.trim() } });
        if (!updated.count) throw new Error("CONCURRENT");
        const item = await tx.payrollItem.findFirst({ where: { preparationId: id, employeeId: adjustment.employeeId }, select: { id: true } });
        await tx.payrollAudit.create({ data: { preparationId: id, itemId: item?.id, actorId: auth.id, action: `POST_FINALISATION_ADJUSTMENT_${body.status}`, reason: body.reason.trim(), next: { adjustmentId: adjustment.id, status: body.status, amount: adjustment.amount.toFixed(2) } } });
        return { ok: true };
      }, { isolationLevel: "Serializable" });
      return NextResponse.json(result, { headers });
    }
    return NextResponse.json({ error: "Choose a valid adjustment action." }, { status: 400, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "FAILED";
    const status = message === "NOT_FOUND" || message === "ITEM_NOT_FOUND" ? 404 : 409;
    const messages: Record<string, string> = { NOT_FOUND: "Payroll preparation or adjustment not found.", ITEM_NOT_FOUND: "Employee does not belong to this payroll run.", NOT_FINALISED: "Post-finalisation adjustments require a finalised payroll.", IDEMPOTENCY_CONFLICT: "This request key was already used for another adjustment.", ALREADY_REVIEWED: "Only pending adjustments can be reviewed.", CONCURRENT: "The adjustment changed during review. Refresh and try again." };
    return NextResponse.json({ error: messages[message] ?? "Could not save the post-finalisation adjustment." }, { status, headers });
  }
}

