import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canOperateOrder, createAndConfirmDirectDispatch } from "@/lib/warehouse-ops";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user || !["SUPER_ADMIN", "SALES_EXECUTIVE"].includes(user.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const input = body as { idempotencyKey?: string; items?: Array<{ salesOrderItemId: string; quantity: number }>; courierName?: string; trackingNumber?: string; notes?: string };
  if (typeof input.idempotencyKey !== "string" || input.idempotencyKey.length < 16 || input.idempotencyKey.length > 100 || !Array.isArray(input.items)) return NextResponse.json({ error: "A valid request key and dispatch items are required." }, { status: 400 });
  const order = await prisma.salesOrder.findUnique({ where: { id }, include: { customer: true } });
  if (!order || !canOperateOrder(user, order)) return NextResponse.json({ error: "Sales order not found." }, { status: 404 });
  try {
    const dispatch = await createAndConfirmDirectDispatch({ salesOrderId: id, actorId: user.id, idempotencyKey: input.idempotencyKey, items: input.items, courierName: input.courierName, trackingNumber: input.trackingNumber, notes: input.notes });
    return NextResponse.json(dispatch, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Dispatch failed." }, { status: 409 });
  }
}
