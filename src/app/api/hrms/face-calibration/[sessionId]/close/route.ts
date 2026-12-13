import { FaceCalibrationAuditAction, FaceCalibrationSessionStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { prisma } from "@/lib/prisma";
import { deleteEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const { sessionId } = await params;
  const session = await prisma.faceCalibrationSession.findUnique({ where: { id: sessionId }, select: { id: true, status: true, datasetClosedAt: true, samples: { select: { providerFileId: true } } } });
  if (!session) return NextResponse.json({ error: "Calibration session not found." }, { status: 404, headers });
  if (session.datasetClosedAt) return NextResponse.json({ closed: true, activeThresholdRecordRetained: session.status === FaceCalibrationSessionStatus.ACTIVE }, { headers });
  if (session.status === FaceCalibrationSessionStatus.CLOSED) return NextResponse.json({ closed: true }, { headers });
  const cleanup = await Promise.allSettled(session.samples.flatMap((sample) => sample.providerFileId ? [deleteEncryptedHrmsBiometricAsset(sample.providerFileId)] : []));
  if (cleanup.some((result) => result.status === "rejected")) return NextResponse.json({ error: "Some private images could not be deleted. No database samples were removed; retry cleanup." }, { status: 502, headers });
  await prisma.$transaction(async (tx) => {
    await tx.faceCalibrationComparison.deleteMany({ where: { sessionId } });
    await tx.faceCalibrationSample.deleteMany({ where: { sessionId } });
    await tx.faceCalibrationParticipant.updateMany({ where: { sessionId }, data: { withdrawnAt: new Date(), consentedAt: null, consentPurposeVersion: null } });
    await tx.faceCalibrationSession.update({ where: { id: sessionId }, data: { ...(session.status === FaceCalibrationSessionStatus.ACTIVE ? {} : { status: FaceCalibrationSessionStatus.CLOSED, qualityStatus: "CLOSED_DATASET_REMOVED" }), datasetClosedAt: new Date() } });
    await tx.faceCalibrationAudit.create({ data: { sessionId, actorId: auth.id, action: FaceCalibrationAuditAction.SESSION_CLOSED, details: { deletedSampleCount: session.samples.length, activeThresholdRecordRetained: session.status === FaceCalibrationSessionStatus.ACTIVE, aggregateReportRetained: true } } });
  });
  return NextResponse.json({ closed: true, activeThresholdRecordRetained: session.status === FaceCalibrationSessionStatus.ACTIVE, cleanupPending: false }, { headers });
}
