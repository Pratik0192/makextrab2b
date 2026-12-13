import { FaceCalibrationAuditAction, FaceCalibrationSessionStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const { sessionId } = await params;
  const session = await prisma.faceCalibrationSession.findUnique({ where: { id: sessionId }, select: { id: true, status: true, approvedThreshold: true } });
  if (!session) return NextResponse.json({ error: "Calibration session not found." }, { status: 404, headers });
  if (session.status !== FaceCalibrationSessionStatus.APPROVED_PENDING_CONFIGURATION || session.approvedThreshold === null) return NextResponse.json({ error: "Approve a supported candidate before configuration verification." }, { status: 409, headers });
  const raw = process.env.HRMS_SFACE_COSINE_THRESHOLD;
  const current = raw?.trim() ? Number(raw) : Number.NaN;
  const matches = Number.isFinite(current) && current >= -1 && current <= 1 && current === session.approvedThreshold;
  if (!matches) return NextResponse.json({ verified: false, status: "CONFIGURATION_MISMATCH", message: "The running configuration does not match the approved candidate. Attendance remains governed by its existing fail-closed configuration check." }, { status: 409, headers });
  await prisma.$transaction(async (tx) => {
    const previousActive = await tx.faceCalibrationSession.findMany({ where: { status: FaceCalibrationSessionStatus.ACTIVE, id: { not: sessionId } }, select: { id: true } });
    if (previousActive.length) {
      await tx.faceCalibrationSession.updateMany({ where: { id: { in: previousActive.map((item) => item.id) }, status: FaceCalibrationSessionStatus.ACTIVE }, data: { status: FaceCalibrationSessionStatus.CLOSED } });
      await tx.faceCalibrationAudit.createMany({ data: previousActive.map((item) => ({ sessionId: item.id, actorId: auth.id, action: FaceCalibrationAuditAction.SESSION_CLOSED, details: { reason: "SUPERSEDED_BY_NEWER_VERIFIED_CONFIGURATION" } })) });
    }
    const updated = await tx.faceCalibrationSession.updateMany({ where: { id: sessionId, status: FaceCalibrationSessionStatus.APPROVED_PENDING_CONFIGURATION, approvedThreshold: session.approvedThreshold }, data: { status: FaceCalibrationSessionStatus.ACTIVE, configurationVerifiedById: auth.id, configurationVerifiedAt: new Date() } });
    if (updated.count !== 1) throw new Error("CALIBRATION_CHANGED");
    await tx.faceCalibrationAudit.create({ data: { sessionId, actorId: auth.id, action: FaceCalibrationAuditAction.CONFIGURATION_VERIFIED, details: { matchedApprovedConfiguration: true } } });
  });
  return NextResponse.json({ verified: true, status: FaceCalibrationSessionStatus.ACTIVE }, { headers });
}
