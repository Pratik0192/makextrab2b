import { FaceCalibrationAuditAction, FaceEnrollmentStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { isAuthFailure, requireSuperAdmin } from "@/lib/admin-api";
import { prisma } from "@/lib/prisma";
import { consumeRateLimit } from "@/lib/auth";

const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const [sessions, eligibleEmployees, activeCalibration] = await Promise.all([
    prisma.faceCalibrationSession.findMany({ orderBy: { createdAt: "desc" }, take: 50, select: { id: true, title: true, status: true, qualityStatus: true, report: true, recommendedThreshold: true, approvedThreshold: true, datasetClosedAt: true, createdAt: true, analyzedAt: true, _count: { select: { participants: true, samples: true, comparisons: true } } } }),
    prisma.employee.findMany({ where: { status: "ACTIVE", archivedAt: null, exit: null, profilePhotoDocumentId: { not: null }, faceEnrollments: { some: { status: FaceEnrollmentStatus.APPROVED } } }, select: { id: true, employeeCode: true, firstName: true, lastName: true, profilePhotoDocumentId: true, faceEnrollments: { where: { status: FaceEnrollmentStatus.APPROVED }, select: { approvedProfilePhotoDocumentId: true, activeEmployeeEnrollmentId: true } } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }] }),
    prisma.faceCalibrationSession.findFirst({ where: { status: "ACTIVE" }, orderBy: { configurationVerifiedAt: "desc" }, select: { approvedThreshold: true } }),
  ]);
  const threshold = process.env.HRMS_SFACE_COSINE_THRESHOLD;
  const parsed = threshold === undefined || !threshold.trim() ? null : Number(threshold);
  const configuredThresholdStatus = parsed === null ? "NOT_CONFIGURED" : Number.isFinite(parsed) && parsed >= -1 && parsed <= 1 ? "CONFIGURED" : "INVALID";
  const verifiedThresholdStatus = configuredThresholdStatus === "CONFIGURED" && activeCalibration?.approvedThreshold === parsed ? "VERIFIED" : "NOT_VERIFIED";
  return NextResponse.json({ sessions, eligibleEmployees: eligibleEmployees.filter((employee) => employee.faceEnrollments.some((enrollment) => enrollment.activeEmployeeEnrollmentId === employee.id && enrollment.approvedProfilePhotoDocumentId === employee.profilePhotoDocumentId)).map(({ id, employeeCode, firstName, lastName }) => ({ id, employeeCode, firstName, lastName })), configuredThresholdStatus, verifiedThresholdStatus }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireSuperAdmin(request);
  if (isAuthFailure(auth)) return auth;
  const limit = consumeRateLimit(`hrms-calibration-session:${auth.id}`, 5, 60 * 60_000);
  if (!limit.allowed) return NextResponse.json({ error: "Too many calibration sessions. Try again later." }, { status: 429, headers });
  const body = await request.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 120) : "";
  const employeeIds = Array.isArray(body?.employeeIds) ? [...new Set(body.employeeIds.filter((id: unknown) => typeof id === "string" && id.length <= 100))] as string[] : [];
  if (!title || employeeIds.length < 2 || employeeIds.length > 30) return NextResponse.json({ error: "Enter a title and select between 2 and 30 eligible employees." }, { status: 400, headers });
  const eligible = await prisma.employee.findMany({ where: { id: { in: employeeIds }, status: "ACTIVE", archivedAt: null, exit: null, profilePhotoDocumentId: { not: null }, faceEnrollments: { some: { status: FaceEnrollmentStatus.APPROVED } } }, select: { id: true, profilePhotoDocumentId: true, faceEnrollments: { where: { status: FaceEnrollmentStatus.APPROVED }, select: { approvedProfilePhotoDocumentId: true, activeEmployeeEnrollmentId: true } } } });
  if (eligible.length !== employeeIds.length || eligible.some((employee) => !employee.faceEnrollments.some((enrollment) => enrollment.activeEmployeeEnrollmentId === employee.id && enrollment.approvedProfilePhotoDocumentId === employee.profilePhotoDocumentId))) return NextResponse.json({ error: "One or more selected employees are not eligible for calibration." }, { status: 409, headers });
  const session = await prisma.$transaction(async (tx) => {
    const created = await tx.faceCalibrationSession.create({ data: { title, createdById: auth.id, participants: { create: employeeIds.map((employeeId, index) => ({ employeeId, participantNumber: index + 1 })) } }, select: { id: true, title: true, status: true, createdAt: true } });
    await tx.faceCalibrationAudit.create({ data: { sessionId: created.id, actorId: auth.id, action: FaceCalibrationAuditAction.SESSION_CREATED, details: { participantCount: employeeIds.length } } });
    return created;
  });
  return NextResponse.json({ session }, { status: 201, headers });
}
