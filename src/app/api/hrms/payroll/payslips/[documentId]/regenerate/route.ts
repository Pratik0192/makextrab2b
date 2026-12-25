import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { generatePayslip } from "@/lib/hrms/payslip-service";
import { prisma } from "@/lib/prisma";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, context: { params: Promise<{ documentId: string }> }) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  if (user.role !== "SUPER_ADMIN") return NextResponse.json({ error: "Super Admin access is required." }, { status: 403, headers });
  const { documentId } = await context.params;
  const body = await request.json().catch(() => null);
  if (typeof body?.reason !== "string" || body.reason.trim().length < 10 || body.reason.trim().length > 1000) return NextResponse.json({ error: "Enter a regeneration reason of 10 to 1,000 characters." }, { status: 400, headers });
  const current = await prisma.payslipDocument.findUnique({ where: { id: documentId }, select: { preparationId: true, payrollItemId: true } });
  if (!current) return NextResponse.json({ error: "Payslip not found." }, { status: 404, headers });
  try { const result = await generatePayslip({ preparationId: current.preparationId, itemId: current.payrollItemId, actorId: user.id, force: true, reason: body.reason.trim() }); return NextResponse.json({ result }, { headers }); }
  catch { return NextResponse.json({ error: "Payslip regeneration failed. Check payroll eligibility and server logs." }, { status: 409, headers }); }
}
