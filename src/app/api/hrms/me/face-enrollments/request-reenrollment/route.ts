import { FaceEnrollmentAuditAction, FaceEnrollmentStatus, EmployeeStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";

const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const employee = await prisma.employee.findFirst({ where: { userId: auth.id, status: EmployeeStatus.ACTIVE, archivedAt: null, exit: null }, select: { id: true } });
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  try {
    const enrollment = await prisma.employeeFaceEnrollment.findFirst({ where: { employeeId: employee.id, status: FaceEnrollmentStatus.APPROVED }, orderBy: { createdAt: "desc" }, select: { id: true, reenrollmentRequestedAt: true } });
    if (!enrollment) return NextResponse.json({ error: "There is no approved face enrollment to replace." }, { status: 409, headers });
    if (enrollment.reenrollmentRequestedAt) return NextResponse.json({ error: "A re-enrollment request is already awaiting review." }, { status: 409, headers });
    const now = new Date();
    await prisma.$transaction([
      prisma.employeeFaceEnrollment.update({ where: { id: enrollment.id }, data: { reenrollmentRequestedAt: now } }),
      prisma.faceEnrollmentAudit.create({ data: { enrollmentId: enrollment.id, actorId: auth.id, action: FaceEnrollmentAuditAction.REENROLLMENT_REQUESTED } }),
    ]);
    return NextResponse.json({ message: "Your request was sent to a Super Admin. Your current approved enrollment remains active until reviewed." }, { headers });
  } catch (error) {
    console.error("HRMS face re-enrollment request failed", error);
    return NextResponse.json({ error: "The re-enrollment request could not be submitted." }, { status: 500, headers });
  }
}
