import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { manualFaceReviewEnabled, toPublicFaceEnrollment } from "@/lib/hrms/face-enrollment";

const cacheHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const item = await prisma.employeeFaceEnrollment.findUnique({ where: { id }, select: {
    id: true, employeeId: true, status: true, verificationStatus: true, verificationProvider: true, verificationScore: true,
    livenessStatus: true, livenessProvider: true, livenessScore: true, consentedAt: true, submittedAt: true, reenrollmentRequestedAt: true,
    reviewedAt: true, rejectionReason: true, revokedAt: true, revocationReason: true, createdAt: true, updatedAt: true,
    employee: { select: { employeeCode: true, firstName: true, lastName: true, status: true, profilePhotoDocumentId: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
    captures: { select: { id: true, step: true, bytes: true, createdAt: true }, orderBy: { step: "asc" } },
    audit: { select: { action: true, reason: true, details: true, createdAt: true, actor: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: "asc" } },
  } });
  if (!item) return NextResponse.json({ error: "Enrollment not found." }, { status: 404, headers: cacheHeaders });
  const { employee, captures, audit, ...safe } = item;
  return NextResponse.json({ manualReviewEnabled: manualFaceReviewEnabled(), item: { ...toPublicFaceEnrollment(safe), employee, captures: captures.map((capture) => ({ ...capture, imageUrl: `/api/hrms/face-enrollments/captures/${capture.id}` })), audit, profilePhotoUrl: employee.profilePhotoDocumentId ? `/api/hrms/face-enrollments/${id}/profile-photo` : null } }, { headers: cacheHeaders });
}
