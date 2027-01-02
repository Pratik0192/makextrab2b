# HRMS Part 2 — Chapter 9 Payroll Preparation

## Scope

Chapter 9 adds monthly payroll preparation and preliminary Super Admin review. It does not finalize payroll, record payments, reconcile transfers, or generate payslips.

- Salary uses the existing server-only `HRMS_FIXED_MONTHLY_SALARY` setting and the per-employee, per-month divisor captured by the Chapter 7 attendance summary. The divisor is calendar days minus effective weekly-off dates; the browser cannot submit an authoritative salary.
- Payroll uses Chapter 7 monthly attendance summaries. It does not recalculate check-in/out timestamps or leave. Chapter 8 approved leave is already in the summary paid-day values; unpaid absence and half-day effects are not deducted a second time.
- Payroll preview records employee and attendance snapshots. Calculation/recalculation updates the same employee record and appends history. Approval requires each employee to have a current, ready, approved and locked attendance summary, no pending attendance/leave issue, consistent configuration and no blocking calculation exception.
- Current month can be prepared and previewed but cannot be reviewed/approved as complete. Future months cannot be prepared.
- Authorized reasoned earning/deduction adjustments can be added to unapproved draft payroll. They are append-only, idempotent, duplicate-checked and require recalculation. Approved payroll cannot be edited through Chapter 9.
- Overtime compensation and incentives remain zero without an approved source. Attendance-based salary calculation. Statutory deductions and compliance are managed outside this module.

## Migration

Review `prisma/migrations/20261223120000_hrms_payroll_preparation/migration.sql`. It creates payroll preparation, employee snapshot, adjustment and audit tables with indexes/foreign keys. It does not alter existing employee, attendance or leave rows. The migration is prepared and has not been applied. Applying the project’s pending migrations will also apply any earlier unapplied Chapter 8 migration first. Do not use `prisma db push` or reset the database.

## Workflow

1. Configure the server environment, including `HRMS_FIXED_MONTHLY_SALARY` and the remaining Chapter 7 attendance settings. No fixed divisor or paid-weekly-off environment value is used for new calculations, and no employee salary overrides are supported.
2. Ensure the relevant attendance summaries are calculated, reviewed, approved and locked in Admin → HRMS → Attendance.
3. Open Admin → Payroll, select a past payroll month, then prepare the period.
4. Calculate/recalculate to create server-calculated employee snapshots and totals. Review blockers and warnings in each breakdown; resolve attendance, leave and configuration issues in their source modules, then recalculate.
5. Add an authorized adjustment only with a clear reason/reference, then recalculate.
6. Review and approve only after the server revalidates all employees, source versions, summary locks, current configuration, exceptions and reconciled totals.

## APIs

- `GET/POST /api/hrms/payroll` — list period/configuration and create or reopen the unique period preparation.
- `GET/POST /api/hrms/payroll/[id]` — retrieve paginated register, calculate/recalculate, review or preliminary approve.
- `POST /api/hrms/payroll/[id]/adjustments` — append a reasoned draft adjustment.

All routes require the existing Super Admin HRMS authorization. No employee-facing payroll endpoint is added.

## Known policy/data limits

- The employee lifecycle model stores joining and exit effective dates and onboarding completion events, but does not retain effective dates for every ACTIVE/INACTIVE status change. Payroll blocks currently inactive employees and flags missing onboarding timestamps; historical employment periods without records need HR review.
- The Chapter 7 effective-dated monthly working-day divisor remains the source of truth. A missing or ambiguous schedule blocks calculation; this module does not choose a weekly-off schedule or overtime pay rule.
- This module does not calculate statutory deductions or compliance. No automated accrual, incentive, commission, overtime compensation, loan recovery, payment, finalization or payslip behavior is introduced.
- Source attendance version/configuration checks surface stale payroll on read and invalidate unapproved payroll when review/approval detects a stale source. Approved snapshots remain unchanged if source data later changes.

## Deferred consolidated testing

After the migrations are applied in a safe development database, verify current-month approval blocking, joining and exit proration, inactive/activation history exceptions, missing and stale attendance summaries, paid/unpaid leave non-duplication, duplicate adjustments, source changes after calculation/review, config changes, repeated recalculation, negative net salary, aggregate reconciliation and immutable approved snapshots. Chapter 9 did not run a comprehensive test suite or browser workflow.
