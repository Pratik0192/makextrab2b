import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { setPayslipPublication } from "@/lib/hrms/payslip-service";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function PATCH(request: NextRequest, context: { params: Promise<{ documentId: string }> }) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers });
  if (user.role !== "SUPER_ADMIN") return NextResponse.json({ error: "Super Admin access is required." }, { status: 403, headers });
  const { documentId } = await context.params;
  const body = await request.json().catch(() => null);
  if (typeof body?.publish !== "boolean" || typeof body.reason !== "string" || body.reason.trim().length < 5 || body.reason.trim().length > 1000) return NextResponse.json({ error: "Provide a publication action and a reason of 5 to 1,000 characters." }, { status: 400, headers });
  try { return NextResponse.json({ document: await setPayslipPublication(documentId, user.id, body.publish, body.reason.trim()) }, { headers }); }
  catch (error) { const code = error instanceof Error ? error.message : ""; return NextResponse.json({ error: code === "PAYSLIP_NOT_FOUND" ? "Payslip not found." : "Only a generated payslip can be published." }, { status: code === "PAYSLIP_NOT_FOUND" ? 404 : 409, headers }); }
}
