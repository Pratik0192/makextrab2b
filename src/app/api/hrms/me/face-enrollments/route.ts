import { createHash } from "node:crypto";
import { FaceCaptureStep, FaceEnrollmentAuditAction, FaceEnrollmentStatus, EmployeeStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/auth";
import { deleteEncryptedHrmsBiometricAsset, downloadPrivateHrmsDocument, uploadEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { encryptBiometricBytes, faceProvidersConfigured, manualFaceReviewEnabled, rawCaptureRetentionDays, runConfiguredFaceChecks, toEmployeeFaceEnrollment, validateAndNormalizeFaceCapture } from "@/lib/hrms/face-enrollment";
import { decideFaceSubmissionStatus } from "@/lib/hrms/face-enrollment-policy";
import { isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";

const cacheHeaders = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const steps = Object.values(FaceCaptureStep);
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const employee = await prisma.employee.findFirst({
    where: { userId: auth.id, status: EmployeeStatus.ACTIVE, archivedAt: null, exit: null },
    select: { id: true, profilePhotoDocumentId: true, profilePhotoDocument: { select: { type: true } } },
  });
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers: cacheHeaders });
  if (!employee.profilePhotoDocumentId || employee.profilePhotoDocument?.type !== "PROFILE_PHOTO") return NextResponse.json({ error: "Ask your HR administrator to add your employee profile photo before face enrollment." }, { status: 409, headers: cacheHeaders });
  const items = await prisma.employeeFaceEnrollment.findMany({
    where: { employeeId: employee.id }, orderBy: { createdAt: "desc" }, take: 20,
    select: { id: true, employeeId: true, status: true, verificationStatus: true, verificationProvider: true, verificationScore: true, livenessStatus: true, livenessProvider: true, livenessScore: true, consentedAt: true, submittedAt: true, reenrollmentRequestedAt: true, reviewedAt: true, rejectionReason: true, revokedAt: true, revocationReason: true, createdAt: true, updatedAt: true, audit: { select: { action: true, reason: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 } },
  });
  return NextResponse.json({ profilePhotoUrl: `/api/hrms/documents/${employee.profilePhotoDocumentId}/content`, manualReviewEnabled: manualFaceReviewEnabled(), retentionDays: rawCaptureRetentionDays(), items: items.map(({ audit, id, status, verificationStatus, livenessStatus, consentedAt, submittedAt, reenrollmentRequestedAt, reviewedAt, rejectionReason, revokedAt, revocationReason, createdAt, updatedAt }) => ({ id, status, verificationStatus, livenessStatus, consentedAt, submittedAt, reenrollmentRequestedAt, reviewedAt, rejectionReason, revokedAt, revocationReason, createdAt, updatedAt, audit })) }, { headers: cacheHeaders });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const limit = consumeRateLimit(`hrms-face-enrollment:${auth.id}`, 3, 60 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Too many enrollment attempts. Please wait and try again later." }, { status: 429, headers: { ...cacheHeaders, "Retry-After": String(limit.retryAfterSeconds) } });
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > 13 * 1024 * 1024) return NextResponse.json({ error: "The enrollment images are too large. Retake them and try again." }, { status: 413, headers: cacheHeaders });
  const employee = await prisma.employee.findFirst({
    where: { userId: auth.id, status: EmployeeStatus.ACTIVE, archivedAt: null, exit: null },
    select: { id: true, profilePhotoDocumentId: true, profilePhotoDocument: { select: { id: true, type: true, providerFileId: true, fileName: true } } },
  });
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers: cacheHeaders });
  if (!employee.profilePhotoDocumentId || employee.profilePhotoDocument?.type !== "PROFILE_PHOTO") return NextResponse.json({ error: "Ask your HR administrator to add your employee profile photo before face enrollment." }, { status: 409, headers: cacheHeaders });
  const form = await request.formData().catch(() => null);
  if (!form || form.get("consent") !== "true") return NextResponse.json({ error: "Please review and accept the face enrollment notice before continuing." }, { status: 400, headers: cacheHeaders });
  const captures = new Map<FaceCaptureStep, File>();
  for (const step of steps) {
    const file = form.get(step);
    if (!(file instanceof File)) return NextResponse.json({ error: `The ${step.toLowerCase()} face capture is missing. Please complete all five steps.` }, { status: 400, headers: cacheHeaders });
    captures.set(step, file);
  }
  const active = await prisma.employeeFaceEnrollment.findFirst({ where: { employeeId: employee.id, status: { in: [FaceEnrollmentStatus.IN_PROGRESS, FaceEnrollmentStatus.PENDING_VERIFICATION, FaceEnrollmentStatus.PENDING_APPROVAL, FaceEnrollmentStatus.APPROVED] } }, select: { id: true, status: true } });
  if (active) return NextResponse.json({ error: active.status === FaceEnrollmentStatus.APPROVED ? "Your face enrollment is already approved. Ask a Super Admin to request re-enrollment." : "An enrollment is already in progress or awaiting review." }, { status: 409, headers: cacheHeaders });

  let normalized: Array<{ step: FaceCaptureStep; bytes: Buffer; mimeType: "image/jpeg" }>;
  try {
    normalized = await Promise.all([...captures.entries()].map(async ([step, file]) => ({ step, ...(await validateAndNormalizeFaceCapture(file)) })));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "One of the face captures is invalid." }, { status: 400, headers: cacheHeaders });
  }
  const uniqueImages = new Set(normalized.map(({ bytes }) => createHash("sha256").update(bytes).digest("hex")));
  if (uniqueImages.size !== steps.length) return NextResponse.json({ error: "Each face position needs a new capture. Please retake the enrollment." }, { status: 400, headers: cacheHeaders });
  let checks;
  try {
    const referencePhoto = faceProvidersConfigured() ? await downloadPrivateHrmsDocument(employee.profilePhotoDocument!.providerFileId, employee.profilePhotoDocument!.fileName.split(".").pop() || "jpg") : Buffer.alloc(0);
    checks = await runConfiguredFaceChecks({ captures: Object.fromEntries(normalized.map(({ step, bytes }) => [step, bytes])) as Record<FaceCaptureStep, Buffer>, referencePhoto });
  } catch {
    return NextResponse.json({ error: "Face verification is temporarily unavailable. Your enrollment was not submitted." }, { status: 503, headers: cacheHeaders });
  }
  const canReviewManually = manualFaceReviewEnabled();
  const status = decideFaceSubmissionStatus(checks.verificationStatus, checks.livenessStatus, canReviewManually) as FaceEnrollmentStatus;
  const uploaded: string[] = [];
  try {
    const assets = [] as { step: FaceCaptureStep; providerFileId: string; mimeType: string; bytes: number }[];
    for (const { step, bytes, mimeType } of normalized) {
      const providerFileId = await uploadEncryptedHrmsBiometricAsset(encryptBiometricBytes(bytes));
      uploaded.push(providerFileId);
      assets.push({ step, providerFileId, mimeType, bytes: bytes.length });
    }
    const now = new Date();
    const enrollment = await prisma.$transaction(async (tx) => {
      const item = await tx.employeeFaceEnrollment.create({ data: {
        employeeId: employee.id, status, activeEmployeeEnrollmentId: status === FaceEnrollmentStatus.PENDING_APPROVAL || status === FaceEnrollmentStatus.PENDING_VERIFICATION ? employee.id : null, verificationStatus: checks.verificationStatus, verificationProvider: checks.verificationProvider, verificationScore: checks.verificationScore,
        livenessStatus: checks.livenessStatus, livenessProvider: checks.livenessProvider, livenessScore: checks.livenessScore,
        consentedAt: now, submittedAt: now, retentionUntil: new Date(now.getTime() + rawCaptureRetentionDays() * 24 * 60 * 60 * 1000),
        captures: { create: assets },
      }, select: { id: true, employeeId: true, status: true, verificationStatus: true, verificationProvider: true, verificationScore: true, livenessStatus: true, livenessProvider: true, livenessScore: true, consentedAt: true, submittedAt: true, reenrollmentRequestedAt: true, reviewedAt: true, rejectionReason: true, revokedAt: true, revocationReason: true, createdAt: true, updatedAt: true } });
      await tx.faceEnrollmentAudit.create({ data: { enrollmentId: item.id, actorId: auth.id, action: FaceEnrollmentAuditAction.SUBMITTED, details: { captureCount: assets.length, verificationStatus: checks.verificationStatus, livenessStatus: checks.livenessStatus } } });
      return item;
    });
    const message = status === FaceEnrollmentStatus.PENDING_APPROVAL
      ? "Enrollment submitted and is awaiting Super Admin review."
      : checks.verificationStatus === "FAILED" || checks.livenessStatus === "FAILED"
        ? "A face verification check did not pass. The enrollment is not approved and needs Super Admin review."
        : "Enrollment captured. Identity and liveness verification are not configured yet, so this enrollment is waiting for verification.";
    return NextResponse.json({ item: toEmployeeFaceEnrollment(enrollment), message }, { status: 201, headers: cacheHeaders });
  } catch (error) {
    await Promise.all(uploaded.map((id) => deleteEncryptedHrmsBiometricAsset(id).catch(() => undefined)));
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") return NextResponse.json({ error: "An enrollment has already been submitted. Refresh the page to see its status." }, { status: 409, headers: cacheHeaders });
    console.error("HRMS face enrollment submission failed", error);
    return NextResponse.json({ error: "The face enrollment could not be saved. Please try again." }, { status: 500, headers: cacheHeaders });
  }
}
