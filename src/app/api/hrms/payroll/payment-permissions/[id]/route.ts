import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (body?.action !== "revoke" || typeof body.reason !== "string" || body.reason.trim().length < 5 || body.reason.length > 500) return NextResponse.json({ error: "Provide a revocation reason." }, { status: 400 });
  const result = await prisma.payrollPaymentPermission.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: body.reason.trim(), revokedById: auth.id } });
  if (!result.count) return NextResponse.json({ error: "Active permission not found." }, { status: 404 });
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
