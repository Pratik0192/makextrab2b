import { EmployeeSettlementStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { amount, optionalText, parseDate } from "@/lib/hrms/validation";

const amountFields = ["pendingSalary", "leaveEncashment", "otherPayables", "deductions", "finalSettlement"] as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const item = await prisma.employeeSettlement.findUnique({ where: { employeeId: id }, include: { audits: { orderBy: { createdAt: "desc" }, include: { actor: { select: { firstName: true, lastName: true } } }, }, approvedBy: { select: { firstName: true, lastName: true } } } });
  if (!item) return NextResponse.json({ error: "Settlement not found." }, { status: 404 });
  return NextResponse.json({ item });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params; const body = await request.json().catch(() => null);
  const exit = await prisma.employeeExit.findUnique({ where: { employeeId: id }, select: { id: true, lastWorkingDate: true } });
  if (!exit) return NextResponse.json({ error: "Record the employee exit before creating settlement." }, { status: 400 });
  const settlementDate = body?.settlementDate ? parseDate(body.settlementDate) : null;
  if (body?.settlementDate && !settlementDate) return NextResponse.json({ error: "Enter a valid settlement date." }, { status: 400 });
  const parsed: Record<string, number> = {};
  for (const field of amountFields) if (body?.[field] !== undefined) { const value = amount(body[field]); if (value === null) return NextResponse.json({ error: `${field} must be a non-negative amount with up to two decimal places.` }, { status: 400 }); parsed[field] = value; }
  const requestedStatus = body?.status ?? "DRAFT";
  if (!Object.values(EmployeeSettlementStatus).includes(requestedStatus)) return NextResponse.json({ error: "Choose DRAFT, APPROVED, or PAID." }, { status: 400 });
  const remarks = optionalText(body?.remarks, 2000); if (remarks === undefined) return NextResponse.json({ error: "Enter valid settlement remarks." }, { status: 400 });
  const existing = await prisma.employeeSettlement.findUnique({ where: { employeeId: id } });
  if (!existing && requestedStatus !== "DRAFT") return NextResponse.json({ error: "Create a draft settlement before approving or marking it paid." }, { status: 400 });
  if (existing?.status === "PAID") return NextResponse.json({ error: "Paid settlements are locked." }, { status: 409 });
  if (existing?.status === "APPROVED" && requestedStatus !== "PAID") return NextResponse.json({ error: "Approved settlements can only transition to PAID. Amount changes require a separate audited correction workflow." }, { status: 409 });
  if (existing?.status === "APPROVED" && (Object.keys(parsed).length || body?.remarks !== undefined || body?.settlementDate !== undefined)) return NextResponse.json({ error: "Approved settlement details are locked; only the payment status can change." }, { status: 409 });
  if (existing?.status === "DRAFT" && requestedStatus === "PAID") return NextResponse.json({ error: "Approve the draft settlement before marking it paid." }, { status: 409 });
  const data = { pendingSalary: parsed.pendingSalary ?? Number(existing?.pendingSalary ?? 0), leaveEncashment: parsed.leaveEncashment ?? Number(existing?.leaveEncashment ?? 0), otherPayables: parsed.otherPayables ?? Number(existing?.otherPayables ?? 0), deductions: parsed.deductions ?? Number(existing?.deductions ?? 0), finalSettlement: parsed.finalSettlement ?? Number(existing?.finalSettlement ?? 0), settlementDate: body?.settlementDate === undefined ? existing?.settlementDate ?? null : settlementDate, remarks: body?.remarks === undefined ? existing?.remarks ?? null : remarks };
  const item = await prisma.$transaction(async (tx) => {
    const settlement = await tx.employeeSettlement.upsert({ where: { employeeId: id }, create: { employeeId: id, exitId: exit.id, ...data, lastWorkingDate: exit.lastWorkingDate, status: "DRAFT", recordedById: auth.id }, update: { ...data, ...(requestedStatus === "APPROVED" ? { status: "APPROVED", approvedById: auth.id } : requestedStatus === "PAID" ? { status: "PAID" } : {}) } });
    await tx.employeeSettlementAudit.create({ data: { settlementId: settlement.id, actorId: auth.id, action: existing ? `SETTLEMENT_${requestedStatus}` : "SETTLEMENT_CREATED", changes: { ...parsed, status: requestedStatus, settlementDate: data.settlementDate?.toISOString() ?? null, remarks: data.remarks } } });
    const clearances = await tx.employeeExitClearance.findMany({ where: { exitId: exit.id }, select: { isCleared: true } });
    const allClear = clearances.length > 0 && clearances.every((c) => c.isCleared);
    await tx.employeeExit.update({ where: { id: exit.id }, data: { status: allClear && (requestedStatus === "APPROVED" || requestedStatus === "PAID") ? "COMPLETED" : allClear ? "SETTLEMENT_PENDING" : "CLEARANCE_PENDING" } });
    await tx.employeeLifecycleEvent.create({ data: { employeeId: id, actorId: auth.id, action: "SETTLEMENT_RECORDED", details: { status: requestedStatus } } });
    return settlement;
  });
  return NextResponse.json({ item }, { status: existing ? 200 : 201 });
}
