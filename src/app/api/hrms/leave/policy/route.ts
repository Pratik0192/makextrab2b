import { LeaveAllocationPeriod, LeaveBalanceBehavior, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const emptyPolicy = { id: "default", allocationPeriod: null, balanceBehavior: null, allowBackdated: null, allowAdvanceLeave: null, allowNegativeBalance: null, pendingReservesBalance: null, includeWeeklyOffs: null, includePublicHolidays: null, allowComplementaryHalfDay: null, probationEligible: null, minimumServiceDays: null, minimumNoticeDays: null, maximumConsecutiveDays: null, updatedAt: null };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const item = await prisma.leavePolicy.findUnique({ where: { id: "default" } });
  return NextResponse.json({ item: item ?? emptyPolicy }, { headers });
}

export async function PUT(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Submit leave policy settings." }, { status: 400, headers });
  const boolFields = ["allowBackdated", "allowAdvanceLeave", "allowNegativeBalance", "pendingReservesBalance", "includeWeeklyOffs", "includePublicHolidays", "allowComplementaryHalfDay", "probationEligible"] as const;
  for (const field of boolFields) if (body[field] !== null && typeof body[field] !== "boolean") return NextResponse.json({ error: `${field} must be true or false.` }, { status: 400, headers });
  const period = body.allocationPeriod;
  if (period !== null && !Object.values(LeaveAllocationPeriod).includes(period as LeaveAllocationPeriod)) return NextResponse.json({ error: "Choose a valid allocation period." }, { status: 400, headers });
  const balanceBehavior = body.balanceBehavior;
  if (balanceBehavior !== null && !Object.values(LeaveBalanceBehavior).includes(balanceBehavior as LeaveBalanceBehavior)) return NextResponse.json({ error: "Choose a valid leave balance behavior." }, { status: 400, headers });
  const optionalInt = (value: unknown, name: string) => { if (value === null) return null; if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 366) throw new Error(`${name} must be a whole number from 0 to 366.`); return Number(value); };
  let minimumServiceDays: number | null; let minimumNoticeDays: number | null; let maximumConsecutiveDays: number | null;
  try { minimumServiceDays = optionalInt(body.minimumServiceDays, "Minimum service days"); minimumNoticeDays = optionalInt(body.minimumNoticeDays, "Minimum notice days"); maximumConsecutiveDays = optionalInt(body.maximumConsecutiveDays, "Maximum consecutive days"); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid leave policy." }, { status: 400, headers }); }
  const values = Object.fromEntries(boolFields.map((field) => [field, body[field] as boolean | null]));
  const item = await prisma.$transaction(async (tx) => {
    const previous = await tx.leavePolicy.findUnique({ where: { id: "default" } });
    const updated = await tx.leavePolicy.upsert({ where: { id: "default" }, create: { id: "default", allocationPeriod: period as LeaveAllocationPeriod | null, balanceBehavior: balanceBehavior as LeaveBalanceBehavior | null, ...values, minimumServiceDays, minimumNoticeDays, maximumConsecutiveDays, updatedById: auth.id }, update: { allocationPeriod: period as LeaveAllocationPeriod | null, balanceBehavior: balanceBehavior as LeaveBalanceBehavior | null, ...values, minimumServiceDays, minimumNoticeDays, maximumConsecutiveDays, updatedById: auth.id } });
    const snapshot = (value: typeof updated) => ({ allocationPeriod: value.allocationPeriod, balanceBehavior: value.balanceBehavior, allowBackdated: value.allowBackdated, allowAdvanceLeave: value.allowAdvanceLeave, allowNegativeBalance: value.allowNegativeBalance, pendingReservesBalance: value.pendingReservesBalance, includeWeeklyOffs: value.includeWeeklyOffs, includePublicHolidays: value.includePublicHolidays, allowComplementaryHalfDay: value.allowComplementaryHalfDay, probationEligible: value.probationEligible, minimumServiceDays: value.minimumServiceDays, minimumNoticeDays: value.minimumNoticeDays, maximumConsecutiveDays: value.maximumConsecutiveDays });
    await tx.leaveConfigurationAudit.create({ data: { actorId: auth.id, entityType: "LEAVE_POLICY", entityId: "default", action: previous ? "UPDATED" : "CREATED", previousSnapshot: previous ? snapshot(previous) as Prisma.InputJsonValue : undefined, nextSnapshot: snapshot(updated) as Prisma.InputJsonValue } });
    return updated;
  });
  return NextResponse.json({ item }, { headers });
}
