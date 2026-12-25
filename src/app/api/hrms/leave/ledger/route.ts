import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const params = request.nextUrl.searchParams; const employeeId = params.get("employeeId"); const leaveTypeId = params.get("leaveTypeId"); const period = params.get("period");
  const page = Math.max(1, Number(params.get("page") || 1)); const pageSize = Math.min(100, Math.max(1, Number(params.get("pageSize") || 50)));
  const where = { ...(employeeId ? { employeeId } : {}), ...(leaveTypeId ? { leaveTypeId } : {}), ...(period && /^\d{4}-\d{2}-\d{2}$/.test(period) ? { allocationPeriod: new Date(`${period}T00:00:00.000Z`) } : {}) };
  const [items, total] = await prisma.$transaction([prisma.leaveLedgerEntry.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize, include: { employee: { select: { employeeCode: true, firstName: true, lastName: true } }, leaveType: { select: { name: true, code: true } }, performedBy: { select: { firstName: true, lastName: true } }, application: { select: { id: true, startDate: true, endDate: true, status: true } } } }), prisma.leaveLedgerEntry.count({ where })]);
  return NextResponse.json({ items, pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } }, { headers });
}
