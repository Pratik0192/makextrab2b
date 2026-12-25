import { LeaveLedgerDirection, LeaveLedgerType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { allocationPeriodFor, recordLeaveLedger } from "@/lib/hrms/leave-service";
import { leaveBalanceHundredths, leaveQuantityFromHundredths, parseLeaveDate } from "@/lib/hrms/leave";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const employeeId = request.nextUrl.searchParams.get("employeeId");
  const typeId = request.nextUrl.searchParams.get("leaveTypeId");
  const entries = await prisma.leaveLedgerEntry.findMany({ where: { ...(employeeId ? { employeeId } : {}), ...(typeId ? { leaveTypeId: typeId } : {}) }, orderBy: [{ employee: { lastName: "asc" } }, { leaveType: { name: "asc" } }, { allocationPeriod: "desc" }, { createdAt: "desc" }], take: 5000, select: { employeeId: true, leaveTypeId: true, allocationPeriod: true, amount: true, direction: true, employee: { select: { employeeCode: true, firstName: true, lastName: true, department: { select: { name: true } } } }, leaveType: { select: { name: true, code: true, isPaid: true } } } });
  const grouped = new Map<string, { employeeId: string; employee: typeof entries[number]["employee"]; leaveTypeId: string; leaveType: typeof entries[number]["leaveType"]; allocationPeriod: string; entries: typeof entries }>();
  for (const entry of entries) { const period = entry.allocationPeriod.toISOString().slice(0, 10); const key = `${entry.employeeId}:${entry.leaveTypeId}:${period}`; const group = grouped.get(key) ?? { employeeId: entry.employeeId, employee: entry.employee, leaveTypeId: entry.leaveTypeId, leaveType: entry.leaveType, allocationPeriod: period, entries: [] }; group.entries.push(entry); grouped.set(key, group); }
  const [pending, policy] = await Promise.all([prisma.leaveApplication.findMany({ where: { status: "PENDING", ...(employeeId ? { employeeId } : {}), ...(typeId ? { leaveTypeId: typeId } : {}) }, select: { employeeId: true, leaveTypeId: true, requestedContributions: true } }), prisma.leavePolicy.findUnique({ where: { id: "default" }, select: { allocationPeriod: true, pendingReservesBalance: true } })]);
  const pendingMap = new Map<string, number>();
  for (const application of pending) { const contributions = Array.isArray(application.requestedContributions) ? application.requestedContributions as Array<{ date: string; days: number }> : []; for (const contribution of contributions) { if (!policy?.allocationPeriod) continue; const period = allocationPeriodFor(contribution.date, policy.allocationPeriod); const key = `${application.employeeId}:${application.leaveTypeId}:${period}`; pendingMap.set(key, (pendingMap.get(key) ?? 0) + Math.round(contribution.days * 100)); } }
  const itemList = [...grouped.values()].map((group) => { const key = `${group.employeeId}:${group.leaveTypeId}:${group.allocationPeriod}`; const current = leaveBalanceHundredths(group.entries.map((entry) => ({ amount: entry.amount.toFixed(2), direction: entry.direction }))); const pendingCount = pendingMap.get(key) ?? 0; return { employeeId: group.employeeId, employee: group.employee, leaveTypeId: group.leaveTypeId, leaveType: group.leaveType, allocationPeriod: group.allocationPeriod, openingAndCredits: leaveQuantityFromHundredths(group.entries.filter((entry) => entry.direction === "CREDIT").reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 100), 0)), consumedAndDebits: leaveQuantityFromHundredths(group.entries.filter((entry) => entry.direction === "DEBIT").reduce((sum, entry) => sum + Math.round(Number(entry.amount) * 100), 0)), available: leaveQuantityFromHundredths(current - (policy?.pendingReservesBalance ? pendingCount : 0)), pending: leaveQuantityFromHundredths(pendingCount) }; });
  return NextResponse.json({ items: itemList }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || typeof body.employeeId !== "string" || typeof body.leaveTypeId !== "string") return NextResponse.json({ error: "Choose an employee and leave type." }, { status: 400, headers });
  if (typeof body.idempotencyKey !== "string" || body.idempotencyKey.length < 8 || body.idempotencyKey.length > 100) return NextResponse.json({ error: "A unique allocation request key is required." }, { status: 400, headers });
  const amountText = typeof body.amount === "string" || typeof body.amount === "number" ? String(body.amount) : "";
  if (!/^\d+(\.\d{1,2})?$/.test(amountText) || Number(amountText) <= 0) return NextResponse.json({ error: "Enter a positive leave quantity with at most two decimal places." }, { status: 400, headers });
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason || reason.length > 1000) return NextResponse.json({ error: "A reason of up to 1,000 characters is required for every leave ledger operation." }, { status: 400, headers });
  const allowedTypes: LeaveLedgerType[] = [LeaveLedgerType.OPENING_BALANCE, LeaveLedgerType.ALLOCATION, LeaveLedgerType.CARRY_FORWARD, LeaveLedgerType.EXPIRY, LeaveLedgerType.MANUAL_ADJUSTMENT];
  if (typeof body.type !== "string" || !allowedTypes.some((item) => item === body.type)) return NextResponse.json({ error: "Choose an allowed leave allocation or adjustment type." }, { status: 400, headers });
  const type = body.type as LeaveLedgerType;
  if (body.direction !== "CREDIT" && body.direction !== "DEBIT") return NextResponse.json({ error: "Choose credit or debit direction." }, { status: 400, headers });
  const effectiveDate = parseLeaveDate(body.effectiveDate) ?? new Date().toISOString().slice(0, 10);
  try {
    const entry = await prisma.$transaction(async (tx) => {
      const [employee, leaveType, policy] = await Promise.all([tx.employee.findUnique({ where: { id: body.employeeId as string }, select: { id: true, status: true, archivedAt: true } }), tx.leaveType.findUnique({ where: { id: body.leaveTypeId as string } }), tx.leavePolicy.findUnique({ where: { id: "default" } })]);
      if (!employee || employee.status === "ONBOARDING" || employee.archivedAt) throw new Error("Choose an eligible employee.");
      if (!leaveType) throw new Error("Leave type not found.");
      if (!leaveType.isPaid || !leaveType.requiresBalance) throw new Error("Balances can only be allocated to paid leave types that require a balance.");
      if (type === LeaveLedgerType.CARRY_FORWARD && leaveType.carryForwardLimit !== null && Number(amountText) > Number(leaveType.carryForwardLimit)) throw new Error(`Carry-forward exceeds the configured ${leaveType.carryForwardLimit.toFixed(2)} day cap.`);
      const period = allocationPeriodFor(effectiveDate, policy?.allocationPeriod ?? null);
      const cents = Math.round(Number(amountText) * 100);
      const current = await tx.leaveLedgerEntry.findMany({ where: { employeeId: employee.id, leaveTypeId: leaveType.id, allocationPeriod: new Date(`${period}T00:00:00.000Z`) }, select: { amount: true, direction: true } });
      const balance = leaveBalanceHundredths(current.map((item) => ({ amount: item.amount.toFixed(2), direction: item.direction })));
      if (body.direction === "DEBIT" && policy?.allowNegativeBalance !== true && balance < cents) throw new Error("The adjustment exceeds the available leave balance.");
      return recordLeaveLedger(tx, { employeeId: employee.id, leaveTypeId: leaveType.id, allocationPeriod: period, type, direction: body.direction as LeaveLedgerDirection, amountHundredths: cents, effectiveDate, reason, idempotencyKey: body.idempotencyKey, actorId: auth.id });
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item: entry }, { status: 201, headers });
  } catch (error) { const message = error instanceof Error ? error.message : "Could not update leave balance."; return NextResponse.json({ error: message }, { status: message.includes("Unique constraint") ? 409 : 400, headers }); }
}
