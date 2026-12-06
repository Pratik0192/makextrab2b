import { OnboardingStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

class OnboardingRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params; const body = await request.json().catch(() => null);
  if (!Object.values(OnboardingStatus).includes(body?.status)) return NextResponse.json({ error: "Choose DRAFT, IN_PROGRESS, or COMPLETED." }, { status: 400 });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const employee = await tx.employee.findUnique({ where: { id }, include: { onboarding: true } });
      if (!employee) throw new OnboardingRequestError("Employee not found.", 404);
      if (employee.archivedAt || ["RESIGNED", "TERMINATED"].includes(employee.status)) throw new OnboardingRequestError("Exited or archived employees cannot be onboarded.", 409);
      if (body.status === "COMPLETED") {
        if (employee.status !== "ONBOARDING") throw new OnboardingRequestError("This employee cannot be activated in the current status.", 409);
        if (!employee.departmentId) throw new OnboardingRequestError("Employee department is required.", 400);
        if (!employee.designationId) throw new OnboardingRequestError("Employee designation is required.", 400);
        const [department, designation] = await Promise.all([tx.department.findFirst({ where: { id: employee.departmentId, isActive: true }, select: { id: true } }), tx.designation.findFirst({ where: { id: employee.designationId, isActive: true }, select: { id: true } })]);
        if (!department) throw new OnboardingRequestError("Employee department must be active.", 400);
        if (!designation) throw new OnboardingRequestError("Employee designation must be active.", 400);
      }
      const notes = body.notes === undefined ? undefined : typeof body.notes === "string" ? body.notes.slice(0, 2000) : null;
      const onboarding = await tx.employeeOnboarding.upsert({ where: { employeeId: id }, create: { employeeId: id, status: body.status, completedAt: body.status === "COMPLETED" ? new Date() : null, notes: notes ?? null }, update: { status: body.status, completedAt: body.status === "COMPLETED" ? new Date() : null, ...(notes !== undefined ? { notes } : {}) } });
      await tx.employee.update({ where: { id }, data: { status: body.status === "COMPLETED" ? "ACTIVE" : "ONBOARDING" } });
      await tx.employeeLifecycleEvent.create({ data: { employeeId: id, actorId: auth.id, action: "ONBOARDING_STATUS_CHANGED", details: { status: body.status } } });
      return onboarding;
    });
    return NextResponse.json({ item });
  } catch (error) {
    if (error instanceof OnboardingRequestError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("HRMS onboarding update failed", error);
    return NextResponse.json({ error: "Onboarding update failed. Please try again." }, { status: 500 });
  }
}
