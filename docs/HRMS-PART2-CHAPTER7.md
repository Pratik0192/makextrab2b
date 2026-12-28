# HRMS Part 2 · Chapter 7: Attendance calculations

## Scope and status

Chapter 7 adds deterministic daily calculation snapshots inside employee/month summaries, monthly aggregation, summary review/approval/locking with audit history, admin and employee read views, and policy-gated salary estimates. Attendance timestamps, events, face evidence, and corrections remain source records. Failed verification attempts are not used as attendance.

The current codebase has no leave model or approved leave source. It also had no public holiday calendar. The service does not manufacture leave or holiday records. Summaries include explicit blockers for unavailable leave reconciliation and policy settings; they cannot be reviewed, approved, or locked until those blockers are resolved. A JSON public holiday date configuration is now supported, but approved leave still depends on the later leave chapter.

> **Policy revision:** [HRMS Attendance Policy Revision](./HRMS-ATTENDANCE-POLICY-REVISION.md) documents the later, versioned check-in and automatic-checkout policy. The policy defaults to legacy mode until a prospective effective date is configured. Rows keep their policy version so recalculating earlier attendance does not silently change its historical classification.

## Configuration

`HRMS_FIXED_MONTHLY_SALARY` is the existing server-only fixed salary setting. The salary is stored as a snapshot when a summary is calculated.

The following settings must be confirmed by the company before summaries can become ready:

- `HRMS_PAYABLE_WORKING_MINUTES`: the proposed 540 minutes must be explicitly confirmed.
- `HRMS_BREAK_MINUTES`: minutes removed from gross worked duration.
- `HRMS_LATE_CHARGE_POLICY` and `HRMS_EARLY_DEPARTURE_CHARGE_POLICY`: `NONE`, `AFTER_GRACE_EXCESS`, or `AFTER_GRACE_FULL`.
- `HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED`: whether early departure deductions apply at all.
- `HRMS_HALF_DAY_MINIMUM_MINUTES` and `HRMS_FULL_DAY_MINIMUM_MINUTES`: paid-day classification boundaries.
- `HRMS_OVERTIME_THRESHOLD_MINUTES` and `HRMS_OVERTIME_REQUIRES_APPROVAL`: potential overtime threshold and approval policy. Chapter 7 never automatically marks overtime approved or payable.
- `HRMS_PUBLIC_HOLIDAYS_JSON` and `HRMS_PUBLIC_HOLIDAY_PAID`: public holiday dates and pay treatment. Use an explicit JSON array such as `[]` to configure an empty calendar.

The salary divisor is calculated for the selected month and employee from total calendar days minus the employee's applicable weekly-off dates. Effective-dated assignments are used within employment; for dates outside employment, the nearest verified employment-period assignment is extended as a full-month reference. A schedule gap during employment blocks calculation. Legacy `HRMS_SALARY_DIVISOR` and `HRMS_WEEKLY_OFF_PAID` variables are ignored. Weekly offs always contribute zero payable and unpaid days. Missing or invalid remaining settings block approval. Break deduction currently applies once per completed attendance day. Minute durations are floored to whole elapsed minutes. Monetary calculations use integer fixed precision at eight decimal places and are displayed to two decimal places.

## Calculations

- Actual late minutes: `max(0, check-in − scheduled shift start)`.
- Chargeable late minutes follow the selected grace policy and remain separate from actual late minutes.
- Actual early departure minutes: `max(0, scheduled shift end − check-out)`; missing check-out never becomes an early departure.
- Gross worked minutes: valid check-out minus check-in. Net worked minutes subtract the configured break duration.
- Potential overtime uses net worked minutes, configured payable working minutes, and configured threshold. Approved overtime remains zero until an approval workflow exists.
- Paid days use configured full/half-day thresholds. Weekly offs are not scheduled working days and contribute zero payable days. Absence/unpaid/half-day salary reductions are informational and already represented through paid days; only non-overlapping configured late/early time deductions affect the separate attendance impact.
- Estimated earned fixed salary: `(monthly fixed salary ÷ dynamic full-month working-day divisor) × payable days`. Estimates are not payroll or net salary.

For a December 2026 employee with Sunday weekly offs, the divisor is `31 − 4 = 27`. With ₹21,000 monthly salary and a 540-minute payable shift, ten chargeable late minutes cost approximately `21000 / (27 × 540) × 10 = ₹14.40329218`, displayed as ₹14.40. Full-month payable attendance earns the configured monthly fixed salary exactly before additional deductions.

## Summary workflow and routes

- `GET /api/hrms/attendance/summaries?month=YYYY-MM`: Super Admin list, filters, and pagination.
- `POST /api/hrms/attendance/summaries/calculate`: calculate the month or one employee from persisted attendance and correction data.
- `GET /api/hrms/attendance/summaries/:id`: detailed calculation and audit history for Super Admin.
- `POST /api/hrms/attendance/summaries/:id`: `review`, `approve`, `lock`, or `reopen` with a version. Reopening requires a reason and forces recalculation.
- `GET /api/hrms/me/attendance/summary?month=YYYY-MM`: current employee's own summary only.

The employee/month unique constraint prevents duplicates. Recalculation uses a serializable transaction and optimistic version check. Locked summaries reject recalculation, attendance mutations, and correction approval. Attendance corrections and subsequent check-in/out actions invalidate unlocked summaries and clear review/approval. The prior result and configuration are preserved in append-only audit snapshots. Policy changes are detected before review, approval, or locking.

Admin interface: `/admin/hrms/attendance` → Monthly attendance calculations. Employee interface: `/employee/hrms` → My monthly attendance summary.

## Migration and validation

The new migration is `prisma/migrations/20261215120000_hrms_attendance_calculation_summaries/migration.sql`. It only creates the two summary/audit tables, enums, indexes, unique constraint, and foreign keys. It does not modify existing attendance records. Review and apply it through the approved development migration workflow after prerequisite Chapter 6 migrations. It has not been applied by this implementation.

No new package or dependency was installed. Chapter 7 tests cover boundary arithmetic, deductions, half-day overlap, missing checkout, weekly offs/future/employment dates, summary totals, unresolved configuration, and lifecycle transition rules. Database integration, real employee/month summaries, authorization integration, concurrent database writes, and browser workflows require the migration and a reachable development database.
