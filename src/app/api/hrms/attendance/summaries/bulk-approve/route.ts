import { AttendanceSummaryStatus } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { approveAndLockAttendanceSummary, attendanceSummaryApprovalBlockers } from "@/lib/hrms/attendance-summary-workflow";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
function monthRange(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  const [year, month] = value.split("-").map(Number);
  return { key: value, start: new Date(Date.UTC(year, month - 1, 1)) };
}
const summarySelect = { id: true, employeeId: true, month: true, version: true, status: true, calculationStatus: true, configurationSnapshot: true, result: true, blockingIssues: true, lockedAt: true, employee: { select: { employeeCode: true, firstName: true, lastName: true } } } as const;
type SummaryRow = Awaited<ReturnType<typeof prisma.monthlyAttendanceSummary.findMany<{ select: typeof summarySelect }>>>[number];
const label = (item: SummaryRow) => `${item.employee.firstName} ${item.employee.lastName} · ${item.employee.employeeCode}`;

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const range = monthRange(request.nextUrl.searchParams.get("month"));
  if (!range) return NextResponse.json({ error: "Choose a valid attendance month." }, { status: 400, headers });
  const summaries = await prisma.monthlyAttendanceSummary.findMany({ where: { month: range.start }, orderBy: [{ employee: { lastName: "asc" } }, { employee: { firstName: "asc" } }], select: summarySelect });
  let eligible = 0, blocked = 0, alreadyApproved = 0, requiresCalculation = 0, legacyProtection = 0;
  const candidates: Array<{ id: string; version: number }> = [];
  for (const item of summaries) {
    if (item.status === AttendanceSummaryStatus.LOCKED) { alreadyApproved++; continue; }
    if (item.status === AttendanceSummaryStatus.APPROVED) { alreadyApproved++; if (!item.lockedAt) legacyProtection++; continue; }
    if (item.status !== AttendanceSummaryStatus.CALCULATED && item.status !== AttendanceSummaryStatus.REVIEWED) { requiresCalculation++; continue; }
    const blockers = await prisma.$transaction((tx) => attendanceSummaryApprovalBlockers(tx, item));
    if (blockers.length) blocked++; else { eligible++; candidates.push({ id: item.id, version: item.version }); }
  }
  return NextResponse.json({ month: range.key, scope: "Entire selected month", total: summaries.length, eligible, blocked, alreadyApproved, requiresCalculation, legacyProtection, candidates }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  const range = monthRange(body?.month);
  if (!range) return NextResponse.json({ error: "Choose a valid attendance month." }, { status: 400, headers });
  if (!Number.isSafeInteger(body?.previewTotal) || body.previewTotal < 0 || !Array.isArray(body?.candidates) || body.candidates.length > 10_000 || body.candidates.some((candidate: unknown) => !candidate || typeof candidate !== "object" || typeof (candidate as { id?: unknown }).id !== "string" || !Number.isSafeInteger((candidate as { version?: unknown }).version))) return NextResponse.json({ error: "Refresh the approval preview before continuing." }, { status: 400, headers });
  const summaries = await prisma.monthlyAttendanceSummary.findMany({ where: { month: range.start }, orderBy: [{ employee: { lastName: "asc" } }, { employee: { firstName: "asc" } }], select: summarySelect });
  if (summaries.length !== body.previewTotal) return NextResponse.json({ error: "The selected month changed after the preview. Refresh the summary list and review a new approval preview." }, { status: 409, headers });
  const expected = new Map((body.candidates as Array<{ id: string; version: number }>).map((candidate) => [candidate.id, candidate.version]));
  const candidateRows = summaries.filter((item) => expected.has(item.id));
  if (candidateRows.length !== expected.size) return NextResponse.json({ error: "The eligible summary set changed after the preview. Refresh and review a new approval preview." }, { status: 409, headers });
  const approved: Array<{ employee: string }> = [];
  const skipped: Array<{ employee: string; reason: string }> = [];
  const failed: Array<{ employee: string; reason: string }> = [];
  for (const item of summaries) {
    const employee = label(item);
    if (!expected.has(item.id)) {
      if (item.status === AttendanceSummaryStatus.LOCKED || item.status === AttendanceSummaryStatus.APPROVED) {
        skipped.push({ employee, reason: item.status === AttendanceSummaryStatus.APPROVED && !item.lockedAt ? "Previously approved; protection must be completed separately." : "Already approved and protected." });
      } else if (item.status !== AttendanceSummaryStatus.CALCULATED && item.status !== AttendanceSummaryStatus.REVIEWED) {
        skipped.push({ employee, reason: "Needs calculation before approval." });
      } else {
        const blockers = await prisma.$transaction((tx) => attendanceSummaryApprovalBlockers(tx, item));
        skipped.push({ employee, reason: blockers.length ? blockers.join(" ") : "This summary became eligible after the preview. Refresh and confirm again before approving it." });
      }
      continue;
    }
    if (expected.get(item.id) !== item.version) {
      skipped.push({ employee, reason: "The summary version changed after the preview. Recalculate or refresh before approving." });
      continue;
    }
    try {
      await prisma.$transaction((tx) => approveAndLockAttendanceSummary(tx, item.id, item.version, auth.id), { isolationLevel: "Serializable" });
      approved.push({ employee });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Approval failed unexpectedly.";
      const concurrent = typeof error === "object" && error !== null && "code" in error && error.code === "P2034";
      const safeMessage = message.startsWith("ATTENDANCE_BLOCKED:") ? message.slice("ATTENDANCE_BLOCKED:".length) : message === "STALE_VERSION" ? "The summary changed after the confirmation preview. Refresh and retry." : message === "NOT_FOUND" ? "The summary no longer exists." : concurrent ? "A concurrent update prevented approval. Refresh and retry." : "Approval failed. Review this employee summary and retry.";
      if (message.startsWith("ATTENDANCE_BLOCKED:") || message === "STALE_VERSION" || message === "NOT_FOUND") skipped.push({ employee, reason: safeMessage });
      else failed.push({ employee, reason: safeMessage });
    }
  }
  return NextResponse.json({ month: range.key, scope: "Entire selected month", total: body.previewTotal, approved, skipped, failed }, { headers });
}
