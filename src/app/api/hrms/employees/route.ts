import { EmployeeStatus, EmploymentType, EmployeeGender } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { cleanText, parseDate, optionalText } from "@/lib/hrms/validation";
import { canLinkUserToEmployee } from "@/lib/hrms/policy";
import { hasActiveEmployeeMapping } from "@/lib/hrms/policy";

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const p = request.nextUrl.searchParams; const page = Math.max(1, Number(p.get("page") || 1)); const pageSize = Math.min(100, Math.max(1, Number(p.get("pageSize") || 20))); const q = p.get("q")?.trim().slice(0, 100); const status = p.get("status") as EmployeeStatus | null; const departmentId = p.get("departmentId");
  const where = { ...(p.get("archived") === "true" ? { archivedAt: { not: null } } : { archivedAt: null }), ...(status && Object.values(EmployeeStatus).includes(status) ? { status } : {}), ...(departmentId ? { departmentId } : {}), ...(q ? { OR: [{ employeeCode: { contains: q, mode: "insensitive" as const } }, { firstName: { contains: q, mode: "insensitive" as const } }, { lastName: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }] } : {}) };
  const sort = p.get("sort"); const orderBy = sort === "joiningDate" ? [{ joiningDate: "desc" as const }] : sort === "employeeCode" ? [{ employeeCode: "asc" as const }] : [{ lastName: "asc" as const }, { firstName: "asc" as const }];
  const [items, total] = await prisma.$transaction([prisma.employee.findMany({ where, include: { department: true, designation: true, reportingManager: { select: { id: true, employeeCode: true, firstName: true, lastName: true } }, user: { select: { id: true, email: true, role: true, isActive: true } } }, orderBy, skip: (page - 1) * pageSize, take: pageSize }), prisma.employee.count({ where })]);
  return NextResponse.json({ items, pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  const employeeCode = cleanText(body?.employeeCode, 40); const firstName = cleanText(body?.firstName, 100); const lastName = cleanText(body?.lastName, 100); const joiningDate = parseDate(body?.joiningDate);
  if (!employeeCode || !firstName || !lastName || !joiningDate || !Object.values(EmploymentType).includes(body?.employmentType)) return NextResponse.json({ error: "Employee ID, name, joining date, and valid employment type are required." }, { status: 400 });
  if (body?.gender && !Object.values(EmployeeGender).includes(body.gender)) return NextResponse.json({ error: "Choose a valid gender value." }, { status: 400 });
  const optionalFields = ["mobile", "email", "address", "workLocation", "shiftAssignment", "weeklyOff", "emergencyContactName", "emergencyRelationship", "emergencyMobile", "emergencyAddress"] as const;
  const values: Record<string, string | null | undefined> = {}; for (const key of optionalFields) { const value = optionalText(body[key], key === "address" || key === "emergencyAddress" ? 1000 : 200); if (value === undefined) return NextResponse.json({ error: `Enter a valid ${key}.` }, { status: 400 }); values[key] = value; }
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return NextResponse.json({ error: "Enter a valid employee email address." }, { status: 400 });
  if (body.userId && await prisma.employee.findFirst({ where: { userId: body.userId, status: { in: ["ONBOARDING", "ACTIVE"] } }, select: { id: true } })) return NextResponse.json({ error: "This user is already linked to an active employee record." }, { status: 409 });
  try {
    const result = await prisma.$transaction(async (tx) => {
      if (body.departmentId && !await tx.department.findFirst({ where: { id: body.departmentId, isActive: true }, select: { id: true } })) throw new Error("Choose an active department.");
      if (body.designationId && !await tx.designation.findFirst({ where: { id: body.designationId, isActive: true }, select: { id: true } })) throw new Error("Choose an active designation.");
      if (body.userId) { const linkedUser = await tx.user.findUnique({ where: { id: body.userId }, select: { id: true, role: true, isActive: true } }); if (!linkedUser || !linkedUser.isActive || !canLinkUserToEmployee(linkedUser.role)) throw new Error("Choose an active, non-customer employee account."); const mappings = await tx.employee.findMany({ where: { userId: body.userId }, select: { status: true } }); if (hasActiveEmployeeMapping(mappings.map((x) => x.status))) throw new Error("This user is already linked to an active employee record."); }
      if (body.reportingManagerId && !await tx.employee.findFirst({ where: { id: body.reportingManagerId, status: "ACTIVE", archivedAt: null }, select: { id: true } })) throw new Error("Choose an active reporting manager.");
      const employee = await tx.employee.create({ data: { employeeCode, firstName, lastName, joiningDate, employmentType: body.employmentType, gender: body.gender || null, departmentId: body.departmentId || null, designationId: body.designationId || null, reportingManagerId: body.reportingManagerId || null, userId: body.userId || null, ...values, createdById: auth.id, onboarding: { create: { status: "DRAFT" } } }, include: { department: true, designation: true, reportingManager: true, onboarding: true } });
      await tx.employeeLifecycleEvent.create({ data: { employeeId: employee.id, actorId: auth.id, action: "EMPLOYEE_CREATED", details: { employeeCode } } });
      return employee;
    });
    return NextResponse.json({ item: result }, { status: 201 });
  } catch (error) { if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "Employee ID or linked user is already assigned." }, { status: 409 }); return NextResponse.json({ error: error instanceof Error ? error.message : "Could not create employee." }, { status: 400 }); }
}
