import { AttendanceEventType, AttendanceExceptionType, AttendanceEvidenceType, AttendancePolicyVersion, AttendanceVerificationStatus, FaceEnrollmentStatus, LeaveApplicationStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getOwnActiveEmployee, isHrmsAuthFailure, requireHrmsSelfService } from "@/lib/hrms/permissions";
import { getAttendanceFaceUploadError, getSFaceCosineThreshold } from "@/lib/hrms/attendance-policy";
import { compareFaces } from "@/lib/hrms/face-recognition";
import { encryptBiometricBytes } from "@/lib/hrms/biometric-crypto";
import { deleteEncryptedHrmsBiometricAsset, downloadPrivateHrmsDocument, uploadEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { logAttendanceDiagnostic } from "@/lib/hrms/attendance-diagnostics";
import { attendanceDateForShift, lateMinutesAtShift } from "@/lib/hrms/schedule";
import { attendancePolicyVersionForDate } from "@/lib/hrms/attendance-calculation";
import { resolveAttendanceEligibility } from "@/lib/hrms/attendance-eligibility";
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

async function recordFailure(employeeId: string, key: string | null, type: AttendanceExceptionType, eventType: AttendanceEventType, reason: string, score?: number, threshold?: number, durationMs?: number, createPayrollBlockingException = true) {
  return prisma.$transaction(async (tx) => {
    const event = await tx.attendanceEvent.create({ data: { employeeId, idempotencyKey: key, eventType, details: { reason } } });
    await tx.attendanceVerificationAttempt.create({ data: { employeeId, eventId: event.id, status: type === AttendanceExceptionType.MODEL_UNAVAILABLE || type === AttendanceExceptionType.INVALID_MATCH_CONFIGURATION ? AttendanceVerificationStatus.UNAVAILABLE : AttendanceVerificationStatus.FAILED, score, threshold, reasonCode: reason, durationMs } });
    if (createPayrollBlockingException) await tx.attendanceException.create({ data: { employeeId, eventId: event.id, type, message: reason } });
    return event;
  });
}

function safeRecognitionReason(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  return /^(REFERENCE_|LIVE_)?(FACE_NOT_FOUND|MULTIPLE_FACES|IMAGE_SIZE_INVALID|IMAGE_FORMAT_INVALID|YUNET_MODEL_UNAVAILABLE|SFACE_MODEL_UNAVAILABLE|YUNET_INFERENCE_FAILED|SFACE_INFERENCE_FAILED|UNEXPECTED_SFACE_OUTPUT)$/.test(code)
    ? code
    : "RECOGNITION_PIPELINE_FAILED";
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  const requestId = randomUUID();
  const auth = await requireHrmsSelfService(request);
  if (isHrmsAuthFailure(auth)) {
    logAttendanceDiagnostic("ATTENDANCE_AUTHENTICATION_FAILED", { requestId }, "AUTHORIZATION_FAILED", "error");
    return auth;
  }
  const employeeLink = await getOwnActiveEmployee(auth);
  if (!employeeLink) {
    logAttendanceDiagnostic("ATTENDANCE_EMPLOYEE_RESOLUTION_FAILED", { requestId }, "ACTIVE_EMPLOYEE_NOT_FOUND", "error");
    return NextResponse.json({ error: "No active employee profile is linked to this account." }, { status: 404, headers });
  }
  const attendanceEmployeeId = employeeLink.id;
  const attendanceActorId = auth.id;
  const now = new Date();
  const { action } = await context.params;
  if (action !== "check-in" && action !== "check-out") return NextResponse.json({ error: "Unknown attendance action." }, { status: 404, headers });
  const diagnosticContext = { action, requestId };
  logAttendanceDiagnostic("ATTENDANCE_VERIFY_START", diagnosticContext);
  logAttendanceDiagnostic("ATTENDANCE_EMPLOYEE_RESOLVED", diagnosticContext);

  let attendanceEligibility: Awaited<ReturnType<typeof resolveAttendanceEligibility>> | null = null;
  attendanceEligibility = await resolveAttendanceEligibility(prisma, attendanceEmployeeId, now);
  if (attendanceEligibility.status === "WEEKLY_OFF") {
      logAttendanceDiagnostic("ATTENDANCE_ACTION_INELIGIBLE", diagnosticContext, "SCHEDULED_WEEKLY_OFF");
      return NextResponse.json({ error: action === "check-in" ? "Check-in is not allowed on your scheduled weekly off." : "Manual check-out is not allowed on your scheduled weekly off." }, { status: 409, headers });
  }
  if (attendanceEligibility.status === "APPROVED_FULL_DAY_LEAVE") {
      logAttendanceDiagnostic("ATTENDANCE_ACTION_INELIGIBLE", diagnosticContext, "APPROVED_FULL_DAY_LEAVE");
      return NextResponse.json({ error: action === "check-in" ? "Check-in is not allowed during approved full-day leave." : "Manual check-out is not allowed during approved full-day leave." }, { status: 409, headers });
  }
  if (attendanceEligibility.status !== "AVAILABLE") {
      logAttendanceDiagnostic("ATTENDANCE_ACTION_INELIGIBLE", diagnosticContext, "SCHEDULE_UNAVAILABLE", "error");
      return NextResponse.json({ error: attendanceEligibility.message || "Your attendance eligibility could not be determined. Please contact the administrator." }, { status: 409, headers });
  }

  const form = await request.formData().catch(() => null);
  if (!form) logAttendanceDiagnostic("ATTENDANCE_MULTIPART_PARSE_FAILED", diagnosticContext, "MULTIPART_PARSE_FAILED", "error");
  const faceValues = form?.getAll("faceImage") ?? [];
  const face = faceValues.length === 1 ? faceValues[0] : null;
  const faceFile = face instanceof File ? face : null;
  const keyValue = form?.get("idempotencyKey");
  const key = typeof keyValue === "string" && /^[0-9a-f-]{36}$/i.test(keyValue) ? keyValue : null;
  const faceError = getAttendanceFaceUploadError(faceFile, maxImage);
  if (!faceFile || faceError || !key) {
    const imageCode = !faceFile ? faceValues.length ? "FACE_IMAGE_INVALID" : "FACE_IMAGE_MISSING" : faceFile.size < 16 ? "FACE_IMAGE_EMPTY" : faceFile.size > maxImage ? "FACE_IMAGE_TOO_LARGE" : !["image/jpeg", "image/png", "image/webp"].includes(faceFile.type) ? "FACE_IMAGE_TYPE_UNSUPPORTED" : null;
    const code = imageCode || "IDEMPOTENCY_KEY_INVALID";
    logAttendanceDiagnostic("ATTENDANCE_IMAGE_VALIDATION_FAILED", diagnosticContext, code, "error");
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.CAMERA_CAPTURE_FAILURE, AttendanceEventType.CAMERA_CAPTURE_FAILED, "Submit a valid face image and request identifier.", undefined, undefined, undefined, false).catch(() => undefined);
    return NextResponse.json({ error: faceError || "The attendance request is incomplete. Please try again." }, { status: 400, headers });
  }
  logAttendanceDiagnostic("ATTENDANCE_IMAGE_VALIDATED", diagnosticContext);
  const prior = await prisma.attendanceEvent.findUnique({ where: { employeeId_idempotencyKey: { employeeId: employeeLink.id, idempotencyKey: key } }, include: { attendance: true } });
  if (prior) {
    if (prior.eventType === AttendanceEventType.CHECK_IN_SUCCESS || prior.eventType === AttendanceEventType.CHECK_OUT_SUCCESS) return NextResponse.json({ item: prior.attendance, replayed: true }, { headers });
    return NextResponse.json({ error: "This attendance request was already processed. Refresh your attendance status before trying again." }, { status: 409, headers });
  }

  const employee = await prisma.employee.findUnique({ where: { id: employeeLink.id }, select: { shiftId: true, shift: { select: { id: true, name: true, code: true, startTime: true, endTime: true, gracePeriodMinutes: true, isActive: true } }, weeklyOffDay: true, profilePhotoDocumentId: true, profilePhotoDocument: { select: { providerFileId: true, fileName: true, mimeType: true, type: true } }, faceEnrollments: { select: { status: true, activeEmployeeEnrollmentId: true, approvedProfilePhotoDocumentId: true }, orderBy: { createdAt: "desc" }, take: 1 } } });
  if (!employee) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.INVALID_ATTENDANCE_SEQUENCE, AttendanceEventType.ATTENDANCE_EXCEPTION, "EMPLOYEE_SCHEDULE_UNASSIGNED").catch(() => undefined);
    return NextResponse.json({ error: "Your shift and weekly off have not been assigned. Please contact the administrator." }, { status: 409, headers });
  }
  const shift = attendanceEligibility.shift;
  if (!shift) {
    return NextResponse.json({ error: "Your shift and weekly off have not been assigned. Please contact the administrator." }, { status: 409, headers });
  }
  const enrollment = employee?.faceEnrollments[0];
  if (!enrollment) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.MISSING_PROFILE_PHOTO, AttendanceEventType.ATTENDANCE_EXCEPTION, "FACE_ENROLLMENT_MISSING").catch(() => undefined);
    return NextResponse.json({ error: "Please complete face enrollment first." }, { status: 409, headers });
  }
  if (enrollment.status === FaceEnrollmentStatus.IN_PROGRESS || enrollment.status === FaceEnrollmentStatus.PENDING_APPROVAL || enrollment.status === FaceEnrollmentStatus.PENDING_VERIFICATION) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.MISSING_PROFILE_PHOTO, AttendanceEventType.ATTENDANCE_EXCEPTION, "FACE_ENROLLMENT_PENDING").catch(() => undefined);
    return NextResponse.json({ error: "Your face enrollment is awaiting Super Admin approval." }, { status: 409, headers });
  }
  if (enrollment.status === FaceEnrollmentStatus.REJECTED) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.MISSING_PROFILE_PHOTO, AttendanceEventType.ATTENDANCE_EXCEPTION, "FACE_ENROLLMENT_REJECTED").catch(() => undefined);
    return NextResponse.json({ error: "Your face enrollment was rejected. Please contact the administrator." }, { status: 409, headers });
  }
  if (enrollment.status === FaceEnrollmentStatus.REVOKED) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.MISSING_PROFILE_PHOTO, AttendanceEventType.ATTENDANCE_EXCEPTION, "FACE_ENROLLMENT_REVOKED").catch(() => undefined);
    return NextResponse.json({ error: "Your face enrollment is no longer active. Please complete face enrollment again." }, { status: 409, headers });
  }
  if (enrollment.status !== FaceEnrollmentStatus.APPROVED || enrollment.activeEmployeeEnrollmentId !== employeeLink.id) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.MISSING_PROFILE_PHOTO, AttendanceEventType.ATTENDANCE_EXCEPTION, "FACE_ENROLLMENT_NOT_APPROVED").catch(() => undefined);
    return NextResponse.json({ error: "Please complete face enrollment first." }, { status: 409, headers });
  }
  if (!employee?.profilePhotoDocumentId || !employee.profilePhotoDocument || employee.profilePhotoDocument.type !== "PROFILE_PHOTO" || enrollment.approvedProfilePhotoDocumentId !== employee.profilePhotoDocumentId) {
    logAttendanceDiagnostic("ATTENDANCE_REFERENCE_VALIDATION_FAILED", diagnosticContext, "APPROVED_CURRENT_REFERENCE_NOT_FOUND", "error");
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.MISSING_PROFILE_PHOTO, AttendanceEventType.ATTENDANCE_EXCEPTION, "Current profile photo is missing or has not been approved for attendance reference.").catch(() => undefined);
    return NextResponse.json({ error: "Face verification is temporarily unavailable. Please contact the administrator." }, { status: 503, headers });
  }
  logAttendanceDiagnostic("ATTENDANCE_REFERENCE_VALIDATED", diagnosticContext);
  const threshold = getSFaceCosineThreshold(process.env.HRMS_SFACE_COSINE_THRESHOLD);
  if (threshold === null) {
    logAttendanceDiagnostic("ATTENDANCE_CONFIGURATION_FAILED", diagnosticContext, "INVALID_MATCH_CONFIGURATION", "error");
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.INVALID_MATCH_CONFIGURATION, AttendanceEventType.ATTENDANCE_EXCEPTION, "INVALID_MATCH_CONFIGURATION").catch(() => undefined);
    return NextResponse.json({ error: "Face verification is not configured. Please contact the administrator." }, { status: 503, headers });
  }
  logAttendanceDiagnostic("ATTENDANCE_CONFIGURATION_VALIDATED", diagnosticContext);

  const currentShiftDate = attendanceEligibility.attendanceDate;
  let existing = action === "check-in"
    ? await prisma.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: employeeLink.id, attendanceDate: currentShiftDate } } })
    : await prisma.dailyAttendance.findFirst({ where: { employeeId: employeeLink.id, attendanceDate: { gte: new Date(currentShiftDate.getTime() - 86_400_000), lte: currentShiftDate }, checkInAt: { not: null }, checkOutAt: null }, orderBy: { attendanceDate: "desc" } });
  if (action === "check-out" && existing && existing.attendanceDate.getTime() < currentShiftDate.getTime() && existing.shiftStartTimeSnapshot && existing.shiftEndTimeSnapshot && existing.shiftEndTimeSnapshot > existing.shiftStartTimeSnapshot) existing = null;
  const date = action === "check-out" && existing ? existing.attendanceDate : currentShiftDate;
  const summaryMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  const lockedSummary = await prisma.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: employeeLink.id, month: summaryMonth } }, select: { status: true } });
  if (lockedSummary?.status === "LOCKED") return NextResponse.json({ error: "This attendance month is locked. Contact a Super Admin before changing attendance." }, { status: 409, headers });
  if (action === "check-out" && !existing) existing = await prisma.dailyAttendance.findUnique({ where: { employeeId_attendanceDate: { employeeId: employeeLink.id, attendanceDate: currentShiftDate } } });
  if (action === "check-in" && existing) {
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.DUPLICATE_ATTEMPT, AttendanceEventType.DUPLICATE_ATTEMPT, "DUPLICATE_CHECK_IN", undefined, undefined, undefined, false).catch(() => undefined);
    return NextResponse.json({ error: "You already have a check-in for today." }, { status: 409, headers });
  }
  if (action === "check-out" && existing?.policyVersion === AttendancePolicyVersion.CHECK_IN_LATE_DEDUCTION_V1) {
    return NextResponse.json({ error: "Your attendance uses automatic checkout at the scheduled shift end." }, { status: 409, headers });
  }
  if (action === "check-out" && (!existing?.checkInAt || existing.checkOutAt)) {
    await recordFailure(employeeLink.id, key, existing?.checkOutAt ? AttendanceExceptionType.DUPLICATE_ATTEMPT : AttendanceExceptionType.INVALID_ATTENDANCE_SEQUENCE, AttendanceEventType.ATTENDANCE_EXCEPTION, existing?.checkOutAt ? "DUPLICATE_CHECK_OUT" : "CHECK_OUT_WITHOUT_CHECK_IN", undefined, undefined, undefined, !existing?.checkOutAt).catch(() => undefined);
    return NextResponse.json({ error: existing?.checkOutAt ? "You already checked out today." : "A successful check-in is required before check-out." }, { status: 409, headers });
  }

  let reference: Buffer;
  try {
    logAttendanceDiagnostic("ATTENDANCE_REFERENCE_DOWNLOAD_STARTED", diagnosticContext);
    reference = await downloadPrivateHrmsDocument(employee.profilePhotoDocument.providerFileId, employee.profilePhotoDocument.fileName.split(".").pop() || "jpg");
    logAttendanceDiagnostic("ATTENDANCE_REFERENCE_LOADED", diagnosticContext);
  } catch {
    logAttendanceDiagnostic("ATTENDANCE_REFERENCE_DOWNLOAD_FAILED", diagnosticContext, "PRIVATE_REFERENCE_UNAVAILABLE", "error");
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.STORAGE_FAILURE, AttendanceEventType.ATTENDANCE_EXCEPTION, "PRIVATE_REFERENCE_UNAVAILABLE", undefined, threshold).catch(() => undefined);
    return NextResponse.json({ error: "Attendance verification is temporarily unavailable. Please contact a Super Admin." }, { status: 503, headers });
  }

  let score: number, durationMs = 0;
  try {
    logAttendanceDiagnostic("ATTENDANCE_FACE_RECOGNITION_STARTED", diagnosticContext);
    const result = await compareFaces(reference, Buffer.from(await faceFile.arrayBuffer()), requestId);
    score = result.score; durationMs = result.durationMs;
  } catch (error) {
    const reason = safeRecognitionReason(error);
    logAttendanceDiagnostic("ATTENDANCE_RECOGNITION_FAILED", diagnosticContext, reason, "error");
    const referenceIssue = reason.startsWith("REFERENCE_") && !reason.endsWith("MODEL_UNAVAILABLE") && !reason.endsWith("INFERENCE_FAILED");
    const modelIssue = reason.includes("MODEL_UNAVAILABLE") || reason.includes("INFERENCE_FAILED") || reason === "UNEXPECTED_SFACE_OUTPUT" || reason === "RECOGNITION_PIPELINE_FAILED";
    const type = modelIssue ? AttendanceExceptionType.MODEL_UNAVAILABLE : referenceIssue ? AttendanceExceptionType.INVALID_PROFILE_PHOTO : AttendanceExceptionType.CAMERA_CAPTURE_FAILURE;
    await recordFailure(employeeLink.id, key, type, AttendanceEventType.ATTENDANCE_EXCEPTION, reason, undefined, threshold, undefined, type !== AttendanceExceptionType.CAMERA_CAPTURE_FAILURE).catch(() => undefined);
    const imageError = reason.includes("IMAGE_");
    const noFace = reason.includes("FACE_NOT_FOUND");
    const multipleFaces = reason.includes("MULTIPLE_FACES");
    const message = modelIssue ? "Face verification is temporarily unavailable. Please contact the administrator." : referenceIssue ? "Your attendance profile photo is not suitable. Please contact the administrator." : imageError ? "The captured photo could not be read. Capture a new JPG, PNG, or WEBP photo." : noFace ? "We couldn't detect your face. Please improve lighting and try again." : multipleFaces ? "Only one person should be visible in the camera. Please try again." : "Face verification failed. Please try again.";
    return NextResponse.json({ error: message }, { status: modelIssue || referenceIssue ? 503 : 422, headers });
  }
  const passed = Number.isFinite(score) && score >= threshold;
  if (!passed) {
    logAttendanceDiagnostic("ATTENDANCE_FACE_MISMATCH", diagnosticContext, "FACE_MISMATCH", "error");
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.FACE_VERIFICATION_FAILURE, AttendanceEventType.FACE_VERIFICATION_FAILED, "FACE_MISMATCH", score, threshold, durationMs, false).catch(() => undefined);
    return NextResponse.json({ error: "Face verification did not match. Please try again with clear lighting." }, { status: 422, headers });
  }

  const uploaded: string[] = [];
  try {
    logAttendanceDiagnostic("ATTENDANCE_EVIDENCE_STORAGE_STARTED", diagnosticContext);
    const faceBytes = await normalizeEvidence(faceFile);
    const faceAsset = await uploadEncryptedHrmsBiometricAsset(encryptBiometricBytes(faceBytes));
    uploaded.push(faceAsset);
    logAttendanceDiagnostic("ATTENDANCE_EVIDENCE_STORED", diagnosticContext);
    const item = await prisma.$transaction(async (tx) => {
      async function recordApprovedLeaveConflict(attendanceId: string, attendanceDate: Date) {
        const dateKey = attendanceDate.toISOString().slice(0, 10);
        const applications = await tx.leaveApplication.findMany({ where: { employeeId: attendanceEmployeeId, status: { in: [LeaveApplicationStatus.APPROVED, LeaveApplicationStatus.CANCELLATION_REQUESTED] }, startDate: { lte: attendanceDate }, endDate: { gte: attendanceDate } }, select: { id: true, approvedContributions: true } });
        for (const application of applications) {
          const contributes = Array.isArray(application.approvedContributions) && application.approvedContributions.some((contribution) => contribution && typeof contribution === "object" && "date" in contribution && contribution.date === dateKey);
          if (!contributes) continue;
          const resolved = await tx.leaveAttendanceResolution.findUnique({ where: { applicationId_date: { applicationId: application.id, date: attendanceDate } }, select: { id: true } });
          if (resolved) continue;
          const existingException = await tx.attendanceException.findFirst({ where: { attendanceId, type: AttendanceExceptionType.LEAVE_ATTENDANCE_CONFLICT } });
          if (!existingException) await tx.attendanceException.create({ data: { employeeId: attendanceEmployeeId, attendanceId, leaveApplicationId: application.id, type: AttendanceExceptionType.LEAVE_ATTENDANCE_CONFLICT, message: "Approved leave overlaps a successful attendance record. Super Admin must resolve which record applies." } });
        }
      }
      async function invalidateCalculatedSummary(attendanceDate: Date) {
        const month = new Date(Date.UTC(attendanceDate.getUTCFullYear(), attendanceDate.getUTCMonth(), 1));
        const summary = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: attendanceEmployeeId, month } } });
        if (!summary || summary.status === "LOCKED") return;
        const issues = Array.isArray(summary.blockingIssues) ? summary.blockingIssues : [];
        const changed = await tx.monthlyAttendanceSummary.updateMany({ where: { id: summary.id, version: summary.version, status: { not: "LOCKED" } }, data: { status: "DRAFT", calculationStatus: "BLOCKED", blockingIssues: [...issues, "Attendance changed after summary calculation."], reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, version: { increment: 1 } } });
        if (changed.count !== 1) throw new AttendanceError("The attendance summary changed concurrently. Please retry.", 409);
        await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: summary.id, actorId: attendanceActorId, action: "SOURCE_ATTENDANCE_CHANGED", fromStatus: summary.status, toStatus: "DRAFT", version: summary.version + 1, reason: `Attendance ${action} changed.`, snapshot: { previousResult: summary.result, previousConfiguration: summary.configurationSnapshot, previousBlockingIssues: summary.blockingIssues } } });
      }
      if (action === "check-in" && attendanceDateForShift(new Date(), shift.startTime, shift.endTime).getTime() !== date.getTime()) throw new AttendanceError("The attendance day changed during verification. Please retry.", 409);
      if (action === "check-in") {
        const latestEligibility = await resolveAttendanceEligibility(tx, attendanceEmployeeId, new Date());
        if (latestEligibility.status === "WEEKLY_OFF") throw new AttendanceError("Check-in is not allowed on your scheduled weekly off.", 409);
        if (latestEligibility.status === "APPROVED_FULL_DAY_LEAVE") throw new AttendanceError("Check-in is not allowed during approved full-day leave.", 409);
        if (latestEligibility.status !== "AVAILABLE") throw new AttendanceError(latestEligibility.message || "Your attendance eligibility could not be determined. Please contact the administrator.", 409);
        if (latestEligibility.attendanceDate.getTime() !== date.getTime() || latestEligibility.shift?.id !== shift.id || latestEligibility.shift.startTime !== shift.startTime || latestEligibility.shift.endTime !== shift.endTime || latestEligibility.weeklyOffDay !== attendanceEligibility?.weeklyOffDay) throw new AttendanceError("Your work schedule changed during verification. Please retry.", 409);
        const lateMinutes = lateMinutesAtShift(now, shift.startTime, shift.gracePeriodMinutes, date);
        const policyVersion = attendancePolicyVersionForDate(date.toISOString().slice(0, 10));
        const attendance = await tx.dailyAttendance.create({ data: { employeeId: employeeLink.id, attendanceDate: date, shiftId: shift.id, shiftCodeSnapshot: shift.code, shiftNameSnapshot: shift.name, shiftStartTimeSnapshot: shift.startTime, shiftEndTimeSnapshot: shift.endTime, shiftGracePeriodMinutesSnapshot: shift.gracePeriodMinutes, weeklyOffSnapshot: latestEligibility.weeklyOffDay, checkInAt: now, policyVersion, lateMinutes, status: lateMinutes > 0 ? "LATE" : "PRESENT", checkInVerificationStatus: AttendanceVerificationStatus.PASSED } });
        const event = await tx.attendanceEvent.create({ data: { employeeId: employeeLink.id, attendanceId: attendance.id, eventType: AttendanceEventType.CHECK_IN_SUCCESS, occurredAt: now, idempotencyKey: key } });
        await tx.attendanceVerificationAttempt.create({ data: { employeeId: employeeLink.id, attendanceId: attendance.id, eventId: event.id, status: AttendanceVerificationStatus.PASSED, score, threshold, durationMs } });
        await tx.attendanceEvidence.create({ data: { employeeId: employeeLink.id, attendanceId: attendance.id, eventId: event.id, type: AttendanceEvidenceType.CHECK_IN_FACE, providerFileId: faceAsset, mimeType: "application/octet-stream", bytes: faceBytes.length } });
        await recordApprovedLeaveConflict(attendance.id, attendance.attendanceDate);
        await invalidateCalculatedSummary(date);
        return attendance;
      }
      const latestEligibility = await resolveAttendanceEligibility(tx, attendanceEmployeeId, new Date());
      if (latestEligibility.status === "WEEKLY_OFF") throw new AttendanceError("Manual check-out is not allowed on your scheduled weekly off.", 409);
      if (latestEligibility.status === "APPROVED_FULL_DAY_LEAVE") throw new AttendanceError("Manual check-out is not allowed during approved full-day leave.", 409);
      if (latestEligibility.status !== "AVAILABLE") throw new AttendanceError(latestEligibility.message || "Your attendance eligibility could not be determined. Please contact the administrator.", 409);
      const changed = await tx.dailyAttendance.updateMany({ where: { employeeId: employeeLink.id, attendanceDate: date, checkInAt: { not: null }, checkOutAt: null }, data: { checkOutAt: now, checkoutSource: "MANUAL", checkOutVerificationStatus: AttendanceVerificationStatus.PASSED } });
      if (changed.count !== 1) throw new AttendanceError("This attendance action was already recorded.", 409);
      const updated = await tx.dailyAttendance.findUniqueOrThrow({ where: { employeeId_attendanceDate: { employeeId: employeeLink.id, attendanceDate: date } } });
      const event = await tx.attendanceEvent.create({ data: { employeeId: employeeLink.id, attendanceId: updated.id, eventType: AttendanceEventType.CHECK_OUT_SUCCESS, occurredAt: now, idempotencyKey: key } });
      await tx.attendanceVerificationAttempt.create({ data: { employeeId: employeeLink.id, attendanceId: updated.id, eventId: event.id, status: AttendanceVerificationStatus.PASSED, score, threshold, durationMs } });
      await tx.attendanceEvidence.create({ data: { employeeId: employeeLink.id, attendanceId: updated.id, eventId: event.id, type: AttendanceEvidenceType.CHECK_OUT_FACE, providerFileId: faceAsset, mimeType: "application/octet-stream", bytes: faceBytes.length } });
      await recordApprovedLeaveConflict(updated.id, updated.attendanceDate);
      await invalidateCalculatedSummary(date);
      return updated;
    }, { isolationLevel: "Serializable" });
    logAttendanceDiagnostic("ATTENDANCE_RECORDED", diagnosticContext);
    return NextResponse.json({ item }, { headers });
  } catch (error) {
    await Promise.all(uploaded.map((asset) => deleteEncryptedHrmsBiometricAsset(asset).catch(() => undefined)));
    if (error instanceof AttendanceError) return NextResponse.json({ error: error.message }, { status: error.status, headers });
    if (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034")) return NextResponse.json({ error: "This attendance action was already recorded. Refresh your attendance status." }, { status: 409, headers });
    logAttendanceDiagnostic("ATTENDANCE_RECORDING_FAILED", diagnosticContext, "EVIDENCE_STORAGE_OR_DATABASE_FAILURE", "error");
    await recordFailure(employeeLink.id, key, AttendanceExceptionType.STORAGE_FAILURE, AttendanceEventType.ATTENDANCE_EXCEPTION, "ATTENDANCE_STORAGE_OR_DATABASE_FAILURE").catch(() => undefined);
    return NextResponse.json({ error: "Attendance could not be saved. Please try again or contact a Super Admin." }, { status: 500, headers });
  }
}
