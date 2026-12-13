import { FaceCalibrationAuditAction, FaceCalibrationComparisonStatus, FaceCalibrationSessionStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { consumeRateLimit } from "@/lib/auth";
import { decryptBiometricBytes } from "@/lib/hrms/biometric-crypto";
import { downloadEncryptedHrmsBiometricAsset } from "@/lib/cloudinary";
import { compareFaceEmbeddings, generateCalibrationFaceEmbedding } from "@/lib/hrms/face-recognition";
import { buildFaceCalibrationReport, getCalibrationMinimums, isValidCalibrationPair } from "@/lib/hrms/face-calibration-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const limit = consumeRateLimit(`hrms-calibration-analysis:${auth.id}`, 2, 60 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "Analysis limit reached. Try again later." }, { status: 429, headers });
  const { sessionId } = await params;
  const session = await prisma.faceCalibrationSession.findUnique({ where: { id: sessionId }, select: { id: true, status: true, participants: { where: { consentedAt: { not: null }, withdrawnAt: null, employee: { status: "ACTIVE", archivedAt: null, exit: null } }, select: { id: true, participantNumber: true, employeeId: true, employee: { select: { profilePhotoDocumentId: true, faceEnrollments: { where: { status: "APPROVED" }, select: { activeEmployeeEnrollmentId: true, approvedProfilePhotoDocumentId: true } } } }, samples: { select: { id: true, kind: true, status: true, providerFileId: true, sourceDocumentId: true, deviceCategory: true, lightingCategory: true, capturedAt: true } } } } } });
  if (!session) return NextResponse.json({ error: "Calibration session not found." }, { status: 404, headers });
  if (session.status !== FaceCalibrationSessionStatus.COLLECTING && session.status !== FaceCalibrationSessionStatus.ANALYZED) return NextResponse.json({ error: "This session cannot be analyzed in its current state." }, { status: 409, headers });
  const eligibleParticipants = session.participants.filter((participant) => participant.employee.faceEnrollments.some((enrollment) => enrollment.activeEmployeeEnrollmentId === participant.employeeId && enrollment.approvedProfilePhotoDocumentId === participant.employee.profilePhotoDocumentId));
  const allParticipantSamples = eligibleParticipants.flatMap((participant) => participant.samples.map((sample) => ({ ...sample, participantId: participant.id, participantNumber: participant.participantNumber, employeeId: participant.employeeId })));
  const samples = allParticipantSamples.filter((sample) => sample.status === "VALID" && sample.providerFileId && (sample.kind !== "APPROVED_REFERENCE" || sample.sourceDocumentId === eligibleParticipants.find((participant) => participant.id === sample.participantId)?.employee.profilePhotoDocumentId));
  const embeddings = new Map<string, Float32Array>();
  const failures = new Map<string, string>();
  for (const sample of samples) {
    try {
      const encrypted = await downloadEncryptedHrmsBiometricAsset(sample.providerFileId!);
      try {
        const plain = decryptBiometricBytes(encrypted);
        try { embeddings.set(sample.id, await generateCalibrationFaceEmbedding(plain)); }
        finally { plain.fill(0); }
      } finally { encrypted.fill(0); }
    } catch (error) {
      failures.set(sample.id, error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "INFERENCE_FAILED");
    }
  }
  const comparisons: Array<{ sampleAId: string; sampleBId: string; sameIdentity: boolean; status: FaceCalibrationComparisonStatus; score: number | null; failureCode: string | null }> = [];
  const eligible = samples.filter((sample) => embeddings.has(sample.id));
  for (let i = 0; i < samples.length; i++) for (let j = i + 1; j < samples.length; j++) {
    const a = samples[i], b = samples[j];
    if (!isValidCalibrationPair(a, b)) continue;
    const sameIdentity = a.employeeId === b.employeeId;
    const ea = embeddings.get(a.id), eb = embeddings.get(b.id);
    if (!ea || !eb) {
      comparisons.push({ sampleAId: a.id, sampleBId: b.id, sameIdentity, status: FaceCalibrationComparisonStatus.FAILED, score: null, failureCode: failures.get(a.id) || failures.get(b.id) || "INFERENCE_FAILED" });
      continue;
    }
    const score = compareFaceEmbeddings(ea, eb);
    comparisons.push(Number.isFinite(score) ? { sampleAId: a.id, sampleBId: b.id, sameIdentity, status: FaceCalibrationComparisonStatus.VALID, score, failureCode: null } : { sampleAId: a.id, sampleBId: b.id, sameIdentity, status: FaceCalibrationComparisonStatus.FAILED, score: null, failureCode: "INVALID_EMBEDDING" });
  }
  if (comparisons.length > 25_000) return NextResponse.json({ error: "This dataset exceeds the safe analysis size. Close this session and split participants into smaller sessions." }, { status: 413, headers });
  const participantByEmployee = new Map(session.participants.map((participant) => [participant.employeeId, participant]));
  const report = buildFaceCalibrationReport({
    genuine: comparisons.filter((row) => row.sameIdentity && row.status === "VALID").map((row) => ({ participantKey: participantByEmployee.get(samples.find((sample) => sample.id === row.sampleAId)!.employeeId)!.id, score: row.score! })),
    impostor: comparisons.filter((row) => !row.sameIdentity && row.status === "VALID").map((row) => ({ participantAKey: participantByEmployee.get(samples.find((sample) => sample.id === row.sampleAId)!.employeeId)!.id, participantBKey: participantByEmployee.get(samples.find((sample) => sample.id === row.sampleBId)!.employeeId)!.id, score: row.score! })),
    uniqueEmployees: new Set(eligible.map((sample) => sample.employeeId)).size,
    employeeCaptureCounts: [...new Set(eligible.map((sample) => sample.employeeId))].map((employeeId) => new Set(eligible.filter((sample) => sample.employeeId === employeeId && sample.kind === "CALIBRATION_CAPTURE").map((sample) => sample.capturedAt.toISOString().slice(0, 10))).size),
    employeeSampleCounts: [...new Set(eligible.map((sample) => sample.employeeId))].map((employeeId) => eligible.filter((sample) => sample.employeeId === employeeId).length),
    deviceCategories: eligible.flatMap((sample) => sample.deviceCategory ? [sample.deviceCategory] : []),
    lightingCategories: eligible.flatMap((sample) => sample.lightingCategory ? [sample.lightingCategory] : []),
    rejectedSamples: allParticipantSamples.filter((sample) => sample.status !== "VALID" || !samples.includes(sample)).length + session.participants.filter((participant) => !eligibleParticipants.includes(participant)).length + failures.size,
    minimums: getCalibrationMinimums(),
  });
  for (const embedding of embeddings.values()) embedding.fill(0);
  await prisma.$transaction(async (tx) => {
    await tx.faceCalibrationComparison.deleteMany({ where: { sessionId } });
    for (let offset = 0; offset < comparisons.length; offset += 500) await tx.faceCalibrationComparison.createMany({ data: comparisons.slice(offset, offset + 500).map((row) => ({ ...row, sessionId })) });
    await tx.faceCalibrationSession.update({ where: { id: sessionId }, data: { status: FaceCalibrationSessionStatus.ANALYZED, qualityStatus: report.qualityStatus, recommendedThreshold: report.recommendedThreshold, report: report as unknown as Prisma.InputJsonValue, analyzedAt: new Date() } });
    await tx.faceCalibrationAudit.create({ data: { sessionId, actorId: auth.id, action: FaceCalibrationAuditAction.ANALYSIS_COMPLETED, details: { qualityStatus: report.qualityStatus, comparisonCount: comparisons.length, validSamples: eligible.length } } });
  });
  return NextResponse.json({ report, sampleFailures: failures.size, failedComparisons: comparisons.filter((row) => row.status === "FAILED").length }, { headers });
}
