# HRMS Chapters 1–6: End-to-End Manual Testing Guide

This workflow follows the current application implementation. Run it only against a disposable or approved development environment with test accounts and consented images. It does not create test records, apply migrations, change settings, or upload files for you.

## Important implementation notes

- Employee dashboard navigation currently follows **UserRole**, not Designation. A designation-specific navigation experience is not implemented. Test the current role-based navigation and record this gap; do not expect different navigation for two users with the same role but different designations.
- The employee creation form does **not** upload a profile photo. Add or replace a private profile photo later from the employee detail page.
- Face enrollment does not auto-approve. Without configured verification providers it remains `PENDING_VERIFICATION`. Manual review is a separate policy-controlled path. Attendance face matching fails closed unless a calibrated SFace threshold is configured.
- The exact requested file `Screenshot_20250328_115513_WhatsApp (1).jpg` was not found in the workspace during inspection. Do not report it as tested. Use it only if the tester supplies that exact file; otherwise use a consented WhatsApp-generated JPEG with similar characteristics.
- Do not change a threshold to make a test pass. Thresholds must be calibrated against approved, consented data and the intended deployment environment.

## Test execution order

Follow the phases in order. A later phase may be blocked by a prerequisite; record it as **Blocked** with the reason instead of bypassing validation or policy.

### Phase A — System readiness

#### A1. Confirm the target environment

1. Confirm the app is pointed at a dedicated development database, not production. Check the database host, database name, and schema using your approved secret manager or local environment configuration. Do not paste connection strings or secrets into tickets, chat, screenshots, or this guide.
2. Confirm a current backup or disposable database snapshot exists before any administrator applies schema changes.
3. From the project root, record `node --version`. The inspected environment uses **Node.js v24.11.1**. Use the project's supported Node version and lockfile; do not upgrade/downgrade the runtime as part of this test.
4. Confirm dependencies are already installed. Do not install packages as part of this manual test.
5. Run `npx prisma migrate status` against the explicitly verified development `DATABASE_URL`. This is a status check; it does not apply migrations. Confirm the database name/host before running it.
6. If migrations are pending, stop. Have the database owner review and apply the approved migrations to a disposable development database under the normal deployment procedure. Do **not** use `prisma migrate reset`, `prisma db push`, or edit `_prisma_migrations` to get past a failure.
7. Confirm the required Chapter 1–6 models/tables are present in that development database before beginning record-level tests. The application code alone does not establish that migrations have been applied.
8. Start the development app using the project's normal local command (typically `npm run dev`) and verify the terminal reports it ready. Prefer local HTTPS or `localhost` for camera testing; browser camera access requires a secure context.

#### A2. Check configuration without exposing values

Confirm the following names are configured through the approved local secret/configuration mechanism. Check presence and validity locally; never print or share the values.

| Variable | Used for | Readiness check |
|---|---|---|
| `DATABASE_URL` | Prisma database connection | Points only to the approved development database. |
| `JWT_SECRET` | Application login/session signing | Present and suitable for local development. |
| `CLOUDINARY_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY` | Private employee documents and encrypted face evidence | Valid test-account credentials; private/authenticated storage is available. |
| `HRMS_BIOMETRIC_ENCRYPTION_KEY` | Encrypting biometric payloads | Valid base64 encoding of a 32-byte key. Keep it secret and stable for the test environment. |
| `HRMS_SFACE_COSINE_THRESHOLD` | Server-side SFace match decision | Must be set to a calibrated value for the deployed model/data. If absent or invalid, matching fails closed. Do not guess a value. |
| `HRMS_FACE_MATCH_THRESHOLD`, `HRMS_FACE_LIVENESS_THRESHOLD` | Chapter 5 provider decision configuration | Only meaningful when the corresponding approved face verification/liveness providers are configured. They do not replace the Chapter 6 SFace threshold. |
| `HRMS_FACE_MANUAL_REVIEW_ENABLED` | Enables Chapter 5 manual-review workflow when provider verification is unavailable | Manual review may be enabled only after the business/policy owner explicitly approves that process. |
| `HRMS_FACE_RAW_RETENTION_DAYS`, `HRMS_FACE_RETENTION_CRON_SECRET` | Face data retention policy/job | Confirm with the system owner; do not invoke the retention endpoint or change retention settings during this workflow. |
| `HRMS_FACE_MODEL_DIR` | Optional location override for local face models | If set, it must point to the intended model directory. Otherwise verify the repository model directory below. |
| `HRMS_FIXED_MONTHLY_SALARY` | HRMS fixed salary configuration | Confirm if the tested employee workflows require it; do not change it for attendance testing. |
| `NEXT_PUBLIC_API_BASE_URL` | Frontend API base URL, when configured | Must route to the same approved development environment. |

The repository includes `models/hrms-face/face_detection_yunet_2023mar.onnx` and `models/hrms-face/face_recognition_sface_2021dec.onnx`. Confirm both files are present and readable by the server. The accompanying licenses identify YuNet as MIT and SFace as Apache-2.0. The Chapter 5 browser capture also loads its pinned MediaPipe JS/model assets; browser access to those assets is needed for guided capture.

