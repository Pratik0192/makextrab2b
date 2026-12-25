import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest, consumeRateLimit } from "@/lib/auth";
import { getPayslipRegister, generatePayslip, generatePayslipsBulk } from "@/lib/hrms/payslip-service";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
async function admin(request: NextRequest) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user) return { response: NextResponse.json({ error: "Sign in required." }, { status: 401, headers }) };
  if (user.role !== "SUPER_ADMIN") return { response: NextResponse.json({ error: "Super Admin access is required." }, { status: 403, headers }) };
  return { user };
}
function statusFor(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (code === "PAYROLL_NOT_FOUND" || code === "PAYSLIP_ITEM_NOT_FOUND") return 404;
  if (code === "PAYSLIP_PAYROLL_NOT_FINALISED" || code === "PAYSLIP_SNAPSHOT_INCONSISTENT") return 409;
  if (code === "PAYSLIP_BULK_LIMIT") return 413;
  return 500;
}
function messageFor(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  const messages: Record<string, string> = { PAYROLL_NOT_FOUND: "Payroll preparation not found.", PAYSLIP_ITEM_NOT_FOUND: "Employee payroll item not found.", PAYSLIP_PAYROLL_NOT_FINALISED: "Payslips are available only after payroll is finalised.", PAYSLIP_SNAPSHOT_INCONSISTENT: "The finalised payroll amounts do not reconcile. Review this payroll before generating a payslip.", PAYSLIP_COMPANY_NAME_REQUIRED: "Configure a company name in Company Settings before generating payslips.", PAYSLIP_COMPANY_SETTINGS_MISSING: "Company Settings are unavailable.", PAYSLIP_BULK_LIMIT: "Bulk generation is limited to fewer than 200 payroll items per request." };
  return messages[code] ?? "Payslip generation failed. Check server logs for the internal error code.";
}
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await admin(request); if ("response" in auth) return auth.response;
  const { id } = await context.params;
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(request.nextUrl.searchParams.get("pageSize")) || 50));
  try { return NextResponse.json(await getPayslipRegister(id, page, pageSize), { headers }); }
  catch (error) { return NextResponse.json({ error: messageFor(error) }, { status: statusFor(error), headers }); }
}
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await admin(request); if ("response" in auth) return auth.response;
  const limit = consumeRateLimit(`payslip-generation:${auth.user.id}`, 12, 60 * 60 * 1000);
  if (!limit.allowed) return NextResponse.json({ error: "Payslip generation limit reached. Try again later." }, { status: 429, headers: { ...headers, "Retry-After": String(limit.retryAfterSeconds) } });
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || (body.action !== "generate" && body.action !== "bulk_generate")) return NextResponse.json({ error: "Choose an individual or bulk generation action." }, { status: 400, headers });
  if (body.action === "generate" && (typeof body.itemId !== "string" || !body.itemId)) return NextResponse.json({ error: "Choose an employee payroll item." }, { status: 400, headers });
  try {
    const result = body.action === "bulk_generate" ? await generatePayslipsBulk(id, auth.user.id) : await generatePayslip({ preparationId: id, itemId: body.itemId, actorId: auth.user.id });
    const failed = body.action === "bulk_generate" && "failed" in result && result.failed > 0;
    return NextResponse.json({ result }, { status: failed ? 207 : 200, headers });
  } catch (error) { return NextResponse.json({ error: messageFor(error) }, { status: statusFor(error), headers }); }
}
