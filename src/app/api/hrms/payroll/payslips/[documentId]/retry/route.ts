import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { retryPayslip } from "@/lib/hrms/payslip-service";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, context: { params: Promise<{ documentId: string }> }) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  if (user.role !== "SUPER_ADMIN") return NextResponse.json({ error: "Super Admin access is required." }, { status: 403, headers });
  const { documentId } = await context.params;
  try { return NextResponse.json({ result: await retryPayslip(documentId, user.id) }, { headers }); }
  catch (error) { const code = error instanceof Error ? error.message : ""; return NextResponse.json({ error: code === "PAYSLIP_NOT_FOUND" ? "Payslip not found." : code === "PAYSLIP_RETRY_NOT_ALLOWED" ? "Only a failed payslip can be retried." : "Payslip retry failed. Check payroll eligibility." }, { status: code === "PAYSLIP_NOT_FOUND" ? 404 : 409, headers }); }
}
