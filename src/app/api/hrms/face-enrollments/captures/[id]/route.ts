import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { downloadEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { decryptBiometricBytes } from "@/lib/hrms/face-enrollment";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" };
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const { id } = await params;
  const capture = await prisma.employeeFaceCapture.findUnique({ where: { id }, select: { id: true, providerFileId: true, mimeType: true, enrollmentId: true, enrollment: { select: { status: true, retentionUntil: true, employee: { select: { profilePhotoDocumentId: true } } } } } });
  if (!capture || capture.enrollment.retentionUntil && capture.enrollment.retentionUntil <= new Date()) return NextResponse.json({ error: "Enrollment evidence is no longer available." }, { status: 404, headers });
  try {
    const bytes = decryptBiometricBytes(await downloadEncryptedHrmsBiometricAsset(capture.providerFileId));
    await prisma.faceEnrollmentAudit.create({ data: { enrollmentId: capture.enrollmentId, actorId: auth.id, action: "EVIDENCE_VIEWED", details: { captureId: capture.id } } });
    return new NextResponse(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": capture.mimeType, "Content-Length": String(bytes.length), "Content-Disposition": "inline; filename=face-capture.jpg" } });
  } catch {
    return NextResponse.json({ error: "Enrollment evidence is temporarily unavailable." }, { status: 502, headers });
  }
}
