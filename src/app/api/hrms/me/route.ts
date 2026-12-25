import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { consumeRateLimit } from "@/lib/auth";
import { optionalText } from "@/lib/hrms/validation";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await prisma.employee.findFirst({ where: { userId: auth.id, status: "ACTIVE", archivedAt: null, exit: null }, select: { employeeCode: true, firstName: true, lastName: true, status: true, profilePhotoDocumentId: true, gender: true, mobile: true, email: true, address: true, joiningDate: true, employmentType: true, workLocation: true, shiftAssignment: true, weeklyOff: true, emergencyContactName: true, emergencyRelationship: true, emergencyMobile: true, emergencyAddress: true, department: { select: { name: true } }, designation: { select: { name: true } }, reportingManager: { select: { firstName: true, lastName: true } }, documents: { select: { id: true, type: true, fileName: true, mimeType: true, bytes: true, createdAt: true } }, history: { select: { changeType: true, previousDepartment: true, newDepartment: true, previousDesignation: true, newDesignation: true, previousWorkLocation: true, newWorkLocation: true, effectiveDate: true }, orderBy: { effectiveDate: "desc" }, take: 50 } } });
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404 });
  const { profilePhotoDocumentId, ...safeEmployee } = employee;
  return NextResponse.json({ item: { ...safeEmployee, profilePhotoUrl: profilePhotoDocumentId ? `/api/hrms/documents/${profilePhotoDocumentId}/content` : null } }, { headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" } });
}

const editableContactFields = ["mobile", "address", "emergencyContactName", "emergencyRelationship", "emergencyMobile", "emergencyAddress"] as const;
type EditableContactField = (typeof editableContactFields)[number];
export async function PATCH(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const rate = consumeRateLimit(`hrms-profile-update:${auth.id}`, 12, 60 * 60 * 1000);
  if (!rate.allowed) return NextResponse.json({ error: "Profile update limit reached. Try again later." }, { status: 429, headers: { ...headers, "Retry-After": String(rate.retryAfterSeconds) } });
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Provide valid contact information." }, { status: 400, headers });
  const keys = Object.keys(body);
  if (keys.some((key) => !editableContactFields.includes(key as EditableContactField)) || !keys.length) return NextResponse.json({ error: "Only personal and emergency contact fields can be updated here. Email and employment information require an authorized workflow." }, { status: 400, headers });
  const data: Partial<Record<EditableContactField, string | null>> = {};
  for (const field of editableContactFields) {
    const value = optionalText(body[field], field.endsWith("Address") || field === "address" ? 1000 : 200);
    if (value === undefined && Object.hasOwn(body, field)) return NextResponse.json({ error: `Enter a valid ${field}.` }, { status: 400, headers });
    if (value !== undefined) data[field] = value;
  }
  for (const field of ["mobile", "emergencyMobile"] as const) {
    const value = data[field];
    if (value && !/^\+?[0-9 ()-]{7,20}$/.test(value)) return NextResponse.json({ error: `Enter a valid ${field === "mobile" ? "mobile number" : "emergency contact number"}.` }, { status: 400, headers });
  }
  try {
    const result = await prisma.$transaction(async (tx) => {
      const current = await tx.employee.findFirst({ where: { id: employee.id, userId: auth.id, status: "ACTIVE", archivedAt: null, exit: null }, select: { mobile: true, address: true, emergencyContactName: true, emergencyRelationship: true, emergencyMobile: true, emergencyAddress: true } });
      if (!current) throw new Error("PROFILE_NOT_AVAILABLE");
      const previous: Record<string, string | null> = {}, next: Record<string, string | null> = {};
      for (const [field, value] of Object.entries(data) as Array<[EditableContactField, string | null]>) {
        if (current[field] !== value) { previous[field] = current[field]; next[field] = value; }
      }
      if (!Object.keys(next).length) return { ...current, changed: false };
      const result = await tx.employee.update({ where: { id: employee.id }, data, select: { mobile: true, address: true, emergencyContactName: true, emergencyRelationship: true, emergencyMobile: true, emergencyAddress: true } });
      await tx.employeeLifecycleEvent.create({ data: { employeeId: employee.id, actorId: auth.id, action: "SELF_SERVICE_CONTACT_UPDATED", details: { previous, next } } });
      return { ...result, changed: true };
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item: result }, { headers });
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    return NextResponse.json({ error: code === "PROFILE_NOT_AVAILABLE" ? "Your employee profile is no longer available for updates." : "Contact information could not be updated." }, { status: code === "PROFILE_NOT_AVAILABLE" ? 409 : 500, headers });
  }
}
