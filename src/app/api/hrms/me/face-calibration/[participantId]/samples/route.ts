import { FaceCalibrationAuditAction, FaceCalibrationSampleStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { consumeRateLimit } from "@/lib/auth";
import { encryptBiometricBytes, fingerprintCalibrationImage } from "@/lib/hrms/biometric-crypto";
import { uploadEncryptedHrmsBiometricAsset, deleteEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { generateCalibrationFaceEmbedding } from "@/lib/hrms/face-recognition";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const devices = new Set(["PHONE", "TABLET", "LAPTOP", "DESKTOP", "KIOSK", "OTHER"]);
const lighting = new Set(["NORMAL", "DIM", "BRIGHT", "BACKLIT", "OTHER"]);
async function recordRejectedSample(sessionId: string, participantId: string, actorId: string, code: string, deviceCategory: string, lightingCategory: string) {
  await prisma.$transaction([
    prisma.faceCalibrationSample.create({ data: { sessionId, participantId, kind: "CALIBRATION_CAPTURE", status: FaceCalibrationSampleStatus.FAILED, fingerprint: `failed:${crypto.randomUUID()}`, deviceCategory: devices.has(deviceCategory) ? deviceCategory : null, lightingCategory: lighting.has(lightingCategory) ? lightingCategory : null, failureCode: code } }),
    prisma.faceCalibrationAudit.create({ data: { sessionId, participantId, actorId, action: FaceCalibrationAuditAction.SAMPLE_REJECTED, details: { failureCode: code } } }),
  ]);
}
export async function POST(request: NextRequest, { params }: { params: Promise<{ participantId: string }> }) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const limit = consumeRateLimit(`hrms-calibration-sample:${auth.id}`, 6, 60 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "Sample capture limit reached. Try again later." }, { status: 429, headers });
  const employee = await getOwnActiveEmployee(auth);
  if (!employee) return NextResponse.json({ error: "An active employee account is required." }, { status: 403, headers });
  const { participantId } = await params;
  const form = await request.formData().catch(() => null);
  const file = form?.get("image");
  const deviceCategory = String(form?.get("deviceCategory") || "").toUpperCase();
  const lightingCategory = String(form?.get("lightingCategory") || "").toUpperCase();
  const participant = await prisma.faceCalibrationParticipant.findFirst({ where: { id: participantId, employeeId: employee.id, consentedAt: { not: null }, withdrawnAt: null, session: { status: "COLLECTING" } }, select: { id: true, sessionId: true, _count: { select: { samples: { where: { kind: "CALIBRATION_CAPTURE", status: "VALID" } } } } } });
  if (!participant) return NextResponse.json({ error: "A separate calibration consent is required before capture." }, { status: 403, headers });
  if (participant._count.samples >= 5) return NextResponse.json({ error: "This invitation has reached its sample limit." }, { status: 409, headers });
  if (!(file instanceof File) || file.size < 8 || file.size > 2 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || !devices.has(deviceCategory) || !lighting.has(lightingCategory)) {
    await recordRejectedSample(participant.sessionId, participantId, auth.id, "UPLOAD_VALIDATION_FAILED", deviceCategory, lightingCategory);
    return NextResponse.json({ error: "Choose a JPEG, PNG or WebP image up to 2 MB and valid capture conditions." }, { status: 400, headers });
  }
  let bytes = Buffer.alloc(0);
  try {
    bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length !== file.size) throw new Error("IMAGE_SIZE_INVALID");
    const meta = await sharp(bytes, { limitInputPixels: 16_000_000 }).metadata();
    if (!meta.width || !meta.height || meta.width < 320 || meta.height < 320 || !["jpeg", "png", "webp"].includes(meta.format || "")) throw new Error("IMAGE_FORMAT_INVALID");
    const embedding = await generateCalibrationFaceEmbedding(bytes, crypto.randomUUID());
    embedding.fill(0);
  } catch (error) {
    const code = error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "IMAGE_OR_FACE_VALIDATION_FAILED";
    bytes.fill(0);
    await recordRejectedSample(participant.sessionId, participantId, auth.id, code, deviceCategory, lightingCategory);
    return NextResponse.json({ error: "The image could not be accepted. Use a clear, single-face image and try again." }, { status: 422, headers });
  }
  const fingerprint = fingerprintCalibrationImage(participant.sessionId, bytes);
  let providerFileId: string | undefined;
  try {
    const encrypted = encryptBiometricBytes(bytes);
    try { providerFileId = await uploadEncryptedHrmsBiometricAsset(encrypted); }
    finally { encrypted.fill(0); }
    await prisma.$transaction(async (tx) => {
      const current = await tx.faceCalibrationParticipant.findFirst({ where: { id: participantId, employeeId: employee.id, consentedAt: { not: null }, withdrawnAt: null, session: { status: "COLLECTING" } }, select: { sessionId: true } });
      if (!current) throw new Error("CONSENT_WITHDRAWN");
      await tx.faceCalibrationSample.create({ data: { sessionId: current.sessionId, participantId, kind: "CALIBRATION_CAPTURE", status: "VALID", providerFileId, fingerprint, deviceCategory, lightingCategory } });
      await tx.faceCalibrationAudit.create({ data: { sessionId: current.sessionId, participantId, actorId: auth.id, action: FaceCalibrationAuditAction.SAMPLE_ACCEPTED, details: { deviceCategory, lightingCategory } } });
    });
    return NextResponse.json({ accepted: true }, { status: 201, headers });
  } catch (error) {
    if (providerFileId) await deleteEncryptedHrmsBiometricAsset(providerFileId).catch(() => undefined);
    if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
      await recordRejectedSample(participant.sessionId, participantId, auth.id, "DUPLICATE_IMAGE", deviceCategory, lightingCategory);
      return NextResponse.json({ error: "This image has already been submitted for this session." }, { status: 409, headers });
    }
    if (!(error instanceof Error && error.message === "CONSENT_WITHDRAWN")) await recordRejectedSample(participant.sessionId, participantId, auth.id, "PRIVATE_SAMPLE_STORAGE_FAILED", deviceCategory, lightingCategory).catch(() => undefined);
    return NextResponse.json({ error: "The sample could not be stored. Please try again." }, { status: 409, headers });
  } finally {
    bytes.fill(0);
  }
}
