import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export async function GET(request: NextRequest) { const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth; const [total, active, onboarding, departments, designations, pendingExits, archived] = await Promise.all([prisma.employee.count({ where: { archivedAt: null } }), prisma.employee.count({ where: { archivedAt: null, status: "ACTIVE" } }), prisma.employee.count({ where: { archivedAt: null, status: "ONBOARDING" } }), prisma.department.count({ where: { isActive: true } }), prisma.designation.count({ where: { isActive: true } }), prisma.employeeExit.count({ where: { status: { not: "COMPLETED" } } }), prisma.employee.count({ where: { archivedAt: { not: null } } })]); return NextResponse.json({ stats: { total, active, onboarding, departments, designations, pendingExits, archived } }); }
