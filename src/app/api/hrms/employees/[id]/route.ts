import { EmployeeGender, EmployeeStatus, EmploymentType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { cleanText, optionalText, parseDate } from "@/lib/hrms/validation";
import { canLinkUserToEmployee } from "@/lib/hrms/policy";
import { isWeekDay } from "@/lib/hrms/schedule";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const item = await prisma.employee.findUnique({ where: { id }, include: { department: true, designation: true, shift: true, reportingManager: { select: { id: true, employeeCode: true, firstName: true, lastName: true } }, user: { select: { id: true, email: true, role: true, isActive: true } }, onboarding: true, documents: { select: { id: true, type: true, fileName: true, mimeType: true, bytes: true, createdAt: true } }, history: { orderBy: { effectiveDate: "desc" } }, lifecycleEvents: { orderBy: { createdAt: "desc" }, take: 50 }, exit: { include: { clearances: true, settlement: { include: { audits: { orderBy: { createdAt: "desc" } } } } } } } });
  if (!item) return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  return NextResponse.json({ item });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params; const body = await request.json().catch(() => null);
  const current = await prisma.employee.findUnique({ where: { id }, include: { department: true, designation: true, reportingManager: true, shift: true } });
  if (!current) return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  const effectiveDateWasProvided = typeof body?.effectiveDate === "string" && body.effectiveDate.length > 0;
  const requestedEffectiveDate = effectiveDateWasProvided ? parseDate(body.effectiveDate) : null;
  if (effectiveDateWasProvided && !requestedEffectiveDate) return NextResponse.json({ error: "Enter a valid assignment effective date." }, { status: 400 });
  const requestedDateKey = requestedEffectiveDate?.toISOString().slice(0, 10);
  const joiningDateKey = current.joiningDate.toISOString().slice(0, 10);
  if (requestedDateKey && requestedDateKey < joiningDateKey) return NextResponse.json({ error: "An assignment cannot take effect before the employee's joining date." }, { status: 400 });
  const isBackdatedAssignment = Boolean(requestedDateKey && requestedDateKey < new Date().toISOString().slice(0, 10));
  if (isBackdatedAssignment && !optionalText(body?.reason, 1000)) return NextResponse.json({ error: "Enter a reason for a backdated assignment correction." }, { status: 400 });
  if (isBackdatedAssignment && body?.confirmHistoricalAssignment !== "true") return NextResponse.json({ error: "Confirm that the selected schedule was applicable from the backdated date." }, { status: 400 });
  if (body?.employeeCode !== undefined) return NextResponse.json({ error: "Employee IDs cannot be changed after creation." }, { status: 400 });
  const textFields = ["firstName", "lastName", "mobile", "email", "address", "workLocation", "emergencyContactName", "emergencyRelationship", "emergencyMobile", "emergencyAddress"] as const;
  const data: Record<string, unknown> = {};
  let assignedWeeklyOffDay = current.weeklyOffDay;
  for (const key of textFields) if (body?.[key] !== undefined) { const value = key === "firstName" || key === "lastName" ? cleanText(body[key], 100) : optionalText(body[key], key === "address" || key === "emergencyAddress" ? 1000 : 200); if (value === null || value === undefined) return NextResponse.json({ error: `Enter a valid ${key}.` }, { status: 400 }); data[key] = value; }
  if (typeof data.email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return NextResponse.json({ error: "Enter a valid employee email address." }, { status: 400 });
  if (body?.joiningDate !== undefined) { const date = parseDate(body.joiningDate); if (!date) return NextResponse.json({ error: "Enter a valid joining date." }, { status: 400 }); data.joiningDate = date; }
  if (body?.employmentType !== undefined) { if (!Object.values(EmploymentType).includes(body.employmentType)) return NextResponse.json({ error: "Choose a valid employment type." }, { status: 400 }); data.employmentType = body.employmentType; }
  if (body?.gender !== undefined) { if (body.gender !== null && !Object.values(EmployeeGender).includes(body.gender)) return NextResponse.json({ error: "Choose a valid gender." }, { status: 400 }); data.gender = body.gender; }
  if (body?.weeklyOffDay !== undefined) { if (!isWeekDay(body.weeklyOffDay)) return NextResponse.json({ error: "Choose one valid weekly off day." }, { status: 400 }); assignedWeeklyOffDay = body.weeklyOffDay; data.weeklyOffDay = body.weeklyOffDay; data.weeklyOff = body.weeklyOffDay; }
  let assignedShift = current.shift;
  if (body?.shiftId !== undefined) {
    if (typeof body.shiftId !== "string" || !body.shiftId) return NextResponse.json({ error: "Choose an active employee shift." }, { status: 400 });
    assignedShift = body.shiftId === current.shiftId ? current.shift : await prisma.shift.findFirst({ where: { id: body.shiftId, isActive: true } });
    if (!assignedShift) return NextResponse.json({ error: "Choose an active shift." }, { status: 400 });
    data.shiftId = assignedShift.id;
    data.shiftAssignment = assignedShift.name;
  }
  if (body?.status !== undefined) { if (!Object.values(EmployeeStatus).includes(body.status) || ["RESIGNED", "TERMINATED"].includes(body.status)) return NextResponse.json({ error: "Use the exit workflow to record an employee exit." }, { status: 400 }); if (current.status === "ONBOARDING" && body.status === "ACTIVE") return NextResponse.json({ error: "Complete the onboarding workflow to activate this employee." }, { status: 400 }); data.status = body.status; }
  const departmentId = body?.departmentId === undefined ? current.departmentId : body.departmentId || null; const designationId = body?.designationId === undefined ? current.designationId : body.designationId || null; const managerId = body?.reportingManagerId === undefined ? current.reportingManagerId : body.reportingManagerId || null;
  if (departmentId && departmentId !== current.departmentId && !await prisma.department.findFirst({ where: { id: departmentId, isActive: true }, select: { id: true } })) return NextResponse.json({ error: "Choose an active department." }, { status: 400 });
  if (designationId && designationId !== current.designationId && !await prisma.designation.findFirst({ where: { id: designationId, isActive: true }, select: { id: true } })) return NextResponse.json({ error: "Choose an active designation." }, { status: 400 });
  if (managerId === id) return NextResponse.json({ error: "An employee cannot report to themselves." }, { status: 400 });
  if (managerId && managerId !== current.reportingManagerId) {
    let cursor = await prisma.employee.findUnique({ where: { id: managerId }, select: { id: true, reportingManagerId: true, status: true, archivedAt: true } });
    const seen = new Set<string>();
    while (cursor) { if (cursor.id === id || seen.has(cursor.id)) return NextResponse.json({ error: "This reporting manager would create a circular reporting chain." }, { status: 400 }); seen.add(cursor.id); cursor = cursor.reportingManagerId ? await prisma.employee.findUnique({ where: { id: cursor.reportingManagerId }, select: { id: true, reportingManagerId: true, status: true, archivedAt: true } }) : null; }
    const manager = await prisma.employee.findUnique({ where: { id: managerId }, select: { status: true, archivedAt: true } }); if (!manager || manager.status !== "ACTIVE" || manager.archivedAt) return NextResponse.json({ error: "Choose an active reporting manager." }, { status: 400 });
  }
  data.departmentId = departmentId; data.designationId = designationId; data.reportingManagerId = managerId;
  if (body?.userId !== undefined) {
    if (body.userId) { const linkedUser = await prisma.user.findUnique({ where: { id: body.userId }, select: { email: true, role: true, isActive: true } }); if (!linkedUser || !linkedUser.isActive || !canLinkUserToEmployee(linkedUser.role)) return NextResponse.json({ error: "Choose an active, non-customer employee account." }, { status: 400 }); const employeeEmail = typeof data.email === "string" ? data.email : current.email; if (employeeEmail && employeeEmail.toLowerCase() !== linkedUser.email.toLowerCase()) return NextResponse.json({ error: "Employee email must match the linked user account email." }, { status: 400 }); data.email = linkedUser.email; if (await prisma.employee.findFirst({ where: { userId: body.userId, status: { in: ["ONBOARDING", "ACTIVE"] }, id: { not: id } }, select: { id: true } })) return NextResponse.json({ error: "This user is already linked to an active employee record." }, { status: 409 }); }
    data.userId = body.userId || null;
  }
  const [newDepartment, newDesignation, newManager] = await Promise.all([departmentId ? prisma.department.findUnique({ where: { id: departmentId }, select: { name: true } }) : null, designationId ? prisma.designation.findUnique({ where: { id: designationId }, select: { name: true } }) : null, managerId ? prisma.employee.findUnique({ where: { id: managerId }, select: { firstName: true, lastName: true } }) : null]);
  const assignmentFieldsSubmitted = body?.departmentId !== undefined || body?.designationId !== undefined || body?.reportingManagerId !== undefined || body?.workLocation !== undefined || body?.shiftId !== undefined || body?.weeklyOffDay !== undefined;
  const assignmentChanged = current.departmentId !== departmentId || current.designationId !== designationId || current.reportingManagerId !== managerId || (body?.workLocation !== undefined && body.workLocation !== current.workLocation) || (body?.shiftId !== undefined && body.shiftId !== current.shiftId) || (body?.weeklyOffDay !== undefined && body.weeklyOffDay !== current.weeklyOffDay) || (effectiveDateWasProvided && assignmentFieldsSubmitted);
  try {
    const item = await prisma.$transaction(async (tx) => {
      const updated = await tx.employee.update({ where: { id }, data: data as never, include: { department: true, designation: true, shift: true, reportingManager: true, user: { select: { id: true, email: true, role: true, isActive: true } } } });
      if (assignmentChanged) await tx.employeeAssignmentHistory.create({ data: { employeeId: id, changeType: "ASSIGNMENT", previousDepartmentId: current.departmentId, previousDepartment: current.department?.name ?? null, newDepartmentId: departmentId, newDepartment: newDepartment?.name ?? null, previousDesignationId: current.designationId, previousDesignation: current.designation?.name ?? null, newDesignationId: designationId, newDesignation: newDesignation?.name ?? null, previousManagerId: current.reportingManagerId, previousManager: current.reportingManager ? `${current.reportingManager.firstName} ${current.reportingManager.lastName}` : null, newManagerId: managerId, newManager: newManager ? `${newManager.firstName} ${newManager.lastName}` : null, previousWorkLocation: current.workLocation, newWorkLocation: (body?.workLocation ?? current.workLocation) || null, previousShift: current.shiftAssignment, newShift: assignedShift?.name ?? current.shiftAssignment, previousShiftId: current.shiftId, newShiftId: assignedShift?.id ?? current.shiftId, previousShiftStartTime: current.shift?.startTime, previousShiftEndTime: current.shift?.endTime, previousShiftGraceMinutes: current.shift?.gracePeriodMinutes, newShiftStartTime: assignedShift?.startTime, newShiftEndTime: assignedShift?.endTime, newShiftGraceMinutes: assignedShift?.gracePeriodMinutes, previousWeeklyOffDay: current.weeklyOffDay, newWeeklyOffDay: assignedWeeklyOffDay, effectiveDate: requestedEffectiveDate || new Date(), reason: optionalText(body?.reason, 1000) || null, changedById: auth.id } });
      await tx.employeeLifecycleEvent.create({ data: { employeeId: id, actorId: auth.id, action: "EMPLOYEE_UPDATED", details: { changedFields: Object.keys(data) } } });
      return updated;
    });
    return NextResponse.json({ item });
  } catch (error) { if ((error as { code?: string }).code === "P2002") return NextResponse.json({ error: "Employee ID or linked user is already assigned." }, { status: 409 }); return NextResponse.json({ error: error instanceof Error ? error.message : "Could not update employee." }, { status: 400 }); }
}
