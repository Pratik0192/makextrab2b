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

The repository now includes a standalone Node.js scheduler. It calls the protected endpoint only; eligibility, checkout timestamps, idempotency, audit history and database writes remain in `reconcileAutomaticCheckouts`.

### Local Windows development

Keep the Next.js app and scheduler in separate PowerShell terminals. The npm script loads the root `.env` using Node's native `--env-file-if-exists` support. Set or confirm these server-side variables without pasting their values into tickets or logs:

```dotenv
HRMS_AUTO_CHECKOUT_CRON_SECRET=<existing-long-random-secret>
HRMS_SCHEDULER_BASE_URL=http://localhost:3000
HRMS_AUTO_CHECKOUT_INTERVAL_MS=60000
```

`HRMS_SCHEDULER_BASE_URL` is optional; when absent, the script uses `NEXT_PUBLIC_API_BASE_URL`, then `http://localhost:3000`. The interval defaults to 60000 ms and accepts integer values from 1000 through 86400000 ms. The request timeout is 15000 ms.

Terminal 1:

```powershell
npm run dev
```

Terminal 2:

```powershell
npm run hrms:scheduler
```

The scheduler reconciles once immediately, then every configured interval. Use `Ctrl+C` to stop it. For one safe reconciliation request:

```powershell
npm run hrms:scheduler:once
```

Both commands call the same bearer-protected API and never connect directly to PostgreSQL. The one-time command still observes saved shift-end eligibility; it does not simulate time or close attendance early. A successful response uses the endpoint's actual `examined`, `closed`, and `skipped` counts. No attendance rows eligible for closure is a normal successful result with `Processed: 0`.

### Production Linux VPS

Configure a system cron entry on the VPS, independently of browsers and the Next.js process. Keep the secret in a root-readable environment file or the VPS secret manager, and use a lock to avoid overlapping curl runs. Example (replace the host and protected secret-file path):

```cron
* * * * * flock -n /run/lock/hrms-auto-checkout.lock curl --config /etc/makextra/hrms-auto-checkout.curlrc >> /var/log/makextra/hrms-auto-checkout.log 2>&1
```

Example contents of the protected curl config file (replace placeholders on the VPS):

```text
url = "https://<application-host>/api/hrms/attendance/auto-checkout"
request = "POST"
header = "Authorization: Bearer <production-secret>"
max-time = 20
fail
silent
show-error
write-out = "\\nHTTP %{http_code}\\n"
```

Restrict it to the cron account (for example mode `0600`) so the secret is not placed in the process command line. Use restrictive ownership and permissions for the log too. Verify the cron service is enabled at boot, check the log and HTTP result after deployment, and alert on repeated non-2xx responses. `flock` prevents concurrent cron invocations on that VPS. The endpoint's transaction and idempotency protections remain the final concurrency safeguards. If the app or scheduler is unavailable at shift end, the next successful run catches up on eligible overdue records. Do not configure production infrastructure as part of local testing.

### Error handling and recovery

Missing/invalid URL, interval, or secret fails preflight before scheduling. HTTP 401 is reported as an authentication configuration error without printing the secret. Network errors, timeouts, HTTP failures, and malformed successful responses are reported without logging tokens, database details, employee data, or response payloads. The running scheduler suppresses duplicate consecutive error lines and retries on the next interval; successful reconciliation clears that suppression. A request timeout is 15 seconds. Shutdown clears the interval and aborts any in-flight client request. If the server already began handling a request, the server-side idempotency and compare-and-set remain authoritative.

### Environment variable compatibility review

For `CHECK_IN_AUTO_CHECKOUT`, the active values are `HRMS_FIXED_MONTHLY_SALARY`, `HRMS_PAYABLE_WORKING_MINUTES`, `HRMS_LATE_CHARGE_POLICY` (must be `AFTER_GRACE_EXCESS`), `HRMS_PUBLIC_HOLIDAYS_JSON`, and `HRMS_PUBLIC_HOLIDAY_PAID`. The grace minutes are read from the saved shift snapshot. Salary divisor is computed from the employee's effective weekly-off calendar for the month; `HRMS_SALARY_DIVISOR=26` is ignored and does not override the dynamic divisor. Weekly offs contribute zero payable days, so `HRMS_WEEKLY_OFF_PAID=true` is ignored by attendance calculation.

`HRMS_BREAK_MINUTES`, `HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED`, `HRMS_EARLY_DEPARTURE_CHARGE_POLICY`, `HRMS_HALF_DAY_MINIMUM_MINUTES`, `HRMS_FULL_DAY_MINIMUM_MINUTES`, `HRMS_OVERTIME_THRESHOLD_MINUTES`, and `HRMS_OVERTIME_REQUIRES_APPROVAL` remain legacy-duration policy inputs. The revised policy does not use them to reduce pay for duration, charge early departures, or award overtime. They remain available for recalculating legacy-version rows. Keep them stable until all legacy attendance needing recalculation is resolved. Removing or changing them can block or change legacy recalculation; it does not alter existing locked snapshots by itself. The application's `.env` was not edited; scheduler settings were appended to the existing ignored `.env.example` without changing its existing contents.

### Attendance scenario retest

For MXT-EMP-002 on 30 Dec 2026, verify check-in at 12:56:05 PM is recorded as 116 actual late minutes, with 86 chargeable after the 30-minute saved shift grace. Do not run the scheduler before the saved 8:00 PM shift end. After 8:00 PM, run `npm run hrms:scheduler:once` or wait for the recurring scheduler. Verify `closed` reflects the endpoint response, then check the attendance page for effective checkout 8:00 PM and source `SYSTEM_AUTO_CHECKOUT`. Recalculate the unlocked December summary through [Admin attendance](http://localhost:3000/admin/hrms/attendance). The expected late deduction is ₹123.87 using ₹21,000 / divisor 27 / 540 payable minutes × 86 chargeable minutes. With the existing approved paid leave day, expected payable days are 2. Do not approve, lock, or finalize payroll as part of this test.

The legacy direct PowerShell endpoint call remains available for diagnosis. No recurring scheduler was previously present; production must still be configured by its deployment owner.

The endpoint URL for external production schedulers is:

`https://<application-host>/api/hrms/attendance/auto-checkout`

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