**Configuration hygiene finding:** the inspected `.env.example` contains Cloudinary fields that do not look like safe placeholders. Do not copy them into a test environment or share their values. The owner should treat them as potentially exposed and rotate them through the approved secret-management process. This guide does not alter configuration.

#### A3. Readiness pass criteria

Pass only when the correct development database is confirmed, migration status is understood, the app starts, required storage/model/configuration prerequisites are available, and a consenting test cohort is ready. Mark face enrollment or attendance as blocked if its verification/policy prerequisite is unavailable.

### Phase B — Departments and designations

Use a Super Admin account. HRMS management pages are Super Admin-only.

#### B1. Review departments

1. Open `/admin/hrms/departments` directly, or sign in at `/login`, open the admin area, choose **HRMS**, then **Departments**.
2. Review the existing names, codes, active status, and employee counts. Reuse active records where appropriate; avoid creating duplicates.
3. If a required department is missing, choose **Create Department**. Enter a business-approved **Name**, optional **Code**, and optional **Description**, then submit.
4. Expected: exactly one success notification and the new department immediately appears in the table. Name and non-null code must be unique. Search, sort/filter/status actions, employee count, edit, and activate/deactivate should remain usable.
5. For a negative test, try a duplicate name (or duplicate code if the UI permits it). Expected: a clear validation/API error and no extra record.

#### B2. Review designations

1. Open `/admin/hrms/designations`, or use HRMS navigation → **Designations**.
2. Review existing names, active status, and employee counts. Reuse existing active designations.
3. If needed, choose **Create Designation**, enter a business-approved **Name** and optional **Description**, and submit.
4. Expected: one success notification and an immediate table update. Designation names are unique. Test duplicate-name rejection and the existing search/filter/sort/edit/status behavior.

#### B3. Confirm form options

Open `/admin/hrms/employees/new`. Verify the active department and designation values appear in their respective selectors. Do not proceed if a required active option is missing; return to the relevant setup page or record the blocker.

### Phase C — Employee creation and account modes

Use a Super Admin. Prepare unique test emails and approved password values in a password manager. Do not put passwords into this document or test evidence.

#### C1. Create Employee A with a new User account

1. Open `/admin/hrms/employees` → **Add employee**, or navigate directly to `/admin/hrms/employees/new`.
2. Confirm the Employee ID preview is populated (format such as `MXT-EMP-001`). It is a preview; the server/database sequence is authoritative, so do not assume concurrent previews reserve IDs.
3. Enter the required basic details: first name, last name, joining date, and an allowed employment type (`FULL_TIME`, `PART_TIME`, `CONTRACT`, or `INTERN`). For example, use a clearly synthetic name such as `E2E NewAccount` and a unique test mailbox controlled by the tester.
4. Enter optional contact details as appropriate. Select an active department and designation; select a reporting manager only if an appropriate active employee is available.
5. In login-account mode, select **Create new account**. Choose an allowed internal role from the form. The available roles exclude `CUSTOMER` and `SUPER_ADMIN`; use `EMPLOYEE` for this scenario.
6. Enter a unique email and a password plus confirmation. Password must meet the visible rule: 12–128 characters with uppercase, lowercase, a number, and a symbol. Keep it private.
7. Submit once. Expected: one success response, an employee created in `ONBOARDING`, a linked User account with the selected role, and a newly generated employee code. No password hash or plaintext password is displayed.
8. The creation form does not contain a profile-photo upload. Continue to Phase D on the new employee detail page.
9. From `/admin/hrms/employees`, verify Employee A appears immediately and the employee code/detail link is correct. Open the detail page and verify the selected department, designation, joining date, employment type, and linked account.
10. Database/API verification (read-only): verify one matching Employee and one matching User by test email, role, active status, and relationship. Never select or export `passwordHash`.

**Activation:** from Employee A’s detail page, choose **Complete onboarding and activate**. This requires an active department and designation. Expected: status changes from `ONBOARDING` to `ACTIVE` immediately. If either assignment is absent or inactive, the server rejects activation with a meaningful message such as “Employee department is required.”, “Employee designation is required.”, “Employee department must be active.”, or “Employee designation must be active.” Correct the assignment through the UI and retry; do not bypass the check.

#### C2. Create Employee B linked to an existing User

1. Prepare an existing, active application User that is not linked to another current (`ONBOARDING`/`ACTIVE`) employee. Ensure its email matches the Employee B login email expected by the linking flow.
2. Open `/admin/hrms/employees/new`. Enter unique employee details and select active department/designation.
3. Select **Link existing User account**. Search/select the intended existing account. Verify the password fields are hidden or not required.
4. Submit. Expected: Employee B is linked to that same User; no duplicate User is created and the account’s existing password and role remain unchanged by linking.
5. Activate the employee after confirming active assignments. Confirm both the employee detail and listing show the link/status.
6. Later, verify Employee B can log in with the *pre-existing* password. Do not reset or disclose it as part of this scenario.

#### C3. Employee without a login account

1. Create a separate employee with the no-login mode, if the form exposes it.
2. Expected: employee record is created without a linked User and without password fields/account creation. Such an employee cannot sign in to employee self-service until an authorized account is created or linked.

#### C4. Validate form and server failures

Run each on a disposable development environment. Confirm the form retains values after failure and does not create a partial Employee/User pair.

