# HRMS Seed Data Testing Guide

This guide documents `scripts/seed-hrms.mjs`, a development-only synthetic fixture generator for November 2026. It creates four active employee logins, attendance rows, and paid/unpaid leave applications and ledger entries. It does **not** create payroll, summaries, payments, payslips, biometric evidence, verification attempts, or attendance events. Use a disposable, isolated development database.

## Safety and prerequisites

The script refuses production `NODE_ENV`, requires the connected PostgreSQL database name to exactly match `HRMS_SEED_ALLOWED_DATABASE`, and requires a separate explicit confirmation on write. It never deletes or updates employee rows. If any employee code already exists, it stops instead of attempting to repair or overwrite a possibly hand-edited seed. All writes occur in one serializable Prisma transaction.

Use an isolated database with an active Super Admin, at least one active shift, department, and designation. Do not point this at a database containing important business or payroll data. The app’s payroll preparation includes every eligible employee; existing employees are not changed by this seed but may appear in the manually created payroll.

Set these environment values in the process environment or a local, uncommitted `.env` file. Never place the test password in source control or paste it in a report.

| Variable | Requirement |
|---|---|
| `DATABASE_URL` | Prisma PostgreSQL connection for the isolated test DB |
| `HRMS_SEED_ALLOWED_DATABASE` | Exact database name returned by PostgreSQL; explicit authorization guard |
| `HRMS_SEED_TEST_PASSWORD` | Development-only password, at least 12 characters |
| `HRMS_FIXED_MONTHLY_SALARY` | Positive configured monthly fixed salary |
| `HRMS_PAYABLE_WORKING_MINUTES` | Positive integer |
| `HRMS_BREAK_MINUTES` | Non-negative integer |
| `HRMS_LATE_CHARGE_POLICY` | `NONE`, `AFTER_GRACE_EXCESS`, or `AFTER_GRACE_FULL` |
| `HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED` | `true` or `false` |
| `HRMS_EARLY_DEPARTURE_CHARGE_POLICY` | `NONE`, `AFTER_GRACE_EXCESS`, or `AFTER_GRACE_FULL` |
| `HRMS_HALF_DAY_MINIMUM_MINUTES`, `HRMS_FULL_DAY_MINIMUM_MINUTES` | Positive integers; full-day threshold must be at least half-day threshold |
| `HRMS_OVERTIME_THRESHOLD_MINUTES` | Non-negative integer; only potential overtime is reported |
| `HRMS_OVERTIME_REQUIRES_APPROVAL` | `true` or `false` |
| `HRMS_PUBLIC_HOLIDAY_PAID` | `true` or `false` |
| `HRMS_PUBLIC_HOLIDAYS_JSON` | JSON array of `YYYY-MM-DD` dates; use `[]` if none |

The seed assigns Sunday as the four test employees’ weekly off; it does not change the existing organization policy. Their assigned active shift is the first active shift returned by the database. Review that shift before running. Holiday dates are read from the configured JSON. New attendance and payroll calculations derive the full-month salary divisor from each employee’s effective-dated weekly-off schedule. Legacy `HRMS_SALARY_DIVISOR` and `HRMS_WEEKLY_OFF_PAID` values are ignored and are not seed prerequisites. Weekly offs contribute zero payable days. Missing required policy configuration blocks execution; configure it through the approved environment process, not this script.

## Commands

Node 24 supports the env-file option used by this npm script. From the repository root:

```powershell
npm run seed:hrms -- --dry-run
npm run seed:hrms -- --confirm=HRMS_SEED_NON_PRODUCTION
npm run seed:hrms -- --month=11 --year=2026 --dry-run
npm run seed:hrms -- --month=11 --year=2026 --confirm=HRMS_SEED_NON_PRODUCTION
```

November 2026 is the default. The script prints the matched database name, scenario summary, and login identifiers. Dry-run connects to the database and validates the target and prerequisites but performs no writes. The password is never printed; enter the value set in `HRMS_SEED_TEST_PASSWORD` at the login screen. Re-running for an existing seeded employee code is refused. This protects manually changed fixtures; use a fresh isolated database to recreate the set.

## Seed accounts and scenarios

All accounts use the same process-configured development test password. Emails use the reserved `.test` domain.

