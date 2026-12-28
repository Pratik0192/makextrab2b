# HRMS Attendance Policy Revision — Automatic Checkout and Late Deductions

## Deployment state and safety

This revision is versioned per attendance row. Existing rows are left `policyVersion = NULL` and continue to use the legacy duration/manual-checkout calculation. New rows receive the policy selected for the attendance date. No historical attendance is backfilled, no summary is approved or locked, and no database migration was applied while implementing this change.

The application still defaults to `LEGACY_MANUAL_CHECKOUT`. Do not switch the environment setting until the additive migration is applied and the company has selected a prospective effective date. Changing the environment does not rewrite old rows or locked payroll snapshots.

## Revised policy

For rows stamped `CHECK_IN_LATE_DEDUCTION_V1`:

- Verified check-in remains mandatory and continues through the existing face, liveness, device, location, authorization, evidence and rate-limit checks.
- A check-in before shift end earns one payable attendance day on a scheduled working day. Ordinary late arrival does not create a half-day or short-attendance reduction.
- Chargeable lateness is `max(0, actual late minutes - saved shift grace period)` under `AFTER_GRACE_EXCESS`.
- Late deduction is calculated from fixed monthly salary / the employee's dynamic monthly divisor / configured payable minutes, multiplied by chargeable late minutes. Existing precision and aggregate monetary rounding utilities remain in use.
- No early departure deduction or overtime credit is calculated under this policy. Scheduled attendance duration is informational and is not proof of continuous presence.
- Approved paid/unpaid leave and authorized partial-day leave continue through the existing leave contribution logic. Weekly offs continue to contribute zero payable days and remain outside the divisor.

## Automatic checkout

The same `reconcileAutomaticCheckouts` service is used by the monthly calculation endpoint and the protected scheduled endpoint. It closes only new-policy rows with a successful check-in, saved shift start/end and weekly-off snapshots, no open attendance exception, no pending correction, a non-weekly-off date, and a shift end that has passed. Overnight shift ends are resolved in Asia/Kolkata from the saved snapshot. Missing snapshots and weekly-off outcome decisions remain open for admin review.

The effective `checkOutAt` is the scheduled shift end. `automaticCheckoutProcessedAt` stores when the server processed it. `checkoutSource` is `SYSTEM_AUTO_CHECKOUT`, `checkOutVerificationStatus` remains `NOT_PERFORMED`, and a system audit event is recorded. No checkout verification attempt, image, liveness result, location or device evidence is fabricated. A compare-and-set update, transaction, unique event idempotency key and retry-safe service prevent duplicate closure. Locked attendance summaries and finalized payroll are protected.

Rows that predate source tracking are not backfilled. Their existing checkout timestamps remain intact and screens label the source as not recorded; new manual checkouts are marked `MANUAL`, and approved admin corrections are marked `ADMIN_CORRECTION`.

## Required environment configuration

Keep these variables server-side. The mode is intentionally left on the legacy default in `.env.example`:

```dotenv
HRMS_ATTENDANCE_POLICY_MODE=CHECK_IN_AUTO_CHECKOUT
HRMS_ATTENDANCE_POLICY_EFFECTIVE_FROM=YYYY-MM-DD
HRMS_LATE_CHARGE_POLICY=AFTER_GRACE_EXCESS
HRMS_FIXED_MONTHLY_SALARY=21000
HRMS_PAYABLE_WORKING_MINUTES=540
HRMS_PUBLIC_HOLIDAYS_JSON=[]
HRMS_PUBLIC_HOLIDAY_PAID=true
HRMS_AUTO_CHECKOUT_CRON_SECRET=<long-random-secret>
```

Replace the effective date with the date approved by the company. Keep the existing legacy duration settings available if historic legacy records may need recalculation. Their absence does not block revised-policy calculation, but a legacy row cannot be recalculated without its legacy configuration. `HRMS_PUBLIC_HOLIDAYS_JSON` and `HRMS_PUBLIC_HOLIDAY_PAID` remain required by the current shared holiday policy. Never put the cron secret in `NEXT_PUBLIC_*` variables.