| Case | Action | Expected result |
|---|---|---|
| Required data missing | Omit first/last name, joining date, or employment type and submit. | Validation error; no record. Backend requires name, joining date, and valid employment type. |
| New-account email missing/invalid | Choose new account and omit or enter malformed email. | Clear validation error; no User or Employee is partially committed. |
| Password mismatch | Enter different password and confirmation. | “Passwords do not match.” or equivalent client/server validation; no account created. |
| Weak password | Enter a value outside the displayed 12–128/mixed-character policy. | Password policy error; no account created. |
| Duplicate User email | Choose new account with an email already belonging to a User. | Request is rejected; message indicates an account already uses that email and should be linked instead. No duplicate User. |
| Duplicate employee code | Do not manipulate the database. If the API can be safely exercised with a stale preview/concurrent request, verify uniqueness conflict is handled and no duplicate employee is created. | Conflict/error; unique employee code remains intact. Do not assume employee name/email is globally unique unless the UI/API says so. |
| Link User already assigned | Attempt to link a User already linked to a current employee. | Rejected with a duplicate/current employee-link message; original link remains. |
| Inactive department/designation | If a controlled inactive option can be selected or submitted through authorized UI, attempt creation/activation. | Server rejects invalid/inactive assignment; no unauthorized activation. |
| Unauthorized creation | With a non-Super Admin session, open the route and submit the endpoint only as a controlled access test. | Admin page/API denies access (403/redirect); no record created. |

The create and account-link flows use server validation and transaction-safe writes. If an unexpected partial record appears, stop testing and report the exact request and record identifiers to the application owner; do not clean up via direct SQL.

### Phase D — Profile photo upload and replacement

Profile photos are uploaded from the employee detail page, not the creation form. Use only consented test images. The profile document is private; verify access through the authorized application UI rather than making a public link.

1. As Super Admin, open `/admin/hrms/employees`, choose Employee A, and locate **Private employee documents**.
2. Set document type to `PROFILE_PHOTO`, choose a file, and click **Upload securely** (or the displayed upload action).
3. Use a separate synthetic/consented test employee for invalid-file cases so Employee A’s working face reference is not disrupted.

| Input | Steps | Expected result |
|---|---|---|
| JPEG | Upload a normal consented `.jpg`/`.jpeg`. | Accepted after image validation/normalization; private document appears and employee profile photo is set. |
| WhatsApp-generated JPEG | If available, upload `Screenshot_20250328_115513_WhatsApp (1).jpg`; otherwise use a consented WhatsApp JPEG and record that it is a substitute. | Accepted if it is a valid supported image within limits; orientation is normalized. Do not claim the named file was tested unless it was actually used. |
| PNG | Upload a valid PNG. | Accepted and normalized to the profile image format. |
| WebP | Upload a valid WebP. | Accepted if content is valid; normalized. |
| Large/oversized image | Use a controlled image over the 10 MB input limit, or one exceeding image-dimension/pixel constraints. | Rejected with a useful validation error; existing photo remains. Do not increase limits to force acceptance. |
| Corrupt/truncated image | Upload a deliberately malformed JPEG/PNG/WebP from the test fixture. | Rejected; no document/photo reference is changed. |
| Unsupported content | Try a PDF or a renamed non-image file in `PROFILE_PHOTO`. | Rejected based on actual content/type. The generic picker may advertise PDF for other document categories; PDF is not a profile photo. |
| EXIF orientation | Upload a consented JPEG with orientation metadata. | Displayed upright after normalization; metadata should not be relied upon or retained. |

If replacing an already-approved employee profile photo, expected behavior is that the current face-reference snapshot no longer matches the photo. Attendance should be blocked until a fresh enrollment/reference is reviewed and approved. Record the before/after photo reference state in the UI; do not reuse an old approval as a pass.

### Phase E — Employee login and lifecycle

Login page: `/login`. Users may also encounter the login modal from a protected route. Use the email and password on the linked User account.

| Test | Account | Action | Expected result |
|---|---|---|---|
| New account login | Employee A, active User and ACTIVE employee | Sign in at `/login` using the newly created email/password. | Authentication succeeds; `EMPLOYEE` routes to `/employee/hrms` (self-service shell). No credentials appear in the URL or page. |
| Existing linked account login | Employee B, linked to existing User | Sign in with the existing password. | Login works without password reset; same User role is preserved. |
| Wrong password | Any test account | Submit a wrong password. | Rejected with generic authentication error; no session is created. |
| Disabled User | Controlled test User with `isActive=false` | Attempt login. | Rejected (current auth response uses a generic invalid email/password message); no self-service session is established. Restore only through approved admin workflow. |
| Inactive/non-current employee | Linked account whose Employee is not active, or is archived/exited | Sign in, then open `/employee/hrms` and request own HRMS data. | User authentication may be distinct from employee eligibility; employee self-service APIs require an active, nonarchived, non-exited employee. Expect denial/not-found from HRMS self-service and no attendance access. |
| No linked User | Employee C-no-login | Attempt login using its email. | No login is possible without a User account; no account is silently created. |
| CUSTOMER role | Existing controlled customer account | Sign in and try `/employee/dashboard`. | Employee area access is denied/redirected; customer must not receive employee HRMS data. |
| HR_MANAGER admin attempt | Active HR_MANAGER employee account | Open `/admin/hrms` and call a protected HRMS admin action through the UI. | HRMS admin access is denied; HR_MANAGER is not Super Admin. |

