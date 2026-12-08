import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const items = await prisma.attendanceCorrectionRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 200, select: { id: true, attendanceDate: true, requestedCheckInAt: true, requestedCheckOutAt: true, previousCheckInAt: true, previousCheckOutAt: true, reason: true, createdAt: true, employee: { select: { employeeCode: true, firstName: true, lastName: true } } } });
  return NextResponse.json({ items }, { headers });
}