## Migration and generated client

After review, apply the new additive migration using the project's normal migration procedure and regenerate the client:

```powershell
npx prisma migrate dev
npx prisma generate
```

For a production deployment, use the approved release pipeline's `npx prisma migrate deploy` step. The migration only adds two enums, one attendance event enum value, three nullable attendance columns and one index. It does not update existing attendance rows.

## Local job execution

After the application is running and the migration is applied, invoke the same protected job manually:

```powershell
$headers = @{ Authorization = "Bearer $env:HRMS_AUTO_CHECKOUT_CRON_SECRET" }
Invoke-RestMethod -Method Post -Uri "http://localhost:3000/api/hrms/attendance/auto-checkout" -Headers $headers
```

Expected response: `ok`, `examined`, `closed`, and `skipped` counts. Repeating the call must not create another checkout or event for already closed rows. A missing or incorrect secret returns 401. Review application server logs for a 500 response; retrying is safe.

## Scheduler configuration and operations

No recurring scheduler was present in this Next.js repository, so the route is not automatically scheduled by this code change. Configure the deployment platform or an approved external scheduler to POST to:

`https://<application-host>/api/hrms/attendance/auto-checkout`

Send `Authorization: Bearer <HRMS_AUTO_CHECKOUT_CRON_SECRET>`. Run at a short interval (for example every 5 minutes) so missed runs catch up on the next successful execution. Keep the secret in the scheduler's secret store. The application also reconciles overdue eligible rows before an admin requests a daily attendance register or monthly calculation. Do not treat the scheduler as operational until a deployment owner configures it and verifies a successful response.

Monitor HTTP status and the returned counts. A reconciliation failure returns 500 and does not report success; a subsequent run safely retries. Monthly attendance calculation stops with a clear 503 if reconciliation fails, preventing a summary from being calculated on stale checkout state.

## Regression examples

For a ₹21,000 salary, December divisor 27, 540 payable minutes, shift start 11:00, and saved grace 30 minutes:

| Check-in | Late | Chargeable | Payable day | Deduction before aggregate rounding |
| --- | ---: | ---: | ---: | ---: |
| 11:00 | 0 | 0 | 1 | ₹0.00 |
| 11:30 | 30 | 0 | 1 | ₹0.00 |
| 11:31 | 31 | 1 | 1 | about ₹1.44 |
| 11:40 | 40 | 10 | 1 | about ₹14.40 |
| 12:00 | 60 | 30 | 1 | about ₹43.21 |
| No check-in on a completed workday | — | — | 0 | ₹0.00 |

The stored schedule snapshot and effective-dated weekly-off history remain the source of the working day and scheduled end. Monthly divisor calculation remains calendar days less applicable weekly-off dates.

## Retest steps

1. Apply the migration in the intended development environment and run `npx prisma generate`.
2. Configure the effective policy mode/date and required server-only values, then restart the app.
3. Open [HRMS settings](http://localhost:3000/admin/hrms/settings) and verify the read-only policy mode/date.
4. Open [employee HRMS](http://localhost:3000/employee/hrms). Complete a normal secure check-in. Confirm the page says the system will close attendance at scheduled shift end and offers no employee checkout action.
5. After the saved shift end, call the protected local job command above. Verify the effective checkout equals the saved schedule end, the source is system automatic, and no checkout verification evidence was created.
6. Open [admin attendance](http://localhost:3000/admin/hrms/attendance). Verify the checkout source and that revised-policy rows do not appear as missing manual checkouts.
7. Recalculate an unlocked monthly summary. Verify a late check-in remains one payable day and the late deduction uses only minutes beyond grace.
8. Verify historic null-version rows retain their manual checkout and duration classification, legacy corrections remain available, weekly-off outcomes still block until reviewed, and locked/finalized records cannot be altered.

No production scheduler, live database migration, camera session or browser attendance flow was run as part of this code change.
