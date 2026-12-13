import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ items: [] }, { headers });
  const items = await prisma.faceCalibrationParticipant.findMany({ where: { employeeId: employee.id, session: { status: "COLLECTING" } }, select: { id: true, participantNumber: true, consentedAt: true, withdrawnAt: true, samples: { select: { kind: true, status: true, deviceCategory: true, lightingCategory: true } }, session: { select: { id: true, title: true, status: true } } }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ items }, { headers });
}
