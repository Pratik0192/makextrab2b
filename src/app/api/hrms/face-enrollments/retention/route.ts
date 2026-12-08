import { FaceEnrollmentAuditAction } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { deleteEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  const secret = process.env.HRMS_FACE_RETENTION_CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  const systemRun = Boolean(secret && supplied && Buffer.byteLength(secret) === Buffer.byteLength(supplied) && timingSafeEqual(Buffer.from(secret), Buffer.from(supplied)));
  let actorId: string | null = null;
  if (!systemRun) {
    const auth = await requireHrmsAdmin(request);
    if (isHrmsAuthFailure(auth)) return auth;
    actorId = auth.id;
  }
  const expired = await prisma.employeeFaceCapture.findMany({ where: { enrollment: { retentionUntil: { lte: new Date() }, status: { not: "IN_PROGRESS" } } }, select: { id: true, providerFileId: true, enrollmentId: true }, take: 500 });
  let deleted = 0;
  for (const capture of expired) {
    try {
      await deleteEncryptedHrmsBiometricAsset(capture.providerFileId);
      await prisma.$transaction(async (tx) => {
        await tx.employeeFaceCapture.delete({ where: { id: capture.id } });
        await tx.faceEnrollmentAudit.create({ data: { enrollmentId: capture.enrollmentId, actorId, action: FaceEnrollmentAuditAction.RAW_DATA_DELETED, details: { captureId: capture.id, source: systemRun ? "scheduled-retention" : "admin" } } });
      });
      deleted++;
    } catch (error) { console.error("Expired face capture cleanup failed", error); }
  }
  return NextResponse.json({ deleted }, { headers });
}
