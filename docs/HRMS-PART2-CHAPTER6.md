# HRMS Part 2 · Chapter 6: Attendance

## SFace threshold calibration (separate, Super Admin controlled)

The calibration workspace is `/admin/hrms/face-calibration`. It is separate from attendance and face enrollment. It uses the production YuNet/SFace image decode, one-face check, landmark alignment, 128-value embedding and cosine comparison code, but never calls attendance APIs. Captures are calibration-purpose opt-in only, AES-GCM encrypted with the existing `HRMS_BIOMETRIC_ENCRYPTION_KEY`, and held in authenticated private Cloudinary storage. Employee withdrawal removes that participant's comparison rows and private samples; closing a session removes its private dataset while retaining aggregate reports and audit events. If the session was verified, the verified threshold record remains active after dataset cleanup. No liveness check is performed.

Each employee must separately agree in their employee workspace. The currently approved profile image is copied into encrypted calibration storage as the baseline. Employees submit fresh captures; coverage uses at least two distinct UTC capture dates, two device categories, and two lighting categories. The default minimums are 20 employees, 40 valid genuine comparisons, 190 distinct different-employee pairs, two capture dates per participant, two devices and two lighting categories. Operators can set `HRMS_FACE_CALIBRATION_MIN_EMPLOYEES`, `HRMS_FACE_CALIBRATION_MIN_GENUINE_COMPARISONS`, `HRMS_FACE_CALIBRATION_MIN_IMPOSTOR_COMPARISONS`, `HRMS_FACE_CALIBRATION_MIN_CAPTURE_SESSIONS`, `HRMS_FACE_CALIBRATION_MIN_DEVICE_CATEGORIES`, and `HRMS_FACE_CALIBRATION_MIN_LIGHTING_CATEGORIES` in deployment configuration before server startup. These are deployment requirements; changing them requires a new server configuration review. Invalid values fall back to the documented defaults.

The report shows genuine/impostor percentiles and histograms, candidate FMR/FNMR (production accepts with `score >= threshold`), employee-grouped rates, coverage warnings and overlap status. Comparisons share employees and images, so they are correlated; the grouped rates and coverage checks reduce employee domination but do not make observations independent or establish a production security guarantee. A recommendation is withheld unless all configured coverage requirements are met and the observed genuine/impostor ranges do not overlap. Even then it is provisional and requires an explicitly confirmed Super Admin approval with password reauthentication.

Approval records the candidate and previous valid configuration in restricted audit fields; it does not edit `.env` or enable attendance. After approval, an operator places the displayed value in the deployment's secret/environment manager as `HRMS_SFACE_COSINE_THRESHOLD` and restarts the server. Then the Super Admin selects **Verify after restart**. Verification activates the newest matching calibration record; attendance remains fail-closed unless the running finite `[-1, 1]` threshold exactly matches that verified record. Do not copy the value from browser/API logs or commit it to source control. For managed hosting, update the hosting secret manager and restart/redeploy; `.env` is only an example for local development.

### Calibration manual test

1. Apply the reviewed calibration migration in a safe test database, then start the application with existing YuNet/SFace model files, Cloudinary credentials and existing biometric encryption key. Do not change the key.
2. Sign in as SUPER_ADMIN and open `/admin/hrms/face-calibration`. Confirm the eligible employee count and that the threshold is shown only as configured/not configured/invalid.
3. Create a session with at least 20 eligible active employees; each must have a current approved reference. Sign in separately to each invited employee account at `/employee/hrms`, check the calibration consent box and explicitly consent. Confirm attendance consent alone does not create calibration data.
4. Have each consenting employee upload at least two fresh single-face captures on separate days; vary device and lighting. Confirm duplicate files are rejected, invalid or multi-face images receive no score, and the self-service page returns no file identifiers or embeddings.
5. Withdraw one participant; confirm that their samples/comparisons are removed and reanalysis excludes them. Recollect as needed to meet coverage.
6. Analyze the session. Review counts, score distributions, percentiles, histograms, FMR/FNMR candidates, grouped rates, coverage warnings and overlap. Insufficient or overlapping data must not show an approvable candidate.
7. For a supported report, use the explicit approval checkbox and current Super Admin password. Confirm the session becomes `APPROVED_PENDING_CONFIGURATION`; no attendance threshold/environment setting changes yet.
8. Update the deployment secret outside the app, restart the server, then verify. Confirm the configured threshold value is not returned by the dashboard/status endpoints and that only the approved matching configuration marks the newest session active.
9. Confirm calibration never creates `DailyAttendance`, `AttendanceEvent`, enrollment, or approval records. Close a non-active test session and verify encrypted files are deleted while its audit and aggregate report remain.

The Prisma migration is intentionally created but not applied by this implementation. Run it only after review and against a safe development database before exercising the UI/API flow.

## Chapter completion summary

The Chapter 5 employee PWA and face enrollment remain in place. Chapter 6 adds server-side YuNet/SFace face comparison, daily check-in/check-out, encrypted private evidence, exceptions, an employee correction request flow, and a Super Admin attendance view. The Prisma migration is present but has **not** been applied.

