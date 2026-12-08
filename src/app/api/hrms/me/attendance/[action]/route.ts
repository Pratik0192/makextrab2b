import { AttendanceEventType, AttendanceExceptionType, AttendanceEvidenceType, AttendanceVerificationStatus, FaceEnrollmentStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { attendanceDateValue, getSFaceCosineThreshold, lateMinutesAt } from "@/lib/hrms/attendance-policy";
import { compareFaces } from "@/lib/hrms/face-recognition";
import { encryptBiometricBytes } from "@/lib/hrms/biometric-crypto";
import { deleteEncryptedHrmsBiometricAsset, downloadPrivateHrmsDocument, uploadEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import sharp from "sharp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const maxImage = 2 * 1024 * 1024;
class AttendanceError extends Error { constructor(message: string, readonly status: number) { super(message); } }

async function normalizeEvidence(file: File) {
  const input = Buffer.from(await file.arrayBuffer());
  const image = sharp(input, { limitInputPixels: 16_000_000 });
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height || metadata.width < 64 || metadata.height < 64 || !["jpeg", "png", "webp"].includes(metadata.format || "")) throw new Error("IMAGE_FORMAT_INVALID");
  return image.rotate().flatten({ background: "white" }).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
}

async function recordFailure(employeeId: string, key: string | null, type: AttendanceExceptionType, eventType: AttendanceEventType, reason: string, score?: number, threshold?: number, durationMs?: number) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.attendanceEvent.create({ data: { employeeId, idempotencyKey: key, eventType, details: { reason } } });
    await tx.attendanceVerificationAttempt.create({ data: { employeeId, eventId: event.id, status: type === AttendanceExceptionType.MODEL_UNAVAILABLE || type === AttendanceExceptionType.INVALID_MATCH_CONFIGURATION ? AttendanceVerificationStatus.UNAVAILABLE : AttendanceVerificationStatus.FAILED, score, threshold, reasonCode: reason, durationMs } });
    await tx.attendanceException.create({ data: { employeeId, eventId: event.id, type, message: reason } });
    return event;
  });
}

