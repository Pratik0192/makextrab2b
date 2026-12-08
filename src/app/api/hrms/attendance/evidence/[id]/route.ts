import { AttendanceEventType } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { downloadEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { decryptBiometricBytes } from "@/lib/hrms/biometric-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await context.params;
  const evidence = await prisma.attendanceEvidence.findUnique({ where: { id }, select: { id: true, employeeId: true, eventId: true, providerFileId: true, type: true } });
  if (!evidence) return NextResponse.json({ error: "Attendance evidence not found." }, { status: 404 });
  try {
    const encrypted = await downloadEncryptedHrmsBiometricAsset(evidence.providerFileId);
    const bytes = decryptBiometricBytes(encrypted);
    await prisma.attendanceEvent.create({ data: { employeeId: evidence.employeeId, attendanceId: null, actorId: auth.id, eventType: AttendanceEventType.EVIDENCE_VIEWED, details: { evidenceId: evidence.id, sourceEventId: evidence.eventId, type: evidence.type } } });
    return new NextResponse(new Uint8Array(bytes), { headers: { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline; filename=attendance-evidence.jpg" } });
  } catch {
    return NextResponse.json({ error: "Attendance evidence is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