After successful login, confirm role redirection: `SUPER_ADMIN` → `/admin`; `SALES_EXECUTIVE` → `/sales`; other internal employee roles → `/employee/hrms`. Test employee self-service only after the employee is ACTIVE.

### Phase F — Unified Employee Dashboard and role access

The employee dashboard is `/employee/dashboard`; `/employee/hrms` is the current compatibility/self-service route and may be used as the default landing route. Open by signing in, then use the common **Employee dashboard** or **My HRMS & attendance** navigation item. The shell shows the signed-in employee’s own profile and eligible HRMS areas.

For every role below, use an ACTIVE, linked Employee and the account’s own login. Confirm the displayed employee ID, name, department, designation, and status are the logged-in person’s values.

| Role | Expected employee/self-service | Expected role-specific navigation |
|---|---|---|
| `SALES_EXECUTIVE` | Common self-service and eligible attendance | `/sales` and existing Sales Executive functions remain available (leads, lost leads, customers, orders, warehouse/dispatch as authorized). |
| `SALES_MANAGER` | Common employee self-service | No distinct designation-specific HRMS menu is implemented; do not infer manager dashboard access from the role label. |
| `ACCOUNTS` | Common employee self-service and attendance | No separate Accounts dashboard is implemented in this employee shell. |
| `INVENTORY` | Common employee self-service and attendance | No separate Inventory dashboard is implemented in this employee shell. |
| `PURCHASE` | Common employee self-service and attendance | No separate Purchase dashboard is implemented in this employee shell. |
| `POS_CASHIER` | Common employee self-service and attendance | No separate POS dashboard is implemented in this employee shell. |
| `EMPLOYEE` | Common employee self-service and attendance | No extra role-specific module menu. |
| `HR_MANAGER` | Common self-service and attendance | No HRMS administration privilege; admin remains Super Admin only. |
| `SUPER_ADMIN` | Admin role; can review HRMS admin routes | `/admin/hrms` and HRMS management pages. Employee self-service only if a separate active Employee record is linked as supported by the app. |
| `CUSTOMER` | Not employee self-service | Employee shell/admin APIs must deny access. |

**Account isolation test:** While signed in as Employee A, use only the UI and safe read-only request inspection. Confirm self-service APIs derive the employee from the session rather than a client-supplied employee ID. If a controlled test changes an employee ID in a request, it must not return another employee’s data. Do not probe production or expose another real employee’s data.

**Designation navigation acceptance:** the requested designation-aware navigation cannot currently pass because the inspected shell checks UserRole and does not authorize/navigation-filter by Designation. Record it as an implementation gap for a later approved task; do not change roles or designations to simulate it.

### Phase G — Chapter 5 face enrollment and Super Admin review

Prerequisites: active linked employee, current private `PROFILE_PHOTO`, camera-enabled browser, access to the pinned MediaPipe assets, Cloudinary private storage, and valid biometric encryption key. Use consenting participants only.

#### G1. Employee submits enrollment

1. Sign in as active Employee A at `/login`; land at `/employee/hrms` or open `/employee/dashboard`.
2. Navigate to **Face enrollment** in the employee shell. The enrollment API requires the session’s own active employee and a profile photo.
3. Choose **Start enrollment** and grant camera permission. Confirm the front-camera preview and face guidance appear.
4. Capture and confirm each guided pose in sequence: `STRAIGHT`, `RIGHT`, `LEFT`, `UP`, `DOWN`. Follow the on-screen framing/lighting guidance. A missing or multiple face should prevent capture/submit.
5. Review the current profile reference and all five captures. Read and accept the consent statement only for the consenting test participant; submit for review.
6. Expected: encrypted capture upload to private storage and enrollment appears pending. No face images should be public or included in ordinary API responses.

#### G2. Review status and policy-controlled approval

1. Sign out Employee A. Sign in as Super Admin.
2. Open `/admin/hrms/face-enrollments` via Admin → HRMS → Face enrollments.
3. Find the test employee; inspect the profile reference and the five submitted captures using the authorized review UI.
4. With no verification provider configured, expected status is `PENDING_VERIFICATION` with unavailable provider decisions; automatic approval is not expected. If manual review is disabled, approval actions are unavailable/rejected. Record the blocked prerequisite and stop here.
5. Only if the business/policy owner has explicitly approved manual visual review and the test environment is configured for it, expect `PENDING_APPROVAL`. Super Admin may approve with the required reason/confirmation or reject with a reason. Choose only what the actual visual review supports.
6. Expected: status becomes `APPROVED` or `REJECTED`; the audit trail records reviewer/action. Never approve an unreviewed real employee or treat a test-only image as that employee’s identity.
7. Use **Request re-enrollment** only as an explicit test of the invalidation path. Expected: current approval becomes unusable and the employee must submit a new enrollment.

### Phase H — Chapter 6 attendance check-in/check-out

This phase requires a current approved enrollment/profile-photo reference and an independently validated `HRMS_SFACE_COSINE_THRESHOLD`. If either is missing, mark the flow **Blocked**. Do not disable verification or choose an arbitrary threshold.

