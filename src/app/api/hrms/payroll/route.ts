import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { createPayrollPreparation } from "@/lib/hrms/payroll-service";
import { currentPayrollConfiguration, payrollMonth } from "@/lib/hrms/payroll";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  try {
    const month = request.nextUrl.searchParams.get("month");
    const where = month ? { month: payrollMonth(month).start } : {};
    const items = await prisma.payrollPreparation.findMany({ where, orderBy: { month: "desc" }, take: 24, select: { id: true, month: true, status: true, totalEligibleEmployees: true, totalCalculatedEmployees: true, totalExceptionEmployees: true, totalReviewedEmployees: true, totalApprovedEmployees: true, totalEarnedFixedSalary: true, totalAdditionalEarnings: true, totalAdditionalDeductions: true, totalCalculatedNetSalary: true, calculationVersion: true, calculatedAt: true, reviewedAt: true, approvedAt: true, createdAt: true, updatedAt: true } });
    let configuration: { monthlyFixedSalary: number | null; salaryDivisor: number | null; salaryDivisorPolicy: string; currency: string; issues: string[] };
    try { const config = currentPayrollConfiguration(); configuration = { monthlyFixedSalary: config.monthlyFixedSalary, salaryDivisor: null, salaryDivisorPolicy: config.salaryPolicyVersion, currency: "INR", issues: config.blockers }; }
    catch (error) { configuration = { monthlyFixedSalary: null, salaryDivisor: null, salaryDivisorPolicy: "MONTHLY_CALENDAR_WEEKLY_OFFS_V1", currency: "INR", issues: [error instanceof Error ? error.message : "Payroll configuration is invalid."] }; }
    return NextResponse.json({ items, configuration }, { headers });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load payroll preparations." }, { status: 503, headers }); }
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.month !== "string") return NextResponse.json({ error: "Choose a payroll month." }, { status: 400, headers });
  try {
    const result = await createPayrollPreparation(body.month, auth.id);
    return NextResponse.json({ item: result.item, created: result.created }, { status: result.created ? 201 : 200, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create payroll preparation.";
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      const period = payrollMonth(body.month);
      const item = await prisma.payrollPreparation.findUnique({ where: { month: period.start } });
      if (item) return NextResponse.json({ item, created: false }, { headers });
      return NextResponse.json({ error: "A payroll preparation already exists for that month." }, { status: 409, headers });
    }
    return NextResponse.json({ error: message }, { status: message.includes("future") ? 400 : 503, headers });
  }
}
