import { AttendanceSummaryStatus, Prisma } from "@/generated/prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isHrmsAuthFailure, requireHrmsAdmin } from "@/lib/hrms/permissions";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { isWeeklyOffOn } from "@/lib/hrms/schedule";
import { aggregateAttendanceDays, attendancePolicyVersionForDate, calculateAttendanceDay, getAttendanceCalculationConfig, type AttendanceDayInput } from "@/lib/hrms/attendance-calculation";
import { reconcileAutomaticCheckouts } from "@/lib/hrms/automatic-checkout";
import { blockingMonthlyReviewExceptions, weeklyOffOutcomeFromEvents } from "@/lib/hrms/weekly-off-attendance";
import { monthlyWorkingDayPolicy } from "@/lib/hrms/monthly-working-days";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache", Vary: "Cookie" };
function parseMonth(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  const [year, month] = value.split("-").map(Number);
  return { key: value, from: new Date(Date.UTC(year, month - 1, 1)), to: new Date(Date.UTC(year, month, 1)) };
}
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const previousDay = (date: Date) => dateKey(new Date(date.getTime() - 86_400_000));

export async function POST(request: NextRequest) {
  const auth = await requireHrmsAdmin(request); if (isHrmsAuthFailure(auth)) return auth;
  const body = await request.json().catch(() => null);
  const range = parseMonth(body?.month);
  if (!range) return NextResponse.json({ error: "Choose a valid attendance month." }, { status: 400, headers });
  if (body.employeeId !== undefined && (typeof body.employeeId !== "string" || !body.employeeId)) return NextResponse.json({ error: "Choose a valid employee." }, { status: 400, headers });
  try { await reconcileAutomaticCheckouts(); }
  catch { return NextResponse.json({ error: "Automatic checkout reconciliation failed. No attendance summary was recalculated; retry after reviewing server logs." }, { status: 503, headers }); }
  let config;
  try { config = getAttendanceCalculationConfig(); } catch {
    return NextResponse.json({ error: "HRMS attendance calculation configuration is invalid. Review the server-only HRMS calculation settings." }, { status: 503, headers });
  }
  const nowAt = new Date();
  const nowDate = dateKey(attendanceDateValue(nowAt));
  const latestDate = range.to.getTime() - 86_400_000 < new Date(`${nowDate}T00:00:00Z`).getTime() ? previousDay(range.to) : nowDate;
  const employees = await prisma.employee.findMany({
    where: { joiningDate: { lt: range.to }, ...(body.employeeId ? { id: body.employeeId } : {}) },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    select: {
      id: true, employeeCode: true, firstName: true, lastName: true, joiningDate: true, weeklyOffDay: true, shift: { select: { startTime: true, endTime: true, gracePeriodMinutes: true } },
      department: { select: { name: true } }, designation: { select: { name: true } }, exit: { select: { lastWorkingDate: true } },
      history: { orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }], select: { effectiveDate: true, createdAt: true, previousShiftStartTime: true, previousShiftEndTime: true, previousShiftGraceMinutes: true, newShiftStartTime: true, newShiftEndTime: true, newShiftGraceMinutes: true, previousWeeklyOffDay: true, newWeeklyOffDay: true } },
      attendance: { where: { attendanceDate: { gte: range.from, lt: range.to } }, orderBy: { attendanceDate: "asc" }, select: { attendanceDate: true, checkInAt: true, checkOutAt: true, policyVersion: true, checkoutSource: true, automaticCheckoutProcessedAt: true, shiftStartTimeSnapshot: true, shiftEndTimeSnapshot: true, shiftGracePeriodMinutesSnapshot: true, weeklyOffSnapshot: true, events: { where: { eventType: "ATTENDANCE_EXCEPTION" }, orderBy: { createdAt: "desc" }, select: { details: true } } } },
      attendanceExceptions: { where: { resolvedAt: null, OR: [{ attendance: { attendanceDate: { gte: range.from, lt: range.to } } }, { attendanceId: null, createdAt: { gte: new Date(range.from.getTime() - 330 * 60_000), lt: new Date(range.to.getTime() - 330 * 60_000) } }] }, select: { attendanceId: true, type: true, createdAt: true, attendance: { select: { attendanceDate: true } } } },
      attendanceCorrections: { where: { status: "PENDING", attendanceDate: { gte: range.from, lt: range.to } }, select: { attendanceDate: true } },
    },
  });
  if (body.employeeId && !employees.length) return NextResponse.json({ error: "Employee not found for this month." }, { status: 404, headers });
  const employeeIds = employees.map((employee) => employee.id);
  const monthlyPolicies = new Map(employees.map((employee) => [employee.id, monthlyWorkingDayPolicy({ month: range.key, joiningDate: dateKey(employee.joiningDate), lastWorkingDate: employee.exit?.lastWorkingDate ? dateKey(employee.exit.lastWorkingDate) : null, history: employee.history, weeklyOffSnapshots: new Map(employee.attendance.map((record) => [dateKey(record.attendanceDate), record.weeklyOffSnapshot])) })]));
  const [approvedLeave, leaveResolutions] = employeeIds.length ? await Promise.all([prisma.leaveApplication.findMany({ where: { employeeId: { in: employeeIds }, status: { in: ["APPROVED", "CANCELLATION_REQUESTED"] }, startDate: { lt: range.to }, endDate: { gte: range.from } }, select: { id: true, employeeId: true, approvedIsPaid: true, approvedContributions: true } }), prisma.leaveAttendanceResolution.findMany({ where: { application: { employeeId: { in: employeeIds } }, date: { gte: range.from, lt: range.to } }, select: { applicationId: true, date: true, resolution: true } })]) : [[], []];
  const resolutionByApplicationDate = new Map(leaveResolutions.map((item) => [`${item.applicationId}:${dateKey(item.date)}`, item.resolution]));
  const leaveByEmployeeDate = new Map<string, { paidDays: number; unpaidDays: number; conflicting: boolean; resolution?: "ATTENDANCE_PREVAILS" | "LEAVE_PREVAILS" }>();
  for (const application of approvedLeave) {
    const contributions = Array.isArray(application.approvedContributions) ? application.approvedContributions as Array<{ date: string; days: number }> : [];
    for (const contribution of contributions) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(contribution.date) || contribution.date < dateKey(range.from) || contribution.date >= dateKey(range.to) || typeof contribution.days !== "number") continue;
      const applicableWeeklyOff = monthlyPolicies.get(application.employeeId)?.weeklyOffByDate[contribution.date] ?? null;
      if (isWeeklyOffOn(new Date(`${contribution.date}T00:00:00.000Z`), applicableWeeklyOff)) continue;
      const resolution = resolutionByApplicationDate.get(`${application.id}:${contribution.date}`);
      if (resolution === "ATTENDANCE_PREVAILS") continue;
      const key = `${application.employeeId}:${contribution.date}`;
      const value = leaveByEmployeeDate.get(key) ?? { paidDays: 0, unpaidDays: 0, conflicting: false };
      if (application.approvedIsPaid === true) value.paidDays += contribution.days;
      else value.unpaidDays += contribution.days;
      if (resolution === "LEAVE_PREVAILS") value.resolution = "LEAVE_PREVAILS";
      if (value.paidDays + value.unpaidDays > 1) value.conflicting = true;
      leaveByEmployeeDate.set(key, value);
    }
  }
  const summaries = employees.map((employee) => {
    const attendanceByDate = new Map(employee.attendance.map((record) => [dateKey(record.attendanceDate), record]));
    const monthlyPolicy = monthlyPolicies.get(employee.id)!;
    const employeeConfig = { ...config, salaryDivisor: monthlyPolicy.salaryDivisor, blockers: [...config.blockers, ...monthlyPolicy.blockers] };
    const reviewExceptions = employee.attendanceExceptions.map((item) => {
      const exceptionDate = item.attendance?.attendanceDate ? dateKey(item.attendance.attendanceDate) : dateKey(attendanceDateValue(item.createdAt));
      const record = item.attendanceId ? attendanceByDate.get(exceptionDate) ?? null : null;
      const weeklyOffDay = monthlyPolicy.weeklyOffByDate[exceptionDate] ?? null;
      const isWeeklyOff = isWeeklyOffOn(new Date(`${exceptionDate}T00:00:00.000Z`), weeklyOffDay);
      const outcome = record ? weeklyOffOutcomeFromEvents(record.events) : null;
      return { employeeId: employee.id, type: item.type, attendanceId: item.attendanceId, attendanceDate: item.attendance?.attendanceDate ? exceptionDate : null, selectedDate: exceptionDate, isWeeklyOff, outcome };
    });
    const exceptionDays = new Set(blockingMonthlyReviewExceptions(reviewExceptions, employee.id).map((item) => item.selectedDate));
    const pendingDays = new Set(employee.attendanceCorrections.map((item) => dateKey(item.attendanceDate)));
    const history = employee.history.filter((item) => item.newShiftStartTime || item.newShiftEndTime || item.previousShiftStartTime || item.previousShiftEndTime);
    const daily: ReturnType<typeof calculateAttendanceDay>[] = [];
    for (let cursor = range.from; cursor < range.to; cursor = new Date(cursor.getTime() + 86_400_000)) {
      const key = dateKey(cursor);
      if (key > latestDate) continue;
      const record = attendanceByDate.get(key) ?? null;
      const priorHistory = history.filter((item) => dateKey(item.effectiveDate) <= key).at(-1);
      const firstFutureHistory = history.find((item) => dateKey(item.effectiveDate) > key);
      let shift = employee.shift;
      const weeklyOffDay = monthlyPolicy.weeklyOffByDate[key] ?? null;
      if (priorHistory) {
        shift = priorHistory.newShiftStartTime && priorHistory.newShiftEndTime && priorHistory.newShiftGraceMinutes !== null ? { startTime: priorHistory.newShiftStartTime, endTime: priorHistory.newShiftEndTime, gracePeriodMinutes: priorHistory.newShiftGraceMinutes } : null;
      } else if (firstFutureHistory) {
        shift = firstFutureHistory.previousShiftStartTime && firstFutureHistory.previousShiftEndTime && firstFutureHistory.previousShiftGraceMinutes !== null ? { startTime: firstFutureHistory.previousShiftStartTime, endTime: firstFutureHistory.previousShiftEndTime, gracePeriodMinutes: firstFutureHistory.previousShiftGraceMinutes } : null;
      }
      const input: AttendanceDayInput = {
        date: key, joiningDate: dateKey(employee.joiningDate), lastWorkingDate: employee.exit?.lastWorkingDate ? dateKey(employee.exit.lastWorkingDate) : null, weeklyOffDay,
        shift: record?.shiftStartTimeSnapshot && record.shiftEndTimeSnapshot && record.shiftGracePeriodMinutesSnapshot !== null ? { startTime: record.shiftStartTimeSnapshot, endTime: record.shiftEndTimeSnapshot, gracePeriodMinutes: record.shiftGracePeriodMinutesSnapshot } : shift,
        attendance: record ? { checkInAt: record.checkInAt, checkOutAt: record.checkOutAt, shiftStartTimeSnapshot: record.shiftStartTimeSnapshot, shiftEndTimeSnapshot: record.shiftEndTimeSnapshot, shiftGracePeriodMinutesSnapshot: record.shiftGracePeriodMinutesSnapshot, checkoutSource: record.checkoutSource, automaticCheckoutProcessedAt: record.automaticCheckoutProcessedAt } : null,
        policyVersion: record ? record.policyVersion ?? "LEGACY_DURATION_V1" : attendancePolicyVersionForDate(key),
        hasBlockingException: exceptionDays.has(key),
        hasPendingCorrection: pendingDays.has(key), weeklyOffAttendanceOutcome: record ? weeklyOffOutcomeFromEvents(record.events) : null, nowDate, nowAt,
        leave: leaveByEmployeeDate.has(`${employee.id}:${key}`) ? { paidDays: leaveByEmployeeDate.get(`${employee.id}:${key}`)!.paidDays, unpaidDays: leaveByEmployeeDate.get(`${employee.id}:${key}`)!.unpaidDays, resolution: leaveByEmployeeDate.get(`${employee.id}:${key}`)!.resolution } : null,
      };
      const calculatedDay = calculateAttendanceDay(input, employeeConfig);
      if (calculatedDay.status !== "WEEKLY_OFF" && leaveByEmployeeDate.get(`${employee.id}:${key}`)?.conflicting) calculatedDay.exception = "Approved leave contributions exceed one eligible day; resolve the leave conflict.";
      daily.push(calculatedDay);
    }
    const aggregate = aggregateAttendanceDays(daily, employeeConfig);
    const monthlyPolicySnapshot = { policyVersion: monthlyPolicy.policyVersion, selectedMonth: monthlyPolicy.month, totalCalendarDays: monthlyPolicy.totalCalendarDays, weeklyOffDates: monthlyPolicy.weeklyOffDates, applicableWeeklyOffDays: monthlyPolicy.applicableWeeklyOffDays, salaryDivisor: monthlyPolicy.salaryDivisor, eligibleWorkingDays: monthlyPolicy.eligibleWorkingDays, referenceRule: monthlyPolicy.referenceRule };
    const result = { employee: { id: employee.id, employeeCode: employee.employeeCode, firstName: employee.firstName, lastName: employee.lastName, department: employee.department?.name ?? null, designation: employee.designation?.name ?? null }, month: range.key, monthlyPolicy: monthlyPolicySnapshot, counts: aggregate.counts, totals: aggregate.totals, salary: aggregate.salary, days: daily };
    const configurationSnapshot = { ...config, salaryDivisor: monthlyPolicy.salaryDivisor, salaryPolicy: monthlyPolicySnapshot };
    return { employeeId: employee.id, result, blockers: aggregate.blockers, configurationSnapshot, salaryDivisor: monthlyPolicy.salaryDivisor };
  });
  const summariesWritten: string[] = [];
  try {
    await prisma.$transaction(async (tx) => {
      for (const calculated of summaries) {
        const current = await tx.monthlyAttendanceSummary.findUnique({ where: { employeeId_month: { employeeId: calculated.employeeId, month: range.from } } });
        if (current?.status === AttendanceSummaryStatus.LOCKED || current?.status === AttendanceSummaryStatus.APPROVED) throw new Error("APPROVED_SUMMARY");
        const nextVersion = current ? current.version + 1 : 1;
        const snapshot = calculated.configurationSnapshot as unknown as Prisma.InputJsonValue;
        const result = calculated.result as unknown as Prisma.InputJsonValue;
        const blockers = calculated.blockers as unknown as Prisma.InputJsonValue;
        if (current) {
          const changed = await tx.monthlyAttendanceSummary.updateMany({ where: { id: current.id, version: current.version, status: { not: AttendanceSummaryStatus.LOCKED } }, data: { status: AttendanceSummaryStatus.CALCULATED, calculationStatus: calculated.blockers.length ? "BLOCKED" : "READY", blockingIssues: blockers, configurationSnapshot: snapshot, result, monthlyFixedSalary: config.monthlyFixedSalary, salaryDivisor: calculated.salaryDivisor, payableWorkingMinutes: config.payableWorkingMinutes, paidDays: String(calculated.result.totals.paidDays), lateDeduction: String(calculated.result.salary.lateDeduction), earlyDepartureDeduction: String(calculated.result.salary.earlyDepartureDeduction), totalAttendanceImpact: String(calculated.result.salary.totalAttendanceImpact), calculatedAt: new Date(), reviewedById: null, reviewedAt: null, approvedById: null, approvedAt: null, lockedById: null, lockedAt: null, version: nextVersion } });
          if (changed.count !== 1) throw new Error("CONCURRENT_SUMMARY_UPDATE");
          await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: current.id, actorId: auth.id, action: "RECALCULATED", fromStatus: current.status, toStatus: AttendanceSummaryStatus.CALCULATED, version: nextVersion, snapshot: { previousStatus: current.status, previousVersion: current.version, previousResult: current.result, previousConfiguration: current.configurationSnapshot } as Prisma.InputJsonValue } });
          summariesWritten.push(current.id);
        } else {
          const created = await tx.monthlyAttendanceSummary.create({ data: { employeeId: calculated.employeeId, month: range.from, status: AttendanceSummaryStatus.CALCULATED, calculationStatus: calculated.blockers.length ? "BLOCKED" : "READY", blockingIssues: blockers, configurationSnapshot: snapshot, result, monthlyFixedSalary: config.monthlyFixedSalary, salaryDivisor: calculated.salaryDivisor, payableWorkingMinutes: config.payableWorkingMinutes, paidDays: String(calculated.result.totals.paidDays), lateDeduction: String(calculated.result.salary.lateDeduction), earlyDepartureDeduction: String(calculated.result.salary.earlyDepartureDeduction), totalAttendanceImpact: String(calculated.result.salary.totalAttendanceImpact) } });
          await tx.monthlyAttendanceSummaryAudit.create({ data: { summaryId: created.id, actorId: auth.id, action: "CALCULATED", toStatus: AttendanceSummaryStatus.CALCULATED, version: 1, snapshot: { configuration: config, result: calculated.result } as unknown as Prisma.InputJsonValue } });
          summariesWritten.push(created.id);
        }
      }
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "LOCKED_SUMMARY") return NextResponse.json({ error: "A locked summary cannot be recalculated." }, { status: 409, headers });
    if (message === "APPROVED_SUMMARY") return NextResponse.json({ error: "Approved attendance must be reopened with a reason before it can be recalculated." }, { status: 409, headers });
    if (message === "CONCURRENT_SUMMARY_UPDATE" || (typeof error === "object" && error !== null && "code" in error && (error.code === "P2002" || error.code === "P2034"))) return NextResponse.json({ error: "Another calculation changed this month. Refresh the summaries and retry." }, { status: 409, headers });
    throw error;
  }
  return NextResponse.json({ month: range.key, calculated: summaries.length, summaryIds: summariesWritten, status: summaries.some((item) => item.blockers.length) ? "BLOCKED" : "READY" }, { headers });
}
