import { PrismaClient } from "../src/generated/prisma/client.js";
import bcrypt from "bcryptjs";

const args = Object.fromEntries(process.argv.slice(2).filter((x) => x.startsWith("--")).map((x) => { const [k, ...v] = x.slice(2).split("="); return [k, v.join("=") || true]; }));
const month = Number(args.month ?? 11), year = Number(args.year ?? 2026);
const dryRun = Boolean(args["dry-run"]);
const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
const monthKey = `${year}-${String(month).padStart(2, "0")}`;
const tag = `HRMS-SEED-${monthKey}`;
const prisma = new PrismaClient();
const required = ["HRMS_FIXED_MONTHLY_SALARY", "HRMS_SALARY_DIVISOR", "HRMS_PAYABLE_WORKING_MINUTES", "HRMS_BREAK_MINUTES", "HRMS_LATE_CHARGE_POLICY", "HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED", "HRMS_EARLY_DEPARTURE_CHARGE_POLICY", "HRMS_HALF_DAY_MINIMUM_MINUTES", "HRMS_FULL_DAY_MINIMUM_MINUTES", "HRMS_OVERTIME_THRESHOLD_MINUTES", "HRMS_OVERTIME_REQUIRES_APPROVAL", "HRMS_WEEKLY_OFF_PAID", "HRMS_PUBLIC_HOLIDAYS_JSON", "HRMS_PUBLIC_HOLIDAY_PAID"];
const missing = required.filter((key) => !process.env[key]?.trim());
if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000) throw new Error("Use --month=1..12 and --year=YYYY.");
if (missing.length) throw new Error(`Preflight blocked; configure these existing policy variables first: ${missing.join(", ")}`);
if (!process.env.HRMS_SEED_TEST_PASSWORD || process.env.HRMS_SEED_TEST_PASSWORD.length < 12) throw new Error("Set HRMS_SEED_TEST_PASSWORD to a development-only password of at least 12 characters.");
if (!process.env.HRMS_SEED_ALLOWED_DATABASE?.trim()) throw new Error("Set HRMS_SEED_ALLOWED_DATABASE to the exact non-production PostgreSQL database name authorized for seeding.");
if (!dryRun && args.confirm !== "HRMS_SEED_NON_PRODUCTION") throw new Error("Writes require --confirm=HRMS_SEED_NON_PRODUCTION.");
const integer = (key) => { const n = Number(process.env[key]); if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${key} must be a valid non-negative integer.`); return n; };
const salary = Number(process.env.HRMS_FIXED_MONTHLY_SALARY);
if (!Number.isFinite(salary) || salary <= 0) throw new Error("HRMS_FIXED_MONTHLY_SALARY must be a positive number.");
const divisor = integer("HRMS_SALARY_DIVISOR"), payable = integer("HRMS_PAYABLE_WORKING_MINUTES"), breakMinutes = integer("HRMS_BREAK_MINUTES");
const halfMin = integer("HRMS_HALF_DAY_MINIMUM_MINUTES"), fullMin = integer("HRMS_FULL_DAY_MINIMUM_MINUTES");
if (!divisor || !payable || !halfMin || fullMin < halfMin) throw new Error("Salary divisor, payable minutes, and valid half/full-day thresholds are required.");
if (!["NONE", "AFTER_GRACE_EXCESS", "AFTER_GRACE_FULL"].includes(process.env.HRMS_LATE_CHARGE_POLICY) || !["NONE", "AFTER_GRACE_EXCESS", "AFTER_GRACE_FULL"].includes(process.env.HRMS_EARLY_DEPARTURE_CHARGE_POLICY)) throw new Error("Late and early departure policies must be NONE, AFTER_GRACE_EXCESS, or AFTER_GRACE_FULL.");
function india(date, time) { const [h, m] = time.split(":").map(Number); return new Date(Date.UTC(year, month - 1, date, h, m) - 330 * 60000); }
function weekday(d) { return ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(Date.UTC(year, month - 1, d)).getUTCDay()]; }
function businessDays(weeklyOff, holidays) { return Array.from({ length: daysInMonth }, (_, i) => i + 1).filter((d) => weekday(d) !== weeklyOff && !holidays.has(`${monthKey}-${String(d).padStart(2, "0")}`)); }

try {
  const databaseRows = await prisma.$queryRaw`SELECT current_database() AS db`;
  const db = Array.isArray(databaseRows) && databaseRows.length === 1 && typeof databaseRows[0]?.db === "string" ? databaseRows[0].db : null;
  if (!db) throw new Error("Could not retrieve the connected PostgreSQL database name from current_database(); refusing to continue.");
  if (db !== process.env.HRMS_SEED_ALLOWED_DATABASE) throw new Error(`Database authorization mismatch. Connected database is "${db}"; it must exactly match HRMS_SEED_ALLOWED_DATABASE.`);
  if (process.env.NODE_ENV === "production") throw new Error("Seed is disabled when NODE_ENV=production.");
  const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN", isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!admin) throw new Error("An active Super Admin is required as the seed actor.");
  const shift = await prisma.shift.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
  if (!shift) throw new Error("Create an approved active shift through HRMS first; the seed will not change shared master data.");
  const department = await prisma.department.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
  const designation = await prisma.designation.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" } });
  if (!department || !designation) throw new Error("An active department and designation are required; create them through the UI first.");
  const holidays = new Set(JSON.parse(process.env.HRMS_PUBLIC_HOLIDAYS_JSON));
  const off = "SUNDAY", workDates = businessDays(off, holidays);
  const planned = [
    { n: "01", role: "EMPLOYEE", late: [], early: [], absent: [], half: [], paid: [], unpaid: [], overtime: [] },
    { n: "02", role: "EMPLOYEE", late: [3, 7, 12, 19], early: [9, 23], absent: [16, 25], half: [27], paid: [], unpaid: [], overtime: [] },
    { n: "03", role: "EMPLOYEE", late: [], early: [], absent: [], half: [], paid: [4, 5, 6], unpaid: [17, 18], overtime: [] },
    { n: "04", role: "EMPLOYEE", late: [8, 22], early: [13], absent: [26], half: [20], paid: [10], unpaid: [11], overtime: [[14, 30], [21, 60], [28, 90]] },
  ];
  const fixtures = planned.map((p) => ({ ...p, email: `${tag.toLowerCase()}-${p.n}@example.test`, code: `${tag}-${p.n}`, phone: `555010${p.n}`, name: `HRMS Test Employee ${p.n}` }));
  const existing = await prisma.employee.findMany({ where: { employeeCode: { in: fixtures.map((x) => x.code) } } });
  if (existing.length) throw new Error(`Seed IDs already exist (${existing.length}). To avoid overwriting hand-edited test data, this command refuses reseeding. Use a fresh authorized test DB.`);
  const conflictingUsers = await prisma.user.findMany({ where: { email: { in: fixtures.map((x) => x.email) } }, select: { email: true } });
  if (conflictingUsers.length) throw new Error("A seed login email already exists without its matching employee. Refusing partial repair; inspect the authorized test DB.");
  const summary = fixtures.map((f) => ({ code: f.code, email: f.email, workdays: workDates.length, leaveDays: f.paid.length + f.unpaid.length, absent: f.absent.length, half: f.half.length, overtime: f.overtime.reduce((s, x) => s + x[1], 0) }));
  console.table(summary);
  console.log(`Database: authorized target matched. Period ${monthKey}, ${daysInMonth} days, ${workDates.length} working dates per employee (Sunday weekly off; configured holidays excluded). ${dryRun ? "DRY RUN: no writes." : "Creating synthetic fixtures."}`);
  if (dryRun) process.exitCode = 0;
  else {
    const hash = await bcrypt.hash(process.env.HRMS_SEED_TEST_PASSWORD, 12);
    await prisma.$transaction(async (tx) => {
      const leavePaid = await tx.leaveType.upsert({ where: { code: `${tag}-PAID` }, create: { name: `${tag} Paid Leave`, code: `${tag}-PAID`, description: "Synthetic seed fixture", isPaid: true, requiresBalance: true, createdById: admin.id }, update: {} });
      const leaveUnpaid = await tx.leaveType.upsert({ where: { code: `${tag}-UNPAID` }, create: { name: `${tag} Unpaid Leave`, code: `${tag}-UNPAID`, description: "Synthetic seed fixture", isPaid: false, requiresBalance: false, createdById: admin.id }, update: {} });
      for (const f of fixtures) {
        const user = await tx.user.create({ data: { firstName: "HRMS Test", lastName: `Employee ${f.n}`, email: f.email, phone: f.phone, passwordHash: hash, role: f.role } });
        const employee = await tx.employee.create({ data: { employeeCode: f.code, userId: user.id, firstName: "HRMS Test", lastName: `Employee ${f.n}`, email: f.email, mobile: f.phone, joiningDate: new Date(Date.UTC(year - 1, 0, 1)), departmentId: department.id, designationId: designation.id, employmentType: "FULL_TIME", workLocation: "Development test fixture", shiftId: shift.id, weeklyOffDay: off, weeklyOff: off, status: "ACTIVE", createdById: admin.id } });
        await tx.employeeLifecycleEvent.create({ data: { employeeId: employee.id, actorId: admin.id, action: "ONBOARDING_STATUS_CHANGED", details: { status: "COMPLETED", syntheticSeed: tag } } });
        const leaveApplications = [];
        for (const [paid, dates, type] of [[true, f.paid, leavePaid], [false, f.unpaid, leaveUnpaid]]) if (dates.length) {
          const start = `${monthKey}-${String(Math.min(...dates)).padStart(2, "0")}`, end = `${monthKey}-${String(Math.max(...dates)).padStart(2, "0")}`;
          const contributions = dates.map((d) => ({ date: `${monthKey}-${String(d).padStart(2, "0")}`, days: 1 }));
          const app = await tx.leaveApplication.create({ data: { employeeId: employee.id, leaveTypeId: type.id, status: "APPROVED", startDate: new Date(`${start}T00:00:00Z`), endDate: new Date(`${end}T00:00:00Z`), requestedDays: dates.length, approvedDays: dates.length, requestedContributions: contributions, approvedContributions: contributions, approvedIsPaid: paid, reason: `Synthetic development seed ${tag}`, submittedById: user.id, reviewedById: admin.id, reviewedAt: new Date() } });
          await tx.leaveApplicationHistory.create({ data: { applicationId: app.id, actorId: admin.id, toStatus: "APPROVED", action: "SEED_APPROVED", reason: tag } });
          leaveApplications.push({ app, dates, paid });
          if (paid) {
            const allocationPeriod = new Date(Date.UTC(year, 0, 1));
            await tx.leaveLedgerEntry.create({ data: { employeeId: employee.id, leaveTypeId: type.id, allocationPeriod, type: "ALLOCATION", direction: "CREDIT", amount: dates.length, balanceBefore: 0, balanceAfter: dates.length, effectiveDate: allocationPeriod, reason: `Synthetic seed allocation ${tag}`, idempotencyKey: `${tag}:${f.n}:allocation`, performedById: admin.id } });
            await tx.leaveLedgerEntry.create({ data: { employeeId: employee.id, leaveTypeId: type.id, allocationPeriod, type: "LEAVE_CONSUMED", direction: "DEBIT", amount: dates.length, balanceBefore: dates.length, balanceAfter: 0, applicationId: app.id, effectiveDate: new Date(`${end}T00:00:00Z`), reason: `Synthetic approved leave consumption ${tag}`, idempotencyKey: `${tag}:${f.n}:consumed`, performedById: admin.id } });
          }
        }
        if (f.n === "03") {
          const rejectedDate = 24;
          const contributions = [{ date: `${monthKey}-24`, days: 1 }];
          const rejected = await tx.leaveApplication.create({ data: { employeeId: employee.id, leaveTypeId: leavePaid.id, status: "REJECTED", startDate: new Date(`${monthKey}-24T00:00:00Z`), endDate: new Date(`${monthKey}-24T00:00:00Z`), requestedDays: 1, requestedContributions: contributions, reason: `Synthetic rejected leave ${tag}`, submittedById: user.id, reviewedById: admin.id, reviewedAt: new Date(), rejectionReason: `Synthetic test rejection ${tag}` } });
          await tx.leaveApplicationHistory.create({ data: { applicationId: rejected.id, actorId: admin.id, toStatus: "REJECTED", action: "SEED_REJECTED", reason: tag } });
        }
        const leaveSet = new Set([...f.paid, ...f.unpaid]);
        for (const day of workDates) {
          if (f.absent.includes(day) || leaveSet.has(day)) continue;
          const late = f.late.includes(day), early = f.early.includes(day), half = f.half.includes(day), overtime = f.overtime.find(([d]) => d === day)?.[1] ?? 0;
          const startTime = shift.startTime, endTime = shift.endTime;
          const [sh, sm] = startTime.split(":").map(Number), [eh, em] = endTime.split(":").map(Number);
          const scheduled = (eh * 60 + em - sh * 60 - sm + 1440) % 1440 || 1440;
          const checkInOffset = late ? shift.gracePeriodMinutes + (day % 3 === 0 ? 15 : 30) : 0;
          const duration = half ? Math.min(fullMin - 1 + breakMinutes, halfMin + 30 + breakMinutes) : scheduled + breakMinutes + overtime;
          const checkIn = india(day, startTime); checkIn.setTime(checkIn.getTime() + checkInOffset * 60000);
          const checkOut = new Date(checkIn.getTime() + duration * 60000 - (early ? 30 : 0) * 60000);
          const lateStatus = checkInOffset > shift.gracePeriodMinutes;
          await tx.dailyAttendance.create({ data: { employeeId: employee.id, attendanceDate: new Date(Date.UTC(year, month - 1, day)), shiftId: shift.id, shiftCodeSnapshot: shift.code, shiftNameSnapshot: shift.name, shiftStartTimeSnapshot: shift.startTime, shiftEndTimeSnapshot: shift.endTime, shiftGracePeriodMinutesSnapshot: shift.gracePeriodMinutes, weeklyOffSnapshot: off, checkInAt: checkIn, checkOutAt: checkOut, checkInVerificationStatus: "NOT_PERFORMED", checkOutVerificationStatus: "NOT_PERFORMED", status: lateStatus ? "LATE" : "PRESENT" } });
        }
        console.log(`${f.code} ${f.email}`);
      }
    }, { isolationLevel: "Serializable" });
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Seed failed."); process.exitCode = 1;
} finally { await prisma.$disconnect(); }
