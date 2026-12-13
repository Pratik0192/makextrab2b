import "server-only";
import { FaceCheckStatus, FaceCaptureStep } from "@/generated/prisma/client";
import { encryptBiometricBytes, decryptBiometricBytes } from "@/lib/hrms/biometric-crypto";
import { isManualFaceReviewEnabled, validateFaceCaptureFileMetadata } from "@/lib/hrms/face-enrollment-policy";

const FORMAT_BY_MIME = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" } as const;

export type FaceCaptureInput = { step: FaceCaptureStep; file: File };
export type FaceVerificationInput = { referencePhoto: Buffer; capture: Buffer; matchThreshold: number; livenessThreshold: number };
export type ProviderCheck = { passed: boolean; score: number; provider: string };
export interface FaceVerificationProvider { verify(input: FaceVerificationInput): Promise<ProviderCheck> }
export interface FaceLivenessProvider { verify(input: FaceVerificationInput): Promise<ProviderCheck> }

// Deliberately unconfigured. Install a reviewed server-side provider here; client results never populate these fields.
function getFaceVerificationProvider(): FaceVerificationProvider | null { return null; }
function getFaceLivenessProvider(): FaceLivenessProvider | null { return null; }
export function faceProvidersConfigured() { return getFaceVerificationProvider() !== null && getFaceLivenessProvider() !== null; }

export function faceThresholds() {
  const match = Number(process.env.HRMS_FACE_MATCH_THRESHOLD);
  const liveness = Number(process.env.HRMS_FACE_LIVENESS_THRESHOLD);
  return {
    match: Number.isFinite(match) && match >= 0 && match <= 100 ? match : 95,
    liveness: Number.isFinite(liveness) && liveness >= 0 && liveness <= 100 ? liveness : 90,
  };
}

export function manualFaceReviewEnabled() { return isManualFaceReviewEnabled(process.env.HRMS_FACE_MANUAL_REVIEW_ENABLED); }

export function rawCaptureRetentionDays() {
  const days = Number(process.env.HRMS_FACE_RAW_RETENTION_DAYS);
  return Number.isInteger(days) && days >= 1 && days <= 90 ? days : 30;
}

export { encryptBiometricBytes, decryptBiometricBytes };

export async function validateAndNormalizeFaceCapture(file: File): Promise<{ bytes: Buffer; mimeType: "image/jpeg" }> {
  const metadataError = validateFaceCaptureFileMetadata(file);
  if (metadataError) throw new Error(metadataError);
  const sharpModule = await import("sharp");
  const sharp = sharpModule.default;
  const expectedFormat = FORMAT_BY_MIME[file.type as keyof typeof FORMAT_BY_MIME];
  const input = Buffer.from(await file.arrayBuffer());
  const image = sharp(input, { failOn: "error", limitInputPixels: 16_777_216 });
  const metadata = await image.metadata();
  if (metadata.format !== expectedFormat || !metadata.width || !metadata.height || metadata.width < 320 || metadata.height < 320 || metadata.width > 4096 || metadata.height > 4096) throw new Error("A face capture is invalid or too small. Please retake it.");
  const stats = await sharp(input).removeAlpha().stats();
  const brightness = (stats.channels[0].mean + stats.channels[1].mean + stats.channels[2].mean) / 3;
  if (brightness < 28 || brightness > 228) throw new Error("A capture is too dark or too bright. Adjust the light and retake it.");
  if (stats.entropy < 1.8) throw new Error("A capture is too unclear. Hold the camera steady and retake it.");
  // Re-encode to strip EXIF/GPS and ancillary metadata before encryption/storage.
  const normalized = await sharp(input, { failOn: "error", limitInputPixels: 16_777_216 }).rotate().jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  if (normalized.length > 2_800_000) throw new Error("The normalized face capture is too large. Please retake it.");
  return { bytes: normalized, mimeType: "image/jpeg" };
}

export async function runConfiguredFaceChecks(input: Omit<FaceVerificationInput, "matchThreshold" | "livenessThreshold">) {
  const thresholds = faceThresholds();
  const fullInput = { ...input, matchThreshold: thresholds.match, livenessThreshold: thresholds.liveness };
  const matchProvider = getFaceVerificationProvider();
  const livenessProvider = getFaceLivenessProvider();
  if (!matchProvider || !livenessProvider) {
    return {
      verificationStatus: FaceCheckStatus.UNAVAILABLE,
      verificationProvider: matchProvider ? "configured" : null,
      verificationScore: null,
      livenessStatus: FaceCheckStatus.UNAVAILABLE,
      livenessProvider: livenessProvider ? "configured" : null,
      livenessScore: null,
    };
  }
  const [match, liveness] = await Promise.all([matchProvider.verify(fullInput), livenessProvider.verify(fullInput)]);
  const validMatchScore = Number.isFinite(match.score) && match.score >= 0 && match.score <= 100;
  const validLivenessScore = Number.isFinite(liveness.score) && liveness.score >= 0 && liveness.score <= 100;
  return {
    verificationStatus: match.passed && validMatchScore && match.score >= thresholds.match ? FaceCheckStatus.PASSED : FaceCheckStatus.FAILED,
    verificationProvider: typeof match.provider === "string" ? match.provider.slice(0, 100) : null,
    verificationScore: validMatchScore ? match.score : null,
    livenessStatus: liveness.passed && validLivenessScore && liveness.score >= thresholds.liveness ? FaceCheckStatus.PASSED : FaceCheckStatus.FAILED,
    livenessProvider: typeof liveness.provider === "string" ? liveness.provider.slice(0, 100) : null,
    livenessScore: validLivenessScore ? liveness.score : null,
  };
}

export function toPublicFaceEnrollment<T extends { id: string; employeeId: string; status: string; verificationStatus: string; verificationProvider?: string | null; verificationScore?: number | null; livenessStatus: string; livenessProvider?: string | null; livenessScore?: number | null; consentedAt: Date; submittedAt?: Date | null; reenrollmentRequestedAt?: Date | null; reviewedAt?: Date | null; rejectionReason?: string | null; revokedAt?: Date | null; revocationReason?: string | null; createdAt: Date; updatedAt: Date }>(item: T) {
  return {
    id: item.id, employeeId: item.employeeId, status: item.status,
    verificationStatus: item.verificationStatus, verificationProvider: item.verificationProvider,
    verificationScore: item.verificationScore, livenessStatus: item.livenessStatus,
    livenessProvider: item.livenessProvider, livenessScore: item.livenessScore,
    consentedAt: item.consentedAt, submittedAt: item.submittedAt,
    reenrollmentRequestedAt: item.reenrollmentRequestedAt, reviewedAt: item.reviewedAt,
    rejectionReason: item.rejectionReason, revokedAt: item.revokedAt,
    revocationReason: item.revocationReason, createdAt: item.createdAt, updatedAt: item.updatedAt,
  };
}

export function toEmployeeFaceEnrollment<T extends { id: string; status: string; consentedAt: Date; submittedAt?: Date | null; reenrollmentRequestedAt?: Date | null; reviewedAt?: Date | null; rejectionReason?: string | null; revokedAt?: Date | null; revocationReason?: string | null; createdAt: Date; updatedAt: Date }>(item: T) {
  return {
    id: item.id, status: item.status, consentedAt: item.consentedAt, submittedAt: item.submittedAt,
    reenrollmentRequestedAt: item.reenrollmentRequestedAt, reviewedAt: item.reviewedAt,
    rejectionReason: item.rejectionReason, revokedAt: item.revokedAt,
    revocationReason: item.revocationReason, createdAt: item.createdAt, updatedAt: item.updatedAt,
  };
}