Attendance is reachable from the employee shell’s **Attendance** section on `/employee/dashboard` or `/employee/hrms`. Server routes use the signed-in employee, YuNet/SFace model files, private evidence storage, and server-side verification. Client-side face guidance is not itself proof of identity or liveness.

#### H1. Check in

1. Sign in as the active, approved test employee.
2. Open `/employee/hrms` (or `/employee/dashboard`) → **Attendance**. Confirm today’s India-time date and current attendance state.
3. Click **Check In**. Grant camera permission. Follow face framing/lighting guidance.
4. Click **Capture face photo**. Review the single photo and retake it if needed.
5. Click **Verify & Check In** to submit the face photo for server-side verification. No office-background photo is requested.
6. Wait for the server response; do not navigate away or click repeatedly. Expected: success only after server-side recognition and evidence handling; the section shows **Checked in**, India-time timestamp, and late minutes if applicable. Each attempt uses a fresh idempotency key.
7. Late minutes use the employee’s assigned shift start plus its configured grace period (Asia/Kolkata). For an 11:00 shift with 30 minutes grace, before/at 11:30 is 0, 11:31 is 1, etc. Use a test clock only if the authorized test setup provides one; do not alter machine/database time to force a result. Overnight check-ins after midnight must remain on the date the shift started.

#### H2. Check out

1. Keep the same active employee signed in after a successful check-in.
2. In Attendance, click **Check Out**. Repeat the single face capture and review step, then click **Verify & Check Out**.
3. Wait for server verification. Expected: the same day’s attendance shows **Checked out**, with both timestamps and successful verification. After completion, the UI says attendance for today is complete and does not offer another normal check-out.

#### H3. Verify in Super Admin attendance console

1. Sign out and sign in as Super Admin.
2. Open `/admin/hrms/attendance` → HRMS → Attendance.
3. Search/filter for the test employee and today. Review employee, India-time date, check-in/out, attendance status, late minutes, verification result, and exception indicators.
4. Open face/background evidence only through the authorized private evidence control. Confirm a non-authorized user cannot access it. Do not copy biometric images into tickets or logs.
5. Select the month/detail control to inspect monthly records. Refresh the console and confirm the record remains stable.

#### H4. Negative attendance cases

Use a separate consenting test account/image and controlled non-production environment. Do not impersonate a real employee.

| Case | Safe setup/action | Expected result |
|---|---|---|
| Wrong person | While signed in as Employee A, present a separately consented test person’s face. | Server rejects identity match; no successful attendance event is recorded. Event/verification status is visible to authorized admin. |
| No face | Present an empty scene. | Guidance blocks capture or server rejects; no attendance check-in/out. |
| Multiple faces | Use a consented test scene containing multiple faces. | Capture/verification is rejected; no event. |
| Blurry / poor light | Use a controlled low-quality test capture. | Guidance or server validation rejects; no event. Do not weaken quality checks. |
| Camera permission denied | Revoke/deny browser camera permission and click Check In. | Clear camera error; no request creates attendance. Restore permission only for subsequent authorized test. |
| Duplicate check-in | After success, attempt another Check In the same day. | UI will be in checked-in state; server must reject invalid duplicate/state transition. No second daily record. |
| Duplicate check-out | After successful checkout, attempt to check out again (e.g. controlled API test). | Rejected; original attendance remains unchanged. |
| Check-out without check-in | Use a fresh eligible employee/day with no check-in and attempt check-out through the authorized test UI/API. | Rejected with conflict/state error; no completed attendance record. |
| Missing enrollment | Use a separate active employee without enrollment. | Server fails closed; no attendance event. |
| Pending/rejected/revoked enrollment | Use a separate controlled test account with that state. | Server fails closed; no event. |
| Changed profile photo | Replace the profile photo after enrollment approval, then attempt attendance. | Old photo snapshot is invalid; attendance must be blocked pending new enrollment/review. |
| Threshold unset/invalid | In a disposable environment only, have the environment owner test unset/invalid `HRMS_SFACE_COSINE_THRESHOLD`, restart service, then attempt capture. | Fail closed with a safe server error; no successful attendance record (security failure audit events may still be recorded). Keep the setting unset until the deployment owner has validated and approved it through the normal configuration process. Do not run this against shared/live test data. |
| Model unavailable | In an isolated disposable environment, have an operator make model loading unavailable and attempt attendance. | Server reports a safe verification failure; no event. Restore models afterward. |
| Storage failure | Use a controlled test storage outage/fault injection in an isolated environment. | No success is reported unless required evidence is safely stored; no inconsistent attendance/evidence state. Do not invalidate shared Cloudinary credentials to simulate this. |
| Duplicate HTTP request | The UI creates a new idempotency key for each click. To test same-key replay, use an authorized non-production API harness with the identical employee/key/body twice. | Exactly one logical event; duplicate returns the existing/replay result or a safe conflict per API contract, without double-counting. Never replay another employee’s key. |
| Other employee ID | Attempt to add another employee ID to a self-service request in a non-production test. | Server ignores/rejects caller-selected identity and uses session-linked employee only. No other employee data/event is exposed. |

Do not interpret a failed face match as a payroll deduction. This implementation records attendance/verification workflow; it does not itself establish payroll consequences.

### Phase I — Attendance correction requests

