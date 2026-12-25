import { NextRequest, NextResponse } from "next/server";
import { EmploymentType, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params; const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Submit leave type changes." }, { status: 400, headers });
  const current = await prisma.leaveType.findUnique({ where: { id }, include: { applications: { where: { status: { in: ["APPROVED", "CANCELLED"] } }, select: { id: true }, take: 1 } } });
  if (!current) return NextResponse.json({ error: "Leave type not found." }, { status: 404, headers });
  if (body.isPaid !== undefined && body.isPaid !== current.isPaid && current.applications.length > 0) return NextResponse.json({ error: "This leave type has historical approved applications. Its paid/unpaid classification cannot be changed." }, { status: 409, headers });
  const name = body.name === undefined ? current.name : typeof body.name === "string" ? body.name.trim() : "";
  const code = body.code === undefined ? current.code : typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!name || name.length > 100 || !/^[A-Z0-9_-]{2,20}$/.test(code)) return NextResponse.json({ error: "Enter a valid leave name and code." }, { status: 400, headers });
  const applicableEmploymentTypes = body.applicableEmploymentTypes === undefined ? current.applicableEmploymentTypes : body.applicableEmploymentTypes;
  if (!Array.isArray(applicableEmploymentTypes) || applicableEmploymentTypes.some((value) => !Object.values(EmploymentType).includes(value as EmploymentType))) return NextResponse.json({ error: "Choose valid applicable employment types." }, { status: 400, headers });
  const amountValue = (value: unknown, fallback: string | null) => { if (value === undefined) return fallback; if (value === null || value === "") return null; const text = String(value); if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0) throw new Error("Allocation and carry-forward values must be positive with at most two decimal places."); return text; };
  let defaultAllocation: string | null; let carryForwardLimit: string | null;
  try { defaultAllocation = amountValue(body.defaultAllocation, current.defaultAllocation?.toFixed(2) ?? null); carryForwardLimit = amountValue(body.carryForwardLimit, current.carryForwardLimit?.toFixed(2) ?? null); }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid leave allocation." }, { status: 400, headers }); }
  const data = {
    name, code,
    description: body.description === undefined ? current.description : typeof body.description === "string" ? body.description.trim().slice(0, 1000) || null : null,
    isPaid: typeof body.isPaid === "boolean" ? body.isPaid : current.isPaid,
    requiresBalance: typeof body.requiresBalance === "boolean" ? body.requiresBalance : current.requiresBalance,
    allowsHalfDay: typeof body.allowsHalfDay === "boolean" ? body.allowsHalfDay : current.allowsHalfDay,
    requiresDocument: typeof body.requiresDocument === "boolean" ? body.requiresDocument : current.requiresDocument,
    isActive: typeof body.isActive === "boolean" ? body.isActive : current.isActive,
    minimumNoticeDays: body.minimumNoticeDays === undefined ? current.minimumNoticeDays : body.minimumNoticeDays === null ? null : Number(body.minimumNoticeDays),
    maximumConsecutiveDays: body.maximumConsecutiveDays === undefined ? current.maximumConsecutiveDays : body.maximumConsecutiveDays === null ? null : Number(body.maximumConsecutiveDays),
    defaultAllocation,
    carryForwardLimit,
    expiryMonths: body.expiryMonths === undefined ? current.expiryMonths : body.expiryMonths === null ? null : Number(body.expiryMonths),
    applicableEmploymentTypes: applicableEmploymentTypes as EmploymentType[],
  };
  if ([data.minimumNoticeDays, data.maximumConsecutiveDays, data.expiryMonths].some((value) => value !== null && (!Number.isInteger(value) || value < 0 || value > 366))) return NextResponse.json({ error: "Notice, consecutive-day and expiry values must be valid non-negative whole numbers." }, { status: 400, headers });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const updated = await tx.leaveType.update({ where: { id }, data: { ...data, updatedById: auth.id } });
      await tx.leaveConfigurationAudit.create({ data: { actorId: auth.id, entityType: "LEAVE_TYPE", entityId: id, action: "UPDATED", previousSnapshot: { name: current.name, code: current.code, description: current.description, isPaid: current.isPaid, requiresBalance: current.requiresBalance, allowsHalfDay: current.allowsHalfDay, requiresDocument: current.requiresDocument, applicableEmploymentTypes: current.applicableEmploymentTypes, isActive: current.isActive, minimumNoticeDays: current.minimumNoticeDays, maximumConsecutiveDays: current.maximumConsecutiveDays } as Prisma.InputJsonValue, nextSnapshot: { name: updated.name, code: updated.code, description: updated.description, isPaid: updated.isPaid, requiresBalance: updated.requiresBalance, allowsHalfDay: updated.allowsHalfDay, requiresDocument: updated.requiresDocument, applicableEmploymentTypes: updated.applicableEmploymentTypes, isActive: updated.isActive, minimumNoticeDays: updated.minimumNoticeDays, maximumConsecutiveDays: updated.maximumConsecutiveDays } as Prisma.InputJsonValue } });
      return updated;
    });
    return NextResponse.json({ item }, { headers });
  }
  catch (error) { if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return NextResponse.json({ error: "That leave code is already in use." }, { status: 409, headers }); throw error; }
}
