import { LeaveApplicationStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "Active employee profile not found." }, { status: 404, headers });
  const { id } = await params; const item = await prisma.leaveApplication.findFirst({ where: { id, employeeId: employee.id }, include: { leaveType: { select: { name: true, code: true, isPaid: true } }, supportingDocument: { select: { id: true, fileName: true } }, histories: { orderBy: { createdAt: "asc" }, select: { action: true, fromStatus: true, toStatus: true, reason: true, createdAt: true } }, ledgerEntries: { include: { leaveType: { select: { name: true, code: true } } } } } });
  if (!item) return NextResponse.json({ error: "Leave application not found." }, { status: 404, headers });
  return NextResponse.json({ item }, { headers });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsSelfService(request); if (isHrmsAuthFailure(auth)) return auth;
  const employee = await getOwnActiveEmployee(auth); if (!employee) return NextResponse.json({ error: "Active employee profile not found." }, { status: 404, headers });
  const { id } = await params; const body = await request.json().catch(() => null);
  if (!body || !["withdraw", "request-cancellation"].includes(body.action)) return NextResponse.json({ error: "Choose withdrawal or cancellation request." }, { status: 400, headers });
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (body.action === "request-cancellation" && (!reason || reason.length > 1000)) return NextResponse.json({ error: "A cancellation reason of up to 1,000 characters is required." }, { status: 400, headers });
  try {
    const item = await prisma.$transaction(async (tx) => {
      const application = await tx.leaveApplication.findFirst({ where: { id, employeeId: employee.id } });
      if (!application) throw new Error("Leave application not found.");
      if (body.action === "withdraw") {
        if (application.status !== LeaveApplicationStatus.PENDING) throw new Error("Only pending leave applications can be withdrawn.");
        const updated = await tx.leaveApplication.updateMany({ where: { id, employeeId: employee.id, status: LeaveApplicationStatus.PENDING }, data: { status: LeaveApplicationStatus.WITHDRAWN } });
        if (updated.count !== 1) throw new Error("The application changed. Refresh and try again.");
        await tx.leaveApplicationHistory.create({ data: { applicationId: id, actorId: auth.id, fromStatus: LeaveApplicationStatus.PENDING, toStatus: LeaveApplicationStatus.WITHDRAWN, action: "WITHDRAWN", reason: reason || null } });
      } else {
        if (application.status !== LeaveApplicationStatus.APPROVED) throw new Error("Only approved leave can be submitted for cancellation.");
        const updated = await tx.leaveApplication.updateMany({ where: { id, employeeId: employee.id, status: LeaveApplicationStatus.APPROVED }, data: { status: LeaveApplicationStatus.CANCELLATION_REQUESTED, cancellationReason: reason, cancellationRequestedAt: new Date() } });
        if (updated.count !== 1) throw new Error("The application changed. Refresh and try again.");
        await tx.leaveApplicationHistory.create({ data: { applicationId: id, actorId: auth.id, fromStatus: LeaveApplicationStatus.APPROVED, toStatus: LeaveApplicationStatus.CANCELLATION_REQUESTED, action: "CANCELLATION_REQUESTED", reason } });
      }
      return tx.leaveApplication.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item }, { headers });
  } catch (error) { const message = error instanceof Error ? error.message : "Could not update leave application."; return NextResponse.json({ error: message }, { status: message.includes("not found") ? 404 : 409, headers }); }
}
