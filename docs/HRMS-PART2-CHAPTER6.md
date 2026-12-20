# HRMS Part 2 · Chapter 6: Attendance

## Recognition and threshold readiness

Attendance uses server-side YuNet + SFace cosine comparison and reads `HRMS_SFACE_COSINE_THRESHOLD` directly. The value must parse as a finite number in `[-1, 1]`; missing or invalid configuration fails closed. There is no in-app calibration workflow and no fallback to `HRMS_FACE_MATCH_THRESHOLD`. Do not select a value from public sample scores or guess one. Until an authorized, representative evaluation establishes a value outside this application, attendance remains unavailable.

The existing Prisma calibration schema, migration, tables, and stored records are retained for compatibility and history. This application does not expose or use them for attendance configuration.

## Chapter completion summary

The Chapter 5 employee PWA and face enrollment remain in place. Chapter 6 adds server-side YuNet/SFace face comparison, daily check-in/check-out, encrypted private evidence, exceptions, an employee correction request flow, and a Super Admin attendance view. No calibration UI, employee calibration consent/capture flow, or calibration APIs are part of this workflow.

## Shift schedules and weekly offs

Super Admin manages shifts at `/admin/hrms/shifts`. Each shift stores a 24-hour start/end time and grace period; an end time earlier than or equal to its start means the shift crosses midnight. Employee creation requires an active shift and a weekly-off day. Existing employee assignments remain nullable after migration and must be reviewed and assigned by an administrator; the migration does not guess their schedules. Check-in late minutes use the assigned shift start plus grace period. Overnight attendance is keyed to the date the shift started, and the employee/admin views label weekly-off days without counting them as absences. Attendance rows retain schedule snapshots so later shift edits do not rewrite historical late calculations.
## Reused architecture

- Employee identity comes from `requireHrmsSelfService` and the employee linked to the authenticated user. Browser employee IDs and timestamps are not accepted for normal attendance actions.
- Only an active, non-archived employee without a completed exit can use attendance.
- The existing Super Admin face enrollment remains the reference-readiness control. Approval now records the exact `profilePhotoDocumentId` reviewed. Attendance requires that ID to match the employee's current profile photo; changing the photo invalidates the approval automatically.
- The existing private employee-document download, AES-GCM encryption key, and authenticated Cloudinary biometric folder are reused. Check-in/out face evidence is stored as an encrypted private object. API responses are no-store.
- MediaPipe Tasks Vision version 0.10.22 remains the browser camera/face guide. Server recognition uses ONNX Runtime Node.js 1.31.1, YuNet, and SFace.

## Model files and runtime

Files are in `models/hrms-face/`:

- `face_detection_yunet_2023mar.onnx` with `YUNET-LICENSE.txt` (MIT).
- `face_recognition_sface_2021dec.onnx` with `SFACE-LICENSE.txt` (Apache-2.0).

The default model directory is `models/hrms-face` relative to the app working directory. Set `HRMS_FACE_MODEL_DIR` only if deployment places the two named files elsewhere. Deploy these binaries with the Node.js 24 application. `onnxruntime-node` is externalized from Next.js bundling and attendance routes use the Node.js runtime; inference is CPU-based and model sessions are reused after first load.

YuNet preprocessing follows the tested POC: sharp decodes/orients the image, it is resized to 640×640, RGB pixels are provided as BGR planar float32, candidate confidence is `cls × obj`, NMS uses IoU 0.3, five YuNet landmarks align the face to SFace's 112×112 reference landmarks with bilinear sampling, and SFace returns a 128-value embedding. Cosine similarity is computed server-side. Images without one detected face are rejected; multiple detections are rejected. Embeddings are discarded after comparison.

