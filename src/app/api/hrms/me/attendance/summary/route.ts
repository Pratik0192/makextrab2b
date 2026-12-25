import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const month = request.nextUrl.searchParams.get("month") || attendanceDateValue(new Date()).toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Choose a valid attendance month." }, { status: 400, headers });
  const [year, monthNumber] = month.split("-").map(Number);
  const period = new Date(Date.UTC(year, monthNumber - 1, 1));
  const item = await prisma.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: employee.id, month: period } }, select: { id: true, month: true, status: true, calculationStatus: true, blockingIssues: true, result: true, calculatedAt: true, reviewedAt: true, approvedAt: true, lockedAt: true } });
  return NextResponse.json({ month, item }, { headers });
}
