"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";
import {
  createLocalFaceLandmarker,
  type LocalFaceLandmarker,
} from "@/lib/hrms/mediapipe-client";
import {
  FACE_ENROLLMENT_FORM_HEADERS,
  manuallyApprovedCheckLabels,
} from "@/lib/hrms/face-enrollment-policy";

type Capture = { file: File; previewUrl: string };
type Enrollment = {
  id: string;
  status: string;
  verificationStatus: string;
  livenessStatus: string;
  submittedAt: string | null;
  reenrollmentRequestedAt: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  audit: { action: string; reason: string | null; createdAt: string }[];
};

function statusLabel(status: string) {
  return status
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/^./, (letter) => letter.toUpperCase());
}

export default function FaceEnrollmentWizard({
  profilePhotoUrl,
}: {
  profilePhotoUrl: string | null;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraGenerationRef = useRef(0);
  const landmarkerRef = useRef<LocalFaceLandmarker | null>(null);
  const frameRef = useRef<number | null>(null);
  const cameraStartingRef = useRef(false);
  const captureInFlightRef = useRef(false);
  const captureReadyRef = useRef(false);
  const stableSinceRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const lightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const capturedRef = useRef<Capture | null>(null);
  const [items, setItems] = useState<Enrollment[]>([]);
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [manualReviewEnabled, setManualReviewEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState(30);
  const [phase, setPhase] = useState<"idle" | "camera" | "preview" | "consent">(
    "idle",
  );
  const [capture, setCapture] = useState<Capture | null>(null);
  const [captureReady, setCaptureReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [blockReason, setBlockReason] = useState("");
  const [guide, setGuide] = useState(
    "Choose Start enrollment when you are ready. The camera will only start after you tap it.",
  );
  const [stableFrames, setStableFrames] = useState(0);
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState("");
  const consentAcceptedRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api.get("/api/hrms/me/face-enrollments", {
        headers: { "Cache-Control": "no-store" },
      });
      setItems(response.data.items);
      setManualReviewEnabled(response.data.manualReviewEnabled === true);
      setRetentionDays(response.data.retentionDays || 30);
      setBlockReason("");
    } catch (error) {
      const message = (
        error as {
          response?: { data?: { error?: string | { message?: string } } };
        }
      ).response?.data?.error;
      const text =
        typeof message === "string"
          ? message
          : message?.message || "Could not load face enrollment status.";
      const status = (error as { response?: { status?: number } }).response
        ?.status;
      if (status === 404 || status === 409) setBlockReason(text);
      else { setBlockReason(text); toast.error(text); }
    } finally {
      setStatusLoaded(true);
    }
  }, []);

  const stopCamera = useCallback(() => {
    cameraGenerationRef.current++;
    cameraStartingRef.current = false;
    captureInFlightRef.current = false;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
  }, []);

  useEffect(() => {
    void load();
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    if ("serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker
        .register("/sw.js", { scope: "/employee/hrms" })
        .catch(() => undefined);
    }
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      stopCamera();
      if (capturedRef.current)
        URL.revokeObjectURL(capturedRef.current.previewUrl);
    };
  }, [load, stopCamera]);

  const scanFrame = () => {
    const video = videoRef.current;
    const landmarker = landmarkerRef.current;
    if (!video || !landmarker || video.readyState < 2) {
      frameRef.current = requestAnimationFrame(scanFrame);
      return;
    }
    if (video.currentTime === lastVideoTimeRef.current) {
      frameRef.current = requestAnimationFrame(scanFrame);
      return;
    }
    lastVideoTimeRef.current = video.currentTime;
    const resetReadiness = (message: string) => {
      stableSinceRef.current = null;
      captureReadyRef.current = false;
      setCaptureReady(false);
      setStableFrames(0);
      setGuide(message);
    };
    try {
      const result = landmarker.detectForVideo(video, performance.now());
      const faces = result.faceLandmarks || [];
      if (faces.length === 0) {
        resetReadiness(
          "No face detected. Keep your face straight towards the camera and move into the frame.",
        );
      } else if (faces.length > 1) {
        resetReadiness(
          "More than one face detected. Keep only yourself visible in the frame.",
        );
      } else {
        const points = faces[0];
        const xs = points.map((point) => point.x);
        const ys = points.map((point) => point.y);
        const width = Math.max(...xs) - Math.min(...xs);
        const height = Math.max(...ys) - Math.min(...ys);
        const keyPoints = [
          points[1],
          points[10],
          points[33],
          points[152],
          points[263],
        ];
        if (
          points.length < 300 ||
          keyPoints.some(
            (point) =>
              !point || !Number.isFinite(point.x) || !Number.isFinite(point.y),
          )
        ) {
          resetReadiness(
            "Keep your eyes, nose, and mouth visible. Move anything covering your face.",
          );
        } else if (width < 0.2 || height < 0.24) {
          resetReadiness("Move a little closer so your face is easy to see.");
        } else if (width > 0.78 || height > 0.84) {
          resetReadiness(
            "Move a little farther away so your whole face fits in the frame.",
          );
        } else {
          const lightCanvas =
            lightCanvasRef.current ||
            (lightCanvasRef.current = document.createElement("canvas"));
          lightCanvas.width = 16;
          lightCanvas.height = 16;
          const lightContext = lightCanvas.getContext("2d", {
            willReadFrequently: true,
          });
          lightContext?.drawImage(video, 0, 0, 16, 16);
          const pixels = lightContext?.getImageData(0, 0, 16, 16).data;
          let brightness = 0;
          if (pixels)
            for (let i = 0; i < pixels.length; i += 4)
              brightness +=
                (pixels[i] * 0.299 +
                  pixels[i + 1] * 0.587 +
                  pixels[i + 2] * 0.114) /
                (pixels.length / 4);
          if (brightness < 30 || brightness > 230) {
            resetReadiness(
              "Lighting is insufficient or too bright. Face a light source and avoid strong backlight.",
            );
          } else {
            const eyeLine = (points[33].y + points[263].y) / 2;
            const eyeDistance = Math.max(
              0.001,
              Math.abs(points[33].x - points[263].x),
            );
            const yaw =
              (points[1].x - (points[33].x + points[263].x) / 2) / eyeDistance;
            const pitch =
              (points[1].y - eyeLine) /
              Math.max(0.001, points[152].y - eyeLine);
            // Keep the existing Chapter 5 front-facing bounds.
            const facingForward =
              Math.abs(yaw) < 0.1 && pitch > 0.32 && pitch < 0.51;
            if (!facingForward) {
              resetReadiness("Keep your face straight towards the camera.");
            } else {
              const now = performance.now();
              if (stableSinceRef.current === null) stableSinceRef.current = now;
              const count = Math.min(
                100,
                Math.round(((now - stableSinceRef.current) / 850) * 100),
              );
              setStableFrames(count);
              if (count >= 100) {
                captureReadyRef.current = true;
                setCaptureReady(true);
                setGuide(
                  "Face is clear and front-facing. You can capture now.",
                );
              } else {
                captureReadyRef.current = false;
                setCaptureReady(false);
                setGuide("Keep still while we check the framing and lighting.");
              }
            }
          }
        }
      }
    } catch {
      setCameraError(
        "The face guide stopped unexpectedly. Retry the camera to continue.",
      );
      stopCamera();
      setPhase("idle");
      return;
    }
    frameRef.current = requestAnimationFrame(scanFrame);
  };

  const beginEnrollment = async () => {
    if (blockReason || cameraStartingRef.current) return;
    cameraStartingRef.current = true;
    const generation = ++cameraGenerationRef.current;
    setCameraError("");
    setCaptureReady(false);
    captureReadyRef.current = false;
    stableSinceRef.current = null;
    lastVideoTimeRef.current = -1;
    setStableFrames(0);
    setGuide("Requesting camera access…");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        "Camera access needs a supported browser on a secure connection. Open this page using HTTPS.",
      );
      cameraStartingRef.current = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (generation !== cameraGenerationRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        cameraStartingRef.current = false;
        return;
      }
      streamRef.current = stream;
      setPhase("camera");
      setGuide(
        "Loading the local face guide. This may take a moment the first time.",
      );
      const landmarker = await createLocalFaceLandmarker({
        outputFacialTransformationMatrixes: true,
      });
      if (generation !== cameraGenerationRef.current) {
        landmarker.close();
        return;
      }
      landmarkerRef.current = landmarker;
      if (!videoRef.current)
        throw new Error("Camera preview is unavailable. Please retry.");
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setGuide(
        "Keep your face straight towards the camera, inside the frame, and well lit. Keep only one face visible.",
      );
      cameraStartingRef.current = false;
      frameRef.current = requestAnimationFrame(scanFrame);
    } catch (error) {
      if (generation !== cameraGenerationRef.current) {
        cameraStartingRef.current = false;
        return;
      }
      stopCamera();
      setPhase("idle");
      cameraStartingRef.current = false;
      console.error("HRMS face-enrollment camera initialization failed", error);
      const name = (error as { name?: string }).name;
      const message =
        name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser settings, then retry."
          : name === "NotFoundError"
            ? "No camera was found on this device."
            : name === "NotReadableError"
              ? "The camera is busy in another app. Close that app and retry."
              : error instanceof Error
                ? error.message
                : "The camera could not start. Check your browser and retry.";
      setCameraError(message);
      setGuide("The camera did not start.");
    }
  };

  const capturePhoto = async () => {
    const video = videoRef.current;
    if (!video || !captureReadyRef.current || captureInFlightRef.current)
      return;
    captureInFlightRef.current = true;
    captureReadyRef.current = false;
    setCaptureReady(false);
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      captureInFlightRef.current = false;
      setGuide("The camera could not capture the photo. Please try again.");
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          captureInFlightRef.current = false;
          setGuide("The camera could not capture the photo. Please try again.");
          return;
        }
        const photo = {
          file: new File([blob], "front-facing.jpg", { type: "image/jpeg" }),
          previewUrl: URL.createObjectURL(blob),
        };
        if (capturedRef.current)
          URL.revokeObjectURL(capturedRef.current.previewUrl);
        capturedRef.current = photo;
        setCapture(photo);
        stopCamera();
        setPhase("preview");
        setGuide(
          "Review your front-facing photograph. Retake it if it is unclear.",
        );
      },
      "image/jpeg",
      0.9,
    );
  };

  const retake = () => {
    if (capturedRef.current)
      URL.revokeObjectURL(capturedRef.current.previewUrl);
    capturedRef.current = null;
    setCapture(null);
    setConsent(false);
    consentAcceptedRef.current = false;
    setConsentError("");
    setPhase("idle");
    void beginEnrollment();
  };

  const cancel = () => {
    stopCamera();
    if (capturedRef.current)
      URL.revokeObjectURL(capturedRef.current.previewUrl);
    capturedRef.current = null;
    setCapture(null);
    setConsent(false);
    consentAcceptedRef.current = false;
    setConsentError("");
    setPhase("idle");
    setCaptureReady(false);
    setCameraError("");
    setGuide("Enrollment cancelled. Your photograph has not been submitted.");
  };

  const submit = async () => {
    if (busy) return;
    if (!consentAcceptedRef.current) {
      setConsentError(
        "Please accept the face enrollment notice before submitting.",
      );
      return;
    }
    const currentCapture = capturedRef.current;
    if (!currentCapture) {
      toast.error(
        "Capture one clear front-facing photograph before submitting.",
      );
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.append("consent", String(consentAcceptedRef.current));
    form.append("capture", currentCapture.file, currentCapture.file.name);
    try {
      const response = await api.post("/api/hrms/me/face-enrollments", form, {
        headers: {
          ...FACE_ENROLLMENT_FORM_HEADERS,
          "Cache-Control": "no-store",
        },
      });
      toast.success(response.data.message || "Face enrollment submitted.");
      cancel();
      await load();
    } catch (error) {
      const message = (
        error as {
          response?: { data?: { error?: string | { message?: string } } };
        }
      ).response?.data?.error;
      toast.error(
        typeof message === "string"
          ? message
          : message?.message ||
              "Enrollment could not be submitted. Your photograph is still available to retry.",
      );
    } finally {
      setBusy(false);
    }
  };

  const requestReenrollment = async (enrollmentId: string) => {
    setBusy(true);
    try {
      const response = await api.post(
        "/api/hrms/me/face-enrollments/request-reenrollment",
        { enrollmentId },
      );
      toast.success(response.data.message || "Request sent to a Super Admin.");
      await load();
    } catch (error) {
      const message = (
        error as {
          response?: { data?: { error?: string | { message?: string } } };
        }
      ).response?.data?.error;
      toast.error(
        typeof message === "string"
          ? message
          : message?.message || "Could not request re-enrollment.",
      );
    } finally {
      setBusy(false);
    }
  };

  const latest = items[0];
  const approvedCheckLabels = latest
    ? manuallyApprovedCheckLabels(
        latest.status,
        latest.verificationStatus,
        latest.livenessStatus,
      )
    : null;
  const canStart =
    !latest ||
    ["REJECTED", "REVOKED", "RE_ENROLLMENT_REQUIRED"].includes(latest.status);

  if (!statusLoaded) return <section aria-live="polite" className="rounded-xl border bg-white p-5 text-sm text-slate-500">Checking face enrollment status…</section>;
  if (latest?.status === "APPROVED" && !latest.reenrollmentRequestedAt) return null;

  return (
    <section className="space-y-4 rounded-xl border bg-white p-5 shadow-sm">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[.14em] text-[#9a7547]">
          Face enrollment
        </p>
        <h2 className="mt-1 text-xl font-semibold">
          Attendance identity setup
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          This setup prepares your face enrollment for review. It does not
          record attendance.
        </p>
      </div>
      {latest && phase === "idle" && (
        <div className="rounded-lg border bg-slate-50 p-4">
          <p className="font-medium">Status: {statusLabel(latest.status)}</p>
          <p className="mt-1 text-sm text-slate-600">
            Identity check:{" "}
            {approvedCheckLabels?.identity ||
              statusLabel(latest.verificationStatus)}{" "}
            · Liveness check:{" "}
            {approvedCheckLabels?.liveness ||
              statusLabel(latest.livenessStatus)}
          </p>
          {latest.status === "PENDING_VERIFICATION" &&
            (latest.verificationStatus === "FAILED" ||
            latest.livenessStatus === "FAILED" ? (
              <p className="mt-2 text-sm text-amber-800">
                A provider check did not pass. This enrollment is not approved
                {manualReviewEnabled
                  ? " and is awaiting Super Admin review"
                  : "; contact a Super Admin"}
                .
              </p>
            ) : manualReviewEnabled ? (
              <p className="mt-2 text-sm text-amber-800">
                Automated checks are unavailable. This enrollment is awaiting
                Super Admin review and is not yet approved.
              </p>
            ) : (
              <p className="mt-2 text-sm text-amber-800">
                A face matching and live-person provider has not been
                configured. Your enrollment is not approved.
              </p>
            ))}
          {latest.status === "PENDING_APPROVAL" &&
            !manualReviewEnabled &&
            (latest.verificationStatus !== "PASSED" ||
              latest.livenessStatus !== "PASSED") && (
              <p className="mt-2 text-sm text-amber-800">
                The server has not enabled manual review. Approval remains
                blocked until the required provider checks pass.
              </p>
            )}
          {latest.rejectionReason && (
            <p className="mt-2 text-sm">Reason: {latest.rejectionReason}</p>
          )}
          {latest.revocationReason && (
            <p className="mt-2 text-sm">Reason: {latest.revocationReason}</p>
          )}
          {latest.reenrollmentRequestedAt && (
            <p className="mt-2 text-sm text-blue-800">
              Your re-enrollment request is awaiting Super Admin review.
            </p>
          )}
          {latest.status === "APPROVED" && !latest.reenrollmentRequestedAt && (
            <button
              disabled={busy}
              className="mt-3 rounded-lg border px-4 py-2 text-sm disabled:opacity-50"
              onClick={() => void requestReenrollment(latest.id)}
            >
              Request re-enrollment
            </button>
          )}
        </div>
      )}
      {phase === "idle" && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Enrollment uses one clear, front-facing photograph. Keep your face
            inside the frame, face the light, and make sure only you are
            visible. Your photograph is encrypted before private upload and will
            not be available offline.
          </p>
          {blockReason && (
            <div
              role="alert"
              className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"
            >
              {blockReason}
            </div>
          )}
          {cameraError && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
            >
              {cameraError}
            </div>
          )}
          {canStart && !blockReason && (
            <button
              disabled={busy}
              className="w-full rounded-lg bg-[#9D174D] px-5 py-3 font-semibold text-white disabled:opacity-50"
              onClick={() => void beginEnrollment()}
            >
              Start enrollment
            </button>
          )}
          {!canStart && latest?.status !== "APPROVED" && (
            <p className="text-sm text-slate-500">
              Your current enrollment needs review before you can submit another
              one.
            </p>
          )}
        </div>
      )}
      {phase === "camera" && (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-xl bg-slate-950">
            <video
              ref={videoRef}
              className="aspect-[3/4] w-full object-cover sm:aspect-video"
              playsInline
              muted
              aria-label="Camera preview"
            />
            <div className="pointer-events-none absolute inset-[12%] rounded-[45%] border-4 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,.22)]" />
          </div>
          <p
            aria-live="polite"
            className="min-h-12 text-center text-sm font-medium"
          >
            {guide}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-[#9a7547] transition-all"
              style={{ width: `${stableFrames}%` }}
            />
          </div>
          <button
            disabled={!captureReady}
            className="w-full rounded-lg bg-[#9D174D] px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => void capturePhoto()}
          >
            Capture
          </button>
          <button
            className="w-full rounded-lg border px-4 py-2"
            onClick={cancel}
          >
            Cancel enrollment
          </button>
        </div>
      )}
      {phase === "preview" && capture && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Review your single front-facing photograph before continuing.
          </p>
          <img
            src={capture.previewUrl}
            alt="Captured front-facing enrollment photograph"
            className="mx-auto max-h-[32rem] rounded-lg bg-slate-100 object-contain"
          />
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              disabled={busy}
              className="flex-1 rounded-lg border px-5 py-3"
              onClick={retake}
            >
              Retake
            </button>
            <button
              className="flex-1 rounded-lg bg-[#9D174D] px-5 py-3 font-semibold text-white"
              onClick={() => setPhase("consent")}
            >
              Continue
            </button>
            <button
              disabled={busy}
              className="rounded-lg border px-5 py-3"
              onClick={cancel}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {phase === "consent" && capture && (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Review the photograph and accept the notice before submitting it for
            Super Admin review.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <figure className="space-y-1">
              <img
                src={profilePhotoUrl || "/icons/employee-192.png"}
                alt="Your registered employee profile photo"
                className="aspect-square w-full rounded-lg bg-slate-100 object-cover"
              />
              <figcaption className="text-xs text-slate-600">
                Current profile photo reference
              </figcaption>
            </figure>
            <figure className="space-y-1">
              <img
                src={capture.previewUrl}
                alt="Captured front-facing enrollment photograph"
                className="aspect-square w-full rounded-lg bg-slate-100 object-cover"
              />
              <figcaption className="text-xs text-slate-600">
                Single front-facing enrollment photograph
              </figcaption>
            </figure>
          </div>
          <label className="flex gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => {
                consentAcceptedRef.current = event.target.checked;
                setConsent(event.target.checked);
                setConsentError("");
              }}
              className="mt-1 h-4 w-4"
            />
            <span>
              I consent to use my existing employee profile photo and this face
              photograph to prepare enrollment for future attendance identity
              checks. The photograph is encrypted at rest, visible only to
              authorized Super Admin reviewers, and deleted after{" "}
              {retentionDays} days. I can ask HR to revoke my enrollment. Face
              matching does not prove that I am a live person.
            </span>
          </label>
          {consentError && (
            <p role="alert" className="text-sm text-red-700">
              {consentError}
            </p>
          )}
          <p className="text-xs text-slate-500">
            MediaPipe guidance does not approve enrollment. The server keeps
            this enrollment unapproved unless configured identity and liveness
            checks pass, or an explicitly enabled Super Admin manual review
            approves it.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              disabled={busy}
              className="flex-1 rounded-lg bg-[#9D174D] px-5 py-3 font-semibold text-white disabled:opacity-50"
              onClick={() => void submit()}
            >
              {busy ? "Submitting…" : "Submit for review"}
            </button>
            <button
              disabled={busy}
              className="rounded-lg border px-5 py-3"
              onClick={() => setPhase("preview")}
            >
              Back
            </button>
            <button
              disabled={busy}
              className="rounded-lg border px-5 py-3"
              onClick={retake}
            >
              Retake
            </button>
            <button
              disabled={busy}
              className="rounded-lg border px-5 py-3"
              onClick={cancel}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <details className="rounded-lg border p-3">
        <summary className="cursor-pointer text-sm font-medium">
          Enrollment history
        </summary>
        {items.length ? (
          <ul className="mt-3 space-y-2">
            {items.map((item) => (
              <li key={item.id} className="border-t pt-2 text-sm">
                <span className="font-medium">{statusLabel(item.status)}</span>
                {item.submittedAt && (
                  <span className="ml-2 text-slate-500">
                    {new Date(item.submittedAt).toLocaleString()}
                  </span>
                )}
                {item.audit.map((event, index) => (
                  <p
                    key={`${event.action}-${index}`}
                    className="text-xs text-slate-500"
                  >
                    {statusLabel(event.action)} ·{" "}
                    {new Date(event.createdAt).toLocaleString()}
                    {event.reason ? ` · ${event.reason}` : ""}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-500">
            No enrollment history yet.
          </p>
        )}
      </details>
    </section>
  );
}