Employee form fields are **Attendance date**, **Requested check-in (India time)**, **Requested check-out (India time)**, and **Reason**. At least one requested time is required; date cannot be after today; reason is 5–1000 characters; check-out must follow check-in. Only one pending request per employee/date is allowed.

#### I1. Submit and view as employee

1. Sign in as an active employee and open `/employee/hrms` → **Attendance** → expand **Request an attendance correction**.
2. Choose a date on/before today, enter a requested check-in and/or check-out in India local time, enter a reason of at least five characters (e.g. `Approved test correction`), and click **Submit for review**.
3. Expected: form resets only after successful submit and displays “Correction request sent for Super Admin review.” The correction appears with pending status and reason below the form.
4. Try an invalid date, missing times, checkout-before-checkin, short reason, and a second pending request for the same date. Expected: validation error and no duplicate pending request.

#### I2. Review as Super Admin

1. Sign in as Super Admin and open `/admin/hrms/attendance`.
2. Locate the pending correction by employee/date. Review requested time(s), reason, and current attendance data.
3. Approve with an optional review remark, or reject with a required reason using the displayed review action.
4. Expected: status changes once, audit history records the decision, and an approved correction updates the corresponding attendance record/exception. A rejected correction does not change recorded times. A second review attempt is rejected.
5. Sign back in as the employee and verify the request status and review remarks are shown.

Test approval and rejection on separate dates/requests so each path can be verified without violating the one-pending-request-per-day rule.

### Phase J — Super Admin end-to-end verification and security

Run this sequence after the employee flows:

1. **Employee listing:** `/admin/hrms/employees` → find Employee A/B by ID/name/email; verify search, status/current/archived filters, sort options, department/designation, joining date, employment type, manager, and status.
2. **Employee detail:** open each employee’s detail page; confirm lifecycle status, assignments, private documents, linked-account information, and relevant history.
3. **ID generation:** compare created employee codes; confirm unique generated codes and no duplicate records. A displayed next-code preview is not a reservation.
4. **Account linking:** in the employee detail **Login Credentials** section, verify linked User information. For an employee without a User, use the authorized create/link option only as a separate explicit test. Creating a new account requires password and confirmation; linking an existing User does not ask for or modify its password.
5. **Password update:** for a linked test employee, use the admin-only **Update Password** action. Enter a new policy-compliant value and confirmation, submit once, then verify the old password fails and the new password works. Expected: no password or hash is ever returned. Do not perform this on Employee B if preserving its original password is part of the test.
6. **Face review:** `/admin/hrms/face-enrollments`; verify pending/approved/rejected state, correct employee/profile reference, available capture review, and recorded audit action.
7. **Attendance:** `/admin/hrms/attendance`; verify counts, filters, attendance rows, face/camera failures, missing-checkout/exception states, monthly detail, and corrections.
8. **Evidence access:** open a test record’s private evidence from the admin console. Confirm it is not publicly accessible and a non-admin/other employee cannot retrieve it.
9. **API response hygiene:** inspect only safe response fields through browser network tools. Confirm employee list/detail and ordinary login/account responses do not contain `passwordHash`, passwords, raw face captures, encryption keys, or public biometric links.
10. **Authorization:** use non-Super Admin sessions to try HRMS admin pages/APIs, including department/designation create, employee create, password update, face review, attendance review, and correction decision. Expected: denied with redirect/403 and no state change. HR self-service must be scoped to the signed-in active employee.

## Role and route access matrix

| UserRole | Login destination | Employee self-service | HRMS admin | Sales dashboard |
|---|---|---|---|---|
| `SUPER_ADMIN` | `/admin` | Only if linked to an eligible active Employee | Allowed | Not implied |
| `SALES_EXECUTIVE` | `/sales` | Allowed when linked to active Employee; common shell available | Denied | Allowed, subject to existing sales authorization |
| `SALES_MANAGER` | `/employee/hrms` | Allowed when linked to active Employee | Denied | No distinct HRMS/dashboard authorization inferred |
| `ACCOUNTS` | `/employee/hrms` | Allowed when linked to active Employee | Denied | No separate module dashboard in the employee shell |
| `INVENTORY` | `/employee/hrms` | Allowed when linked to active Employee | Denied | No separate module dashboard in the employee shell |
| `PURCHASE` | `/employee/hrms` | Allowed when linked to active Employee | Denied | No separate module dashboard in the employee shell |
| `HR_MANAGER` | `/employee/hrms` | Allowed when linked to active Employee | Denied; Super Admin only | No distinct module dashboard in the employee shell |
| `POS_CASHIER` | `/employee/hrms` | Allowed when linked to active Employee | Denied | No separate module dashboard in the employee shell |
| `EMPLOYEE` | `/employee/hrms` | Allowed when linked to active Employee | Denied | No separate module dashboard in the employee shell |
| `CUSTOMER` | Customer flow / denied from employee area | Denied | Denied | Denied unless customer-facing route |

The current self-service policy checks UserRole/session and active employee eligibility. It does not check Designation to build different navigation. Do not treat a role or designation name alone as authorization for a module not present in the current UI/API.

## Test data to prepare (do not create through this guide)

Use fictional data and mailboxes controlled by the test team. Do not use real employee biometric data without documented consent. The names below describe test purposes, not required literal database records.