| Employee | Employee code | Login identifier | Scenario |
|---|---|---|---|
| HRMS Test Employee 01 | `HRMS-SEED-2026-11-01` | `hrms-seed-2026-11-01@example.test` | Baseline attendance |
| HRMS Test Employee 02 | `HRMS-SEED-2026-11-02` | `hrms-seed-2026-11-02@example.test` | Late, early, absence, half-day |
| HRMS Test Employee 03 | `HRMS-SEED-2026-11-03` | `hrms-seed-2026-11-03@example.test` | Paid/unpaid leave and rejected request |
| HRMS Test Employee 04 | `HRMS-SEED-2026-11-04` | `hrms-seed-2026-11-04@example.test` | Mixed attendance, leave, potential overtime |

## Date-wise fixture map

All four are assigned the selected active shift and Sunday off. Dates not listed in a scenario column are ordinary attendance on scheduled, non-holiday weekdays, except Employee 03/04 approved leave dates and omitted absence dates. Public holidays from `HRMS_PUBLIC_HOLIDAYS_JSON` and Sundays have no attendance row. November has 30 calendar dates; the full expected employee-date coverage is **120 date classifications** after the monthly calculation, although only worked dates have `DailyAttendance` rows.

| November date(s) | Employee 01 | Employee 02 | Employee 03 | Employee 04 |
|---|---|---|---|---|
| 01, 08, 15, 22, 29 | Sunday weekly off | Sunday weekly off | Sunday weekly off | Sunday weekly off |
| 03 | Normal | Late | Normal | Normal |
| 04–06 | Normal | Normal | Paid leave (04–06) | Normal |
| 07 | Normal | Late | Normal | Normal |
| 08 | Weekly off | Weekly off | Weekly off | Weekly off |
| 09 | Normal | Early departure | Normal | Normal |
| 10–11 | Normal | Normal | Normal | Paid leave (10), unpaid leave (11) |
| 12 | Normal | Late | Normal | Normal |
| 13 | Normal | Normal | Normal | Normal |
| 14 | Normal | Normal | Normal | Extended shift; about 30 potential OT minutes before configured threshold |
| 16 | Normal | Absent (no row) | Normal | Normal |
| 17–18 | Normal | Normal | Unpaid leave (17–18) | Normal |
| 19 | Normal | Late | Normal | Normal |
| 20 | Normal | Half-day duration | Normal | Half-day duration |
| 21 | Normal | Normal | Normal | Extended shift; about 60 potential OT minutes before configured threshold |
| 23 | Normal | Early departure | Normal | Normal |
| 24 | Normal | Normal | Rejected leave request; attendance remains normal | Normal |
| 25 | Normal | Absent (no row) | Normal | Normal |
| 26 | Normal | Normal | Normal | Absent (no row) |
| 27 | Normal | Half-day duration | Normal | Normal |
| 28 | Normal | Normal | Normal | Extended shift; about 90 potential OT minutes before configured threshold |
| 30 | Normal | Half-day duration | Normal | Normal |

The generator’s Employee 02 scenario uses late dates 03, 07, 12, 19; early departures 09 and 23; absences 16 and 25; half-day 27. Employee 04 uses late 08 and 22, early 13, absence 26, half-day 20, paid leave 10, unpaid leave 11, extended shifts 14/21/28. Note that Sundays and configured holidays are not worked even if a scenario date collides with one. The map is descriptive; the script is the source of the actual persisted rows.

**Fixture limitation:** Employee 02’s second half-day is not seeded; only the specified single half-day is intended, on 27. Employee 03 gets one rejected paid leave request on 24, with no balance debit. Employee 04 attendance corrections are omitted: the existing correction flow records employee submissions and admin decisions; the seed avoids manufacturing review history or directly claiming a verified correction. Create and review a correction manually if needed. Synthetic attendance verification remains `NOT_PERFORMED`; no face score, biometric, liveness, GPS, capture or verification attempt is fabricated.

## Expected monthly and salary interpretation

Expected per-employee starting scenario (actual daily classifications depend on selected shift, Sunday/holiday dates, break, thresholds and policies):

| Employee | Expected scheduled-day effects | Leave | Potential overtime |
|---|---|---|---|
| 01 | Present each eligible scheduled day; no scenario absences, late or early departures | None | None |
| 02 | Four late, two early departures, two absent working dates, one half-day | None | None |
| 03 | Ordinary attendance outside leave/nonworking dates; rejected request does not consume balance | 3 approved paid days (3-day allocation, then 3-day consumption); 2 approved unpaid days | None |
| 04 | Two late, one early departure, one absent, one half-day | 1 approved paid day and 1 approved unpaid day | Three extended records; configured overtime threshold is subtracted by the calculation engine; no approved OT pay |

