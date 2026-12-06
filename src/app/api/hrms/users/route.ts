import { EmployeeStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const q = request.nextUrl.searchParams.get("q")?.trim() || "";
  const employeeId = request.nextUrl.searchParams.get("employeeId");
  const activeStatuses = [EmployeeStatus.ONBOARDING, EmployeeStatus.ACTIVE];
  const activeLinkFilter = employeeId
    ? { OR: [{ hrmsEmployees: { none: { status: { in: activeStatuses } } } }, { hrmsEmployees: { some: { id: employeeId, status: { in: activeStatuses } } } }] }
    : { hrmsEmployees: { none: { status: { in: activeStatuses } } } };
  const items = await prisma.user.findMany({ where: { isActive: true, role: { not: "CUSTOMER" }, AND: [activeLinkFilter, ...(q ? [{ OR: [{ firstName: { contains: q, mode: "insensitive" as const } }, { lastName: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }] }] : [])] }, select: { id: true, firstName: true, lastName: true, email: true, role: true }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], take: 100 });
  return NextResponse.json({ items });
}
