import { EmployeeStatus, LeaveLedgerDirection, LeaveLedgerType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { allocationPeriodFor, getLeaveBalanceBuckets, recordLeaveLedger } from "@/lib/hrms/leave-service";
import { leaveAggregateHundredths, leaveAvailableBalanceHundredths, leaveBalanceHundredths, leaveQuantityFromHundredths, parseLeaveDate, planLeaveConsumption, usesContinuousLeaveBalance } from "@/lib/hrms/leave";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const params = request.nextUrl.searchParams; const employeeId = params.get("employeeId"); const typeId = params.get("leaveTypeId"); const period = params.get("period"); const q = params.get("q")?.trim().slice(0, 100); const departmentId = params.get("departmentId"); const status = params.get("employeeStatus");
  const page = Math.max(1, Number(params.get("page") || 1)); const pageSize = Math.min(100, Math.max(1, Number(params.get("pageSize") || 20)));
  const employeeWhere = { ...(employeeId ? { id: employeeId } : {}), ...(departmentId ? { departmentId } : {}), ...(status && Object.values(EmployeeStatus).includes(status as EmployeeStatus) ? { status: status as EmployeeStatus } : {}), ...(q ? { OR: [{ employeeCode: { contains: q, mode: "insensitive" as const } }, { firstName: { contains: q, mode: "insensitive" as const } }, { lastName: { contains: q, mode: "insensitive" as const } }] } : {}) };
  const employeeRecords = await prisma.employee.findMany({ where: employeeWhere, select: { id: true, employeeCode: true, firstName: true, lastName: true, status: true, department: { select: { id: true, name: true } } } });
  const employeeIds = employeeRecords.map((employee) => employee.id);
  if (!employeeIds.length) return NextResponse.json({ items: [], periods: [], pagination: { page: 1, pageSize, total: 0, pages: 1 } }, { headers });
  const periodDate = period && /^\d{4}-\d{2}-\d{2}$/.test(period) ? new Date(`${period}T00:00:00.000Z`) : undefined;
  const [policy, types, entries] = await Promise.all([prisma.leavePolicy.findUnique({ where: { id: "default" }, select: { allocationPeriod: true, balanceBehavior: true, pendingReservesBalance: true } }), prisma.leaveType.findMany({ where: typeId ? { id: typeId } : {}, select: { id: true, name: true, code: true, isPaid: true, requiresBalance: true, expiryMonths: true } }), prisma.leaveLedgerEntry.findMany({ where: { employeeId: { in: employeeIds }, ...(typeId ? { leaveTypeId: typeId } : {}), ...(periodDate ? { allocationPeriod: periodDate } : {}) }, select: { employeeId: true, leaveTypeId: true, allocationPeriod: true, type: true, direction: true, amount: true } })]);
  const continuousPolicy = policy?.balanceBehavior === "CONTINUOUS" && !periodDate;
  const employeeById = new Map(employeeRecords.map((employee) => [employee.id, employee])); const typeById = new Map(types.map((type) => [type.id, type]));
  const continuousTypeIds = new Set(types.filter((type) => usesContinuousLeaveBalance(policy?.balanceBehavior, type.expiryMonths)).map((type) => type.id));
  const grouped = new Map<string, { employeeId: string; leaveTypeId: string; allocationPeriod: string | null; credits: number; debits: number; allocated: number; used: number; removed: number }>();
  for (const entry of entries) { const entryPeriod = entry.allocationPeriod.toISOString().slice(0, 10); const continuous = continuousPolicy && continuousTypeIds.has(entry.leaveTypeId); const allocationPeriod = continuous ? null : entryPeriod; const key = `${entry.employeeId}:${entry.leaveTypeId}:${allocationPeriod ?? "CONTINUOUS"}`; const group = grouped.get(key) ?? { employeeId: entry.employeeId, leaveTypeId: entry.leaveTypeId, allocationPeriod, credits: 0, debits: 0, allocated: 0, used: 0, removed: 0 }; const amount = leaveAggregateHundredths(entry.amount.toFixed(2)); if (entry.direction === LeaveLedgerDirection.CREDIT) group.credits += amount; else group.debits += amount; if ([LeaveLedgerType.ALLOCATION, LeaveLedgerType.OPENING_BALANCE, LeaveLedgerType.CARRY_FORWARD].some((type) => type === entry.type) && entry.direction === LeaveLedgerDirection.CREDIT) group.allocated += amount; if (entry.type === LeaveLedgerType.LEAVE_CONSUMED && entry.direction === LeaveLedgerDirection.DEBIT) group.used += amount; if (entry.type === LeaveLedgerType.LEAVE_RESTORED && entry.direction === LeaveLedgerDirection.CREDIT) group.used -= amount; if ([LeaveLedgerType.MANUAL_ADJUSTMENT, LeaveLedgerType.EXPIRY].some((type) => type === entry.type)) group.removed += entry.direction === LeaveLedgerDirection.DEBIT ? amount : -amount; grouped.set(key, group); }
  const groupRows = [...grouped.values()]; const pending = await prisma.leaveApplication.findMany({ where: { status: "PENDING", employeeId: { in: employeeIds }, ...(typeId ? { leaveTypeId: typeId } : {}) }, select: { employeeId: true, leaveTypeId: true, requestedContributions: true } });
  const pendingMap = new Map<string, number>();
  for (const application of pending) { const contributions = Array.isArray(application.requestedContributions) ? application.requestedContributions as Array<{ date: string; days: number }> : []; if (continuousPolicy && continuousTypeIds.has(application.leaveTypeId)) { const key = `${application.employeeId}:${application.leaveTypeId}:CONTINUOUS`; pendingMap.set(key, (pendingMap.get(key) ?? 0) + Math.round(contributions.reduce((sum, contribution) => sum + contribution.days, 0) * 100)); continue; } for (const contribution of contributions) { if (!policy?.allocationPeriod) continue; const allocationPeriod = allocationPeriodFor(contribution.date, policy.allocationPeriod); const key = `${application.employeeId}:${application.leaveTypeId}:${allocationPeriod}`; pendingMap.set(key, (pendingMap.get(key) ?? 0) + Math.round(contribution.days * 100)); } }
  const itemList = groupRows.map((group) => { const key = `${group.employeeId}:${group.leaveTypeId}:${group.allocationPeriod ?? "CONTINUOUS"}`; const pendingCount = pendingMap.get(key) ?? 0; const available = leaveAvailableBalanceHundredths(group.credits, group.debits, pendingCount, policy?.pendingReservesBalance === true); const type = typeById.get(group.leaveTypeId); return { employeeId: group.employeeId, employee: employeeById.get(group.employeeId), leaveTypeId: group.leaveTypeId, leaveType: type, allocationPeriod: group.allocationPeriod, totalAllocated: leaveQuantityFromHundredths(group.allocated), leaveUsed: leaveQuantityFromHundredths(group.used), leaveRemoved: leaveQuantityFromHundredths(group.removed), available: leaveQuantityFromHundredths(available), pending: leaveQuantityFromHundredths(pendingCount), notApplicable: type?.requiresBalance === false }; }).filter((item) => item.employee && item.leaveType).sort((a, b) => `${a.employee?.lastName} ${a.employee?.firstName}`.localeCompare(`${b.employee?.lastName} ${b.employee?.firstName}`) || a.leaveType!.name.localeCompare(b.leaveType!.name) || String(b.allocationPeriod ?? "").localeCompare(String(a.allocationPeriod ?? "")));
  const total = itemList.length; const pageItems = itemList.slice((page - 1) * pageSize, page * pageSize); const periods = [...new Set(itemList.map((item) => item.allocationPeriod).filter((value): value is string => value !== null))].sort((a, b) => b.localeCompare(a));
  return NextResponse.json({ items: pageItems, periods, pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } }, { headers });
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
      const continuous = usesContinuousLeaveBalance(policy?.balanceBehavior, leaveType.expiryMonths);
      if (body.direction === "DEBIT" && continuous) {
        const balance = await tx.leaveLedgerEntry.findMany({ where: { employeeId: employee.id, leaveTypeId: leaveType.id }, select: { amount: true, direction: true } });
        const available = leaveBalanceHundredths(balance.map((item) => ({ amount: item.amount.toFixed(2), direction: item.direction })));
        const pending = policy?.pendingReservesBalance ? await tx.leaveApplication.findMany({ where: { employeeId: employee.id, leaveTypeId: leaveType.id, status: "PENDING" }, select: { requestedContributions: true } }) : [];
        const reserved = pending.reduce((sum, application) => sum + (Array.isArray(application.requestedContributions) ? (application.requestedContributions as Array<{ days: number }>).reduce((days, item) => days + item.days, 0) : 0), 0);
        if (policy?.allowNegativeBalance !== true && available - Math.round(reserved * 100) < cents) throw new Error("The removal exceeds the available balance after pending leave reservations.");
        const buckets = await getLeaveBalanceBuckets(tx, employee.id, leaveType.id);
        const allocatable = Math.min(cents, buckets.reduce((sum, bucket) => sum + bucket.availableHundredths, 0));
        const plan = allocatable ? planLeaveConsumption(buckets, allocatable) : [];
        const remaining = cents - allocatable;
        const sources = [...plan];
        if (remaining > 0 && policy?.allowNegativeBalance === true) sources.push({ allocationPeriod: period, amountHundredths: remaining });
        const entries = [];
        for (const [index, source] of sources.entries()) entries.push(await recordLeaveLedger(tx, { employeeId: employee.id, leaveTypeId: leaveType.id, allocationPeriod: source.allocationPeriod, type, direction: LeaveLedgerDirection.DEBIT, amountHundredths: source.amountHundredths, effectiveDate, reason, idempotencyKey: `${body.idempotencyKey}:${index}`, actorId: auth.id }));
        return { entries };
      }
      const current = await tx.leaveLedgerEntry.findMany({ where: { employeeId: employee.id, leaveTypeId: leaveType.id, allocationPeriod: new Date(`${period}T00:00:00.000Z`) }, select: { amount: true, direction: true } });
      const balance = leaveBalanceHundredths(current.map((item) => ({ amount: item.amount.toFixed(2), direction: item.direction })));
      if (body.direction === "DEBIT" && policy?.allowNegativeBalance !== true && balance < cents) throw new Error("The adjustment exceeds the available leave balance.");
      return { entries: [await recordLeaveLedger(tx, { employeeId: employee.id, leaveTypeId: leaveType.id, allocationPeriod: period, type, direction: body.direction as LeaveLedgerDirection, amountHundredths: cents, effectiveDate, reason, idempotencyKey: body.idempotencyKey, actorId: auth.id })] };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ items: entry.entries }, { status: 201, headers });
  } catch (error) { const message = error instanceof Error ? error.message : "Could not update leave balance."; return NextResponse.json({ error: message }, { status: message.includes("Unique constraint") ? 409 : 400, headers }); }
}
