export type FaceSubmissionStatus = "PENDING_APPROVAL" | "PENDING_VERIFICATION";
export function decideFaceSubmissionStatus(matchStatus: string, livenessStatus: string, manualReviewEnabled: boolean): FaceSubmissionStatus {
  if (matchStatus === "PASSED" && livenessStatus === "PASSED" || manualReviewEnabled) return "PENDING_APPROVAL";
  return "PENDING_VERIFICATION";
}

export function canApproveFaceEnrollment(status: string, matchStatus: string, livenessStatus: string, manualReviewEnabled: boolean) {
  return status === "PENDING_APPROVAL" && ((matchStatus === "PASSED" && livenessStatus === "PASSED") || manualReviewEnabled);
}
