import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await prisma.employee.findFirst({ where: { userId: auth.id, status: "ACTIVE", archivedAt: null, exit: null }, select: { employeeCode: true, firstName: true, lastName: true, status: true, profilePhotoDocumentId: true, gender: true, mobile: true, email: true, address: true, joiningDate: true, employmentType: true, workLocation: true, shiftAssignment: true, weeklyOff: true, emergencyContactName: true, emergencyRelationship: true, emergencyMobile: true, emergencyAddress: true, department: { select: { name: true } }, designation: { select: { name: true } }, reportingManager: { select: { firstName: true, lastName: true } }, documents: { select: { id: true, type: true, fileName: true, mimeType: true, bytes: true, createdAt: true } }, history: { select: { changeType: true, previousDepartment: true, newDepartment: true, previousDesignation: true, newDesignation: true, previousWorkLocation: true, newWorkLocation: true, effectiveDate: true }, orderBy: { effectiveDate: "desc" }, take: 50 } } });
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404 });
  const { profilePhotoDocumentId, ...safeEmployee } = employee;
  return NextResponse.json({ item: { ...safeEmployee, profilePhotoUrl: profilePhotoDocumentId ? `/api/hrms/documents/${profilePhotoDocumentId}/content` : null } }, { headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" } });
}
