import type { Prisma } from "@/generated/prisma/client";
import type { WeekDay } from "@/generated/prisma/client";
import { attendanceDateValue } from "@/lib/hrms/attendance-policy";
import { attendanceDateForShift, isWeeklyOffOn } from "@/lib/hrms/schedule";
import { weeklyOffForDate, type WeeklyOffAssignmentHistory } from "@/lib/hrms/weekly-off-attendance";
import { approvedLeaveCoverageForDate, attendanceEligibilityStatus } from "@/lib/hrms/attendance-eligibility-rules";

type EligibilityDb = Pick<Prisma.TransactionClient, "employee" | "leaveApplication" | "shift">;
type ShiftSnapshot = {
  id: string;
  name: string;
  code: string;
  startTime: string;
  endTime: string;
  gracePeriodMinutes: number;
};
type ScheduleHistory = WeeklyOffAssignmentHistory<WeekDay> & {
  previousShiftId: string | null;
  newShiftId: string | null;
  previousShift: string | null;
  newShift: string | null;
  previousShiftStartTime: string | null;
  previousShiftEndTime: string | null;
  previousShiftGraceMinutes: number | null;
  newShiftStartTime: string | null;
  newShiftEndTime: string | null;
  newShiftGraceMinutes: number | null;
};

const dateKey = (value: Date | string) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
const timestamp = (value: Date | string) =>
  value instanceof Date ? value.getTime() : new Date(value).getTime();

function assignmentAtDate(
  employee: {
    weeklyOffDay: WeekDay | null;
    shift: ShiftSnapshot | null;
  },
  history: ScheduleHistory[],
  date: string,
) {
  const shiftChanges = history
    .filter((entry) => entry.previousShiftId !== null || entry.newShiftId !== null)
    .slice()
    .sort((left, right) => dateKey(left.effectiveDate)
      .localeCompare(dateKey(right.effectiveDate)) ||
      timestamp(left.createdAt ?? left.effectiveDate) - timestamp(right.createdAt ?? right.effectiveDate));
  const previousShiftEvent = shiftChanges.filter((entry) => dateKey(entry.effectiveDate) <= date).at(-1);
  const nextShiftEvent = shiftChanges.find((entry) => dateKey(entry.effectiveDate) > date);
  const event = previousShiftEvent ?? nextShiftEvent;
  const side = previousShiftEvent ? "new" : "previous";
  const shiftId = event ? (side === "new" ? event.newShiftId : event.previousShiftId) : employee.shift?.id ?? null;
  const weeklyOffHistory = history.filter((entry) => entry.previousWeeklyOffDay !== null || entry.newWeeklyOffDay !== null);
  const effectiveWeeklyOff = weeklyOffHistory.length
    ? weeklyOffForDate(date, weeklyOffHistory)
    : employee.weeklyOffDay;
  return { shiftId, event, side, weeklyOffDay: effectiveWeeklyOff };
}

function shiftSnapshotAtDate(
  shift: ShiftSnapshot | null,
  assignment: ReturnType<typeof assignmentAtDate>,
): ShiftSnapshot | null {
  if (!shift || !assignment.event) return shift;
  const event = assignment.event;
  const values = assignment.side === "new"
    ? { name: event.newShift, startTime: event.newShiftStartTime, endTime: event.newShiftEndTime, gracePeriodMinutes: event.newShiftGraceMinutes }
    : { name: event.previousShift, startTime: event.previousShiftStartTime, endTime: event.previousShiftEndTime, gracePeriodMinutes: event.previousShiftGraceMinutes };
  return {
    ...shift,
    name: values.name ?? shift.name,
    startTime: values.startTime ?? shift.startTime,
    endTime: values.endTime ?? shift.endTime,
    gracePeriodMinutes: values.gracePeriodMinutes ?? shift.gracePeriodMinutes,
  };
}