| Test record | Required details | Purpose |
|---|---|---|
| Super Admin | Existing active `SUPER_ADMIN` account and MFA/credential process if applicable | Create/review employees, departments, designations, face enrollments, attendance and corrections. |
| Employee A | New employee; new unique User; role `EMPLOYEE`; active department/designation; private consented profile photo | End-to-end new-account creation, login, face enrollment and attendance. |
| Employee B | New employee linked to an existing unlinked active User; matching email; preserve that User’s existing role/password | Existing account linking and login without password reset. |
| Employee C | Active linked User, role `SALES_EXECUTIVE`; active department/designation | Confirm existing Sales Executive dashboard/functions remain available. |
| Employee D | Active linked User, role `ACCOUNTS`; active department/designation | Confirm common shell and role access. Does not prove designation-specific navigation. |
| Employee E | Active linked User, role `INVENTORY`; active department/designation | Confirm common shell and role access. |
| Employee F | Separate active linked test User with a distinct, consented face image | Wrong-person negative recognition test; never use a real person without consent. |
| Employee G (optional) | Active linked User with one of `SALES_MANAGER`, `PURCHASE`, `HR_MANAGER`, or `POS_CASHIER` | Complete the role matrix for any roles not already represented. HR_MANAGER also tests admin denial. |
| No-login employee | Employee without a linked User | Confirm no silent account creation and no self-service authentication. |
| Customer account | Existing controlled `CUSTOMER` User | Confirm customer is denied employee/admin areas. |

### Required supporting records and status

- One active Department and one active Designation for every employee scenario. Add further departments/designations only if needed to exercise assignments. Names/codes are unique; choose business-approved values from actual existing records.
- An existing unlinked active User for Employee B, with known test-only credentials held privately. Its role should be preserved during linking.
- A linked User with each role being tested. Roles to cover: `SUPER_ADMIN`, `SALES_EXECUTIVE`, `SALES_MANAGER`, `ACCOUNTS`, `INVENTORY`, `PURCHASE`, `HR_MANAGER`, `POS_CASHIER`, `EMPLOYEE`, and `CUSTOMER` for denial. `CUSTOMER` is not an employee account role.
- Employee A/B/C/D/E/F must be ACTIVE with active assignments before employee self-service. Face enrollment and attendance require an eligible active employee. Employee A and F need distinct private profile photos and, if the policy path permits, their own face enrollments.
- Face attendance requires the current profile photo to match the reviewed enrollment snapshot, an approved enrollment, YuNet/SFace models, private evidence storage, encryption key, and calibrated threshold. If any prerequisite is unavailable, mark related tests blocked.
- Negative cases should use dedicated test employees/users; avoid deactivating shared accounts or changing shared configuration mid-run.

## Read-only database verification guidance

First verify the development database target and `npx prisma migrate status`. Use `psql`/pgAdmin only against that confirmed development database. The inspected HRMS models use their Prisma model names as PostgreSQL table names unless a mapping is declared; confirm mappings in `prisma/schema.prisma` before executing queries.

Examples below are read-only and deliberately avoid password hashes and biometric payloads. Replace the email and employee code with test values; do not put actual credentials in shell history.

```sql
-- Confirm a test User exists without retrieving passwordHash.
SELECT "id", "email", "role", "isActive"
FROM "User"
WHERE lower("email") = lower('TEST_EMAIL');

-- Confirm the Employee row and account/assignment links.
SELECT e."employeeCode", e."status", e."userId", e."departmentId",
       e."designationId", e."archivedAt"
FROM "Employee" AS e
WHERE e."employeeCode" = 'TEST_EMPLOYEE_CODE';

-- Verify the daily attendance state without reading private evidence.
SELECT e."employeeCode", a."attendanceDate", a."status", a."checkInAt",
       a."checkOutAt", a."lateMinutes"
FROM "DailyAttendance" AS a
JOIN "Employee" AS e ON e."id" = a."employeeId"
WHERE e."employeeCode" = 'TEST_EMPLOYEE_CODE'
ORDER BY a."attendanceDate" DESC;

-- Verify correction status/review metadata (do not edit rows directly).
SELECT e."employeeCode", c."attendanceDate", c."status", c."reason",
       c."reviewRemarks", c."createdAt", c."reviewedAt"
FROM "AttendanceCorrectionRequest" AS c
JOIN "Employee" AS e ON e."id" = c."employeeId"
WHERE e."employeeCode" = 'TEST_EMPLOYEE_CODE'
ORDER BY c."createdAt" DESC;
```

Do not query/export `passwordHash`, encrypted face data, raw face captures, encryption keys, or provider file contents. Do not use SQL to create, update, delete, approve, or repair test records. Use application flows and approved administrative APIs.

## Final manual checklist

Mark each item **Pass**, **Fail**, or **Blocked** and include the test employee code and non-sensitive evidence reference. Never include passwords or face images in the evidence.

### 1. System readiness

- [ ] Confirmed development database target (not production).
- [ ] Backup/disposable snapshot confirmed; migration status reviewed without applying migrations.
- [ ] Node/runtime, app startup, required configuration, private storage, encryption key, models, and browser camera setup checked.
- [ ] SFace threshold is calibrated or attendance tests marked blocked.

### 2. Department/designation setup

