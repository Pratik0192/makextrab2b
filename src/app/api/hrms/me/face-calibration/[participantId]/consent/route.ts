import { FaceCalibrationAuditAction, FaceEnrollmentStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { consumeRateLimit } from "@/lib/auth";
import { downloadPrivateHrmsDocument, uploadEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { encryptBiometricBytes, fingerprintCalibrationImage } from "@/lib/hrms/biometric-crypto";
import { hasExplicitCalibrationConsent } from "@/lib/hrms/face-calibration-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, { params }: { params: Promise<{ participantId: string }> }) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const consentBody = await request.json().catch(() => null);
  if (!hasExplicitCalibrationConsent(consentBody?.consent, consentBody?.purposeVersion)) return NextResponse.json({ error: "Explicit calibration-purpose consent is required." }, { status: 400, headers });
  const limit = consumeRateLimit(`hrms-calibration-consent:${auth.id}`, 4, 60 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "Please try again later." }, { status: 429, headers });
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "An active employee account is required." }, { status: 403, headers });
  const { participantId } = await params;
  const participant = await prisma.faceCalibrationParticipant.findFirst({ where: { id: participantId, employeeId: employee.id, withdrawnAt: null, consentedAt: null, session: { status: "COLLECTING" } }, select: { id: true, sessionId: true, employee: { select: { profilePhotoDocumentId: true, profilePhotoDocument: { select: { id: true, type: true, providerFileId: true, fileName: true } }, faceEnrollments: { where: { status: FaceEnrollmentStatus.APPROVED, activeEmployeeEnrollmentId: employee.id }, select: { approvedProfilePhotoDocumentId: true }, take: 1 } } } } });
  if (!participant) return NextResponse.json({ error: "This calibration invitation is unavailable or already answered." }, { status: 404, headers });
  const profile = participant.employee.profilePhotoDocument;
  if (!profile || profile.type !== "PROFILE_PHOTO" || profile.id !== participant.employee.profilePhotoDocumentId || participant.employee.faceEnrollments[0]?.approvedProfilePhotoDocumentId !== profile.id) return NextResponse.json({ error: "A current approved profile photo is required before calibration consent." }, { status: 409, headers });
  let providerFileId: string | undefined;
  let sourceBytes: Buffer | undefined;
  try {
    sourceBytes = await downloadPrivateHrmsDocument(profile.providerFileId, profile.fileName.split(".").pop() || "jpg");
    const fingerprint = fingerprintCalibrationImage(participant.sessionId, sourceBytes);
    const encrypted = encryptBiometricBytes(sourceBytes);
    try { providerFileId = await uploadEncryptedHrmsBiometricAsset(encrypted); }
    finally { encrypted.fill(0); }
    sourceBytes.fill(0);
    await prisma.$transaction(async (tx) => {
      const changed = await tx.faceCalibrationParticipant.updateMany({ where: { id: participantId, employeeId: employee.id, consentedAt: null, withdrawnAt: null, session: { status: "COLLECTING" } }, data: { consentedAt: new Date(), consentPurposeVersion: "calibration-consent-v1" } });
      if (changed.count !== 1) throw new Error("CONSENT_STATE_CHANGED");
      await tx.faceCalibrationSample.create({ data: { sessionId: (await tx.faceCalibrationParticipant.findUniqueOrThrow({ where: { id: participantId }, select: { sessionId: true } })).sessionId, participantId, kind: "APPROVED_REFERENCE", providerFileId, sourceDocumentId: profile.id, fingerprint } });
      await tx.faceCalibrationAudit.create({ data: { sessionId: (await tx.faceCalibrationParticipant.findUniqueOrThrow({ where: { id: participantId }, select: { sessionId: true } })).sessionId, participantId, action: FaceCalibrationAuditAction.CONSENT_GRANTED, details: { purposeVersion: "calibration-consent-v1", referenceCaptured: true } } });
    });
    return NextResponse.json({ consented: true }, { status: 201, headers });
  } catch (error) {
    sourceBytes?.fill(0);
    if (providerFileId) await import("@/lib/cloudinary").then(({ deleteEncryptedHrmsBiometricAsset }) => deleteEncryptedHrmsBiometricAsset(providerFileId!).catch(() => undefined));
    if (error instanceof Error && error.message === "CONSENT_STATE_CHANGED") return NextResponse.json({ error: "The invitation changed. Refresh and try again." }, { status: 409, headers });
    console.error("HRMS face calibration consent could not be recorded");
    return NextResponse.json({ error: "Consent could not be recorded. Please contact HR." }, { status: 500, headers });
  }
}
