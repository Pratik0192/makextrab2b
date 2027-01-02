import { LeaveApplicationStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const params = request.nextUrl.searchParams; const q = params.get("q")?.trim().slice(0, 100); const status = params.get("status"); const leaveTypeId = params.get("leaveTypeId"); const employeeId = params.get("employeeId"); const departmentId = params.get("departmentId"); const designationId = params.get("designationId"); const paid = params.get("paid"); const from = params.get("from"); const to = params.get("to");
  const page = Math.max(1, Number(params.get("page") || 1)); const pageSize = Math.min(100, Math.max(1, Number(params.get("pageSize") || 50)));
  const where: Prisma.LeaveApplicationWhereInput = {
    ...(status && Object.values(LeaveApplicationStatus).includes(status as LeaveApplicationStatus) ? { status: status as LeaveApplicationStatus } : {}),
    ...(leaveTypeId ? { leaveTypeId } : {}),
    ...(employeeId ? { employeeId } : {}),
    ...(from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? { endDate: { gte: new Date(`${from}T00:00:00.000Z`) } } : {}),
    ...(to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? { startDate: { lte: new Date(`${to}T00:00:00.000Z`) } } : {}),
    ...(paid === "true" ? { AND: [{ OR: [{ approvedIsPaid: true }, { approvedIsPaid: null, leaveType: { isPaid: true } }] }] } : paid === "false" ? { AND: [{ OR: [{ approvedIsPaid: false }, { approvedIsPaid: null, leaveType: { isPaid: false } }] }] } : {}),
    employee: { ...(departmentId ? { departmentId } : {}), ...(designationId ? { designationId } : {}) },
    ...(q ? { OR: [
      { employee: { employeeCode: { contains: q, mode: "insensitive" } } },
      { employee: { firstName: { contains: q, mode: "insensitive" } } },
      { employee: { lastName: { contains: q, mode: "insensitive" } } },
      { leaveType: { name: { contains: q, mode: "insensitive" } } },
      { leaveType: { code: { contains: q, mode: "insensitive" } } },
    ] } : {}),
  };
  const [items, total] = await prisma.$transaction([prisma.leaveApplication.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize, include: { employee: { select: { id: true, employeeCode: true, firstName: true, lastName: true, department: { select: { name: true } }, designation: { select: { name: true } } } }, leaveType: { select: { id: true, name: true, code: true, isPaid: true, requiresBalance: true } }, supportingDocument: { select: { id: true, fileName: true } }, reviewedBy: { select: { firstName: true, lastName: true } }, histories: { orderBy: { createdAt: "asc" }, select: { action: true, fromStatus: true, toStatus: true, reason: true, details: true, createdAt: true } }, ledgerEntries: true } }), prisma.leaveApplication.count({ where })]);
  return NextResponse.json({ items, pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } }, { headers });
}
