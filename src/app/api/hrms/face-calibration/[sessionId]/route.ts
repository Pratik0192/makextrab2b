import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const { sessionId } = await params;
  const session = await prisma.faceCalibrationSession.findUnique({ where: { id: sessionId }, select: { id: true, title: true, status: true, methodologyVersion: true, datasetVersion: true, qualityStatus: true, report: true, recommendedThreshold: true, approvedThreshold: true, previousThreshold: true, approvedAt: true, configurationVerifiedAt: true, analyzedAt: true, datasetClosedAt: true, createdAt: true, participants: { select: { participantNumber: true, consentedAt: true, withdrawnAt: true, samples: { select: { kind: true, status: true, failureCode: true, deviceCategory: true, lightingCategory: true } } } }, _count: { select: { comparisons: true } } } });
  if (!session) return NextResponse.json({ error: "Calibration session not found." }, { status: 404, headers });
  return NextResponse.json({ session }, { headers });
}