`HRMS_SFACE_COSINE_THRESHOLD` is a server-only cosine threshold in `[-1, 1]`. It is deliberately blank in `.env.example`; missing or invalid values fail closed. Do not reuse `HRMS_FACE_MATCH_THRESHOLD` (Chapter 5's different provider scale) or set a value based on public POC scores. Validate the configured value independently using consented employees, actual office cameras, and representative lighting/head angles before enabling attendance.

SFace performs face similarity, **not liveness**. A printed photo or video replay may fool a face comparison. No GPS, geofencing, liveness provider, salary deduction, leave, half-day, overtime, or payroll logic was added.

## Routes

- `GET /api/hrms/me/attendance`: own current day and recent history.
- `POST /api/hrms/me/attendance/check-in` and `/check-out`: authenticated multipart request with `faceImage`, `backgroundImage`, and UUID `idempotencyKey`. Employee ID, timestamp, and match decision are ignored/not accepted.
- `GET /api/hrms/attendance`: Super Admin daily register, counts, events, and exceptions.
- `GET /api/hrms/attendance/evidence/:id`: Super Admin only; decrypts evidence on demand and records `EVIDENCE_VIEWED`.
- `GET/POST /api/hrms/me/attendance/corrections`: own correction requests.
- `GET /api/hrms/attendance/corrections` and `POST /api/hrms/attendance/corrections/:id`: Super Admin review. Corrections retain previous/requested/approved values and append events.

All other employee roles are limited to their own data. HR_MANAGER has no separate admin access; CUSTOMER is denied. The employee PWA service worker already excludes `/api/` requests from caching.

## Database and migration

Added `DailyAttendance`, `AttendanceEvent`, `AttendanceVerificationAttempt`, `AttendanceEvidence`, `AttendanceException`, and `AttendanceCorrectionRequest`, along with attendance enums. The daily record is unique by employee/date; idempotency is unique by employee/key. Foreign keys restrict deletion, preserving history. Migration file: `prisma/migrations/20261206160000_hrms_attendance/migration.sql`. It has not been run. Review and back up the development database before applying it through the project's normal migration process.

## Checks and limitations

Automated policy tests cover timezone date boundaries, the 11:30 grace cutoff, and threshold fail-closed/range rules. The API/database integration and browser camera flows require an applied migration, configured Cloudinary and encryption credentials, a Super Admin-reviewed profile image, a calibrated threshold, and real authenticated test accounts. No production database or Cloudinary assets were accessed during implementation. The model service was run on the public POC samples with the shipped model binaries on Node.js 24.11.1/Windows x64: same-person cosine 0.51233, different-person 0.15138, dim-light variant 0.85438, bright variant 0.82319; blank image was rejected (`FACE_NOT_FOUND`) and a two-face composite was rejected (`MULTIPLE_FACES`). These sample scores validate pipeline parity only and are not a production threshold. The cold first same-person run took 594 ms; subsequent comparisons took 146–284 ms on this machine. These are local sample measurements, not a deployment SLA.

## Manual testing guide

1. Install dependencies and generate Prisma Client. Inspect the migration, then apply migrations only in a disposable development database using the team's approved workflow. Do not reset or `db push` a database.
2. Deploy the two model files and license notices with the app, set Node.js 24, `HRMS_BIOMETRIC_ENCRYPTION_KEY` to the existing base64 32-byte key, and configure authenticated Cloudinary. Keep `HRMS_SFACE_COSINE_THRESHOLD` unset until the deployment owner has independently validated and approved a value; verify the API fails closed while unset.
3. Create or use an active employee and upload a suitable private profile photo. Complete the existing Chapter 5 enrollment, review the exact profile photo and enrollment captures as Super Admin, and approve. Confirm the approval stores the current photo document ID. Existing approved enrollments with no photo snapshot must go through the controlled review/re-enrollment flow; they are not silently grandfathered.
4. As that employee, open `/employee/hrms`, start camera, allow permission, capture the face when one face is framed, then submit the single captured face photo for verification. The screen remains on “Verifying your attendance...” for at least five seconds and success only follows a real server match.
5. Confirm the employee API shows their check-in, server time in Asia/Kolkata, and attendance history. Inspect private storage only through the Super Admin evidence links; verify face/background evidence are distinct and that opening each creates an evidence-view audit event.
6. Attempt another check-in, another employee's face, blurred/no-face and multiple-face images, camera denial, malformed image uploads, repeated idempotency key, and simultaneous check-ins. Confirm no duplicate successful attendance and that failures appear in the Super Admin exception/event list.
7. Check out using a fresh face capture and a new background capture. Confirm duplicate checkout and checkout without check-in return 409 and do not create successful attendance. Leave a day without checkout, then view it after 8 PM India time; confirm it is flagged as missing checkout without fabricating a timestamp.
8. In `/admin/hrms/shifts`, create a day shift (for example, 11:00–20:00 with 30 minutes grace) and an overnight shift (for example, 21:00–05:00 with 30 minutes grace). Assign a shift and weekly off to the test employee. For the day shift, check in at 11:30 and 11:31; expected late minutes are 0 and 1. For the overnight shift, confirm a 03:00 check-in is attached to the previous calendar date (the shift start date) and its late duration is calculated from 21:30. Confirm the employee’s weekly off is marked as such and excluded from absence counts.
9. Replace the employee profile photo. Confirm verification is blocked until Super Admin reviews/approves the current face reference again.
10. As employee, request a correction for a prior date. As Super Admin, approve and reject separate requests; confirm reviewer, remarks, previous values, requested values, approved values, and immutable correction events remain visible.
11. Verify employee A cannot fetch employee B's attendance/evidence by manipulating IDs; verify CUSTOMER is denied, HR_MANAGER can access own self-service only, and only SUPER_ADMIN can load admin data and evidence.
12. Regression-check Chapters 1–5: employee PWA install/offline shell, face enrollment/review, employee administration, authentication, CRM, inventory, sales, and existing attendance page rendering.
