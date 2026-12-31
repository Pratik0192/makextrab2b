import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { validateShiftInput } from "@/lib/hrms/schedule";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params, body = await request.json().catch(() => null);
  if (!body || (body.isActive !== undefined && typeof body.isActive !== "boolean")) return NextResponse.json({ error: "Provide valid shift details." }, { status: 400, headers });
  const current = await prisma.shift.findUnique({ where: { id } });
  if (!current) return NextResponse.json({ error: "Shift not found." }, { status: 404, headers });
  const parsed = validateShiftInput({ ...current, ...body });
  if (typeof parsed === "string") return NextResponse.json({ error: parsed }, { status: 400, headers });
  try {
    const item = await prisma.shift.update({ where: { id }, data: { ...parsed, ...(body.isActive !== undefined ? { isActive: body.isActive } : {}) }, include: { _count: { select: { employees: true } } } });
    return NextResponse.json({ item }, { headers });
  } catch (error) {
    if ((error as { code?: string }).code === "P2025") return NextResponse.json({ error: "Shift not found." }, { status: 404, headers });
    if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "A shift with that code already exists." }, { status: 409, headers });
    throw error;
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const shift = await prisma.shift.findUnique({ where: { id }, select: { id: true, _count: { select: { employees: true, attendance: true } } } });
  if (!shift) return NextResponse.json({ error: "Shift not found." }, { status: 404, headers });
  if (shift._count.employees) return NextResponse.json({ error: "This shift is assigned to employees. Deactivate it instead." }, { status: 409, headers });
  if (shift._count.attendance) return NextResponse.json({ error: "This shift is referenced by historical attendance. Deactivate it instead to preserve its schedule history." }, { status: 409, headers });
  const historicalAssignment = await prisma.employeeAssignmentHistory.findFirst({ where: { OR: [{ previousShiftId: id }, { newShiftId: id }] }, select: { id: true } });
  if (historicalAssignment) return NextResponse.json({ error: "This shift is referenced by employee assignment history. Deactivate it instead to preserve the audit trail." }, { status: 409, headers });
  try {
    await prisma.shift.delete({ where: { id } });
    return NextResponse.json({ ok: true }, { headers });
  } catch (error) {
    if ((error as { code?: string }).code === "P2003") return NextResponse.json({ error: "This shift is assigned to employees. Deactivate it instead." }, { status: 409, headers });
    throw error;
  }
}
