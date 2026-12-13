import { FaceCalibrationAuditAction, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { deleteEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, { params }: { params: Promise<{ participantId: string }> }) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "An active employee account is required." }, { status: 403, headers });
  const { participantId } = await params;
  const participant = await prisma.faceCalibrationParticipant.findFirst({ where: { id: participantId, employeeId: employee.id }, select: { id: true, sessionId: true, withdrawnAt: true, session: { select: { status: true, datasetClosedAt: true } }, samples: { select: { id: true, providerFileId: true } } } });
  if (!participant) return NextResponse.json({ error: "Calibration invitation not found." }, { status: 404, headers });
  if (participant.session.datasetClosedAt || !["COLLECTING", "ANALYZED", "ACTIVE"].includes(participant.session.status)) return NextResponse.json({ error: "This calibration session is closed to changes." }, { status: 409, headers });
  await prisma.$transaction(async (tx) => {
    await tx.faceCalibrationComparison.deleteMany({ where: { sessionId: participant.sessionId, OR: [{ sampleA: { participantId } }, { sampleB: { participantId } }] } });
    await tx.faceCalibrationParticipant.update({ where: { id: participantId }, data: { withdrawnAt: new Date(), consentedAt: null, consentPurposeVersion: null } });
    if (participant.session.status !== "ACTIVE") await tx.faceCalibrationSession.update({ where: { id: participant.sessionId }, data: { status: "COLLECTING", report: Prisma.DbNull, qualityStatus: null, recommendedThreshold: null, analyzedAt: null } });
  });
  const cleanup = await Promise.allSettled(participant.samples.flatMap((sample) => sample.providerFileId ? [deleteEncryptedHrmsBiometricAsset(sample.providerFileId)] : []));
  const cleanupPending = cleanup.some((result) => result.status === "rejected");
  await prisma.$transaction(async (tx) => {
    if (!cleanupPending) await tx.faceCalibrationSample.deleteMany({ where: { participantId } });
    await tx.faceCalibrationAudit.create({ data: { sessionId: participant.sessionId, participantId, actorId: auth.id, action: FaceCalibrationAuditAction.CONSENT_WITHDRAWN, details: { removedSampleCount: cleanupPending ? 0 : participant.samples.length, cleanupPending } } });
  });
  return NextResponse.json({ withdrawn: true, cleanupPending }, { status: cleanupPending ? 202 : 200, headers });
}
