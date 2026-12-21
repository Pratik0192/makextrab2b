import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { validateEmployeeAccountInput, type EmployeeLoginRole } from "@/lib/hrms/employee-account";

class AccountSetupError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Submit valid login account details." }, { status: 400 });
  const employee = await prisma.employee.findUnique({ where: { id }, select: { id: true, userId: true, email: true, mobile: true, firstName: true, lastName: true, status: true, archivedAt: true } });
  if (!employee) return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  if (employee.userId) return NextResponse.json({ error: "This employee already has a linked application user." }, { status: 409 });
  if (employee.archivedAt || !["ONBOARDING", "ACTIVE"].includes(employee.status)) return NextResponse.json({ error: "A login can only be configured for a current employee." }, { status: 409 });

  const mode = body.mode;
  const emailInput = typeof body.email === "string" && body.email.trim() ? body.email.trim() : employee.email;
  const validationError = validateEmployeeAccountInput({ mode, email: emailInput, role: body.role, password: body.password, confirmPassword: body.confirmPassword, userId: body.userId });
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
  const email = mode === "create" ? String(emailInput).toLowerCase() : null;
  const role = mode === "create" ? body.role as EmployeeLoginRole : null;
  const passwordHash = mode === "create" ? await hashPassword(String(body.password)) : null;
  if (mode === "create" && await prisma.user.findUnique({ where: { email: email! }, select: { id: true } })) return NextResponse.json({ error: "An application account already uses this email. Link that existing user instead." }, { status: 409 });

  try {
    const item = await prisma.$transaction(async (tx) => {
      const current = await tx.employee.findUnique({ where: { id }, select: { id: true, userId: true, email: true, firstName: true, lastName: true, mobile: true, status: true, archivedAt: true } });
      if (!current) throw new AccountSetupError("Employee not found.", 404);
      if (current.userId) throw new AccountSetupError("This employee already has a linked application user.", 409);
      if (current.archivedAt || !["ONBOARDING", "ACTIVE"].includes(current.status)) throw new AccountSetupError("A login can only be configured for a current employee.", 409);

      let userId: string;
      let accountEmail: string;
      let accountRole: string;
      if (mode === "link") {
        const user = await tx.user.findUnique({ where: { id: body.userId }, select: { id: true, email: true, role: true, isActive: true } });
        if (!user || !user.isActive || user.role === "CUSTOMER") throw new AccountSetupError("Choose an active internal user account.", 400);
        if (current.email && current.email.toLowerCase() !== user.email.toLowerCase()) throw new AccountSetupError("Employee email must match the linked user account email.", 400);
        const existingMapping = await tx.employee.findFirst({ where: { userId: user.id, id: { not: id }, status: { in: ["ONBOARDING", "ACTIVE"] } }, select: { id: true } });
        if (existingMapping) throw new AccountSetupError("This user is already linked to another current employee.", 409);
        userId = user.id; accountEmail = user.email; accountRole = user.role;
      } else {
        if (await tx.user.findUnique({ where: { email: email! }, select: { id: true } })) throw new AccountSetupError("An application account already uses this email. Link that existing user instead.", 409);
        const created = await tx.user.create({ data: { firstName: current.firstName, lastName: current.lastName, email: email!, phone: current.mobile, passwordHash: passwordHash!, role: role!, isActive: true }, select: { id: true, email: true, role: true } });
        userId = created.id; accountEmail = created.email; accountRole = created.role;
      }
      const updated = await tx.employee.update({ where: { id }, data: { userId, email: accountEmail }, select: { id: true, employeeCode: true, email: true, user: { select: { id: true, firstName: true, lastName: true, email: true, role: true, isActive: true } } } });
      await tx.employeeLifecycleEvent.create({ data: { employeeId: id, actorId: auth.id, action: mode === "create" ? "EMPLOYEE_LOGIN_ACCOUNT_CREATED" : "EMPLOYEE_LOGIN_ACCOUNT_LINKED", details: { userId, role: accountRole } } });
      return updated;
    });
    return NextResponse.json({ item });
  } catch (error) {
    if (error instanceof AccountSetupError) return NextResponse.json({ error: error.message }, { status: error.status });
    if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "That email or user account is already assigned." }, { status: 409 });
    return NextResponse.json({ error: "Could not configure the employee login account." }, { status: 500 });
  }
}