No fixed numeric payable-day or net salary is asserted here because the active shift, holiday calendar and payroll environment values are deployment-specific. Reconcile in the UI using the existing engine:

```text
monthly working-day divisor = total calendar days − effective weekly-off dates
earned fixed salary = configured monthly fixed salary ÷ monthly working-day divisor × calculated paid days
net salary = earned fixed salary + authorized earnings − attendance deductions − authorized deductions
```

Late/early deductions use the configured grace and charge policy. A half-day plus a time deduction can be blocked for overlap by current policy. Potential overtime appears as minutes only; approved overtime amount remains zero/unsupported. Use the generated summary breakdown for numeric expected values, and do not double-deduct absence or unpaid leave. No payroll calculation is persisted by this seed.

## Manual payroll-to-payslip walkthrough

Use separate browser profiles for Super Admin/Accounts and each employee. Base URL is `http://localhost:3000`; replace it if the dev server reports another port.

| Step | Role and page | Navigation / action | Expected result |
|---|---|---|---|
| 1 | Super Admin — [Login](http://localhost:3000/login) | Sign in with existing Super Admin | Admin landing page |
| 2 | Super Admin — [Employees](http://localhost:3000/admin/hrms/employees) | HRMS → Employees; search `HRMS-SEED-2026-11` | Four seeded employee rows; two pre-existing employees remain untouched |
| 3 | Super Admin — [Attendance](http://localhost:3000/admin/hrms/attendance) | Select November 2026 in daily register; search each employee | Synthetic rows show `NOT_PERFORMED` verification, not face-verified evidence |
| 4 | Super Admin — [Leave](http://localhost:3000/admin/hrms/leave) | Applications, Balances, Ledger tabs | Approved paid/unpaid and rejected applications; paid allocation/consumption ledger entries |
| 5 | Super Admin — [Attendance](http://localhost:3000/admin/hrms/attendance) | Monthly summary → choose November 2026 → Calculate | Existing engine derives absences, half-days and potential overtime; inspect blockers |
| 6 | Super Admin — [Attendance](http://localhost:3000/admin/hrms/attendance) | Review → Approve → Lock, in order | State advances only if summary is `READY` and blockers are clear |
| 7 | Super Admin — [Payroll](http://localhost:3000/admin/payroll) | Select November 2026 → **Prepare month** | Draft includes all eligible employees, possibly six including the two existing employees |
| 8 | Super Admin — [Payroll](http://localhost:3000/admin/payroll) | **Calculate / recalculate payroll**; open each employee **Breakdown** | Review paid days, leave, time deductions and any blockers; existing employees may have exceptions because they have no seeded attendance |
| 9 | Super Admin — [Payroll](http://localhost:3000/admin/payroll) | **Review**, then **Approve preparation** | Workflow advances only from valid prior status and without blockers |
| 10 | Super Admin — [Payroll](http://localhost:3000/admin/payroll) | **Finalise approved employees** after reviewing blockers and totals | Approved employee snapshots finalised; statutory deductions and compliance remain outside this module |
| 11 | Authorized Super Admin/Accounts — [Payroll payments](http://localhost:3000/employee/hrms/payroll-payments) | Record only a completed simulated test payment with test reference | Payment record only; no transfer is initiated |
| 12 | Super Admin — [Payroll](http://localhost:3000/admin/payroll) | Payslip documents → **Generate all payslips**; inspect, then **Publish** intended docs | PDFs created after finalisation and published explicitly |
| 13 | Employee 01–04 — [Login](http://localhost:3000/login) | Sign in with table email and `HRMS_SEED_TEST_PASSWORD` | Employee self-service landing |
| 14 | Each employee — [Employee dashboard](http://localhost:3000/employee/dashboard), [My payslips](http://localhost:3000/employee/hrms/payslips) | Salary & payslips → View → Download | Only that employee’s published payslip is available |

The payroll run automatically includes other eligible employees; do not edit them to force a clean run. If their source attendance/configuration prevents approval, use a **separate isolated testing database** initialized with the required Super Admin and master data, then seed there. Do not reset or modify the current database. Payslip generation, payment recording and all approvals remain manual.