export async function resolveAttendanceEligibility(db: EligibilityDb, employeeId: string, now = new Date()) {
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: {
      weeklyOffDay: true,
      shift: { select: { id: true, name: true, code: true, startTime: true, endTime: true, gracePeriodMinutes: true } },
      history: {
        orderBy: [{ effectiveDate: "asc" }, { createdAt: "asc" }],
        select: {
          effectiveDate: true,
          createdAt: true,
          previousWeeklyOffDay: true,
          newWeeklyOffDay: true,
          previousShiftId: true,
          newShiftId: true,
          previousShift: true,
          newShift: true,
          previousShiftStartTime: true,
          previousShiftEndTime: true,
          previousShiftGraceMinutes: true,
          newShiftStartTime: true,
          newShiftEndTime: true,
          newShiftGraceMinutes: true,
        },
      },
    },
  });
  if (!employee) return { status: "UNAVAILABLE" as const, message: "Your employee schedule could not be found.", attendanceDate: attendanceDateValue(now), shift: null, weeklyOffDay: null, leave: null };

  const history = employee.history as ScheduleHistory[];
  const calendarDate = dateKey(attendanceDateValue(now));
  let assignment = assignmentAtDate(employee, history, calendarDate);
  let shiftRecord = assignment.shiftId
    ? assignment.shiftId === employee.shift?.id
      ? employee.shift
      : await db.shift.findUnique({ where: { id: assignment.shiftId }, select: { id: true, name: true, code: true, startTime: true, endTime: true, gracePeriodMinutes: true } })
    : null;
  shiftRecord = shiftSnapshotAtDate(shiftRecord, assignment);
  if (!shiftRecord || !assignment.weeklyOffDay) {
    return { status: "UNAVAILABLE" as const, message: "Your shift and weekly off have not been assigned. Please contact the administrator.", attendanceDate: attendanceDateValue(now), shift: shiftRecord, weeklyOffDay: assignment.weeklyOffDay, leave: null };
  }

  let attendanceDate = attendanceDateForShift(now, shiftRecord.startTime, shiftRecord.endTime);
  assignment = assignmentAtDate(employee, history, dateKey(attendanceDate));
  shiftRecord = assignment.shiftId
    ? assignment.shiftId === employee.shift?.id
      ? employee.shift
      : await db.shift.findUnique({ where: { id: assignment.shiftId }, select: { id: true, name: true, code: true, startTime: true, endTime: true, gracePeriodMinutes: true } })
    : null;
  shiftRecord = shiftSnapshotAtDate(shiftRecord, assignment);
  if (!shiftRecord || !assignment.weeklyOffDay) {
    return { status: "UNAVAILABLE" as const, message: "Your shift and weekly off have not been assigned. Please contact the administrator.", attendanceDate, shift: shiftRecord, weeklyOffDay: assignment.weeklyOffDay, leave: null };
  }
  attendanceDate = attendanceDateForShift(now, shiftRecord.startTime, shiftRecord.endTime);
  const date = dateKey(attendanceDate);
  const weeklyOff = isWeeklyOffOn(attendanceDate, assignment.weeklyOffDay);
  const applications = await db.leaveApplication.findMany({
    where: {
      employeeId,
      status: { in: ["APPROVED", "CANCELLATION_REQUESTED"] },
      startDate: { lte: attendanceDate },
      endDate: { gte: attendanceDate },
    },
    select: { status: true, approvedContributions: true, approvedIsPaid: true, leaveType: { select: { name: true } } },
  });
  const leave = approvedLeaveCoverageForDate(applications, date);
  const status = attendanceEligibilityStatus(weeklyOff, leave);
  if (status === "WEEKLY_OFF") return { status, message: "Today is your scheduled weekly off. Attendance is not required.", attendanceDate, shift: shiftRecord, weeklyOffDay: assignment.weeklyOffDay, leave };
  if (status === "APPROVED_FULL_DAY_LEAVE") return { status, message: "You are on approved leave today. No check-in is required.", attendanceDate, shift: shiftRecord, weeklyOffDay: assignment.weeklyOffDay, leave };
  return {
    status: "AVAILABLE" as const,
    message: null,
    attendanceDate,
    shift: shiftRecord,
    weeklyOffDay: assignment.weeklyOffDay,
    leave: leave?.kind === "HALF_DAY" ? leave : null,
  };
}
