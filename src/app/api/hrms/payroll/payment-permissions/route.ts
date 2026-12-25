import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { grantPayrollPaymentPermission } from "@/lib/hrms/payroll-settlement";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const permissions = await prisma.payrollPaymentPermission.findMany({ include: { user: { select: { id: true, firstName: true, lastName: true, email: true, role: true, isActive: true } }, grantedBy: { select: { firstName: true, lastName: true } }, revokedBy: { select: { firstName: true, lastName: true } } }, orderBy: { grantedAt: "desc" }, take: 100 });
  const accounts = await prisma.user.findMany({ where: { role: "ACCOUNTS", isActive: true }, select: { id: true, firstName: true, lastName: true, email: true }, orderBy: [{ lastName: "asc" }, { firstName: "asc" }] });
  return NextResponse.json({ permissions, accounts }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.userId !== "string" || typeof body.reason !== "string" || body.reason.trim().length < 5 || body.reason.trim().length > 500) return NextResponse.json({ error: "Choose an Accounts user and provide a reason for access." }, { status: 400, headers });
  try { const permission = await grantPayrollPaymentPermission(body.userId, auth.id, body.reason.trim()); return NextResponse.json({ permission }, { status: 201, headers }); }
  catch (error) { return NextResponse.json({ error: error instanceof Error && error.message === "ACCOUNTS_USER_REQUIRED" ? "Choose an active user with the Accounts role." : "Could not grant payroll payment access." }, { status: 400, headers }); }
}
