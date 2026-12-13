import { FaceCalibrationAuditAction, FaceCalibrationSessionStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { verifyPassword } from "@/lib/password";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/auth";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const limit = consumeRateLimit(`hrms-calibration-approve:${auth.id}`, 3, 60 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "Approval attempts are temporarily limited." }, { status: 429, headers });
  const body = await request.json().catch(() => null);
  if (body?.confirm !== true || typeof body?.password !== "string" || !body.password || body.password.length > 128) return NextResponse.json({ error: "Explicit confirmation and your current password are required." }, { status: 400, headers });
  const user = await prisma.user.findUnique({ where: { id: auth.id }, select: { passwordHash: true, role: true, isActive: true } });
  if (!user || !user.isActive || user.role !== "SUPER_ADMIN" || !(await verifyPassword(body.password, user.passwordHash))) return NextResponse.json({ error: "Reauthentication failed." }, { status: 401, headers });
  const { sessionId } = await params;
  const session = await prisma.faceCalibrationSession.findUnique({ where: { id: sessionId }, select: { id: true, status: true, qualityStatus: true, recommendedThreshold: true, methodologyVersion: true, datasetVersion: true } });
  if (!session) return NextResponse.json({ error: "Calibration session not found." }, { status: 404, headers });
  if (session.status !== FaceCalibrationSessionStatus.ANALYZED || session.qualityStatus !== "PROVISIONAL_RECOMMENDATION_AVAILABLE" || session.recommendedThreshold === null || !Number.isFinite(session.recommendedThreshold)) return NextResponse.json({ error: "This session does not have a supported provisional recommendation." }, { status: 409, headers });
  const configured = process.env.HRMS_SFACE_COSINE_THRESHOLD;
  const previous = configured?.trim() ? Number(configured) : null;
  await prisma.$transaction(async (tx) => {
    const updated = await tx.faceCalibrationSession.updateMany({ where: { id: sessionId, status: FaceCalibrationSessionStatus.ANALYZED, recommendedThreshold: session.recommendedThreshold }, data: { status: FaceCalibrationSessionStatus.APPROVED_PENDING_CONFIGURATION, approvedThreshold: session.recommendedThreshold, previousThreshold: previous !== null && Number.isFinite(previous) && previous >= -1 && previous <= 1 ? previous : null, approvedById: auth.id, approvedAt: new Date() } });
    if (updated.count !== 1) throw new Error("CALIBRATION_CHANGED");
    await tx.faceCalibrationAudit.create({ data: { sessionId, actorId: auth.id, action: FaceCalibrationAuditAction.THRESHOLD_APPROVED, details: { sessionId, previousThreshold: previous !== null && Number.isFinite(previous) && previous >= -1 && previous <= 1 ? previous : null, approvedThreshold: session.recommendedThreshold, approvedByUserId: auth.id, methodologyVersion: session.methodologyVersion, datasetVersion: session.datasetVersion, requiresOperatorConfiguration: true } } });
  });
  return NextResponse.json({ approved: true, status: FaceCalibrationSessionStatus.APPROVED_PENDING_CONFIGURATION, operatorConfigurationValue: session.recommendedThreshold }, { headers });
}