- [ ] Viewed existing departments and reused/created only required unique entries.
- [ ] Viewed existing designations and reused/created only required unique entries.
- [ ] Verified status, employee counts, and employee form selectors.

### 3. Employee creation

- [ ] Employee A created with a generated code and new User in one successful flow.
- [ ] Employee B created and linked to an existing User without password entry/reset.
- [ ] No-login employee behavior verified.
- [ ] Required-field, duplicate email/link, weak/mismatched password, assignment, and unauthorized failures verified.
- [ ] Activation succeeds only with valid active department/designation.

### 4. Profile photo upload

- [ ] Valid JPEG and PNG verified.
- [ ] WebP verified.
- [ ] WhatsApp-generated JPEG verified; exact named file only if actually available.
- [ ] Oversized, corrupt, and unsupported files rejected without replacing the current photo.
- [ ] EXIF orientation normalized.
- [ ] Replacing a photo invalidates the old face-reference approval for attendance.

### 5. User account linking

- [ ] New-account mode requires password and confirmation.
- [ ] Existing-account mode hides/does not require password.
- [ ] Existing User role/password remain unchanged by linking.
- [ ] Duplicate current Employee-to-User link is prevented.
- [ ] Admin password update works only for authorized Super Admin and never reveals hash/plaintext.

### 6. Employee login

- [ ] New account login tested.
- [ ] Existing linked User login tested with existing password.
- [ ] Wrong password and disabled User rejected.
- [ ] Inactive/non-current employee self-service denied.
- [ ] No-login employee cannot sign in.
- [ ] Customer employee-area access denied.
- [ ] HR_MANAGER HRMS admin access denied.

### 7. Employee dashboard

- [ ] Own employee details render accurately for each tested role.
- [ ] Common employee self-service and attendance navigation works.
- [ ] SALES_EXECUTIVE retains existing sales navigation/functionality.
- [ ] Other internal roles receive only currently implemented navigation.
- [ ] Other-employee identity/data cannot be selected through client input.
- [ ] Designation-aware navigation gap documented (not silently marked pass).

### 8. Face enrollment

- [ ] Profile photo prerequisite and all five guided poses tested with consent.
- [ ] Enrollment submission and pending status verified.
- [ ] Camera denied/no-face/multiple-face behavior recorded.
- [ ] No automatic approval assumed.

### 9. Super Admin approval

- [ ] Authorized reviewer opened the enrollment and checked correct employee/photo/captures.
- [ ] Provider/manual-review policy prerequisite confirmed.
- [ ] Approve/reject/re-enroll path tested only when policy permits; audit status verified.

### 10. Attendance check-in

- [ ] Eligible approved employee submitted one face photo; no background photo was requested.
- [ ] Server-side success and check-in timestamp/status verified.
- [ ] Late minutes verified using the India-time rule where feasible.
- [ ] Wrong identity, no/multiple face, blur/lighting, camera denial, and missing/unapproved enrollment fail safely.

### 11. Attendance check-out

- [ ] Eligible employee completed single-face capture and server verification.
- [ ] Check-out timestamp and completed status verified.
- [ ] Duplicate checkout and checkout-without-check-in rejected.
- [ ] Idempotency behavior tested only with a controlled non-production same-key replay.

### 12. Attendance console

- [ ] Super Admin verified employee/date/status/timestamps/late/verification/exceptions.
- [ ] Monthly detail and filters work.
- [ ] Private evidence is available only through authorized UI.
- [ ] Model/storage/threshold failures do not create false success.

### 13. Attendance corrections

- [ ] Employee submits valid request and sees pending state.
- [ ] Invalid times/reason/date and duplicate pending request rejected.
- [ ] Super Admin approval updates attendance and audit history.
- [ ] Rejection preserves attendance and requires/records reason.
- [ ] Employee sees final decision and remarks.

### 14. Access control and security

- [ ] HRMS admin routes/APIs deny non-Super Admin users.
- [ ] Employee self-service is session-scoped and requires active, nonarchived, non-exited employee.
- [ ] Customer cannot access employee data.
- [ ] Ordinary APIs do not expose password hashes, passwords, private biometric payloads, or secrets.
- [ ] No database writes were performed outside approved app/API workflows.

## Source-inspected pages and implementation scope

The workflow was cross-checked against the current HRMS pages, API routes, Prisma models/relations, migrations and existing Chapter 5/6 guides, including:

- `/admin/hrms/departments`, `/admin/hrms/designations`
- `/admin/hrms/employees`, `/admin/hrms/employees/new`, `/admin/hrms/employees/[id]`
- `/login`, `/employee/dashboard`, `/employee/hrms`, `/sales`
- `/admin/hrms/face-enrollments`, `/admin/hrms/attendance`
- Employee creation/account/password APIs, employee self-service APIs, face enrollment/review APIs, attendance/check-in/check-out/evidence APIs, and attendance correction APIs
- Prisma `User`, `Department`, `Designation`, `Employee`, face enrollment, attendance, evidence, correction, and audit models

This guide does not certify that pending migrations have been applied to any actual database, that deployment secrets are configured, or that camera/model/storage behavior has passed a live test. Confirm those in the target development environment before recording results. It also does not add the requested designation-aware navigation, because that behavior is absent from the inspected implementation.
