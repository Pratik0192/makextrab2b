import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { EmploymentType, Prisma } from "@/generated/prisma/client";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
function input(body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  if (!name || name.length > 100) throw new Error("Enter a leave type name up to 100 characters.");
  if (!/^[A-Z0-9_-]{2,20}$/.test(code)) throw new Error("Leave code must be 2–20 letters, numbers, hyphens or underscores.");
  if (typeof body.isPaid !== "boolean") throw new Error("Choose whether this leave is paid or unpaid.");
  const optionalInt = (value: unknown, label: string, max: number) => { if (value === "" || value === null || value === undefined) return null; const number = Number(value); if (!Number.isInteger(number) || number < 0 || number > max) throw new Error(`${label} must be between 0 and ${max}.`); return number; };
  const optionalDecimal = (value: unknown, label: string) => { if (value === "" || value === null || value === undefined) return null; if (typeof value !== "number" && typeof value !== "string") throw new Error(`${label} must be a positive number.`); const text = String(value); if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) <= 0) throw new Error(`${label} must be a positive number with at most two decimal places.`); return text; };
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 1000) || null : null;
  const applicableEmploymentTypes = body.applicableEmploymentTypes === undefined ? [] : body.applicableEmploymentTypes;
  if (!Array.isArray(applicableEmploymentTypes) || applicableEmploymentTypes.some((value) => !Object.values(EmploymentType).includes(value as EmploymentType))) throw new Error("Choose valid applicable employment types.");
  return { name, code, description, isPaid: body.isPaid, requiresBalance: body.requiresBalance !== false, allowsHalfDay: body.allowsHalfDay === true, requiresDocument: body.requiresDocument === true, minimumNoticeDays: optionalInt(body.minimumNoticeDays, "Minimum notice", 365), maximumConsecutiveDays: optionalInt(body.maximumConsecutiveDays, "Maximum consecutive days", 366), defaultAllocation: optionalDecimal(body.defaultAllocation, "Default allocation"), carryForwardLimit: optionalDecimal(body.carryForwardLimit, "Carry-forward limit"), expiryMonths: optionalInt(body.expiryMonths, "Expiry months", 120), applicableEmploymentTypes: applicableEmploymentTypes as EmploymentType[], isActive: body.isActive !== false };
}

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const q = request.nextUrl.searchParams.get("q")?.trim().slice(0, 100);
  const items = await prisma.leaveType.findMany({ where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }] } : {}, orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { _count: { select: { applications: true, ledgerEntries: true } } } });
  return NextResponse.json({ items }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  try {
    if (!body || typeof body !== "object") throw new Error("Submit leave type details.");
    const data = input(body);
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.leaveType.create({ data: { ...data, createdById: auth.id } });
      await tx.leaveConfigurationAudit.create({ data: { actorId: auth.id, entityType: "LEAVE_TYPE", entityId: created.id, action: "CREATED", nextSnapshot: { name: created.name, code: created.code, description: created.description, isPaid: created.isPaid, requiresBalance: created.requiresBalance, allowsHalfDay: created.allowsHalfDay, requiresDocument: created.requiresDocument, applicableEmploymentTypes: created.applicableEmploymentTypes, isActive: created.isActive } as Prisma.InputJsonValue } });
      return created;
    });
    return NextResponse.json({ item }, { status: 201, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create leave type.";
    return NextResponse.json({ error: message }, { status: message.includes("Unique constraint") ? 409 : 400, headers });
  }
}
