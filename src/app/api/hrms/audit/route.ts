import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
const actorSelect = { id: true, firstName: true, lastName: true, role: true } as const;
const employeeSelect = { id: true, employeeCode: true, firstName: true, lastName: true } as const;
function parseDate(value: string | null) { if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null; const date = new Date(`${value}T00:00:00.000Z`); return date.toISOString().slice(0, 10) === value ? date : null; }

export async function GET(request: NextRequest) {
  const auth = await requireHrmsAdmin(request);
  if (isHrmsAuthFailure(auth)) return auth;
  const params = request.nextUrl.searchParams;
  const from = parseDate(params.get("from")); const to = parseDate(params.get("to"));
  if ((params.has("from") && !from) || (params.has("to") && !to) || (from && to && from > to)) return NextResponse.json({ error: "Choose a valid audit date range." }, { status: 400, headers });
  const employeeId = params.get("employeeId")?.slice(0, 100) || undefined;
  const actorId = params.get("actorId")?.slice(0, 100) || undefined;
  const actionFilter = params.get("action")?.trim().slice(0, 100).toLowerCase() || "";
  const categoryFilter = params.get("category")?.trim().slice(0, 80).toLowerCase() || "";
  const entityFilter = params.get("entity")?.trim().slice(0, 100).toLowerCase() || "";
  const outcomeFilter = params.get("outcome")?.trim().slice(0, 30).toLowerCase() || "";
  const after = from ?? new Date(Date.now() - 90 * 86_400_000);
  const before = to ? new Date(to.getTime() + 86_400_000) : new Date(Date.now() + 1);
  const period = { gte: after, lt: before };
  const [lifecycle, assignment, payroll, summaries, leave, leaveConfig, attendance, face, settlements, ledger, loginAttempts] = await Promise.all([
    prisma.employeeLifecycleEvent.findMany({ where: { createdAt: period, ...(employeeId ? { employeeId } : {}), ...(actorId ? { actorId } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, action: true, createdAt: true, actor: { select: actorSelect }, employee: { select: employeeSelect } } }),
    prisma.employeeAssignmentHistory.findMany({ where: { createdAt: period, ...(employeeId ? { employeeId } : {}), ...(actorId ? { changedById: actorId } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, changeType: true, effectiveDate: true, createdAt: true, reason: true, changedBy: { select: actorSelect }, employee: { select: employeeSelect } } }),
    prisma.payrollAudit.findMany({ where: { createdAt: period, ...(actorId ? { actorId } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, itemId: true, action: true, createdAt: true, reason: true, actor: { select: actorSelect }, preparation: { select: { month: true } } } }),
    prisma.monthlyAttendanceSummaryAudit.findMany({ where: { createdAt: period, ...(actorId ? { actorId } : {}), ...(employeeId ? { summary: { employeeId } } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, action: true, createdAt: true, fromStatus: true, toStatus: true, actor: { select: actorSelect }, summary: { select: { employee: { select: employeeSelect }, month: true } } } }),
    prisma.leaveApplicationHistory.findMany({ where: { createdAt: period, ...(actorId ? { actorId } : {}), ...(employeeId ? { application: { employeeId } } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, action: true, createdAt: true, reason: true, fromStatus: true, toStatus: true, actor: { select: actorSelect }, application: { select: { employee: { select: employeeSelect } } } } }),
    prisma.leaveConfigurationAudit.findMany({ where: { createdAt: period, ...(actorId ? { actorId } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, action: true, entityType: true, entityId: true, createdAt: true, reason: true, actor: { select: actorSelect } } }),
    prisma.attendanceEvent.findMany({ where: { occurredAt: period, ...(employeeId ? { employeeId } : {}), ...(actorId ? { actorId } : {}) }, orderBy: { occurredAt: "desc" }, take: 150, select: { id: true, eventType: true, occurredAt: true, actor: { select: actorSelect }, employee: { select: employeeSelect } } }),
    prisma.faceEnrollmentAudit.findMany({ where: { createdAt: period, ...(actorId ? { actorId } : {}), ...(employeeId ? { enrollment: { employeeId } } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, action: true, reason: true, createdAt: true, actor: { select: actorSelect }, enrollment: { select: { employee: { select: employeeSelect } } } } }),
    prisma.employeeSettlementAudit.findMany({ where: { createdAt: period, ...(actorId ? { actorId } : {}), ...(employeeId ? { settlement: { employeeId } } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, action: true, createdAt: true, actor: { select: actorSelect }, settlement: { select: { employee: { select: employeeSelect } } } } }),
    prisma.leaveLedgerEntry.findMany({ where: { createdAt: period, ...(actorId ? { performedById: actorId } : {}), ...(employeeId ? { employeeId } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, type: true, direction: true, createdAt: true, reason: true, performedBy: { select: actorSelect }, employee: { select: employeeSelect } } }),
    prisma.loginAttempt.findMany({ where: { createdAt: period, ...(actorId ? { userId: actorId } : {}), ...(employeeId ? { user: { hrmsEmployees: { some: { id: employeeId } } } } : {}) }, orderBy: { createdAt: "desc" }, take: 150, select: { id: true, outcome: true, failureCategory: true, requestId: true, userId: true, createdAt: true, user: { select: actorSelect } } }).catch(() => null),
  ]);
  const payrollItems = await prisma.payrollItem.findMany({ where: { id: { in: payroll.map((row) => row.itemId).filter((id): id is string => Boolean(id)) }, ...(employeeId ? { employeeId } : {}) }, select: { id: true, employee: { select: employeeSelect } } });
  const payrollItemEmployees = new Map(payrollItems.map((item) => [item.id, item.employee]));
  const rows = [
    ...lifecycle.map((row) => ({ id: `employee:${row.id}`, at: row.createdAt, category: "Employee", action: row.action, actor: row.actor, employee: row.employee, entity: "Employee", reason: null as string | null, outcome: "Recorded" })),
    ...assignment.map((row) => ({ id: `assignment:${row.id}`, at: row.createdAt, category: "Employee", action: `ASSIGNMENT_${row.changeType}`, actor: row.changedBy, employee: row.employee, entity: "Employee assignment", reason: row.reason, outcome: "Recorded" })),
    ...payroll.filter((row) => !employeeId || (row.itemId && payrollItemEmployees.has(row.itemId))).map((row) => ({ id: `payroll:${row.id}`, at: row.createdAt, category: "Payroll", action: row.action, actor: row.actor, employee: row.itemId ? payrollItemEmployees.get(row.itemId) ?? null : null, entity: `Payroll ${row.preparation.month.toISOString().slice(0, 7)}`, reason: row.reason, outcome: "Recorded" })),
    ...summaries.map((row) => ({ id: `summary:${row.id}`, at: row.createdAt, category: "Attendance summary", action: row.action, actor: row.actor, employee: row.summary.employee, entity: `Monthly summary ${row.summary.month.toISOString().slice(0, 7)}`, reason: [row.fromStatus, row.toStatus].filter(Boolean).join(" → ") || null, outcome: "Recorded" })),
    ...leave.map((row) => ({ id: `leave:${row.id}`, at: row.createdAt, category: "Leave", action: row.action, actor: row.actor, employee: row.application.employee, entity: "Leave application", reason: row.reason || [row.fromStatus, row.toStatus].filter(Boolean).join(" → ") || null, outcome: "Recorded" })),
    ...leaveConfig.map((row) => ({ id: `leave-config:${row.id}`, at: row.createdAt, category: "Leave settings", action: row.action, actor: row.actor, employee: null, entity: `${row.entityType} · ${row.entityId}`, reason: row.reason, outcome: "Recorded" })),
    ...attendance.map((row) => ({ id: `attendance:${row.id}`, at: row.occurredAt, category: "Attendance", action: row.eventType, actor: row.actor, employee: row.employee, entity: "Attendance event", reason: null, outcome: row.eventType.includes("FAILED") ? "Failed" : "Recorded" })),
    ...face.map((row) => ({ id: `face:${row.id}`, at: row.createdAt, category: "Face enrollment", action: String(row.action), actor: row.actor, employee: row.enrollment.employee, entity: "Face enrollment", reason: row.reason, outcome: "Recorded" })),
    ...settlements.map((row) => ({ id: `settlement:${row.id}`, at: row.createdAt, category: "Employee settlement", action: row.action, actor: row.actor, employee: row.settlement.employee, entity: "Employee settlement", reason: null, outcome: "Recorded" })),
    ...ledger.map((row) => ({ id: `ledger:${row.id}`, at: row.createdAt, category: "Leave ledger", action: `${row.type}_${row.direction}`, actor: row.performedBy, employee: row.employee, entity: "Leave ledger entry", reason: row.reason, outcome: "Recorded" })),
    ...(loginAttempts ?? []).map((row) => ({ id: `login:${row.id}`, at: row.createdAt, category: "Authentication", action: `LOGIN_${row.outcome}`, actor: row.user, employee: null, entity: "Authentication attempt", reason: row.failureCategory, outcome: row.outcome === "SUCCESS" ? "Succeeded" : row.outcome === "RATE_LIMITED" ? "Rate limited" : "Failed" })),
  ].filter((row) => (!employeeId || row.employee?.id === employeeId) && (!actionFilter || row.action.toLowerCase().includes(actionFilter)) && (!categoryFilter || row.category.toLowerCase() === categoryFilter) && (!entityFilter || row.entity.toLowerCase().includes(entityFilter)) && (!outcomeFilter || row.outcome.toLowerCase() === outcomeFilter)).sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 500).map((row) => ({ ...row, actor: row.actor ? { id: row.actor.id, name: `${row.actor.firstName} ${row.actor.lastName}`, role: row.actor.role } : null, employee: row.employee ? { id: row.employee.id, name: `${row.employee.firstName} ${row.employee.lastName}`, employeeCode: row.employee.employeeCode } : null }));
  return NextResponse.json({ items: rows, window: { from: after.toISOString().slice(0, 10), to: new Date(before.getTime() - 1).toISOString().slice(0, 10) }, capped: rows.length === 500, loginAttemptTrackingAvailable: loginAttempts !== null }, { headers });
}
