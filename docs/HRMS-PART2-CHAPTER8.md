# HRMS Part 2 — Chapter 8 Leave Management

## What is included

- Super Admin managed leave types and a centralized policy record. Unconfirmed company settings remain nullable and editable; no entitlement, accrual rate, negative balance, holiday, weekly-off, or advance/backdated rule is silently granted.
- Employee self-service leave applications, server-calculated inclusive date contributions, half-day sessions, private supporting document upload, history, withdrawal and cancellation requests.
- Super Admin application review, rejection with reason, approval with balance and conflict revalidation, cancellation review, employee leave balance allocation/adjustment, read-only ledger, calendar, monthly summary and overview.
- Append-only leave ledger postings with unique idempotency keys and transaction-time balance checks. Balances are calculated from credits and debits using hundredths of a leave day. Application consumption is recorded per date so attendance conflict resolution can restore only the affected date.
- Leave application transition history and leave configuration audit snapshots.
- Integration into the Chapter 7 calculator. Effective approved leave contributes to the existing paid-day totals; unpaid leave does not consume paid balance or receive a second salary deduction. Pending, rejected, withdrawn and cancelled leave is not effective.
- An attendance record created during approved leave raises a leave-attendance exception. Super Admin resolves whether attendance or leave prevails; the original attendance row and evidence remain intact. Attendance prevailing reverses that date's consumed paid leave. Leave prevailing makes the leave contribution effective for the summary.
- Every affected unlocked Chapter 7 summary is marked `DRAFT` / `BLOCKED` and requires recalculation and fresh review. An affected locked month blocks approval or cancellation.

## Migration

Review and apply `prisma/migrations/20261222120000_hrms_leave_management/migration.sql` to the intended development database using the project's normal migration workflow. This migration is prepared but has not been applied. It adds leave tables/enums, two enum values, and one nullable `AttendanceException.leaveApplicationId` column. It does not drop or rewrite existing tables or rows.

After applying the migration, regenerate Prisma Client with `npx prisma generate` if needed, then restart the app. Do not use `prisma db push` or reset the database.

## Policy setup before use

1. In Admin → HRMS → Leave management → Policy, choose an allocation period before using balance-based paid leave.
2. Configure backdated/advance rules, notice and duration limits, pending reservation, weekly-off/holiday treatment, complementary half-days, and probation eligibility from confirmed company policy.
3. If probation employees are ineligible, configure the minimum service days because the Employee model has no separate probation dates.
4. Create each leave type and set its paid/unpaid class, balance requirement, half-day/document requirements and any configured caps.
5. Allocate balances manually with a reason. No automatic allocation or accrual job is added. Carry-forward and expiry can be posted as reasoned ledger entries; configured caps are checked on carry-forward.
6. `HRMS_PUBLIC_HOLIDAYS_JSON` remains the existing holiday date source (JSON array of `YYYY-MM-DD`). No new environment variable was added.

## Routes

Admin (Super Admin only):

- `GET/POST /api/hrms/leave/types`, `PATCH /api/hrms/leave/types/[id]`
- `GET/PUT /api/hrms/leave/policy`
- `GET/POST /api/hrms/leave/balances`
- `GET /api/hrms/leave/ledger`
- `GET /api/hrms/leave/applications`, `GET/POST /api/hrms/leave/applications/[id]`
- `GET /api/hrms/leave/overview`, `/summary`, `/calendar`
- Existing `POST /api/hrms/attendance/exceptions/[id]` now accepts `leaveResolution` for leave-attendance conflicts.

Employee self-service:

- `GET/POST /api/hrms/me/leave`
- `POST /api/hrms/me/leave/preview`
- `GET/POST /api/hrms/me/leave/[id]`
- `POST /api/hrms/me/leave/documents`

All self-service employee identity comes from the authenticated session. Supporting documents use the existing private HRMS document storage and content route.

## Known limits and later integrations

- No notification infrastructure exists in the codebase, so this chapter adds no email/SMS/push implementation.
- Automated accrual scheduling and bulk allocation are not introduced. Allocation, carry-forward and expiry are explicit manual ledger operations; this avoids silently granting balances.
- Employee probation dates are absent. The optional policy gate uses a Super Admin configured minimum service period when probation leave is disabled.
- Public holidays use the existing server environment list. Weekly-off duration uses employee schedule history; the current admin calendar weekly-off counts reflect current employee assignments.
- Leave approval is blocked when there is an attendance record or pending correction on a requested leave date. A separate unresolved attendance exception workflow handles attendance recorded after approval.
- No payroll run, salary payment or payslip behavior is implemented. Chapter 9 can consume monthly paid-day and leave totals from the existing attendance summaries and leave ledger.
