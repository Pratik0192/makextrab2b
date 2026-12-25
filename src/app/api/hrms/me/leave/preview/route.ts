import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { buildEmployeeContributions, dateKey } from "@/lib/hrms/leave-service";
import { leaveDateRange, parseLeaveDate } from "@/lib/hrms/leave";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "Active employee profile not found." }, { status: 404, headers });
  const body = await request.json().catch(() => null);
  const startDate = parseLeaveDate(body?.startDate); const endDate = parseLeaveDate(body?.endDate); const halfDayDate = body?.halfDayDate ? parseLeaveDate(body.halfDayDate) : null;
  if (!startDate || !endDate || endDate < startDate) return NextResponse.json({ error: "Choose a valid date range." }, { status: 400, headers });
  if (body?.halfDayDate && (!halfDayDate || halfDayDate < startDate || halfDayDate > endDate)) return NextResponse.json({ error: "Half-day date must fall inside the requested range." }, { status: 400, headers });
  const leaveType = await prisma.leaveType.findFirst({ where: { id: body?.leaveTypeId, isActive: true }, select: { id: true, name: true, isPaid: true, allowsHalfDay: true, applicableEmploymentTypes: true } });
  if (!leaveType) return NextResponse.json({ error: "This leave type is unavailable." }, { status: 400, headers });
  if (halfDayDate && !leaveType.allowsHalfDay) return NextResponse.json({ error: "Half-day leave is not allowed for this leave type." }, { status: 400, headers });
  if (halfDayDate && body?.halfDaySession !== "MORNING" && body?.halfDaySession !== "AFTERNOON") return NextResponse.json({ error: "Choose a morning or afternoon session." }, { status: 400, headers });
  try {
    const policy = await prisma.leavePolicy.findUnique({ where: { id: "default" } });
    const contributions = await buildEmployeeContributions(prisma, employee.id, startDate, endDate, halfDayDate, { includeWeeklyOffs: policy?.includeWeeklyOffs ?? null, includePublicHolidays: policy?.includePublicHolidays ?? null }, leaveType.applicableEmploymentTypes);
    if (!contributions.length) return NextResponse.json({ error: "The selected range contains no eligible leave days." }, { status: 400, headers });
    const calendarDays = leaveDateRange(startDate, endDate);
    return NextResponse.json({ startDate, endDate, days: contributions.reduce((sum, item) => sum + item.days, 0), contributions, excludedDates: calendarDays.filter((date) => !contributions.some((item) => item.date === date)), isPaid: leaveType.isPaid, leaveType: leaveType.name, policy: { allocationPeriod: policy?.allocationPeriod ?? null, minimumNoticeDays: Math.max(policy?.minimumNoticeDays ?? 0, 0), maximumConsecutiveDays: policy?.maximumConsecutiveDays ?? null }, employeeToday: dateKey(new Date()) }, { headers });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not calculate leave duration." }, { status: 400, headers }); }
}
