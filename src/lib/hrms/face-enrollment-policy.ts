export type FaceSubmissionStatus = "PENDING_APPROVAL" | "PENDING_VERIFICATION";

export const FACE_ENROLLMENT_FORM_HEADERS = { "Content-Type": false } as const;
const SUPPORTED_FACE_CAPTURE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function isManualFaceReviewEnabled(value: string | undefined): boolean {
  return value === "true";
}

export function isFaceEnrollmentConsentAccepted(value: unknown): boolean {
  return value === "true";
}

export function hasExplicitFaceEnrollmentConsent(form: FormData): boolean {
  const values = form.getAll("consent");
  return values.length === 1 && isFaceEnrollmentConsentAccepted(values[0]);
}

export function getSingleFaceEnrollmentCapture(form: FormData): File | null {
  const files = form.getAll("capture");
  if (files.length !== 1 || !(files[0] instanceof File) || files[0].size === 0) return null;
  return files[0];
}

export function validateFaceCaptureFileMetadata(file: Pick<File, "type" | "size"> | null): string | null {
  if (!file) return "The front-facing face capture is missing. Please capture one clear photograph.";
  if (!SUPPORTED_FACE_CAPTURE_MIME_TYPES.has(file.type) || file.size < 16 || file.size > 2 * 1024 * 1024) {
    return "Use one clear JPG, PNG, or WEBP front-facing photograph up to 2 MB.";
  }
  return null;
}

export function decideFaceSubmissionStatus(matchStatus: string, livenessStatus: string, manualReviewEnabled: boolean): FaceSubmissionStatus {
  if (matchStatus === "PASSED" && livenessStatus === "PASSED" || manualReviewEnabled) return "PENDING_APPROVAL";
  return "PENDING_VERIFICATION";
}

export function canApproveFaceEnrollment(status: string, matchStatus: string, livenessStatus: string, manualReviewEnabled: boolean) {
  const providerChecksPassed = matchStatus === "PASSED" && livenessStatus === "PASSED";
  if (status === "PENDING_APPROVAL") return providerChecksPassed || manualReviewEnabled;
  return status === "PENDING_VERIFICATION" && manualReviewEnabled;
}

export function requiresManualFaceEnrollmentApprovalReason(status: string, matchStatus: string, livenessStatus: string) {
  return status === "PENDING_VERIFICATION" || matchStatus !== "PASSED" || livenessStatus !== "PASSED";
}

export function manuallyApprovedCheckLabels(status: string, matchStatus: string, livenessStatus: string) {
  if (status !== "APPROVED") return null;
  return {
    identity: matchStatus === "PASSED" ? "Passed" : matchStatus === "FAILED" ? "Manual review approved after failed identity check" : "Manual review approved",
    liveness: livenessStatus === "PASSED" ? "Passed" : livenessStatus === "FAILED" ? "Failed" : "Not performed",
  };
}
