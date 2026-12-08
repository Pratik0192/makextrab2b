# HRMS Part 2 · Chapter 5

## What is implemented

- Employee workspace at `/employee/hrms`, reusing the existing `nextra_admin_session` cookie, JWT, User and linked Employee records. `CUSTOMER` is denied. The API resolves the employee from the authenticated User; callers never select an employee ID.
- The employee page requires an active, non-archived employee with no exit record and a registered `PROFILE_PHOTO` before enrollment.
- An installable employee PWA manifest, branded 192/512 icons, service worker and offline page. The service worker caches only app static assets, the manifest and the generic offline page. It bypasses APIs, profile photos, documents, enrollment images and all other dynamic responses.
- The camera starts only after the employee presses Start. MediaPipe Face Landmarker runs in the browser for face count, landmarks, approximate pose, framing and brightness guidance. Five distinct captures are reviewed before upload. Tracks stop on cancel, completion or unmount.
- The browser bundle and model are fetched from pinned MediaPipe 0.10.22 CDN URLs when enrollment starts. No captured image is sent to MediaPipe; it runs locally. The camera flow needs a supported browser, HTTPS (localhost is a browser secure-context exception), and network access to those model assets.
- Enrollment captures are decoded and normalized on the server with Sharp, stripped of image metadata, encrypted with AES-256-GCM using `HRMS_BIOMETRIC_ENCRYPTION_KEY`, then uploaded as private authenticated Cloudinary raw assets. Provider IDs remain server-side. Responses use `Cache-Control: private, no-store`; biometric image routes require Super Admin and return no-store bytes.
- Only the employee's own profile and enrollment status/history are returned to staff. Employee APIs omit scores, provider asset IDs, and capture identifiers. The administrative review APIs, evidence images and status-changing actions require `SUPER_ADMIN`; `HR_MANAGER` and business-role users do not receive admin access.
- A database unique key allows one pending submission and one approved enrollment per employee. Approval, rejection, re-enrollment request, revocation, evidence view and raw-data deletion create audit events. Revocation clears the approved key immediately.
- Raw capture images expire after `HRMS_FACE_RAW_RETENTION_DAYS` (default 30, allowed 1–90). The API denies evidence reads at expiry. Run the retention endpoint daily to physically delete expired provider files; it can use a dedicated server-only bearer secret.

## Face verification decision

No face identity or liveness provider is configured in this application. `MediaPipe Face Landmarker` is only a capture guide. It cannot identify the employee or establish liveness. A missing provider returns `UNAVAILABLE`; it never returns a passing result.

By default, submissions remain `PENDING_VERIFICATION` and cannot be approved. To use a human-only review path, the business owner must explicitly approve that process and set `HRMS_FACE_MANUAL_REVIEW_ENABLED=true`. Those submissions become `PENDING_APPROVAL`; the review UI shows unavailable/failed checks and only a Super Admin can approve after inspecting the reference photo and all captures. The approval API enforces this flag. Leave it false until the manual procedure and employee notice have been approved.