function safeRecognitionReason(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (code.includes("FACE_NOT_FOUND")) return code;
  if (code.includes("MULTIPLE_FACES")) return code;
  if (code.includes("IMAGE_")) return code;
  return "MODEL_UNAVAILABLE";
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const employeeLink = await getOwnActiveEmployee(auth);
  if (!employeeLink) return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  const now = new Date();
  const date = attendanceDateValue(now);
  const { action } = await context.params;
  if (action !== "check-in" && action !== "check-out") return NextResponse.json({ error: "Unknown attendance action." }, { status: 404, headers });

  const form = await request.formData().catch(() => null);
  const face = form?.get("faceImage"), background = form?.get("backgroundImage"), keyValue = form?.get("idempotencyKey");
  const key = typeof keyValue === "string" && /^[0-9a-f-]{36}$/i.test(keyValue) ? keyValue : null;
  if (!(face instanceof File) || !(background instanceof File) || face.size < 16 || background.size < 16 || face.size > maxImage || background.size > maxImage || !["image/jpeg", "image/png", "image/webp"].includes(face.type) || !["image/jpeg", "image/png", "image/webp"].includes(background.type) || !key) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.CAMERA_CAPTURE_FAILURE, AttendanceEventType.CAMERA_CAPTURE_FAILED, "Submit a valid face image, separate background image, and request identifier.").catch(() => undefined);
    return NextResponse.json({ error: "Take a new face photo and background photo, then try again." }, { status: 400, headers });
  }
  const prior = await prisma.attendanceEvent.findUnique({ where: { employeeId_idempotencyKey: { employeeId: employeeLink.id, idempotencyKey: key } }, include: { attendance: true } });
  if (prior) {
    if (prior.eventType === AttendanceEventType.CHECK_IN_SUCCESS || prior.eventType === AttendanceEventType.CHECK_OUT_SUCCESS) return NextResponse.json({ item: prior.attendance, replayed: true }, { headers });
    return NextResponse.json({ error: "This attendance request was already processed. Refresh your attendance status before trying again." }, { status: 409, headers });
  }

  const employee = await prisma.employee.findUnique({ where: { id: employeeLink.id }, select: { profilePhotoDocumentId: true, profilePhotoDocument: { select: { providerFileId: true, fileName: true, mimeType: true, type: true } }, faceEnrollments: { where: { status: FaceEnrollmentStatus.APPROVED, activeEmployeeEnrollmentId: employeeLink.id }, select: { approvedProfilePhotoDocumentId: true }, take: 1 } } });
  if (!employee?.profilePhotoDocumentId || !employee.profilePhotoDocument || employee.profilePhotoDocument.type !== "PROFILE_PHOTO" || employee.faceEnrollments[0]?.approvedProfilePhotoDocumentId !== employee.profilePhotoDocumentId) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.MISSING_PROFILE_PHOTO, AttendanceEventType.ATTENDANCE_EXCEPTION, "Current profile photo is missing or has not been approved for attendance reference.").catch(() => undefined);
    return NextResponse.json({ error: "Your attendance photo is not ready. Please contact a Super Admin." }, { status: 409, headers });
  }
  const threshold = getSFaceCosineThreshold(process.env.HRMS_SFACE_COSINE_THRESHOLD);
  if (threshold === null) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.INVALID_MATCH_CONFIGURATION, AttendanceEventType.ATTENDANCE_EXCEPTION, "INVALID_MATCH_CONFIGURATION").catch(() => undefined);
    return NextResponse.json({ error: "Attendance verification is temporarily unavailable. Please contact a Super Admin." }, { status: 503, headers });
  }

  const existing = await prisma.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: employeeLink.id, attendanceDate: date } } });
  if (action === "check-in" && existing) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.DUPLICATE_ATTEMPT, AttendanceEventType.DUPLICATE_ATTEMPT, "DUPLICATE_CHECK_IN").catch(() => undefined);
    return NextResponse.json({ error: "You already have a check-in for today." }, { status: 409, headers });
  }
  if (action === "check-out" && (!existing?.checkInAt || existing.checkOutAt)) {
    await recordFailure(employeeLink.id, key, existing?.checkOutAt ? AttendanceExceptionType.DUPLICATE_ATTEMPT : AttendanceExceptionType.INVALID_ATTENDANCE_SEQUENCE, AttendanceEventType.ATTENDANCE_EXCEPTION, existing?.checkOutAt ? "DUPLICATE_CHECK_OUT" : "CHECK_OUT_WITHOUT_CHECK_IN").catch(() => undefined);
    return NextResponse.json({ error: existing?.checkOutAt ? "You already checked out today." : "A successful check-in is required before check-out." }, { status: 409, headers });
  }

  let score: number, durationMs = 0, reference: Buffer;
  try {
    reference = await downloadPrivateHrmsDocument(employee.profilePhotoDocument.providerFileId, employee.profilePhotoDocument.fileName.split(".").pop() || "jpg");
    const result = await compareFaces(reference, Buffer.from(await face.arrayBuffer()));
    score = result.score; durationMs = result.durationMs;
  } catch (error) {
    const reason = safeRecognitionReason(error);
    const referenceIssue = reason.startsWith("REFERENCE_") && !reason.endsWith("MODEL_UNAVAILABLE");
    const modelIssue = reason.includes("MODEL_UNAVAILABLE");
    const type = modelIssue ? AttendanceExceptionType.MODEL_UNAVAILABLE : referenceIssue ? AttendanceExceptionType.INVALID_PROFILE_PHOTO : AttendanceExceptionType.CAMERA_CAPTURE_FAILURE;
    await recordFailure(employeeLink.id, key, type, AttendanceEventType.ATTENDANCE_EXCEPTION, reason, undefined, threshold).catch(() => undefined);
    return NextResponse.json({ error: modelIssue ? "Attendance verification is temporarily unavailable. Please contact a Super Admin." : referenceIssue ? "Your attendance profile photo is not suitable. Please contact a Super Admin." : "We could not verify one clear face. Improve lighting and try again." }, { status: modelIssue || referenceIssue ? 503 : 422, headers });
  }
  const passed = Number.isFinite(score) && score >= threshold;
  if (!passed) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.FACE_VERIFICATION_FAILURE, AttendanceEventType.FACE_VERIFICATION_FAILED, "FACE_MISMATCH", score, threshold, durationMs).catch(() => undefined);
    return NextResponse.json({ error: "Face verification did not match. Please try again with clear lighting." }, { status: 422, headers });
  }

  const uploaded: string[] = [];
  try {
    const [faceBytes, backgroundBytes] = await Promise.all([normalizeEvidence(face), normalizeEvidence(background)]);
    const faceAsset = await uploadEncryptedHrmsBiometricAsset(encryptBiometricBytes(faceBytes));
    uploaded.push(faceAsset);
    const backgroundAsset = await uploadEncryptedHrmsBiometricAsset(encryptBiometricBytes(backgroundBytes));
    uploaded.push(backgroundAsset);
    const item = await prisma.$transaction(async (tx) => {
      if (attendanceDateValue(new Date()).getTime() !== date.getTime()) throw new AttendanceError("The attendance day changed during verification. Please retry.", 409);
      if (action === "check-in") {
        const attendance = await tx.dailyAttendance.create({ data: { employeeId: employeeLink.id, attendanceDate: date, checkInAt: now, lateMinutes: lateMinutesAt(now), status: lateMinutesAt(now) > 0 ? "LATE" : "PRESENT", checkInVerificationStatus: AttendanceVerificationStatus.PASSED } });
        const event = await tx.attendanceEvent.create({ data: { employeeId: employeeLink.id, attendanceId: attendance.id, eventType: AttendanceEventType.CHECK_IN_SUCCESS, occurredAt: now, idempotencyKey: key } });
        await tx.attendanceVerificationAttempt.create({ data: { employeeId: employeeLink.id, attendanceId: attendance.id, eventId: event.id, status: AttendanceVerificationStatus.PASSED, score, threshold, durationMs } });
        await tx.attendanceEvidence.createMany({ data: [{ employeeId: employeeLink.id, attendanceId: attendance.id, eventId: event.id, type: AttendanceEvidenceType.CHECK_IN_FACE, providerFileId: faceAsset, mimeType: "application/octet-stream", bytes: faceBytes.length }, { employeeId: employeeLink.id, attendanceId: attendance.id, eventId: event.id, type: AttendanceEvidenceType.CHECK_IN_BACKGROUND, providerFileId: backgroundAsset, mimeType: "application/octet-stream", bytes: backgroundBytes.length }] });
        return attendance;
      }
      const changed = await tx.dailyAttendance.updateMany({ where: { employeeId: employeeLink.id, attendanceDate: date, checkInAt: { not: null }, checkOutAt: null }, data: { checkOutAt: now, checkOutVerificationStatus: AttendanceVerificationStatus.PASSED } });
      if (changed.count !== 1) throw new AttendanceError("This attendance action was already recorded.", 409);
      const updated = await tx.dailyAttendance.findUniqueOrThrow({ where: { employeeId_attendanceDate: { employeeId: employeeLink.id, attendanceDate: date } } });
      const event = await tx.attendanceEvent.create({ data: { employeeId: employeeLink.id, attendanceId: updated.id, eventType: AttendanceEventType.CHECK_OUT_SUCCESS, occurredAt: now, idempotencyKey: key } });
      await tx.attendanceVerificationAttempt.create({ data: { employeeId: employeeLink.id, attendanceId: updated.id, eventId: event.id, status: AttendanceVerificationStatus.PASSED, score, threshold, durationMs } });
      await tx.attendanceEvidence.createMany({ data: [{ employeeId: employeeLink.id, attendanceId: updated.id, eventId: event.id, type: AttendanceEvidenceType.CHECK_OUT_FACE, providerFileId: faceAsset, mimeType: "application/octet-stream", bytes: faceBytes.length }, { employeeId: employeeLink.id, attendanceId: updated.id, eventId: event.id, type: AttendanceEvidenceType.CHECK_OUT_BACKGROUND, providerFileId: backgroundAsset, mimeType: "application/octet-stream", bytes: backgroundBytes.length }] });
      return updated;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ item }, { headers });
  } catch (error) {
    await Promise.all(uploaded.map((asset) => deleteEncryptedHrmsBiometricAsset(asset).catch(() => undefined)));
    if (error instanceof AttendanceError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) return NextResponse.json({ error: "This attendance action was already recorded. Refresh your attendance status." }, { status: 409, headers });
    console.error("HRMS attendance operation failed", error instanceof Error ? error.message : "unexpected error");
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.STORAGE_FAILURE, AttendanceEventType.ATTENDANCE_EXCEPTION, "ATTENDANCE_STORAGE_OR_DATABASE_FAILURE").catch(() => undefined);
    return NextResponse.json({ error: "Attendance could not be saved. Please try again or contact a Super Admin." }, { status: 500, headers });
  }
}
