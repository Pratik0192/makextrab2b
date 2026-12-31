import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { validateShiftInput } from "@/lib/hrms/schedule";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const activeOnly = request.nextUrl.searchParams.get("active") === "true";
  const items = await prisma.shift.findMany({ where: activeOnly ? { isActive: true } : {}, orderBy: [{ isActive: "desc" }, { name: "asc" }], include: { _count: { select: { employees: true, attendance: true } } } });
  const shiftIds = items.map((item) => item.id);
  const assignmentHistory = shiftIds.length ? await prisma.employeeAssignmentHistory.findMany({ where: { OR: [{ previousShiftId: { in: shiftIds } }, { newShiftId: { in: shiftIds } }] }, select: { previousShiftId: true, newShiftId: true } }) : [];
  const historyCounts = new Map<string, number>();
  for (const entry of assignmentHistory) {
    for (const id of new Set([entry.previousShiftId, entry.newShiftId].filter((value): value is string => Boolean(value)))) historyCounts.set(id, (historyCounts.get(id) || 0) + 1);
  }
  return NextResponse.json({ items: items.map((item) => ({ ...item, _count: { ...item._count, assignmentHistory: historyCounts.get(item.id) || 0 } })) }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  const parsed = validateShiftInput(body || {});
  if (typeof parsed === "string") return NextResponse.json({ error: parsed }, { status: 400, headers });
  try {
    const item = await prisma.shift.create({ data: parsed, include: { _count: { select: { employees: true } } } });
    return NextResponse.json({ item }, { status: 201, headers });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "A shift with that code already exists." }, { status: 409, headers });
    throw error;
  }
}
