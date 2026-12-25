import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { canRecordPayrollPayments } from "@/lib/hrms/payroll-settlement";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  if (!(await canRecordPayrollPayments(user.id, user.role))) return NextResponse.json({ error: "Explicit payroll payment permission is required." }, { status: 403, headers });
  const runs = await prisma.payrollPreparation.findMany({ where: { status: { in: ["FINALISED", "PAID"] } }, orderBy: { month: "desc" }, take: 24, select: { id: true, month: true, status: true, finalisedAt: true, totalFinalisedPayable: true, totalEffectivePaid: true, totalOutstanding: true, totalReversed: true } });
  return NextResponse.json({ runs }, { headers });
}
