import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { validatePasswordStrength } from "@/lib/password-policy";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const password = typeof body?.password === "string" ? body.password : "";
  const confirmPassword = typeof body?.confirmPassword === "string" ? body.confirmPassword : "";
  if (password !== confirmPassword) return NextResponse.json({ error: "Passwords do not match." }, { status: 400 });
  const passwordError = validatePasswordStrength(password);
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });
  const employee = await prisma.employee.findUnique({ where: { id }, select: { id: true, userId: true } });
  if (!employee) return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  if (!employee.userId) return NextResponse.json({ error: "Link an application user before setting a password." }, { status: 409 });
  const passwordHash = await hashPassword(password);
  try {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: employee.userId! }, select: { id: true, role: true } });
      if (!user || user.role === "CUSTOMER") throw new Error("The linked application user is unavailable.");
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      await tx.employeeLifecycleEvent.create({ data: { employeeId: employee.id, actorId: auth.id, action: "EMPLOYEE_PASSWORD_UPDATED", details: { userId: user.id } } });
    });
  } catch {
    return NextResponse.json({ error: "Could not update the linked account password." }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
