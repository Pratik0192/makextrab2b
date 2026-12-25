import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };

export async function GET(request: NextRequest, context: { params: Promise<{ employeeId: string }> }) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const { employeeId } = await context.params;
  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page")) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(request.nextUrl.searchParams.get("pageSize")) || 50));
  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, employeeCode: true, firstName: true, lastName: true } });
  if (!employee) return NextResponse.json({ error: "Employee not found." }, { status: 404, headers });
  const where = { employeeId, preparation: { finalisedAt: { not: null } } };
  const [total, items] = await Promise.all([prisma.payrollItem.count({ where }), prisma.payrollItem.findMany({ where, include: { preparation: { select: { id: true, month: true, status: true, finalisedAt: true, finalisedById: true } }, payments: { include: { reversal: true } } }, orderBy: { preparation: { month: "desc" } }, skip: (page - 1) * pageSize, take: pageSize })]);
  const history = items.map((item) => {
    const paid = item.payments.reduce((sum, payment) => sum.plus(payment.amount.minus(payment.reversal?.amount ?? 0)), new Prisma.Decimal(0));
    return { id: item.id, preparation: item.preparation, finalisedSnapshot: item.finalisedSnapshot, finalisedPayableSalary: item.finalisedPayableSalary, effectivePaidAmount: paid.toDecimalPlaces(2).toFixed(2), outstandingAmount: (item.finalisedPayableSalary ?? paid).minus(paid).toDecimalPlaces(2).toFixed(2), paymentStatus: item.paymentStatus, payments: item.payments };
  });
  return NextResponse.json({ employee, history, pagination: { page, pageSize, total, pages: Math.max(1, Math.ceil(total / pageSize)) } }, { headers });
}