Provider interfaces, thresholds and fail-closed result handling are in `src/lib/hrms/face-enrollment.ts`. A provider adapter must perform both server-side checks against the stored HRMS profile photo and enrollment frames. Candidate for a separate evaluation: Amazon Rekognition Face Liveness plus CompareFaces. AWS documents the liveness score/reference frame and comparison scores separately, and recommends testing thresholds against the intended use and human review where a decision affects people. This is a candidate only; assess regional availability, data processing terms, consent, demographic performance, spoof testing, false accepts/rejects, latency, cost and retention before enabling it. See [AWS Face Liveness](https://docs.aws.amazon.com/rekognition/latest/dg/face-liveness.html), [AWS CompareFaces](https://docs.aws.amazon.com/rekognition/latest/dg/faces-comparefaces.html), and [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker).

## Environment and database setup

Set these server-only values in the deployment environment. Generate a different random key per environment; retain a protected backup because losing the key prevents decryption of still-retained captures.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

```dotenv
HRMS_BIOMETRIC_ENCRYPTION_KEY=<base64-output>
HRMS_FACE_MATCH_THRESHOLD=95
HRMS_FACE_LIVENESS_THRESHOLD=90
HRMS_FACE_MANUAL_REVIEW_ENABLED=false
HRMS_FACE_RAW_RETENTION_DAYS=30
HRMS_FACE_RETENTION_CRON_SECRET=<long-random-server-only-secret>
```

Cloudinary must be configured with credentials, and the account must permit authenticated raw assets. The migration is `prisma/migrations/20261206133000_hrms_face_enrollment/migration.sql`. It was created but not applied in this implementation.

After reviewing the migration and setting `DATABASE_URL` for the intended environment, apply it and regenerate the client:

```powershell
npx prisma migrate deploy
npx prisma generate
npm run dev
```

The application does not apply migrations automatically. For a production release, use the project's normal deployment process instead of `npm run dev`.

Schedule the raw-image cleanup endpoint daily from a trusted server-side scheduler. Do not put the secret in browser code:

```powershell
Invoke-RestMethod -Method Post -Uri 'https://<host>/api/hrms/face-enrollments/retention' -Headers @{ Authorization = 'Bearer <HRMS_FACE_RETENTION_CRON_SECRET>' }
```

## Manual testing workflow

### PWA and offline handling

1. Start the app with `npm run dev`, sign in as a linked active staff account and open `/employee/hrms` in desktop Chrome/Edge.
2. Inspect `/manifest.webmanifest`; confirm Makextra name/branding, theme, icon sizes, standalone display and employee route start URL.
3. In DevTools Application, confirm the service worker controls the employee route and only its versioned static cache exists. Confirm the two icons, manifest, generic offline page and loaded `/_next/static/` assets can be cached.
4. In Network, load employee data, profile photo and enrollment history; inspect Cache Storage and verify no `/api/`, document, profile image, or face-capture response is stored.
5. Switch offline. Static assets remain available; employee HTML/data, profile documents, capture upload, review and approval must fail closed. The generic offline page may appear; no attendance or enrollment action works offline.
6. Repeat on an Android Chrome device over HTTPS. Use the browser's Install app/Add to Home Screen entry if offered and verify standalone launch. PWA installation can be unavailable on unsupported browsers or non-secure hosted origins.

### Authentication and employee ownership

1. Sign in as a linked active employee role and confirm the employee's own name, code, department, designation and profile photo appear.
2. Sign in as staff without an active linked employee profile; `/api/hrms/me` and face enrollment return an explanatory 404.
3. Repeat with an inactive, resigned, terminated or archived employee; no enrollment profile is returned.
4. Sign in as `CUSTOMER`; `/employee/hrms` and `/api/hrms/me/face-enrollments` must be denied.
5. From an employee session, try adding another employee ID or changing the enrollment ID in the request. The employee-facing submission does not accept an employee ID; it always uses the linked session employee.
6. From a non-Super Admin staff session, call list, review, evidence, approve, reject, revoke and retention endpoints. Administrative routes must return 403 (or middleware denial for admin pages).

### Camera and guided capture

1. Press Start enrollment and grant camera access. Confirm the front camera is preferred, preview is visible, and permission is not requested before the button is pressed.
2. Deny permission, remove/disable the camera, or hold it open in another app; confirm the UI explains the issue and offers retry.
3. While the camera runs, navigate away or cancel; confirm all media tracks stop in DevTools and the camera indicator turns off.
4. Face the camera in good light, then complete straight, right, left, up and down positions. Confirm each step requires stable framing and shows progress before capture.
5. Test no face, two faces, face too far/close, low/strong light, and a covered face. Confirm the guide blocks capture where its face/landmark/frame checks fail, and provides clear guidance.
6. Complete all five steps, inspect the profile reference and captures, retake once, then cancel. Confirm canceled images are not submitted and are cleared from the UI.
7. Submit without checking consent; it must not proceed. Accept the notice and submit. Check that the response is no-store and the browser's Storage panel contains no image, token or employee data in localStorage/IndexedDB.
8. Submit the same enrollment twice quickly; confirm the client busy state and the database unique active-enrollment key prevents duplicate pending requests.

### Verification and approval

1. With no verification provider and `HRMS_FACE_MANUAL_REVIEW_ENABLED=false`, submit five captures. Confirm status is `PENDING_VERIFICATION`, both checks are `UNAVAILABLE`, and Approve is unavailable/rejected by the API.
2. Test a matching face, another person's face, failed matching, unavailable matching, spoof/replay, and unavailable liveness only after a reviewed server provider has been integrated. Verify scores are computed server-side, thresholds are read from configuration, failures never silently approve, and MediaPipe-only results cannot pass either check.
3. Test client tampering by sending fabricated status/provider/score fields. The API ignores them; its status and scores are derived by server code.
4. Only for an explicitly approved human review process, set `HRMS_FACE_MANUAL_REVIEW_ENABLED=true`, restart the server, and submit again. Confirm `PENDING_APPROVAL` requires consent and complete captures; review the profile reference and all five images, then approve or reject with a reason.
5. Confirm approval stores a single active approved key. Try approving a second request for the same employee; the API/database returns conflict.
6. Ask the employee to request re-enrollment. Confirm the current approved enrollment remains active until Super Admin reviews the request. Then request re-enrollment as admin; confirm the old approved enrollment becomes unusable.
7. Revoke an approved record with a reason; confirm the audit event, cleared active-enrollment key, and inability to use the enrollment for later attendance integration.
8. Verify the employee sees only their own statuses/history and no score, image storage ID, embedding or other employee's record.

### Security, audit and retention

1. Inspect the enrollment records: provider asset IDs must not be present in employee API responses or page markup; files in Cloudinary must be authenticated private raw assets, not public images.
2. Confirm ciphertext stored in Cloudinary does not begin with JPEG/PNG/WebP bytes; confirm only the server can decrypt with `HRMS_BIOMETRIC_ENCRYPTION_KEY`.
3. Attempt direct capture and reference-photo requests without a session, as an employee, with an altered capture ID, and as a different employee. Access must fail; only Super Admin may view captures. Successful evidence views create audit events.
4. Confirm all image/API responses use `private, no-store`; service worker cache never contains them.
5. Review audit history for submission, evidence views, approval/rejection reason, re-enrollment request, revocation and deletion. Existing audit entries remain after raw images are deleted.
6. Set a short retention in a non-production environment, submit an enrollment, advance or adjust the test record's `retentionUntil`, and call the retention endpoint as Super Admin or with the server-only scheduler secret. Confirm expired images are deleted and later evidence requests return 404.
7. Call the retention endpoint without an authorized session/secret and confirm denial. Verify raw files are not served by Cloudinary public URLs.

## Chapter 6 boundary

This chapter does not create check-in/out records, attendance events, GPS checks, deductions, payroll or background captures. It does not implement the future 11:00 AM start, 11:30 AM inclusive grace, 8:00 PM end or per-minute late deductions.

## Known limitations

- No production face-matching or liveness provider is configured. Enrollment remains pending unless the business explicitly enables manual review. A production attendance integration must verify the currently linked approved enrollment and active employee status server-side.
- Browser landmark/pose and lighting checks are guidance and can be bypassed by a modified client; they are not liveness protection. Admin visual review is not a substitute for calibrated independent testing if this determines pay, discipline or access.
- MediaPipe's pinned runtime/model are downloaded on demand from public CDNs; offline face enrollment is intentionally unavailable. Review CDN availability, policy and model pinning before production rollout.
- Existing HRMS profile photos remain in the existing authenticated Cloudinary document store. New enrollment captures are additionally application-encrypted. This chapter does not migrate or re-encrypt historical profile documents.
- Raw-image cleanup requires a daily scheduler call. Until the scheduler is configured, images are hidden after expiry but the encrypted Cloudinary objects may remain stored.
- No cross-device/browser automated tests or real identity/liveness service tests were run in this workspace.
