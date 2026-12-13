import { FaceEnrollmentAuditAction, FaceEnrollmentStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { manualFaceReviewEnabled } from "@/lib/hrms/face-enrollment";
import { canApproveFaceEnrollment, requiresManualFaceEnrollmentApprovalReason } from "@/lib/hrms/face-enrollment-policy";

class FaceActionError extends Error { constructor(message: string, readonly status: number) { super(message); } }
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export const dynamic = "force-dynamic";
const reasonText = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 1000) : "";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string; action: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id, action } = await params;
  const body = await request.json().catch(() => ({}));
  const reason = reasonText(body?.reason);
  if (["reject", "revoke"].includes(action) && !reason) return NextResponse.json({ error: "Enter a reason for this action." }, { status: 400, headers });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const current = await tx.employeeFaceEnrollment.findUnique({ where: { id }, select: { id: true, employeeId: true, status: true, verificationStatus: true, livenessStatus: true, reenrollmentRequestedAt: true, employee: { select: { profilePhotoDocumentId: true } } } });
      if (!current) throw new FaceActionError("Enrollment not found.", 404);
      let status: FaceEnrollmentStatus;
      let auditAction: FaceEnrollmentAuditAction;
      let manualApproval = false;
      let data: Record<string, unknown> = { reviewedById: auth.id, reviewedAt: new Date() };
      if (action === "approve") {
        const manualReviewEnabled = manualFaceReviewEnabled();
        if (!canApproveFaceEnrollment(current.status, current.verificationStatus, current.livenessStatus, manualReviewEnabled)) {
          throw new FaceActionError(current.status === FaceEnrollmentStatus.PENDING_VERIFICATION ? "Manual approval is disabled. This enrollment is still awaiting provider verification." : "This enrollment is not eligible for approval.", 409);
        }
        manualApproval = requiresManualFaceEnrollmentApprovalReason(current.status, current.verificationStatus, current.livenessStatus);
        if (manualApproval && !reason) throw new FaceActionError("Enter a reason for manual approval because one or more provider checks are unavailable or failed.", 400);
        const otherApproved = await tx.employeeFaceEnrollment.findFirst({ where: { employeeId: current.employeeId, status: FaceEnrollmentStatus.APPROVED, id: { not: id } }, select: { id: true } });
        if (otherApproved) throw new FaceActionError("Revoke the existing approved enrollment before approving a replacement.", 409);
        const employee = await tx.employee.findUnique({ where: { id: current.employeeId }, select: { profilePhotoDocumentId: true } });
        if (!employee?.profilePhotoDocumentId) throw new FaceActionError("Upload and review the employee's current profile photo before approving attendance face enrollment.", 409);
        if (body?.reviewedProfilePhotoDocumentId !== employee.profilePhotoDocumentId) throw new FaceActionError("The employee profile photo changed after you opened this review. Reopen and review the current photo.", 409);
        status = FaceEnrollmentStatus.APPROVED; auditAction = FaceEnrollmentAuditAction.APPROVED; data.activeEmployeeEnrollmentId = current.employeeId; data.approvedProfilePhotoDocumentId = employee.profilePhotoDocumentId;
      } else if (action === "reject") {
        if (!([FaceEnrollmentStatus.PENDING_APPROVAL, FaceEnrollmentStatus.PENDING_VERIFICATION] as FaceEnrollmentStatus[]).includes(current.status)) throw new FaceActionError("Only a pending enrollment can be rejected.", 409);
        status = FaceEnrollmentStatus.REJECTED; auditAction = FaceEnrollmentAuditAction.REJECTED; data.activeEmployeeEnrollmentId = null; data.rejectionReason = reason;
      } else if (action === "revoke") {
        if (current.status !== FaceEnrollmentStatus.APPROVED) throw new FaceActionError("Only an approved enrollment can be revoked.", 409);
        status = FaceEnrollmentStatus.REVOKED; auditAction = FaceEnrollmentAuditAction.REVOKED; data = { ...data, activeEmployeeEnrollmentId: null, revokedById: auth.id, revokedAt: new Date(), revocationReason: reason };
      } else if (action === "request-reenrollment") {
        if (!([FaceEnrollmentStatus.APPROVED, FaceEnrollmentStatus.REJECTED, FaceEnrollmentStatus.REVOKED, FaceEnrollmentStatus.PENDING_VERIFICATION] as FaceEnrollmentStatus[]).includes(current.status)) throw new FaceActionError("This enrollment cannot be marked for re-enrollment in its current status.", 409);
        status = FaceEnrollmentStatus.RE_ENROLLMENT_REQUIRED; auditAction = FaceEnrollmentAuditAction.REENROLLMENT_REQUIRED; data.activeEmployeeEnrollmentId = null;
      } else {
        throw new FaceActionError("Unknown enrollment action.", 404);
      }
      const updatedCount = await tx.employeeFaceEnrollment.updateMany({ where: { id, status: current.status }, data: { ...data, status } });
      if (updatedCount.count !== 1) throw new FaceActionError("This enrollment has already changed. Refresh and review the current record.", 409);
      const updated = await tx.employeeFaceEnrollment.findUniqueOrThrow({ where: { id } });
      await tx.faceEnrollmentAudit.create({ data: { enrollmentId: id, actorId: auth.id, action: auditAction, reason: reason || null, ...(action === "approve" ? { details: { manualReview: manualApproval, verificationStatus: updated.verificationStatus, livenessStatus: updated.livenessStatus } } : {}) } });
      return updated;
    });
    return NextResponse.json({ item: { id: item.id, status: item.status, reviewedAt: item.reviewedAt, rejectionReason: item.rejectionReason, revokedAt: item.revokedAt, revocationReason: item.revocationReason } }, { headers });
  } catch (error) {
    if (error instanceof FaceActionError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return NextResponse.json({ error: "Another enrollment request has already been submitted for this employee." }, { status: 409, headers });
    console.error("HRMS face enrollment action failed", error);
    return NextResponse.json({ error: "The enrollment action could not be completed." }, { status: 500, headers });
  }
}
