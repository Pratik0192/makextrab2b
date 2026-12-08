import { FaceEnrollmentStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { manualFaceReviewEnabled, toPublicFaceEnrollment } from "@/lib/hrms/face-enrollment";

const cacheHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const rawStatus = request.nextUrl.searchParams.get("status");
  const valid = Object.values(FaceEnrollmentStatus);
  const status = rawStatus && valid.includes(rawStatus as FaceEnrollmentStatus) ? rawStatus as FaceEnrollmentStatus : undefined;
  const items = await prisma.employeeFaceEnrollment.findMany({
    where: status ? { status } : {}, orderBy: { createdAt: "desc" }, take: 100,
    select: {
      id: true, employeeId: true, status: true, verificationStatus: true, verificationProvider: true, verificationScore: true,
      livenessStatus: true, livenessProvider: true, livenessScore: true, consentedAt: true, submittedAt: true, reenrollmentRequestedAt: true,
      reviewedAt: true, rejectionReason: true, revokedAt: true, revocationReason: true, createdAt: true, updatedAt: true,
      employee: { select: { employeeCode: true, firstName: true, lastName: true, status: true, profilePhotoDocumentId: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
      audit: { select: { action: true, reason: true, createdAt: true, actor: { select: { firstName: true, lastName: true } } }, orderBy: { createdAt: "desc" }, take: 20 },
      _count: { select: { captures: true } },
    },
  });
  return NextResponse.json({ manualReviewEnabled: manualFaceReviewEnabled(), items: items.map(({ employee, audit, _count, ...item }) => ({ ...toPublicFaceEnrollment(item), employee, audit, captureCount: _count.captures, profilePhotoUrl: employee.profilePhotoDocumentId ? `/api/hrms/face-enrollments/${item.id}/profile-photo` : null })) }, { headers: cacheHeaders });
}