## Reused architecture

- Employee identity comes from `requireHrmsSelfService` and the employee linked to the authenticated user. Browser employee IDs and timestamps are not accepted for normal attendance actions.
- Only an active, non-archived employee without a completed exit can use attendance.
- The existing Super Admin face enrollment remains the reference-readiness control. Approval now records the exact `profilePhotoDocumentId` reviewed. Attendance requires that ID to match the employee's current profile photo; changing the photo invalidates the approval automatically.
- The existing private employee-document download, AES-GCM encryption key, and authenticated Cloudinary biometric folder are reused. Check-in/out face and background assets are separate encrypted objects. API responses are no-store.
- MediaPipe Tasks Vision version 0.10.22 remains the browser camera/face guide. Server recognition uses ONNX Runtime Node.js 1.31.1, YuNet, and SFace.

## Model files and runtime

Files are in `models/hrms-face/`:

- `face_detection_yunet_2023mar.onnx` with `YUNET-LICENSE.txt` (MIT).
- `face_recognition_sface_2021dec.onnx` with `SFACE-LICENSE.txt` (Apache-2.0).

The default model directory is `models/hrms-face` relative to the app working directory. Set `HRMS_FACE_MODEL_DIR` only if deployment places the two named files elsewhere. Deploy these binaries with the Node.js 24 application. `onnxruntime-node` is externalized from Next.js bundling and attendance routes use the Node.js runtime; inference is CPU-based and model sessions are reused after first load.

YuNet preprocessing follows the tested POC: sharp decodes/orients the image, it is resized to 640×640, RGB pixels are provided as BGR planar float32, candidate confidence is `cls × obj`, NMS uses IoU 0.3, five YuNet landmarks align the face to SFace's 112×112 reference landmarks with bilinear sampling, and SFace returns a 128-value embedding. Cosine similarity is computed server-side. Images without one detected face are rejected; multiple detections are rejected. Embeddings are discarded after comparison.

`HRMS_SFACE_COSINE_THRESHOLD` is a server-only cosine threshold in `[-1, 1]`. It is deliberately blank in `.env.example`; missing or invalid values fail closed. Do not reuse `HRMS_FACE_MATCH_THRESHOLD` (Chapter 5's different provider scale) or set a value based on public POC scores. Calibrate with consented employees, actual office cameras, and representative lighting/head angles before enabling attendance.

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
2. Deploy the two model files and license notices with the app, set Node.js 24, `HRMS_BIOMETRIC_ENCRYPTION_KEY` to the existing base64 32-byte key, and configure authenticated Cloudinary. Leave `HRMS_SFACE_COSINE_THRESHOLD` unset until the calibration process approves a value; verify the API fails closed while unset.
3. Create or use an active employee and upload a suitable private profile photo. Complete the existing Chapter 5 enrollment, review the exact profile photo and enrollment captures as Super Admin, and approve. Confirm the approval stores the current photo document ID. Existing approved enrollments with no photo snapshot must go through the controlled review/re-enrollment flow; they are not silently grandfathered.
4. As that employee, open `/employee/hrms`, start camera, allow permission, capture the face when one face is framed, then point the camera to the office background and capture it separately. The screen remains on “Verifying your attendance...” for at least five seconds and success only follows a real server match.
5. Confirm the employee API shows their check-in, server time in Asia/Kolkata, and attendance history. Inspect private storage only through the Super Admin evidence links; verify face/background evidence are distinct and that opening each creates an evidence-view audit event.
6. Attempt another check-in, another employee's face, blurred/no-face and multiple-face images, camera denial, malformed image uploads, repeated idempotency key, and simultaneous check-ins. Confirm no duplicate successful attendance and that failures appear in the Super Admin exception/event list.
7. Check out using a fresh face capture and a new background capture. Confirm duplicate checkout and checkout without check-in return 409 and do not create successful attendance. Leave a day without checkout, then view it after 8 PM India time; confirm it is flagged as missing checkout without fabricating a timestamp.
8. Test on-time and late calculations at 10:55, 11:00, 11:15, 11:30, 11:31, 11:40, and noon India time. Expected late minutes: 0, 0, 0, 0, 1, 10, and 30.
9. Replace the employee profile photo. Confirm verification is blocked until Super Admin reviews/approves the current face reference again.
10. As employee, request a correction for a prior date. As Super Admin, approve and reject separate requests; confirm reviewer, remarks, previous values, requested values, approved values, and immutable correction events remain visible.
11. Verify employee A cannot fetch employee B's attendance/evidence by manipulating IDs; verify CUSTOMER is denied, HR_MANAGER can access own self-service only, and only SUPER_ADMIN can load admin data and evidence.
12. Regression-check Chapters 1–5: employee PWA install/offline shell, face enrollment/review, employee administration, authentication, CRM, inventory, sales, and existing attendance page rendering.
