# HRMS Complete End-to-End Testing Manual

**Audience:** Super Admin, HR tester, Accounts tester, employee tester  
**Scope:** Current HRMS implementation in this repository (Chapters 1–14)  
**Execution state:** Preparation only. All cases below start **Not Started**. No tests were executed while preparing this document.

> Test only in a dedicated development or staging database. Many steps create durable employee, leave, attendance, payroll, payment, or document records. Never use production data for negative or lifecycle tests. Features marked **Blocked** or **Not implemented** are findings from code inspection, not test failures.

## Contents

1. [Scope and known implementation boundaries](#1-scope-and-known-implementation-boundaries)
2. [Prerequisites and environment](#2-prerequisites-and-environment)
3. [Roles and account preparation](#3-roles-and-account-preparation)
4. [Page and URL directory](#4-page-and-url-directory)
5. [Reusable test data sheet](#5-reusable-test-data-sheet)
6. [Golden-path run](#6-golden-path-run)
7. [Detailed test cases](#7-detailed-test-cases)
8. [Database verification (read-only)](#8-database-verification-read-only)
9. [Reconciliation and expected calculations](#9-reconciliation-and-expected-calculations)
10. [Troubleshooting](#10-troubleshooting)
11. [Bug report template](#11-bug-report-template)
12. [Execution tracker and sign-off](#12-execution-tracker-and-sign-off)
13. [Known gaps and blocked checks](#13-known-gaps-and-blocked-checks)

## 1. Scope and known implementation boundaries

This manual follows the actual App Router pages and UI labels in the repository. HRMS functionality is split across admin pages, an employee self-service page, and tabs/actions embedded in those pages. It does not invent separate pages for dialogs or embedded actions.

The current implementation has these important boundaries:

- Face enrollment uses **one front-facing capture** and a consent step. Older material describing a multi-pose capture is stale.
- Browser-side MediaPipe 1.4.0 assets are served locally under `/employee/hrms/mediapipe/1.4.0/`. Attendance identity matching is a separate server-side YuNet + SFace path and requires its model files and a valid `HRMS_SFACE_COSINE_THRESHOLD` configuration.
- The configured face identity and liveness provider functions currently return unavailable. Face enrollment can be submitted for manual review when configured; do not interpret manual approval as automated identity or liveness verification. Face check-in is blocked until required server verification configuration/models and an approved enrollment work.
- No office geofence setting or location enforcement was found in the current HRMS UI/attendance flow. Geolocation enforcement is **not implemented** in the inspected flow. Do not use location spoofing or treat browser permission alone as proof of a geofence check.
- Monthly attendance summary calculation, approval, locking and reopening are available through the Attendance page. Payroll consumes current approved, locked summaries.
- The later automatic-checkout and per-minute late-deduction policy is documented in [HRMS Attendance Policy Revision](./HRMS-ATTENDANCE-POLICY-REVISION.md). It remains disabled until an effective date is configured and the additive migration is deployed; verify the environment mode before attendance testing.
- Salary configuration in the inspected implementation is based on server configuration, including `HRMS_FIXED_MONTHLY_SALARY` and the attendance policy settings. There is no separate employee salary-structure editor in the inspected HRMS routes.
- Payroll statutory applicability is not calculated by the app. A Super Admin must record a statutory review before finalisation; that confirmation does not calculate or replace statutory deductions.
- Payment recording records an external payment that has already occurred. It does not initiate bank/UPI transfers. Reversal reverses the application record; it does not move funds.
- The Reports page links to existing registers. A complete dedicated report/export suite was not found. Mark exports as unavailable rather than expecting a file.
- Audit is a read-only view over available HRMS audit/domain records. Login-attempt persistence depends on the corresponding migration being applied to the selected test database. Do not apply a migration as part of this manual.

## 2. Prerequisites and environment

### 2.1 Safe test environment

1. Obtain the approved development/staging base URL and confirm with the database owner which database it targets. Do not infer the target from a machine name.
2. Use a database dedicated to testing, with a backup/restore plan managed by the database owner. Do not run destructive checks against production.
3. Confirm the current user can use the test database before entering persistent data. Do not run `prisma migrate reset`, `prisma db push`, or migrations for this test plan.
4. Prefix test names and records with `HRMS TEST` and use test-controlled email addresses and phone numbers. Do not enter real personal or payroll data unless the data subject and organization have authorized it.
5. Before any record-creation case, check whether a matching test record already exists. Reuse or choose a unique test identifier; do not create duplicates just to repeat a test.

### 2.2 Application setup

The repository `package.json` defines npm scripts. Node.js 24.11.1 is the runtime reported for this project’s current environment; `package.json` does not declare an `engines` range. Use the project’s existing lockfile and package manager setup.

```powershell
npm install
npm run dev
```

`npm run dev` starts Next.js with Turbopack. The default local URL is `http://localhost:3000`; if the terminal reports a different port, replace `3000` in every link in this manual. The project’s production build command is `npm run build`; this manual does not ask you to run it.

Do not print or paste `.env` contents. Have the environment owner confirm, without revealing values, that the selected test environment has the needed database connection, authentication secret, private document storage credentials, face configuration/model files, and PDF/Chromium configuration. Relevant variable names used in the codebase include:

| Purpose | Configuration names to verify without exposing values |
|---|---|
| Database and session | `DATABASE_URL`, `JWT_SECRET` |
| Private employee files | `CLOUDINARY_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY` |
| Employee face enrollment and attendance | `HRMS_BIOMETRIC_ENCRYPTION_KEY`, `HRMS_FACE_MANUAL_REVIEW_ENABLED`, `HRMS_FACE_MATCH_THRESHOLD`, `HRMS_FACE_LIVENESS_THRESHOLD`, `HRMS_FACE_RAW_RETENTION_DAYS`, `HRMS_FACE_MODEL_DIR`, `HRMS_SFACE_COSINE_THRESHOLD` |
| Attendance/payroll policy | `HRMS_FIXED_MONTHLY_SALARY`, `HRMS_PAYABLE_WORKING_MINUTES`, `HRMS_BREAK_MINUTES`, `HRMS_LATE_CHARGE_POLICY`, `HRMS_EARLY_DEPARTURE_DEDUCTION_ENABLED`, `HRMS_EARLY_DEPARTURE_CHARGE_POLICY`, `HRMS_HALF_DAY_MINIMUM_MINUTES`, `HRMS_FULL_DAY_MINIMUM_MINUTES`, `HRMS_OVERTIME_THRESHOLD_MINUTES`, `HRMS_OVERTIME_REQUIRES_APPROVAL`, `HRMS_PUBLIC_HOLIDAYS_JSON`, `HRMS_PUBLIC_HOLIDAY_PAID` |
| Automatic checkout scheduler | `HRMS_AUTO_CHECKOUT_CRON_SECRET`, optional `HRMS_SCHEDULER_BASE_URL`, optional `HRMS_AUTO_CHECKOUT_INTERVAL_MS` |
| Payments and PDF, where applicable | `HRMS_ALLOW_PARTIAL_PAYROLL_PAYMENTS`, `PUPPETEER_EXECUTABLE_PATH`, `PUPPETEER_NO_SANDBOX` |

Values, allowed ranges, and feature availability are deployment-specific. In particular, do not set a guessed SFace threshold or substitute the separate face-enrollment threshold. If a required value/model is missing, record the case as Blocked and ask the environment owner. Treat `.env.example` as a file to review carefully; do not copy credential-like values into a real environment.

The automatic checkout scheduler is a separate Node process. On Windows, start the app with `npm run dev` in one terminal and `npm run hrms:scheduler` in a second terminal. The scheduler loads the root `.env`, calls the protected endpoint immediately and then at its interval; use `Ctrl+C` to stop it. `npm run hrms:scheduler:once` performs one eligible reconciliation without bypassing shift-end checks. Production Linux cron guidance, timeout/retry behavior, and the MXT-EMP-002 expected checkout/deduction scenario are documented in [HRMS Attendance Policy Revision](./HRMS-ATTENDANCE-POLICY-REVISION.md). Do not move to payroll approval/finalisation during the current attendance regression pass.

### 2.3 Browser, camera, and private storage

- Use a current Chromium-based browser for the first pass; keep a second supported browser available for regression checks.
- Camera access requires browser permission and a secure context. `localhost` is treated as secure on the same computer. A phone opening a development server over plain `http://<computer-ip>` is not generally a secure context.
- For a physical phone, use an organization-approved HTTPS development host/tunnel or local TLS setup. Confirm the origin is permitted by the development server. Do not disable browser security or expose the app publicly without approval.
- MediaPipe preview/guidance can be tested only with a real camera in a browser. Do not claim it works based on a build or API response.
- Browser geolocation permission is not an implemented office geofence requirement in the inspected flow.
- Private employee documents and face data must remain private. Do not download, screenshot, or share biometric captures beyond the approved test evidence process.
- The service worker excludes API and private employee document/face routes from caching. Avoid offline testing of private records and verify no private response is served from cache.

### 2.4 Tests that persist data

Department/designation creation, employee/account creation, profile upload, face enrollment/review, attendance capture, correction request, leave configuration/ledger/application/review, monthly attendance calculation and state changes, payroll preparation/adjustment/finalisation, payment/reversal, and payslip generation/publication all change persistent state. Use only the dedicated test environment and test identities. Do not use a payment test to make a real transfer.

## 3. Roles and account preparation

| Role | Use in this manual | Access expectation |
|---|---|---|
| `SUPER_ADMIN` | Admin setup, employee lifecycle, face review, attendance, leave, payroll, reports/settings/audit | Admin pages and administrative HRMS APIs |
| Employee with an active linked employee record | Own attendance, face enrollment, own leave, profile and published payslips | Self-service only for the signed-in employee |
| `ACCOUNTS` | Payment recording/reconciliation when an explicit payroll-payment permission is granted | No automatic payroll calculation, approval, or finalisation access |
| Other internal roles (`SALES_MANAGER`, `SALES_EXECUTIVE`, `INVENTORY`, `PURCHASE`, `HR_MANAGER`, `POS_CASHIER`) | Negative permission checks with an approved account | Must not gain Super Admin HRMS access merely by being an internal role |

Use an existing authorized Super Admin. Create test employee accounts only through the employee creation flow’s account mode. New login creation requires password and confirmation; linking an existing User account must not request or reset that account’s password. The employee-to-user relationship is one-to-one. Never copy credentials from an existing employee or production account.

Keep Super Admin and employee sessions in separate browser profiles or devices. Shared cookies make approval and self-service tests confusing and can hide authorization defects. Log out between role-boundary tests.

## 4. Page and URL directory

Base URL in the links is `http://localhost:3000`. Substitute the actual development host/port if different. For dynamic URLs, replace `{employeeId}` with the ID from the employee detail URL, and `{employeeId}` in payroll history with the same employee record ID. There is no dedicated page route for a payroll run, leave request, or payslip document: use the containing page and the row/action provided there.

| Page | Required role | Actual route | Clickable URL | Navigation path |
|---|---|---|---|---|
| Staff sign in | All signed-in roles | `/login` | [Open login](http://localhost:3000/login) | Direct. Super Admin goes to admin; employee goes to employee HRMS; sales executive goes to sales. |
| Admin dashboard | `SUPER_ADMIN` | `/admin` | [Admin dashboard](http://localhost:3000/admin) | Login as Super Admin. |
| HRMS dashboard | `SUPER_ADMIN` | `/admin/hrms` | [HRMS dashboard](http://localhost:3000/admin/hrms) | Admin navigation → HRMS. |
| HRMS settings | `SUPER_ADMIN` | `/admin/hrms/settings` | [HRMS settings](http://localhost:3000/admin/hrms/settings) | HRMS → Settings. Read-only settings hub; it does not edit environment variables. |
| Departments | `SUPER_ADMIN` | `/admin/hrms/departments` | [Departments](http://localhost:3000/admin/hrms/departments) | HRMS → Departments. |
| Designations | `SUPER_ADMIN` | `/admin/hrms/designations` | [Designations](http://localhost:3000/admin/hrms/designations) | HRMS → Designations. |
| Employee directory | `SUPER_ADMIN` | `/admin/hrms/employees` | [Employees](http://localhost:3000/admin/hrms/employees) | HRMS → Employees. |
| Create employee | `SUPER_ADMIN` | `/admin/hrms/employees/new` | [New employee](http://localhost:3000/admin/hrms/employees/new) | Employees → Add/Create employee (use the visible button label). |
| Employee detail | `SUPER_ADMIN` | `/admin/hrms/employees/{employeeId}` | [Employee detail example](http://localhost:3000/admin/hrms/employees/REPLACE_WITH_EMPLOYEE_ID) | Employees → select the test employee; ID is the URL segment. |
| Shift management | `SUPER_ADMIN` | `/admin/hrms/shifts` | [Shifts](http://localhost:3000/admin/hrms/shifts) | HRMS → Shifts. |
| Face enrollment review | `SUPER_ADMIN` | `/admin/hrms/face-enrollments` | [Face enrollments](http://localhost:3000/admin/hrms/face-enrollments) | HRMS → Face enrollments. |
| Attendance register and summary | `SUPER_ADMIN` | `/admin/hrms/attendance` | [Attendance](http://localhost:3000/admin/hrms/attendance) | HRMS → Attendance. Daily register and monthly summaries are on this page. |
| Leave management | `SUPER_ADMIN` | `/admin/hrms/leave` | [Leave management](http://localhost:3000/admin/hrms/leave) | HRMS → Leave. Select the Applications, Leave types, Balances, Ledger, Calendar, Monthly summary, or Policy tab. |
| Payroll preparation and payslip register | `SUPER_ADMIN` | `/admin/payroll` | [Payroll](http://localhost:3000/admin/payroll) | Admin navigation → Payroll. Payslip actions appear for finalised payroll. |
| Employee payroll history | `SUPER_ADMIN` | `/admin/payroll/employees/{employeeId}` | [Payroll history example](http://localhost:3000/admin/payroll/employees/REPLACE_WITH_EMPLOYEE_ID) | Payroll row → employee code/history link. |
| HRMS reports hub | `SUPER_ADMIN` | `/admin/hrms/reports` | [Reports](http://localhost:3000/admin/hrms/reports) | HRMS → Reports; links open existing registers. |
| HRMS audit | `SUPER_ADMIN` | `/admin/hrms/audit` | [Audit](http://localhost:3000/admin/hrms/audit) | HRMS → Audit. Read-only. |
| Employee dashboard / self-service | Active employee with linked User | `/employee/dashboard` | [Employee dashboard](http://localhost:3000/employee/dashboard) | Employee login; “My HRMS & attendance”. Contains attendance, enrollment, leave, and salary shortcuts/sections. |
| Employee HRMS compatibility route | Active employee with linked User | `/employee/hrms` | [Employee HRMS](http://localhost:3000/employee/hrms) | Employee navigation / direct route. Uses the self-service experience. |
| Employee payslips | Active employee with linked User | `/employee/hrms/payslips` | [My payslips](http://localhost:3000/employee/hrms/payslips) | Employee dashboard → Salary & payslips. Only published documents should appear. |
| Payroll payments | `SUPER_ADMIN`, or `ACCOUNTS` with explicit permission | `/employee/hrms/payroll-payments` | [Payroll payments](http://localhost:3000/employee/hrms/payroll-payments) | Direct link from payroll or authorized Accounts navigation. |

**Embedded actions, not separate routes:** onboarding activation, transfer, promotion, exit, clearance, settlement and archive are on employee detail. Face enrollment and attendance capture are in employee self-service. Attendance correction approval is on the Attendance page. Leave review is in Leave → Applications. Monthly attendance review and locking are on Attendance. Payroll adjustments, statutory review, finalisation and payslip generation are on Payroll. Do not invent a route for an ID-based action.

## 5. Reusable test data sheet

For the reusable November 2026 prerequisite dataset, see [HRMS seed data testing guide](HRMS_SEED_DATA_TESTING_GUIDE.md). The seed command is dry-run by default and requires an explicitly allow-listed non-production database plus an explicit write confirmation. It does not run payroll or generate payslips.

Fill in this table in the test environment before executing cases. Keep real values/passwords in the organization’s protected test record, not in screenshots or a shared bug report.

| Fixture | Suggested identity / purpose | Required setup and safety |
|---|---|---|
| Employee A – Normal | `HRMS TEST A` | Active, assigned department/designation/shift; dedicated test login. Use for normal attendance and payroll. |
| Employee B – Late | `HRMS TEST B` | Active; test shift known. Produce a late event only by a controlled test clock/date or an authorized test procedure; do not edit database timestamps. |
| Employee C – Leave | `HRMS TEST C` | Active; a paid leave type and approved balance if paid leave is tested. |
| Employee D – Corrections/lifecycle | `HRMS TEST D` | Separate test account for correction and lifecycle actions. Do not use A for an exit/archive regression. |
| Employee E – Isolation | `HRMS TEST E` | Separate active employee used to verify self-service isolation/IDOR denial. |
| Test department/designations | Unique names prefixed `HRMS TEST` | Check for existing fixtures first. Designations are not department-bound in this UI. |
| Test shift | Unique test shift, actual chosen hours/grace recorded | Do not alter a shared/live shift. Record the configured times and weekly off. |
| Biometric participants | Consenting test employees only | Each person’s own profile and independent face enrollment. No impersonation, shared capture, or use of a face without documented authorization. If unavailable, mark biometric cases Blocked. |
| Payroll month | A closed, approved test month with source attendance | Do not create a run until its source summary is current, approved and locked. Record all existing run IDs first. |

Record dynamic identifiers as you go: Employee code and detail URL ID; leave request row identity; payroll month/run shown by API/UI; payslip row/document identity. For a value not displayed in a page, use the authorized browser Network response or read-only database verification—never guess an ID.

## 6. Golden-path run

Run this sequence only after prerequisites are signed off and with test fixtures. It is a workflow map; use the detailed case below for pass/fail evidence.

1. Sign in as Super Admin. Confirm `/admin/hrms` and `/admin/hrms/settings` are reachable; record unresolved policy/configuration blockers.
2. Create or reuse a test department and designation; create/reuse a test shift and record its hours, grace and weekly off.
3. Create Employee A as onboarding with the intended login mode. Note employee code and detail URL. Upload a profile photo through the employee detail private-documents control if required by the face flow.
4. Complete onboarding only after department and designation are assigned. Verify `ACTIVE`, and verify the selected/created User relationship without exposing credentials.
5. In a separate browser profile, log in as Employee A. Submit the consented single front-facing face enrollment and have Super Admin review it if manual review is enabled. Stop here as **Blocked** if required providers/configuration are unavailable.
6. With an approved enrollment and valid server YuNet/SFace configuration, use the employee dashboard to check in and later check out. Verify the Attendance register.
7. Submit an attendance correction from employee self-service and review it as Super Admin. Recalculate the monthly summary after any approved correction.
8. Create/reuse a leave type and, if required, post a reasoned balance ledger entry. Submit and approve a leave application as a separate role. Verify leave-attendance conflicts and recalculate the monthly attendance summary.
9. Review and approve the current monthly attendance summary, then lock it. Do not proceed if the source is stale or unresolved.
10. On Payroll, choose the test month and select **Prepare month**. Calculate, review, approve, complete statutory review, then **Finalise and lock payroll** only after reconciling blockers and totals.
11. Record an already-completed test payment if the test environment has an approved payment procedure. Generate payslips, publish only intended documents, then view/download as Employee A.
12. Review the HRMS dashboard/reports/audit and complete regression, security, and sign-off cases.

## 7. Detailed test cases

### Case format

Every case below includes its ID, name, phase, module, priority, role, URL, navigation, prerequisites, test data, related case, objective, steps, expected result, verification, and blank execution record. Record a failure as a bug; do not repair it during this documentation task.

### Phase 0 — Environment and access readiness

#### ENV-001 — Start the approved test environment
- **Phase / module / priority:** 0 / Environment / Critical
- **Role / URL / navigation:** Tester; [login](http://localhost:3000/login); open the approved base URL directly.
- **Prerequisites / data:** Test database identity confirmed by its owner; repository dependencies available. **Related:** ENV-002.
- **What to test:** Startup and expected route response.
- **How to test:** 1. Run `npm run dev`. 2. Note the host/port printed by Next.js. 3. Open `/login`, then `/admin/hrms` only after Super Admin sign-in.
- **Expected results:** Server starts without compile/runtime error; login responds; authorized HRMS dashboard loads. No records are created by this case.
- **Verification:** Browser status/UI and terminal output; capture redacted error details only.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ENV-002 — Confirm database and sensitive service readiness
- **Phase / module / priority:** 0 / Environment / Critical
- **Role / URL / navigation:** Environment owner + tester; [HRMS settings](http://localhost:3000/admin/hrms/settings); HRMS → Settings.
- **Prerequisites / data:** Owner can confirm the target DB and service readiness without disclosing secrets. **Related:** ENV-001, SET-001.
- **What to test:** Required configuration is present and connected to the intended nonproduction environment.
- **How to test:** 1. Ask the owner to confirm the database name/host/schema privately. 2. Confirm required storage, model, encryption, threshold, and PDF configuration by presence/health only. 3. Check Settings page for displayed unresolved/missing items. 4. Do not paste secret values into evidence.
- **Expected results:** Test database is identified; app-reported blockers are understood. A page that only reports configuration does not prove camera/model inference.
- **Verification:** Owner’s environment checklist and Settings page. If DB cannot be reached or target is unclear, stop data-writing cases.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ENV-003 — Confirm role landing and logout
- **Phase / module / priority:** 0 / Authentication / High
- **Role / URL / navigation:** Authorized Super Admin, then test employee; [login](http://localhost:3000/login).
- **Prerequisites / data:** Existing authorized accounts. **Related:** AUTH-001.
- **What to test:** Login redirects and session logout.
- **How to test:** 1. Sign in as Super Admin and note landing route. 2. Log out. 3. In another profile sign in as employee and note landing route. 4. Log out and use Back/refresh to check protected page access.
- **Expected results:** Super Admin reaches admin; employee reaches employee self-service; logout clears access and protected content is not available as an authenticated session.
- **Verification:** Route, visible identity/role and redirected/denied protected navigation.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 1 — System settings and policy baseline

#### SET-001 — Review HRMS settings without changing policy
- **Phase / module / priority:** 1 / Settings / High
- **Role / URL / navigation:** Super Admin; [settings](http://localhost:3000/admin/hrms/settings); HRMS → Settings.
- **Prerequisites / data:** ENV-002; record approved policy values privately. **Related:** ATT-001, MON-001, PAY-001.
- **What to test:** Settings hub accurately exposes current readiness/information and does not imply an editor where none exists.
- **How to test:** 1. Open settings. 2. Review each displayed setting/status. 3. Follow links to owning registers where offered. 4. Do not change `.env` or assume a displayed value can be edited here.
- **Expected results:** Page loads for Super Admin; settings are informational/read-only as implemented; unconfigured values remain explicit blockers.
- **Verification:** Screenshot redacted of secret fields; compare displayed settings with owner-provided policy record.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### SET-002 — Identify unresolved payroll/attendance inputs
- **Phase / module / priority:** 1 / Policy readiness / Critical
- **Role / URL / navigation:** Super Admin; [settings](http://localhost:3000/admin/hrms/settings), [attendance](http://localhost:3000/admin/hrms/attendance), [payroll](http://localhost:3000/admin/payroll).
- **Prerequisites / data:** Approved policy owner available. **Related:** SET-001, MON-001, PAY-002.
- **What to test:** Missing policy does not silently produce a trusted payroll result.
- **How to test:** 1. Record unresolved values shown by Settings. 2. Inspect attendance and payroll blockers without attempting to bypass them. 3. If fixed salary, a verified weekly-off assignment, payable-day rule, or statutory applicability is unknown, stop the dependent calculation/finalisation case. The working-day divisor is calculated from the selected month and effective schedule; it is not entered as an environment value.
- **Expected results:** Unresolved policy is logged as Blocked; no arbitrary value is entered to force a pass.
- **Verification:** Blocker text and owner decision reference in test notes.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 2 — Departments, designations, and shifts

#### ORG-001 — Create a test department
- **Phase / module / priority:** 2 / Organization / High
- **Role / URL / navigation:** Super Admin; [departments](http://localhost:3000/admin/hrms/departments); HRMS → Departments.
- **Prerequisites / data:** Unique `HRMS TEST <run> Operations`, optional unique code, description. **Related:** ORG-002, EMP-001.
- **What to test:** Department create and immediate list visibility.
- **How to test:** 1. Check list/search for duplicate. 2. Complete Name, optional Code and Description. 3. Select **Create Department**. 4. Search for the exact test name.
- **Expected results:** One success notification; one row appears with expected values/status/count. Duplicate name/code should be rejected with one meaningful error.
- **Verification:** Department table and, later, employee department selection.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ORG-002 — Department search, edit, and active state
- **Phase / module / priority:** 2 / Organization / Medium
- **Role / URL / navigation:** Super Admin; [departments](http://localhost:3000/admin/hrms/departments).
- **Prerequisites / data:** ORG-001 test department. **Related:** ORG-001.
- **What to test:** Existing department remains searchable and status changes are reflected.
- **How to test:** 1. Search the test name/code. 2. Open the row’s existing edit/status action. 3. Change only the test description. 4. Save, then toggle status if the UI allows and record the state. 5. Refresh and search again.
- **Expected results:** Edits persist; search and status filter/counts remain consistent; no other department changes.
- **Verification:** Row values and employee count/status after reload.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ORG-003 — Create and search a designation
- **Phase / module / priority:** 2 / Organization / High
- **Role / URL / navigation:** Super Admin; [designations](http://localhost:3000/admin/hrms/designations); HRMS → Designations.
- **Prerequisites / data:** Unique `HRMS TEST <run> Associate`; **Related:** EMP-001.
- **What to test:** Designation creation and table update. This UI does not assign a designation to a department.
- **How to test:** 1. Search for an existing duplicate. 2. Enter Name and Description. 3. Select the create action. 4. Search for the new row and verify status/employee count.
- **Expected results:** One row appears without page reload; duplicate rejection is meaningful; existing filters/sorting remain usable.
- **Verification:** Designations page and employee form option.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ORG-004 — Create a shift and verify employee assignment
- **Phase / module / priority:** 2 / Shift management / High
- **Role / URL / navigation:** Super Admin; [shifts](http://localhost:3000/admin/hrms/shifts); HRMS → Shifts.
- **Prerequisites / data:** Unique test shift name/code, approved start/end/grace and weekly-off choice. **Related:** EMP-001, MON-001.
- **What to test:** Shift hours/grace and employee-specific assignment.
- **How to test:** 1. Check the shift code is unused. 2. In **Create shift**, enter Shift name, Code, Start time, End time, and Grace period (minutes). 3. Create and verify row/count. 4. Assign this shift and a weekly off in a new test employee or authorized employee edit. 5. Verify the employee and monthly attendance use the assignment. 6. Only test overnight end-time behavior on a disposable shift if relevant.
- **Expected results:** Shift is created with the entered Asia/Kolkata hours/grace; employee assignment is visible and applied to attendance calculation. End time earlier than or equal to start is shown as following day. Do not deactivate/delete a shift assigned to employees.
- **Verification:** Shifts table and employee detail; later summary snapshot.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 3 — Employee creation, login account, and onboarding

#### EMP-001 — Create employee with a new login account
- **Phase / module / priority:** 3 / Employee master / Critical
- **Role / URL / navigation:** Super Admin; [new employee](http://localhost:3000/admin/hrms/employees/new); Employees → create.
- **Prerequisites / data:** ORG-001 and ORG-003; test identity/contact values; assigned existing role permitted by the form. **Related:** EMP-004, AUTH-001.
- **What to test:** Employee and new User creation are linked safely, then onboarding activation.
- **How to test:** 1. Enter name, joining date, employment type and required employee fields. 2. Select department, designation, manager/shift/weekly off if applicable. 3. Select create-login mode. 4. Enter a new test password and matching confirmation; select the intended existing UserRole. 5. Submit once. 6. Note employee code and detail URL ID. 7. On detail, complete onboarding and activate only with required assignments.
- **Expected results:** Employee begins `ONBOARDING`; created User is linked and role is the selected permitted role; password is never returned. Valid activation changes employee to `ACTIVE`, leaves linked User intact, and updates detail immediately.
- **Verification:** Employee directory/detail, account summary without credentials, employee login in a separate profile.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### EMP-002 — Link an existing User without changing its password
- **Phase / module / priority:** 3 / Account linking / Critical
- **Role / URL / navigation:** Super Admin; [new employee](http://localhost:3000/admin/hrms/employees/new) or employee detail page.
- **Prerequisites / data:** A dedicated unlinked test User and known test credential held securely. **Related:** EMP-001, AUTH-001.
- **What to test:** Existing-account link mode does not ask for, generate, or overwrite a password/role.
- **How to test:** 1. Select link-existing mode. 2. Choose the unlinked test User. 3. Confirm password fields are hidden/not required. 4. Create/link the employee. 5. Verify the account’s prior role and test login still work. 6. Attempt to link the same User to a second test employee only if safe in the test DB.
- **Expected results:** Link succeeds without password mutation; duplicate employee-to-user link is rejected; role remains unchanged absent authorized role-management workflow.
- **Verification:** Employee detail and test login; no password/hash exposed in API or UI.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### EMP-003 — Create employee without a login account
- **Phase / module / priority:** 3 / Employee master / Medium
- **Role / URL / navigation:** Super Admin; [new employee](http://localhost:3000/admin/hrms/employees/new).
- **Prerequisites / data:** Dedicated test employee, account mode `none` if available. **Related:** EMP-001.
- **What to test:** Employee-only record remains possible when the form/business rules allow it.
- **How to test:** 1. Enter required employee data. 2. Choose no login account. 3. Submit. 4. Inspect detail; do not attempt employee login.
- **Expected results:** Employee record is created without a User link if permitted; no password field is required and no User is accidentally created.
- **Verification:** Employee detail/account state and directory row.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### EMP-004 — Reject incomplete onboarding activation
- **Phase / module / priority:** 3 / Onboarding / High
- **Role / URL / navigation:** Super Admin; [employee detail](http://localhost:3000/admin/hrms/employees/REPLACE_WITH_EMPLOYEE_ID).
- **Prerequisites / data:** A disposable onboarding fixture with a missing department or designation. **Related:** EMP-001.
- **What to test:** Server validates assignment and eligible status before activation.
- **How to test:** 1. Open an onboarding fixture. 2. Attempt activation with required assignment absent, then with a non-onboarding state if safe. 3. Read the API-backed error. 4. Do not bypass validation.
- **Expected results:** No activation; meaningful validation/status error; User remains unchanged; no contradictory success toast.
- **Verification:** Detail status remains `ONBOARDING` and API response/UI error agree.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### EMP-005 — Profile photo and private employee document
- **Phase / module / priority:** 3 / Employee documents / High
- **Role / URL / navigation:** Super Admin; [employee detail](http://localhost:3000/admin/hrms/employees/REPLACE_WITH_EMPLOYEE_ID).
- **Prerequisites / data:** Active test employee and approved private storage; non-sensitive test image with consent. **Related:** FACE-001, SEC-003.
- **What to test:** Profile photo/document upload and access behavior.
- **How to test:** 1. Use the detail page’s private documents/profile-photo action. 2. Upload only the permitted test file/type. 3. Confirm it appears for authorized admin. 4. Sign in as another employee and attempt access only through the normal UI/URL; do not share the private URL.
- **Expected results:** Authorized upload succeeds; private content is not publicly exposed or cached; unauthorized employee cannot retrieve it.
- **Verification:** Page display and access denial; do not include document bytes in evidence.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 4 — Employee login and self-service entry

#### AUTH-001 — Employee signs in and sees own workspace
- **Phase / module / priority:** 4 / Authentication / Critical
- **Role / URL / navigation:** Active employee with linked User; [login](http://localhost:3000/login) → [dashboard](http://localhost:3000/employee/dashboard).
- **Prerequisites / data:** EMP-001 or EMP-002; credentials securely held. **Related:** ENV-003, SEC-001.
- **What to test:** Employee self-service routes resolve to the signed-in employee.
- **How to test:** 1. Sign in in a separate browser profile. 2. Open `/employee/dashboard`, then `/employee/hrms`. 3. Check identity and navigation shortcuts. 4. Open attendance, leave and salary/payslip sections.
- **Expected results:** Employee can access own self-service only; dashboard presents attendance, leave and salary links; no Super Admin controls are shown.
- **Verification:** Visible employee identity and own records; compare with admin fixture.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### AUTH-002 — Inactive or unlinked employee access is denied
- **Phase / module / priority:** 4 / Authentication / High
- **Role / URL / navigation:** Test User with inactive/unlinked fixture; [login](http://localhost:3000/login), [dashboard](http://localhost:3000/employee/dashboard).
- **Prerequisites / data:** Dedicated disposable test account; do not deactivate a real employee. **Related:** AUTH-001, SEC-001.
- **What to test:** Self-service requires valid active account/employee association.
- **How to test:** 1. Use a prepared inactive or unlinked fixture. 2. Attempt login and direct dashboard/API navigation. 3. Restore only through approved test workflow if needed.
- **Expected results:** Access is denied or safely redirected; private employee data is not returned.
- **Verification:** UI and HTTP response; no data leakage in browser Network panel.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 5 — Face enrollment and review

#### FACE-001 — Submit a consented single front-facing enrollment
- **Phase / module / priority:** 5 / Face enrollment / Critical
- **Role / URL / navigation:** Consenting active employee; [dashboard](http://localhost:3000/employee/dashboard) → face enrollment section → **Start enrollment**.
- **Prerequisites / data:** Secure browser context, camera, employee profile photo as required, encryption/storage configuration, test employee’s explicit consent. **Related:** EMP-005, FACE-002.
- **What to test:** Local MediaPipe browser initialization, one front-facing capture, consent and submission.
- **How to test:** 1. In the employee profile, open the enrollment wizard. 2. Select **Start enrollment** and grant camera permission. 3. Follow live framing/lighting guidance. 4. Capture one front-facing image and review/retake if available. 5. Accept consent and submit for review. 6. Stop if provider/configuration reports unavailable.
- **Expected results:** Local JS/WASM/model requests succeed; camera stops on close/navigation; consent is required; successful submission enters the configured review state. This does not prove automatic identity/liveness checking.
- **Verification:** Enrollment row/status in [Face enrollments](http://localhost:3000/admin/hrms/face-enrollments); capture is private and not added to bug evidence.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### FACE-002 — Review or record unavailable verification provider
- **Phase / module / priority:** 5 / Enrollment review / Critical
- **Role / URL / navigation:** Super Admin; [face enrollments](http://localhost:3000/admin/hrms/face-enrollments).
- **Prerequisites / data:** FACE-001 enrollment; manual-review configuration confirmed. **Related:** FACE-001, ATT-001.
- **What to test:** Admin review state and the explicit distinction between manual approval and automated biometric verification.
- **How to test:** 1. Locate only the test employee’s pending enrollment. 2. Inspect displayed evidence/status without exporting raw data. 3. Use the existing approve/reject action according to the approved test decision. 4. If provider status is unavailable or approval is blocked, record Blocked with the exact message.
- **Expected results:** Review action is authorized and audited; approval is not described as automated identity/liveness success. An unavailable provider is not bypassed.
- **Verification:** Enrollment status and audit view; no change to real employee enrollment.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### FACE-003 — Rejection/re-enrollment and privacy
- **Phase / module / priority:** 5 / Face enrollment / Medium
- **Role / URL / navigation:** Employee + Super Admin; [dashboard](http://localhost:3000/employee/dashboard), [review queue](http://localhost:3000/admin/hrms/face-enrollments).
- **Prerequisites / data:** Dedicated consented fixture and authorized rejection reason. **Related:** FACE-001, SEC-003.
- **What to test:** Rejection and resubmission path, consent retained, private material protected.
- **How to test:** 1. Reject a disposable test enrollment with the UI’s reason if required. 2. Sign in as that employee and follow the currently offered re-enrollment workflow. 3. Submit a new consented capture only if allowed. 4. Confirm no old capture is exposed to another employee.
- **Expected results:** Status/history changes according to workflow; no raw image or embedding is exposed in the UI/API; re-enrollment obeys configured attempt limits.
- **Verification:** Admin enrollment state/history and authorized employee UI. If re-enrollment is not offered, document that limitation.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 6 — Attendance check-in and check-out

#### ATT-001 — Check in with approved enrollment and valid verification
- **Phase / module / priority:** 6 / Attendance / Critical
- **Role / URL / navigation:** Active employee with approved usable enrollment; [dashboard](http://localhost:3000/employee/dashboard) → Today’s attendance → **Check In**.
- **Prerequisites / data:** FACE-001/002; YuNet and SFace model files; valid configured SFace threshold; assigned shift. **Related:** ATT-002, MON-001.
- **What to test:** Camera guidance, server identity comparison, event and attendance creation.
- **How to test:** 1. Check readiness without printing threshold. 2. Select **Check In**, start camera, capture own face and use **Verify & Check In**. 3. Do not substitute another person or change recognition settings. 4. Note response/time shown in Asia/Kolkata context.
- **Expected results:** Only a confirmed valid match records check-in; no `INVALID_MATCH_CONFIGURATION` or model error; failure is fail-closed and creates no successful attendance event.
- **Verification:** Employee dashboard and [daily Attendance register](http://localhost:3000/admin/hrms/attendance).
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ATT-002 — Check out and verify daily record
- **Phase / module / priority:** 6 / Attendance / Critical
- **Role / URL / navigation:** Same employee; [dashboard](http://localhost:3000/employee/dashboard) → **Check Out**.
- **Prerequisites / data:** Successful ATT-001, approved enrollment and working models. **Related:** ATT-001, MON-001.
- **What to test:** Checkout verification and daily register update.
- **How to test:** 1. Select **Check Out**. 2. Start/capture own face and **Verify & Check Out**. 3. Open Attendance as Super Admin, choose the day and search the employee.
- **Expected results:** Checkout records once; check-in/out, late/exception/verification status correspond to the event. A repeated checkout is handled safely.
- **Verification:** Employee history and admin daily register; timestamps interpreted in Asia/Kolkata.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ATT-003 — Negative attendance verification
- **Phase / module / priority:** 6 / Attendance security / Critical
- **Role / URL / navigation:** Consenting test employee; [dashboard](http://localhost:3000/employee/dashboard).
- **Prerequisites / data:** Dedicated test day and approved test procedure; do not use another person’s face without consent. **Related:** ATT-001.
- **What to test:** Failed face/configuration checks do not create attendance.
- **How to test:** 1. Use only an approved negative test method (e.g., unavailable model in isolated test environment or a consenting distinct test participant). 2. Submit once. 3. Inspect response and register. 4. Do not spoof the camera or edit DB records.
- **Expected results:** Clear failure; no successful attendance event; no raw biometric in response/logs. If safely isolated negative setup is unavailable, mark Blocked.
- **Verification:** Admin register and verification attempt/exception display.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 7 — Attendance exceptions and corrections

#### COR-001 — Employee submits correction request
- **Phase / module / priority:** 7 / Attendance correction / High
- **Role / URL / navigation:** Employee; [dashboard](http://localhost:3000/employee/dashboard) → Attendance corrections.
- **Prerequisites / data:** Own attendance date and truthful reason; requested check-in/out values within policy. **Related:** COR-002, MON-001.
- **What to test:** Correction form validation and request creation.
- **How to test:** 1. Open correction form. 2. Select date, enter requested time(s), and a concise factual reason. 3. Submit. 4. Try a missing reason/invalid date only in test account and note validation.
- **Expected results:** Valid request appears pending; invalid request is rejected without changing original attendance.
- **Verification:** Employee correction history and admin queue at [Attendance](http://localhost:3000/admin/hrms/attendance).
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### COR-002 — Admin reviews correction and recalculates source
- **Phase / module / priority:** 7 / Attendance correction / High
- **Role / URL / navigation:** Super Admin; [Attendance](http://localhost:3000/admin/hrms/attendance) → Pending correction requests.
- **Prerequisites / data:** COR-001; reviewed evidence; no locked summary or approved reason to reopen. **Related:** COR-001, MON-001.
- **What to test:** Approve/reject authorization, reason and downstream recalculation handling.
- **How to test:** 1. Locate test request. 2. Review original and requested values. 3. Approve or reject with required reason as UI asks. 4. Confirm resulting attendance/correction status. 5. Recalculate monthly summary through normal UI if source changed.
- **Expected results:** Decision is persisted/audited; rejected request leaves source unchanged; approved change marks stale downstream summary where applicable and requires recalculation.
- **Verification:** Correction queue, daily register, summary status, audit view.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 8 — Leave types, balances, applications, and decisions

#### LEAVE-001 — Create a test leave type and inspect policy tab
- **Phase / module / priority:** 8 / Leave setup / High
- **Role / URL / navigation:** Super Admin; [Leave](http://localhost:3000/admin/hrms/leave) → **Leave types**, then **Policy**.
- **Prerequisites / data:** Unique test code/name; approved paid/unpaid classification. **Related:** LEAVE-002.
- **What to test:** Leave-type fields, uniqueness, active status and explicit policy values.
- **How to test:** 1. Create a leave type with intended paid flag and required-balance/document/half-day settings. 2. Enter only owner-approved notice/consecutive/allocation values. 3. Open Policy and record configured vs unset options. 4. Do not invent entitlement values.
- **Expected results:** Type appears once; duplicate code is rejected; unset policy remains unresolved; no automatic balance is assumed.
- **Verification:** Leave types, Policy, and audit entry if present.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### LEAVE-002 — Post a reasoned balance ledger entry
- **Phase / module / priority:** 8 / Leave balance / High
- **Role / URL / navigation:** Super Admin; [Leave](http://localhost:3000/admin/hrms/leave) → **Balances**.
- **Prerequisites / data:** Active employee; paid leave type requiring balance; approved test amount and effective date. **Related:** LEAVE-003.
- **What to test:** Idempotent ledger update and available balance.
- **How to test:** 1. Check current balance/ledger. 2. Select employee/type. 3. Choose appropriate `Allocation` or `Opening balance`, `Credit`, amount, effective date and required reason. 4. Post once. 5. Refresh and inspect Ledger and Balances.
- **Expected results:** One ledger entry; balance reconciles to credits/debits/consumption; duplicate retry does not create duplicate entry where idempotency applies.
- **Verification:** Ledger and Balances tabs; do not edit database to force totals.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### LEAVE-003 — Employee submits paid leave and admin approves
- **Phase / module / priority:** 8 / Leave workflow / Critical
- **Role / URL / navigation:** Employee then Super Admin; [employee dashboard](http://localhost:3000/employee/dashboard), [Leave](http://localhost:3000/admin/hrms/leave) → Applications.
- **Prerequisites / data:** LEAVE-001/002; dates allowed by configured policy. **Related:** LEAVE-004, MON-002.
- **What to test:** Request validation, pending status, approval, balance and attendance impact.
- **How to test:** 1. Employee submits dates/type and reason. 2. Super Admin searches request and checks status. 3. Approve with optional note. 4. Inspect leave balance and leave-attendance conflict/summary. 5. Recalculate monthly summary after approval.
- **Expected results:** Application transitions `PENDING` → `APPROVED`; paid/unpaid classification uses configured type and snapshot; paid balance consumption and attendance source are consistent.
- **Verification:** Leave Applications, Balances/Ledger, Calendar/summary and monthly attendance recalculation.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### LEAVE-004 — Unpaid leave and rejection/cancellation paths
- **Phase / module / priority:** 8 / Leave workflow / High
- **Role / URL / navigation:** Employee and Super Admin; [Leave](http://localhost:3000/admin/hrms/leave) → Applications; employee dashboard → Leave.
- **Prerequisites / data:** Test unpaid type and separate disposable request; cancellation reason. **Related:** LEAVE-003.
- **What to test:** Unpaid leave classification and reject/cancel decisions with required reason.
- **How to test:** 1. Submit a request for unpaid test type. 2. Reject another disposable request with reason. 3. For a separately approved test request, request cancellation and review/approve or reject cancellation with reason. 4. Check status, balance and attendance effect.
- **Expected results:** Each status transition is explicit; rejected/cancelled requests do not consume paid balance; reasons are retained; UI does not double-submit.
- **Verification:** Applications, ledger/balance and audit history.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 9 — Monthly attendance calculation and locking

#### MON-001 — Calculate monthly attendance summary
- **Phase / module / priority:** 9 / Attendance calculation / Critical
- **Role / URL / navigation:** Super Admin; [Attendance](http://localhost:3000/admin/hrms/attendance) → Monthly attendance register/summary.
- **Prerequisites / data:** Test month, assigned shifts/weekly offs and reviewed daily events; identify missing days/exceptions. **Related:** ATT-001, COR-002, LEAVE-003.
- **What to test:** Calculation derives days/late/early/overtime/leave totals from current authorized sources.
- **How to test:** 1. Select month and relevant filters. 2. Inspect current status and blockers. 3. Select **Calculate** only after recording the current state. 4. Review employee detail and totals.
- **Expected results:** Summary is created/recalculated with current source version and explicit warnings/blockers. No arbitrary attendance is inserted; absent count in dashboard is not assumed to be authoritative.
- **Verification:** Monthly summary, Attendance daily register and employee payroll breakdown after later preparation.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### MON-002 — Review, approve, and lock summary
- **Phase / module / priority:** 9 / Attendance calculation / Critical
- **Role / URL / navigation:** Super Admin; [Attendance](http://localhost:3000/admin/hrms/attendance) → Monthly summaries.
- **Prerequisites / data:** MON-001 calculated, no unresolved blocker. **Related:** MON-001, PAY-002.
- **What to test:** Allowed monthly status transitions and payroll readiness.
- **How to test:** 1. Select the test month/summary. 2. Review totals and exceptions. 3. Use the available Review, Approve, then Lock actions in sequence. 4. Try recalculation only where allowed, not after lock.
- **Expected results:** State follows `DRAFT` → `CALCULATED` → `REVIEWED` → `APPROVED` → `LOCKED`; payroll sees current approved, locked source.
- **Verification:** Summary status and Payroll source-readiness state.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### MON-003 — Reopen with reason and recalculate after authorized change
- **Phase / module / priority:** 9 / Attendance integrity / High
- **Role / URL / navigation:** Super Admin; [Attendance](http://localhost:3000/admin/hrms/attendance).
- **Prerequisites / data:** A locked disposable test summary and approved reason. **Related:** MON-002, COR-002.
- **What to test:** Reopen workflow is controlled and forces recalculation.
- **How to test:** 1. Use the UI’s reopen action and supply a meaningful reason. 2. Apply a normal approved source correction if the test plan permits. 3. Recalculate and repeat review/approval/lock.
- **Expected results:** Reason is required/audited; downstream payroll becomes stale or blocked as appropriate; no silent change to locked snapshot.
- **Verification:** Summary/audit history and source status in Payroll.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 10 — Payroll preparation and calculation

#### PAY-001 — Reconcile salary policy inputs
- **Phase / module / priority:** 10 / Payroll / Critical
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll) and [Settings](http://localhost:3000/admin/hrms/settings).
- **Prerequisites / data:** Written approval for fixed monthly salary, applicable attendance charge policy and period. The salary divisor is calculated for the selected month from the employee’s effective weekly-off schedule. **Related:** SET-002, PAY-002.
- **What to test:** Payroll calculation inputs are known before preparation.
- **How to test:** 1. Confirm environment owner’s effective configuration privately. 2. Compare it to the Payroll calculation policy and attendance source. 3. If any value is absent/ambiguous, mark dependent payroll cases Blocked; do not edit `.env`.
- **Expected results:** Values have an owner-approved source and period; no assumed salary or statutory obligation is entered.
- **Verification:** Redacted configuration sign-off and displayed calculation policy.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PAY-002 — Prepare a month and inspect source blockers
- **Phase / module / priority:** 10 / Payroll / Critical
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll).
- **Prerequisites / data:** PAY-001 and MON-002 locked summary; test month with no existing run or owner-approved run reuse. **Related:** PAY-003.
- **What to test:** Draft payroll preparation and source readiness.
- **How to test:** 1. Check whether a preparation already exists for month. 2. Select Payroll month. 3. Click **Prepare month** once. 4. Inspect employee blockers, stale state, attendance snapshot and pagination.
- **Expected results:** One draft for intended month; missing/stale/unlocked summary blocks or warns; no duplicate run from repeat request; employee filters work.
- **Verification:** Payroll status and source summary ID/status. Record run identifier only if shown by UI/network.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PAY-003 — Calculate and reconcile an employee payroll item
- **Phase / module / priority:** 10 / Payroll calculation / Critical
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll) → Calculate / recalculate payroll → employee **Breakdown**.
- **Prerequisites / data:** PAY-002 and approved policy inputs. **Related:** PAY-004, PAY-005.
- **What to test:** Fixed salary, paid days, attendance deductions, leave and net amount.
- **How to test:** 1. Calculate/recalculate through the UI. 2. Open Employee A’s Breakdown. 3. Compare salary divisor, scheduled days, paid/absent/half/leave days, late/early minutes and deductions to MON-001 and policy. 4. Confirm absence reduction is not also deducted twice.
- **Expected results:** Earned fixed salary = monthly fixed salary ÷ (calendar days − applicable weekly-off dates) × paid days; weekly offs contribute zero paid days. Net = earned fixed + authorized earnings − attendance/authorized deductions. Overtime/incentives remain zero without an approved source. No hidden formula adjustment.
- **Verification:** Breakdown, attendance snapshot, calculation version and reconciliation in §9.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PAY-004 — Add a pre-finalisation adjustment and recalculate
- **Phase / module / priority:** 10 / Payroll adjustment / High
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll) → employee Breakdown.
- **Prerequisites / data:** DRAFT/CALCULATED/REVIEWED, pre-approved test adjustment and reason. **Related:** PAY-003, PAY-005.
- **What to test:** Authorized adjustment requires reason and appears after recalculation.
- **How to test:** 1. Choose earning/deduction. 2. Enter a small approved test amount, optional reference and required reason. 3. Add adjustment. 4. Recalculate and compare net. 5. Do not apply after finalisation.
- **Expected results:** Adjustment is auditable and affects the recalculated item once; invalid amount/reason rejected; post-finalised changes use separate pending adjustment path.
- **Verification:** Breakdown, adjustment/audit row and net reconciliation.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 11 — Payroll review, approval, statutory review, and finalisation

#### PAY-005 — Review and approve payroll preparation
- **Phase / module / priority:** 11 / Payroll control / Critical
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll).
- **Prerequisites / data:** PAY-003 reconciled; no blocking issues; current locked attendance. **Related:** PAY-006.
- **What to test:** Review/approval transition and permission.
- **How to test:** 1. From `CALCULATED`, click **Review**. 2. Recheck blockers/warnings and source. 3. Click **Approve preparation** only if authorized. 4. Confirm state/audit.
- **Expected results:** State advances `CALCULATED` → `REVIEWED` → `APPROVED` only in sequence; blockers prevent approval; no payment is created.
- **Verification:** Payroll state and calculation history/audit section.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PAY-006 — Statutory review and finalise/lock
- **Phase / module / priority:** 11 / Payroll control / Critical
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll) → statutory review section.
- **Prerequisites / data:** Approved preparation and accountable statutory review; test data only. **Related:** PAY-005, PMT-001, PDF-001.
- **What to test:** Required review record and irreversible/locked finalised snapshot.
- **How to test:** 1. Verify statutory review was independently completed by the responsible owner. 2. Enter a meaningful resolution statement (minimum 20 characters) in **Record statutory review**. 3. Click **Finalise and lock payroll**. 4. Attempt only harmless UI recalculation/navigation afterward.
- **Expected results:** Finalisation is unavailable before review; after finalise, payroll is `FINALISED` and snapshot cannot be recalculated. Statutory review is a recorded confirmation, not automatic statutory computation.
- **Verification:** Locked payroll summary, calculation snapshot and audit; compare before/after totals.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 12 — Salary payment records and reversals

#### PMT-001 — Record a completed external payment
- **Phase / module / priority:** 12 / Payments / Critical
- **Role / URL / navigation:** Super Admin or authorized Accounts; [payments](http://localhost:3000/employee/hrms/payroll-payments).
- **Prerequisites / data:** PAY-006; external payment already completed in approved test process; amount/date/method/reference known. **Related:** PMT-002, PDF-001.
- **What to test:** Application records the real completed payment without initiating transfer.
- **How to test:** 1. Find finalized payroll/employee. 2. Enter payment date, method (`BANK_TRANSFER`, `UPI`, `CASH`, `CHEQUE`, `OTHER`), amount, reference/transaction reference and remarks. 3. Confirm once. 4. Reopen reconciliation.
- **Expected results:** Payment is recorded against the finalized item; totals/status reconcile; no bank transfer is initiated by app. Do not enter a false completed payment.
- **Verification:** Payment list and employee payroll history; compare receipt/reference through protected process.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PMT-002 — Partial payment policy and permission boundary
- **Phase / module / priority:** 12 / Payments authorization / High
- **Role / URL / navigation:** Accounts with explicit permission; [payments](http://localhost:3000/employee/hrms/payroll-payments).
- **Prerequisites / data:** Approved policy for partial payment and dedicated test run. **Related:** SEC-001, PMT-001.
- **What to test:** Partial payment disabled by default unless configured; Accounts cannot calculate/approve/finalise payroll.
- **How to test:** 1. Confirm policy without changing env. 2. With no explicit permission, attempt route/action and confirm denial. 3. With approved permission, test only if partial payment setting is enabled by owner. 4. Verify Super Admin-only payroll actions remain denied to Accounts.
- **Expected results:** Access and partial settlements follow explicit permission/configuration; no overpayment or unauthorized payroll mutation.
- **Verification:** UI/API responses and payment reconciliation.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PMT-003 — Reverse a payment record with required reason
- **Phase / module / priority:** 12 / Payment reversal / High
- **Role / URL / navigation:** Authorized payment role; [payments](http://localhost:3000/employee/hrms/payroll-payments).
- **Prerequisites / data:** Disposable test payment; reason and category. **Related:** PMT-001.
- **What to test:** Reversal record is auditable and does not imply funds moved.
- **How to test:** 1. Select reversal for the test payment. 2. Provide reason (minimum required by UI), category (`RECORDING_ERROR`, `PAYMENT_FAILED`, or `EXTERNAL_REVERSAL`) and external reference when required. 3. Confirm once. 4. Review payment totals/status.
- **Expected results:** Reversal is recorded according to category and reason; external-reversal reference is required where applicable; no funds are transferred/returned by this action.
- **Verification:** Reversal row and payroll payment status/history.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 13 — Payslip generation, versioning, and publication

#### PDF-001 — Generate payslips for finalised payroll
- **Phase / module / priority:** 13 / Payslip / High
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll) → finalised run → Payslip documents.
- **Prerequisites / data:** PAY-006; Puppeteer/Chromium config and private storage ready. **Related:** PDF-002.
- **What to test:** PDF generation and stored document/version state.
- **How to test:** 1. Confirm selected payroll is `FINALISED`/`PAID`. 2. Select **Generate all payslips** once (or current employee **Generate / open current**). 3. Wait for completion. 4. Test View/Download as admin; do not regenerate repeatedly to probe.
- **Expected results:** PDF is generated/stored privately; generation is not offered for an unfinalised payroll; retry/error is actionable; no payroll amounts change.
- **Verification:** Payslip register version/status, PDF opens and downloaded file matches employee/month.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PDF-002 — Publish and verify employee visibility
- **Phase / module / priority:** 13 / Payslip publication / High
- **Role / URL / navigation:** Super Admin then employee; [Payroll](http://localhost:3000/admin/payroll), [employee payslips](http://localhost:3000/employee/hrms/payslips).
- **Prerequisites / data:** PDF-001 and correct test employee. **Related:** ESS-001.
- **What to test:** Admin-only document becomes visible only after explicit publication.
- **How to test:** 1. Before publishing, verify employee cannot see the document. 2. Select **Publish** in the register. 3. Sign in as that employee in separate profile and open My payslips. 4. Use View/Download.
- **Expected results:** Unpublished document is hidden; published document appears only to its linked employee; view/download returns the correct version.
- **Verification:** Admin publication state and employee list/file response.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### PDF-003 — Regenerate/version and unpublish safely
- **Phase / module / priority:** 13 / Payslip lifecycle / Medium
- **Role / URL / navigation:** Super Admin; [Payroll](http://localhost:3000/admin/payroll) → Payslip documents.
- **Prerequisites / data:** Disposable published test payslip. **Related:** PDF-001, PDF-002.
- **What to test:** Version/regeneration and visibility controls do not alter payroll snapshot/payment.
- **How to test:** 1. Record current document version and payroll values. 2. Use the existing **Regenerate** action only when a valid reason exists. 3. Review version/history. 4. Unpublish and confirm employee visibility changes. 5. Republish only if intended.
- **Expected results:** Versioning is explicit; old payroll/payment records remain unchanged; unpublished document is no longer employee-visible.
- **Verification:** Register version/status and payroll before/after comparison.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 14 — Employee payslip and salary self-service

#### ESS-001 — Employee views own salary history and published payslip
- **Phase / module / priority:** 14 / Employee self-service / High
- **Role / URL / navigation:** Active employee; [dashboard](http://localhost:3000/employee/dashboard), [payslips](http://localhost:3000/employee/hrms/payslips).
- **Prerequisites / data:** PDF-002; employee has finalized payroll. **Related:** PDF-002, SEC-002.
- **What to test:** Employee sees own salary information and published documents only.
- **How to test:** 1. Log in as test employee. 2. Open Salary & payslips. 3. Review salary history and document rows. 4. Compare month and totals to admin finalized run.
- **Expected results:** Correct employee/month; unpublished/other employee documents absent; no admin-only controls.
- **Verification:** Employee UI and source payroll summary.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ESS-002 — View and download own payslip
- **Phase / module / priority:** 14 / Payslip access / High
- **Role / URL / navigation:** Active employee; [payslips](http://localhost:3000/employee/hrms/payslips).
- **Prerequisites / data:** Published document for that employee. **Related:** PDF-002.
- **What to test:** Private file route responds correctly to authorized owner and download mode.
- **How to test:** 1. Select View. 2. Select Download. 3. Confirm content disposition/file name and document identity. 4. Do not share the downloaded file outside approved test evidence.
- **Expected results:** Both actions return the correct PDF; unauthorized or unpublished document access is denied; responses are not cached publicly.
- **Verification:** PDF text/month and browser Network status/headers.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### ESS-003 — Employee profile update boundaries
- **Phase / module / priority:** 14 / Self-service profile / Medium
- **Role / URL / navigation:** Active employee; [dashboard](http://localhost:3000/employee/dashboard).
- **Prerequisites / data:** Employee’s own test profile; known allowed fields. **Related:** SEC-002.
- **What to test:** Permitted profile changes update only own record and restricted identity/payroll fields remain controlled.
- **How to test:** 1. Open profile section. 2. Change one permitted contact field. 3. Save and verify. 4. Attempt no direct API tampering; use UI to observe any restricted fields.
- **Expected results:** Allowed changes persist; sensitive role, salary, employee link and other admin-only fields cannot be changed by employee.
- **Verification:** Employee view and Admin employee detail.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 15 — Dashboard, reports, and settings coverage

#### DASH-001 — Review HRMS dashboard and summary consistency
- **Phase / module / priority:** 15 / Dashboard / Medium
- **Role / URL / navigation:** Super Admin; [HRMS dashboard](http://localhost:3000/admin/hrms).
- **Prerequisites / data:** Existing test records from earlier phases. **Related:** RPT-001.
- **What to test:** Dashboard metrics and links reflect available records without treating unavailable metrics as zero/verified.
- **How to test:** 1. Open dashboard. 2. Record each KPI and date period. 3. Follow links to source register. 4. Reconcile at least employees, attendance/leave/payroll counts to their source pages.
- **Expected results:** Links resolve to actual pages; missing/unsupported metric is shown as unavailable or documented; no fabricated absent count is assumed.
- **Verification:** Source list/filter on linked page.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### RPT-001 — Use reports hub links and existing filters
- **Phase / module / priority:** 15 / Reports / Medium
- **Role / URL / navigation:** Super Admin; [reports](http://localhost:3000/admin/hrms/reports).
- **Prerequisites / data:** Appropriate data in employee, attendance, leave and payroll registers. **Related:** DASH-001.
- **What to test:** Report links lead to the actual parent registers and their implemented filters.
- **How to test:** 1. Open each report link. 2. Verify destination page. 3. Exercise available date/month/status/department/designation/search filters. 4. Note whether it is a dedicated report or reused register.
- **Expected results:** Implemented links work; Reports is understood as a hub, not a comprehensive independent report engine.
- **Verification:** URL and filter results against source data.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### RPT-002 — Confirm report exports are not represented as available
- **Phase / module / priority:** 15 / Reports / Low
- **Role / URL / navigation:** Super Admin; [reports](http://localhost:3000/admin/hrms/reports).
- **Prerequisites / data:** None. **Related:** RPT-001.
- **What to test:** Avoid mistaking a missing export feature for a test failure in implemented routes.
- **How to test:** 1. Inspect visible controls and each destination. 2. Do not expect or invoke a nonexistent CSV/XLS/PDF report export. 3. Record export requirement separately if business needs it.
- **Expected results:** Known gap is recorded as NOT IMPLEMENTED; no unrelated export is fabricated.
- **Verification:** Page controls and destination register.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 16 — Security, permissions, privacy, and audit

#### SEC-001 — Verify admin and Accounts role separation
- **Phase / module / priority:** 16 / Authorization / Critical
- **Role / URL / navigation:** Super Admin, authorized Accounts, and a non-admin internal role; [HRMS](http://localhost:3000/admin/hrms), [payments](http://localhost:3000/employee/hrms/payroll-payments).
- **Prerequisites / data:** Approved test accounts, separate sessions. **Related:** AUTH-001, PMT-002.
- **What to test:** Server-side role/permission checks, not just hidden buttons.
- **How to test:** 1. As Super Admin, open admin routes. 2. As Accounts without explicit payment permission, request payment route. 3. As permitted Accounts, verify only payment actions available. 4. As another internal role, try direct admin route. 5. Observe HTTP/UI denial without changing records.
- **Expected results:** Super Admin access works; Accounts needs explicit permission for payment functions and cannot prepare/approve/finalise payroll; other roles are denied admin HRMS access.
- **Verification:** UI plus Network response; no sensitive payload in denied response.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### SEC-002 — Verify employee isolation and session behavior
- **Phase / module / priority:** 16 / Authorization / Critical
- **Role / URL / navigation:** Employee A and Employee E in separate profiles; [dashboard](http://localhost:3000/employee/dashboard), [payslips](http://localhost:3000/employee/hrms/payslips).
- **Prerequisites / data:** Two test employee users and at least one private record each. **Related:** AUTH-002, ESS-002.
- **What to test:** User A cannot read or mutate User E’s HRMS records by changing a URL/ID.
- **How to test:** 1. As A, note own page/API identifiers from normal UI. 2. Try a direct navigation to E’s known test route/record only where safe. 3. Observe denial. 4. Logout, then use Back and refresh. 5. Repeat with B/E as appropriate.
- **Expected results:** Server derives employee identity from session and denies cross-employee access; logout invalidates protected access; no sensitive data appears in response/cache.
- **Verification:** HTTP status, UI and redacted Network response.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### SEC-003 — Verify private file and biometric caching protections
- **Phase / module / priority:** 16 / Privacy / Critical
- **Role / URL / navigation:** Authorized employee and separate unauthorized employee; dashboard, enrollment, payslip and private document controls.
- **Prerequisites / data:** Test-only private file and published/unpublished payslip. **Related:** EMP-005, FACE-001, PDF-002.
- **What to test:** No private docs, face captures, API payloads or enrollment data are publicly cached.
- **How to test:** 1. Inspect service-worker/network behavior for `/api/`, face-enrollment and private-doc routes. 2. Confirm no private response is served from service-worker cache. 3. Sign in as unauthorized employee and request normal UI access. 4. Do not export biometric data or include it in evidence.
- **Expected results:** Sensitive endpoints remain network/auth controlled and are not cached; access denial is enforced. Static MediaPipe assets may be cached; biometric captures may not.
- **Verification:** Network headers/cache source and service-worker behavior; redact all tokens and bodies.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### SEC-004 — Review audit history and login-attempt availability
- **Phase / module / priority:** 16 / Audit / High
- **Role / URL / navigation:** Super Admin; [audit](http://localhost:3000/admin/hrms/audit).
- **Prerequisites / data:** Completed test domain actions; database owner confirms whether login-attempt migration is applied. **Related:** RPT-001.
- **What to test:** Read-only audit history and migration-dependent LoginAttempt view.
- **How to test:** 1. Open Audit. 2. Check employee, attendance, leave, face, payroll/payment and settlement event sections. 3. Confirm dates/actor/action match test events. 4. Ask owner to confirm migration state; if table absent, record login-attempt subsection unavailable. Do not run migration.
- **Expected results:** Existing history is read-only and bounded; missing table warning is reported rather than hidden. No assumption of complete historical snapshots or universal audit coverage.
- **Verification:** Audit rows and underlying test case evidence.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 17 — Historical integrity and regression

#### REG-001 — Verify finalized payroll and historical payslip integrity
- **Phase / module / priority:** 17 / Regression / Critical
- **Role / URL / navigation:** Super Admin and employee; [Payroll](http://localhost:3000/admin/payroll), [payslips](http://localhost:3000/employee/hrms/payslips).
- **Prerequisites / data:** Finalized test payroll and generated document. **Related:** PAY-006, PDF-003.
- **What to test:** Later employee/attendance/leave changes do not silently rewrite finalized payroll or issued payslip snapshots.
- **How to test:** 1. Record finalised totals/version. 2. Make only an allowed test profile change or submit an authorized post-finalisation adjustment (do not mutate the old payroll). 3. Reopen payroll and compare original snapshot/payslip. 4. Review pending adjustment separately.
- **Expected results:** Original finalised snapshot and issued payslip remain unchanged; new adjustment is separately pending; no automatic payment/deduction is invented.
- **Verification:** Payroll breakdown/history and PDF version.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### REG-002 — Attendance/leave recalculation regression
- **Phase / module / priority:** 17 / Regression / High
- **Role / URL / navigation:** Super Admin; [Attendance](http://localhost:3000/admin/hrms/attendance), [Leave](http://localhost:3000/admin/hrms/leave).
- **Prerequisites / data:** Test correction/leave decision and unlocked or properly reopened test summary. **Related:** COR-002, LEAVE-003, MON-003.
- **What to test:** Approved changes flow into recalculated summary without duplicate balance or attendance effects.
- **How to test:** 1. Compare pre-change daily event, leave ledger and summary. 2. Apply one authorized correction or leave change. 3. Recalculate through UI. 4. Compare totals and ensure paid/unpaid days are counted once.
- **Expected results:** New source version is reflected; stale/locked state is handled explicitly; leave consumption and attendance days reconcile.
- **Verification:** Daily register, leave ledger and monthly summary.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### REG-003 — Lifecycle and PWA regression smoke test
- **Phase / module / priority:** 17 / Regression / Medium
- **Role / URL / navigation:** Super Admin and employee; [employee detail](http://localhost:3000/admin/hrms/employees/REPLACE_WITH_EMPLOYEE_ID), [employee dashboard](http://localhost:3000/employee/dashboard).
- **Prerequisites / data:** Dedicated test employee; active employee retained for PWA check; do not archive the only test user. **Related:** EMP-004, FACE-001, ATT-001.
- **What to test:** Existing transfer/promotion/exit/clearance/settlement actions still provide meaningful validation and do not disturb unrelated workflows; PWA route remains usable.
- **How to test:** 1. Inspect available lifecycle actions on a disposable employee; only execute a reversible/approved action with valid data. 2. Do not archive or exit the main golden-path employee. 3. Reopen employee dashboard and confirm route, camera launch/cleanup and static local MediaPipe loads if physically testable.
- **Expected results:** Lifecycle actions enforce state and required fields; employee login/account relationship remains consistent; PWA remains available. Missing lifecycle behavior is documented, not bypassed.
- **Verification:** Employee detail/status, login and browser network. Camera claims require a real browser/device run.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

### Phase 18 — Final end-to-end sign-off

#### FINAL-001 — Complete golden path and reconcile evidence
- **Phase / module / priority:** 18 / End-to-end / Critical
- **Role / URL / navigation:** Super Admin, Employee, authorized Accounts; see [Golden-path run](#6-golden-path-run) and page directory.
- **Prerequisites / data:** All dependent critical cases passed or formally blocked; no unresolved integrity/security defect. **Related:** All previous phases.
- **What to test:** One employee’s complete lifecycle from setup to own published payslip.
- **How to test:** 1. Follow the 12 golden-path steps in order. 2. Record identifiers/status at each boundary. 3. Reconcile attendance → leave → locked summary → payroll → payment record → payslip. 4. Stop at any blocked prerequisite rather than manually altering data.
- **Expected results:** Each approved transition appears in its owning page and downstream source; no duplicate record or unexplained total; employee sees only own published payslip.
- **Verification:** Case tracker, source registers, redacted evidence and final reconciliations.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

#### FINAL-002 — Sign-off, open bugs, and remaining blockers
- **Phase / module / priority:** 18 / Release readiness / Critical
- **Role / URL / navigation:** Test lead; [reports](http://localhost:3000/admin/hrms/reports), [audit](http://localhost:3000/admin/hrms/audit), [settings](http://localhost:3000/admin/hrms/settings).
- **Prerequisites / data:** FINAL-001 attempted; all case statuses and bug links recorded. **Related:** FINAL-001.
- **What to test:** Evidence-based readiness decision.
- **How to test:** 1. Count Passed/Failed/Blocked/Not Started. 2. Review all critical failures, security/privacy issues, model/config blockers, and unimplemented requirements. 3. Obtain HR, Accounts, security and environment-owner sign-off as applicable. 4. Do not call a blocked feature passed.
- **Expected results:** Signed decision is one of Ready for next controlled stage / Not ready / Blocked; each exception has owner and next action. No production rollout inferred from a local test alone.
- **Verification:** Completed tracker and sign-off table below.
- **Execution:** [ ] Not started [ ] Passed [ ] Failed [ ] Blocked [ ] Retest required  
  **Actual result:** ___ **Evidence:** ___ **Bug reference:** ___ **Tester remarks:** ___

## 8. Database verification (read-only)

Use the approved test database only. Confirm its identity with the database owner before connecting. Resolve the connection string privately from the application environment; never paste credentials into a ticket or shell transcript. Prisma model names in the current schema include `Employee`, `User`, `Department`, `Designation`, `Shift`, `EmployeeFaceEnrollment`, `DailyAttendance`, `AttendanceEvent`, `AttendanceException`, `AttendanceCorrectionRequest`, `MonthlyAttendanceSummary`, `LeaveType`, `LeaveApplication`, `LeaveLedgerEntry`, `PayrollPreparation`, `PayrollItem`, `PayrollPayment`, `PayrollPaymentReversal`, `PayslipDocument`, and `LoginAttempt` (migration-dependent).

The following PostgreSQL queries are read-only examples. Run them only after connecting to the confirmed test database/schema, and substitute recorded test identifiers/dates. Prisma models currently use quoted model table names unless the schema declares a map; verify the actual schema before adapting a query. Never run an `UPDATE`, `DELETE`, `TRUNCATE`, DDL, or migration as part of verification.

```sql
-- Confirm current database and schema without exposing credentials.
SELECT current_database() AS database_name, current_schema() AS schema_name;

-- Find a test employee by its unique test email or employee code.
SELECT id, "employeeCode", "firstName", "lastName", status, "departmentId", "designationId", "userId"
FROM "Employee"
WHERE "employeeCode" = 'REPLACE_WITH_RECORDED_TEST_CODE';

-- Inspect a single test employee's daily attendance for a bounded period.
SELECT id, "employeeId", "attendanceDate", status, "checkInAt", "checkOutAt", "lateMinutes"
FROM "DailyAttendance"
WHERE "employeeId" = 'REPLACE_WITH_EMPLOYEE_ID'
  AND "attendanceDate" >= DATE '2026-01-01' AND "attendanceDate" < DATE '2026-02-01'
ORDER BY "attendanceDate";

-- Inspect monthly summaries for that employee and period.
SELECT id, "employeeId", month, status, version, "updatedAt"
FROM "MonthlyAttendanceSummary"
WHERE "employeeId" = 'REPLACE_WITH_EMPLOYEE_ID'
ORDER BY year, month;

-- Inspect payroll preparations for the test month without selecting sensitive snapshots.
SELECT id, month, status, "finalisedAt", "createdAt", "updatedAt"
FROM "PayrollPreparation"
WHERE month = DATE '2026-01-01'
ORDER BY "createdAt";
```

Before using these examples, verify field names and mappings in `prisma/schema.prisma`; columns may differ if the model has `@map` declarations. Query only necessary columns. Do not select password hashes, face embeddings, encrypted payloads, private file URLs, or full payroll/biometric snapshots for routine checks.

`npx prisma studio` is an interactive editor, not a read-only viewer. If the organization permits it, use it only for observation and do not save edits. `npx prisma migrate status` is a status check but connects to the configured database; it does not authorize migration execution. Do not click migration/apply controls or run migration commands during this plan.

## 9. Reconciliation and expected calculations

### 9.1 Salary calculation

The implementation’s stated base is:

```text
monthly working-day divisor = total calendar days − applicable weekly-off days
earned fixed salary = monthly fixed salary ÷ monthly working-day divisor × paid days
net salary = earned fixed salary + authorized additional earnings
             − attendance deductions − authorized additional deductions
```

Paid-day absence, unpaid leave, and half-day reductions are reflected in earned salary and must not be deducted a second time. Overtime/incentives remain zero unless an approved source is integrated. Confirm the configured monthly salary and applicable period with the policy owner; verify the divisor from the calculated attendance summary rather than a fixed environment setting.

Illustrative arithmetic only (values from the task example, not a production recommendation):

```text
₹21,000 ÷ 27 × 1 paid day = ₹777.78 earned fixed salary
If the authorized late deduction is ₹14.96:
₹20,192.31 − ₹14.96 = ₹20,177.35 net (before other authorized items)
The ₹807.69 reduction for one unpaid day is already represented by 25 paid days.
Do not subtract ₹807.69 again as a separate absence deduction.
```

Use the app’s displayed paise rounding and recorded calculation snapshot. If displayed results differ, record inputs, formula version, source summary and exact output; do not adjust data to fit the example.

### 9.2 Reconcile each boundary

| Boundary | Compare |
|---|---|
| Employee → account | Employee code/status, selected department/designation, linked User identity and role; never password/hash |
| Enrollment → attendance | Enrollment status/approval and server verification readiness; consented owner; model/config health; no private capture export |
| Attendance → summary | Check-in/out, shift/weekly off, late/early minutes, correction decisions, leave days, calculation version and status |
| Leave → summary | Approved leave dates/classification, balance ledger consumption and attendance counts; pending/rejected/cancelled requests excluded as policy says |
| Summary → payroll | Current source summary ID/version, `LOCKED` state, paid days, blocking issues, salary divisor and configured monthly salary |
| Payroll → payment | Finalised payable, amount already paid, remaining balance, payment date/method/reference, reversal history |
| Payroll → payslip | Employee/month/version/totals match finalised snapshot; publication controls employee visibility only |

## 10. Troubleshooting

| Symptom | Checks to make | Safe next step |
|---|---|---|
| `/login` or admin page fails | Dev server output, actual port, compile errors, selected test DB availability | Capture exact route/status and redacted stack context; do not change schema or restart against a different DB without owner approval |
| Employee cannot log in | User active state, employee link/status, selected login role, account mode | Verify in admin detail; do not reset an existing linked account as a diagnostic |
| Onboarding activation rejected | Employee still `ONBOARDING`, required department/designation assignments, route response | Correct through intended admin form; preserve User account; record backend message |
| Camera does not start | Secure context, browser permission/device, browser console, local MediaPipe JS/WASM/model requests | Retry on supported browser/HTTPS dev host; do not disable browser security or claim enrollment works without camera test |
| Enrollment can submit but attendance fails | Manual approval state, server provider availability, YuNet/SFace files, encryption/key setup, valid threshold configuration | Mark blocked with exact safe error; never guess threshold, use fallback variable, or bypass matching |
| `INVALID_MATCH_CONFIGURATION` or model unavailable | Owner verifies SFace config is finite/in accepted range and model files are present; do not print threshold | Stop attendance case and route to environment owner |
| No face enrollment review action | Check actual pending status and manual-review configuration/provider readiness | Record current state; do not alter enrollment DB rows or bypass unavailable verification |
| Attendance summary is stale/blocked | Corrections, leave decisions, source version, missing daily events and lock state | Resolve via UI; recalculate and repeat review/approval/lock sequence |
| Payroll cannot prepare/approve | Current locked summary, policy values, employee blockers, duplicate month run | Reconcile source; do not create duplicate preparation or bypass blocker |
| Finalisation unavailable | State must be approved and statutory review recorded; blockers must be cleared | Ask accountable statutory owner; app confirmation does not perform statutory calculation |
| PDF fails | Finalised status, Puppeteer/Chromium config, private storage and server logs | Record redacted server error; do not repeatedly regenerate or expose private file URL |
| Employee cannot see payslip | Published state, correct employee identity, document generation and route | Check admin register; do not make document public or change another employee’s link |
| Audit has missing login attempts | Confirm whether login-attempt table migration was applied to test DB | Record subsection Blocked; do not apply migration as part of test run |
| Mobile camera unavailable on LAN address | Plain HTTP over LAN is not secure context | Use approved HTTPS dev origin/tunnel; do not relax browser protections |

## 11. Bug report template

```text
Title:
Test case ID / phase:
Environment (dev/staging, app commit/build, browser/device):
Role and route:
Employee/payroll/leave identifiers (test IDs only):
Prerequisites and starting status:
Steps to reproduce:
Expected result:
Actual result:
HTTP status and safe response message (redacted):
Frequency / timestamp with timezone:
Related test cases:
Evidence link (redacted; no credentials, private documents, face images, embeddings, or tokens):
Severity / business impact:
Workaround, if any:
Owner / status:
```

## 12. Execution tracker and sign-off

Update this table only after the case was executed. The authoritative case steps and evidence fields are in §7. Every case currently starts Not Started.

| ID | Case | Initial status | Tester | Date | Bug reference |
|---|---|---|---|---|---|
| ENV-001 | Start approved environment | Not Started | | | |
| ENV-002 | Confirm database/services | Not Started | | | |
| ENV-003 | Role landing/logout | Not Started | | | |
| SET-001 | Review settings | Not Started | | | |
| SET-002 | Identify unresolved inputs | Not Started | | | |
| ORG-001 | Create department | Not Started | | | |
| ORG-002 | Department search/edit/status | Not Started | | | |
| ORG-003 | Create designation | Not Started | | | |
| ORG-004 | Create shift and verify assignment | Not Started | | | |
| EMP-001 | New login account and onboarding | Not Started | | | |
| EMP-002 | Link existing User | Not Started | | | |
| EMP-003 | Employee without login | Not Started | | | |
| EMP-004 | Reject incomplete activation | Not Started | | | |
| EMP-005 | Private profile photo/document | Not Started | | | |
| AUTH-001 | Employee self-service login | Not Started | | | |
| AUTH-002 | Inactive/unlinked access | Not Started | | | |
| FACE-001 | Single-capture enrollment | Not Started | | | |
| FACE-002 | Enrollment review/provider | Not Started | | | |
| FACE-003 | Rejection/re-enrollment/privacy | Not Started | | | |
| ATT-001 | Verified check-in | Not Started | | | |
| ATT-002 | Verified check-out | Not Started | | | |
| ATT-003 | Negative attendance verification | Not Started | | | |
| COR-001 | Employee correction request | Not Started | | | |
| COR-002 | Admin correction decision | Not Started | | | |
| LEAVE-001 | Leave type and policy | Not Started | | | |
| LEAVE-002 | Balance ledger | Not Started | | | |
| LEAVE-003 | Paid leave approval | Not Started | | | |
| LEAVE-004 | Unpaid/reject/cancel | Not Started | | | |
| MON-001 | Calculate summary | Not Started | | | |
| MON-002 | Review/approve/lock | Not Started | | | |
| MON-003 | Reopen and recalculate | Not Started | | | |
| PAY-001 | Reconcile salary policy | Not Started | | | |
| PAY-002 | Prepare month and blockers | Not Started | | | |
| PAY-003 | Reconcile payroll item | Not Started | | | |
| PAY-004 | Authorized adjustment | Not Started | | | |
| PAY-005 | Review/approve preparation | Not Started | | | |
| PAY-006 | Statutory review/finalise | Not Started | | | |
| PMT-001 | Record completed payment | Not Started | | | |
| PMT-002 | Partial/permission boundary | Not Started | | | |
| PMT-003 | Reverse payment record | Not Started | | | |
| PDF-001 | Generate final payslips | Not Started | | | |
| PDF-002 | Publish/employee visibility | Not Started | | | |
| PDF-003 | Version/regenerate/unpublish | Not Started | | | |
| ESS-001 | Own salary/payslip history | Not Started | | | |
| ESS-002 | View/download own PDF | Not Started | | | |
| ESS-003 | Employee profile boundaries | Not Started | | | |
| DASH-001 | HRMS dashboard consistency | Not Started | | | |
| RPT-001 | Reports hub and filters | Not Started | | | |
| RPT-002 | Export availability gap | Not Started | | | |
| SEC-001 | Admin/Accounts separation | Not Started | | | |
| SEC-002 | Employee isolation/session | Not Started | | | |
| SEC-003 | Private file/biometric cache | Not Started | | | |
| SEC-004 | Audit/login-attempt availability | Not Started | | | |
| REG-001 | Final payroll/payslip integrity | Not Started | | | |
| REG-002 | Attendance/leave recalculation | Not Started | | | |
| REG-003 | Lifecycle/PWA regression | Not Started | | | |
| FINAL-001 | Golden-path reconciliation | Not Started | | | |
| FINAL-002 | Evidence-based sign-off | Not Started | | | |

**Total:** 58 cases across 19 phases (0–18). The total includes cases that may be formally Blocked because a provider, permission, migration, physical device, or approved policy is unavailable.

### Sign-off

| Role | Name | Decision (Ready / Not ready / Blocked) | Date | Notes / open critical bugs |
|---|---|---|---|---|
| HR / process owner | | | | |
| Accounts / payroll owner | | | | |
| Security / privacy reviewer | | | | |
| Environment / database owner | | | | |
| Test lead | | | | |

## 13. Known gaps and blocked checks

| Area | Current finding | Testing consequence |
|---|---|---|
| Automated face identity/liveness for enrollment | Provider functions are unavailable in current code; manual review is distinct | FACE-001/002 may be blocked; approval is not proof of automated identity/liveness |
| Attendance face verification | YuNet/SFace model files and valid server configuration are required; fail-closed behavior is expected | Attendance cases cannot pass until owner confirms configuration; do not invent threshold |
| Geofence | No office geofence configuration/enforcement found in inspected HRMS flow | Location-based attendance enforcement is NOT IMPLEMENTED; do not test as available |
| Reports/export | Reports route is a hub over existing registers; no dedicated export workflow was found | Test links/filters; report exports are NOT IMPLEMENTED in this hub |
| Statutory payroll | App records a Super Admin review but does not calculate statutory obligations | External policy review is required before finalisation; record app limitation |
| Employee salary structures | Current payroll uses server-configured fixed monthly salary/policy; no separate HRMS salary-structure page found | Confirm configuration externally; do not expect per-employee salary editor |
| Audit completeness | Audit page aggregates available records; some business actions may not have a dedicated audit event; login attempts depend on migration state | Do not treat the page as a complete immutable event ledger |
| Physical mobile camera | Camera requires real device and secure-context origin | Mark Blocked until tested on supported phone/browser over approved HTTPS |
| Background jobs | No separate required worker was identified in the inspected scripts for this manual | If deployment owner has a worker, verify it separately; do not invent a command |

### Source files reviewed for this manual

Route pages under `src/app/admin/hrms`, `src/app/admin/payroll`, `src/app/employee`, shared HRMS components under `src/components/hrms`, employee self-service and camera components under `src/app/employee/hrms`, authentication/authorization and HRMS service code under `src/lib/hrms`, `prisma/schema.prisma`, `package.json`, and `public/sw.js`. This document is based on current repository code inspection; it is not evidence that a browser, camera, database, model, or external service passed runtime testing.
