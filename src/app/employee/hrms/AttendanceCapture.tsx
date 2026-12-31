"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import api from "@/lib/axios";
import {
  createLocalFaceLandmarker,
  type LocalFaceLandmarker,
} from "@/lib/hrms/mediapipe-client";
import { ATTENDANCE_FORM_HEADERS } from "@/lib/hrms/attendance-policy";
import { formatLateDuration } from "@/lib/hrms/schedule";
import { CalendarDays, RefreshCw } from "lucide-react";

type Point = { x: number; y: number };
type Landmarker = LocalFaceLandmarker;
type Attendance = {
  attendanceDate: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  lateMinutes: number;
  status: string;
  policyVersion?: string | null;
  checkoutSource?: string | null;
};
type Correction = {
  id: string;
  attendanceDate: string;
  reason: string;
  status: string;
  createdAt: string;
  reviewRemarks: string | null;
};
type AttendanceEligibility = {
  status: "AVAILABLE" | "WEEKLY_OFF" | "APPROVED_FULL_DAY_LEAVE" | "UNAVAILABLE";
  message: string | null;
  leaveTypeName: string | null;
  leaveIsPaid: boolean | null;
  halfDayLeave: boolean;
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const day = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function isMobileViewport() {
  return (
    window.matchMedia("(max-width: 767px)").matches ||
    window.matchMedia("(pointer: coarse)").matches
  );
}

function cameraConstraints(): MediaTrackConstraints {
  const mobile = isMobileViewport();
  const portrait = mobile && window.innerHeight > window.innerWidth;
  if (portrait) {
    return {
      facingMode: "user",
      width: { ideal: 720 },
      height: { ideal: 1280 },
      aspectRatio: { ideal: 9 / 16 },
    };
  }
  return {
    facingMode: "user",
    width: { ideal: 1280 },
    height: { ideal: 720 },
    ...(mobile ? { aspectRatio: { ideal: 16 / 9 } } : {}),
  };
}

function capture(video: HTMLVideoElement): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob
          ? resolve(new File([blob], "attendance.jpg", { type: "image/jpeg" }))
          : reject(new Error("Camera capture failed.")),
      "image/jpeg",
      0.9,
    ),
  );
}

function validateGuidance(video: HTMLVideoElement, faces: Point[][]) {
  if (faces.length === 0)
    return "No face detected. Move into the frame and face the light.";
  if (faces.length > 1)
    return "More than one face detected. Please make sure you are alone in the frame.";
  const points = faces[0],
    xs = points.map((point) => point.x),
    ys = points.map((point) => point.y);
  const width = Math.max(...xs) - Math.min(...xs),
    height = Math.max(...ys) - Math.min(...ys);
  if (
    points.length < 300 ||
    [points[1], points[10], points[33], points[152], points[263]].some(
      (point) =>
        !point || !Number.isFinite(point.x) || !Number.isFinite(point.y),
    )
  )
    return "Keep your eyes, nose, and mouth visible.";
  if (width < 0.2 || height < 0.24)
    return "Move closer so your face is easy to see.";
  if (width > 0.78 || height > 0.84)
    return "Move farther away so your whole face fits in the frame.";
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2,
    centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  if (centerX < 0.25 || centerX > 0.75 || centerY < 0.2 || centerY > 0.8)
    return "Move your face to the centre of the frame.";
  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context?.drawImage(video, 0, 0, 16, 16);
  const pixels = context?.getImageData(0, 0, 16, 16).data;
  let brightness = 0;
  if (pixels)
    for (let i = 0; i < pixels.length; i += 4)
      brightness +=
        (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) /
        (pixels.length / 4);
  if (brightness < 30 || brightness > 230)
    return "The light is too low or too bright. Face a window or move away from strong light.";
  return null;
}

function errorMessage(error: unknown) {
  const response = (
    error as { response?: { data?: { error?: string | { message?: string } } } }
  )?.response;
  const value = response?.data?.error;
  return typeof value === "string"
    ? value
    : value?.message ||
        (error instanceof Error
          ? error.message
          : "Attendance action failed. Please try again.");
}

export default function AttendanceCapture() {
  const videoRef = useRef<HTMLVideoElement>(null),
    streamRef = useRef<MediaStream | null>(null),
    landmarkerRef = useRef<Landmarker | null>(null),
    busyRef = useRef(false);
  const [attendance, setAttendance] = useState<Attendance | null>(null),
    [history, setHistory] = useState<Attendance[]>([]);
  const [eligibility, setEligibility] = useState<AttendanceEligibility | null>(null),
    [eligibilityError, setEligibilityError] = useState("");
  const [scheduleDate, setScheduleDate] = useState(day());
  const observedCalendarDateRef = useRef(day());
  const scheduleDateRef = useRef(day());
  const eligibilityRefreshBusyRef = useRef(false);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [capturedFace, setCapturedFace] = useState<File | null>(null),
    [capturedFacePreview, setCapturedFacePreview] = useState<string | null>(
      null,
    );
  const [capturedDimensions, setCapturedDimensions] = useState({
    width: 1280,
    height: 720,
  });
  const previewUrlRef = useRef<string | null>(null);
  const [correctionMessage, setCorrectionMessage] = useState(""),
    [correctionBusy, setCorrectionBusy] = useState(false);
  const [phase, setPhase] = useState<"idle" | "camera" | "verifying">("idle"),
    [guide, setGuide] = useState("Open the camera when you are ready."),
    [error, setError] = useState("");
  const [portraitPreview, setPortraitPreview] = useState(false);
  const [landmarkerReady, setLandmarkerReady] = useState(false),
    [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const response = await api.get("/api/hrms/me/attendance", {
        headers: { "Cache-Control": "no-store" },
      });
      setAttendance(response.data.today);
      setHistory(response.data.history || []);
      const nextEligibility = response.data.eligibility as AttendanceEligibility | undefined;
      if (!nextEligibility || !["AVAILABLE", "WEEKLY_OFF", "APPROVED_FULL_DAY_LEAVE", "UNAVAILABLE"].includes(nextEligibility.status)) {
        throw new Error("Attendance eligibility could not be determined. Retry to check again.");
      }
      setEligibility(nextEligibility);
      setEligibilityError("");
      const nextScheduleDate = response.data.scheduleDate || day();
      setScheduleDate(nextScheduleDate);
      scheduleDateRef.current = nextScheduleDate;
      observedCalendarDateRef.current = day();
      setError("");
      void api
        .get("/api/hrms/me/attendance/corrections", {
          headers: { "Cache-Control": "no-store" },
        })
        .then((result) => setCorrections(result.data.items || []))
        .catch(() => undefined);
    } catch (e) {
      setEligibility(null);
      setEligibilityError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    const refreshEligibility = async () => {
      if (eligibilityRefreshBusyRef.current) return;
      eligibilityRefreshBusyRef.current = true;
      try {
        const response = await api.get("/api/hrms/me/attendance?eligibilityOnly=true", {
          headers: { "Cache-Control": "no-store" },
        });
        const nextEligibility = response.data.eligibility as AttendanceEligibility | undefined;
        if (!nextEligibility || !["AVAILABLE", "WEEKLY_OFF", "APPROVED_FULL_DAY_LEAVE", "UNAVAILABLE"].includes(nextEligibility.status)) {
          throw new Error("Attendance eligibility could not be determined. Retry to check again.");
        }
        setEligibility(nextEligibility);
        setEligibilityError("");
        const nextScheduleDate = response.data.scheduleDate || day();
        if (nextScheduleDate !== scheduleDateRef.current) {
          scheduleDateRef.current = nextScheduleDate;
          await load();
        } else {
          setScheduleDate(nextScheduleDate);
        }
      } catch (e) {
        setEligibility(null);
        setEligibilityError(errorMessage(e));
      } finally {
        eligibilityRefreshBusyRef.current = false;
      }
    };
    const refreshOnReturn = () => {
      if (document.visibilityState === "visible") void load();
    };
    const dateTimer = window.setInterval(() => {
      const currentDate = day();
      if (currentDate !== observedCalendarDateRef.current) {
        observedCalendarDateRef.current = currentDate;
        void load();
      } else if (document.visibilityState === "visible") {
        void refreshEligibility();
      }
    }, 60_000);
    const updatePreviewOrientation = () =>
      setPortraitPreview(
        isMobileViewport() && window.innerHeight > window.innerWidth,
      );
    updatePreviewOrientation();
    window.addEventListener("resize", updatePreviewOrientation);
    window.addEventListener("orientationchange", updatePreviewOrientation);
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      window.clearInterval(dateTimer);
      window.removeEventListener("resize", updatePreviewOrientation);
      window.removeEventListener("orientationchange", updatePreviewOrientation);
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
      void stopCamera();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (eligibility?.status === "AVAILABLE" || phase === "idle") return;
    void stopCamera();
    clearCapturedFace();
    setPhase("idle");
  }, [eligibility?.status, phase]);

  async function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    setLandmarkerReady(false);
  }

  async function startCamera() {
    if (loading || eligibilityError || eligibility?.status !== "AVAILABLE") return;
    setError("");
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
        throw new Error(
          "Camera access needs a supported browser on a secure connection. Open this page using HTTPS.",
        );
      setPhase("camera");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      const requested = cameraConstraints();
      let media: MediaStream;
      try {
        media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: requested,
        });
      } catch (constraintError) {
        const name = (constraintError as DOMException)?.name;
        if (
          name !== "OverconstrainedError" &&
          name !== "ConstraintNotSatisfiedError" &&
          name !== "TypeError"
        ) {
          throw constraintError;
        }
        media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "user" },
        });
      }
      streamRef.current = media;
      if (videoRef.current) {
        videoRef.current.srcObject = media;
        await videoRef.current.play();
      }
      landmarkerRef.current = await createLocalFaceLandmarker();
      setLandmarkerReady(true);
      setPhase("camera");
      setGuide(
        "Look at the camera. Keep only your face in the frame and use good lighting.",
      );
    } catch (error) {
      await stopCamera();
      setPhase("idle");
      const cameraError = error as DOMException;
      setError(
        cameraError?.name === "NotAllowedError" ||
          cameraError?.name === "PermissionDeniedError"
          ? "Camera permission is blocked. Allow camera access in your browser or device settings, then try again."
          : error instanceof Error
            ? error.message
            : "Camera or face guidance could not start. Check camera permission and retry.",
      );
    }
  }

  function clearCapturedFace() {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = null;
    setCapturedFacePreview(null);
    setCapturedFace(null);
    setCapturedDimensions({ width: 1280, height: 720 });
  }

  function retakeFace() {
    clearCapturedFace();
    setGuide(
      "Look at the camera. Keep only your face in the frame and use good lighting.",
    );
    setError("");
  }

  async function captureFace() {
    if (busyRef.current || loading || eligibilityError || eligibility?.status !== "AVAILABLE" || !videoRef.current || !landmarkerRef.current) return;
    setError("");
    try {
      const result = landmarkerRef.current.detectForVideo(
        videoRef.current,
        performance.now(),
      );
      const guidanceError = validateGuidance(
        videoRef.current,
        result.faceLandmarks || [],
      );
      if (guidanceError) {
        setGuide(guidanceError);
        setError(guidanceError);
        return;
      }
      setCapturedDimensions({
        width: videoRef.current.videoWidth || 1280,
        height: videoRef.current.videoHeight || 720,
      });
      const image = await capture(videoRef.current);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = URL.createObjectURL(image);
      setCapturedFacePreview(previewUrlRef.current);
      setCapturedFace(image);
      setGuide(
        "Review your face photo. Retake it if needed, or submit it for verification.",
      );
    } catch {
      setError("Camera capture failed. Please try again.");
    }
  }

  async function submit() {
    if (busyRef.current || !capturedFace || loading || eligibilityError || eligibility?.status !== "AVAILABLE") return;
    setError("");
    busyRef.current = true;
    setPhase("verifying");
    setGuide("Verifying your attendance...");
    const start = Date.now();
    try {
      const form = new FormData();
      form.append("faceImage", capturedFace, "attendance-face.jpg");
      form.append("idempotencyKey", crypto.randomUUID());
      const request = api.post(
        `/api/hrms/me/attendance/${attendance?.checkInAt ? "check-out" : "check-in"}`,
        form,
        {
          headers: { ...ATTENDANCE_FORM_HEADERS, "Cache-Control": "no-store" },
        },
      );
      const [response] = await Promise.all([
        request,
        wait(Math.max(0, 5000 - (Date.now() - start))),
      ]);
      setAttendance(response.data.item);
      setGuide("Attendance recorded successfully.");
      await load();
    } catch (e) {
      setError(errorMessage(e));
      setGuide("Please follow the guidance and try again.");
    } finally {
      await wait(Math.max(0, 5000 - (Date.now() - start)));
      await stopCamera();
      setPhase("idle");
      clearCapturedFace();
      busyRef.current = false;
    }
  }

  const isCheckedIn = Boolean(attendance?.checkInAt && !attendance.checkOutAt);
  const usesAutomaticCheckout = attendance?.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1";
  async function requestCorrection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (correctionBusy) return;
    setCorrectionBusy(true);
    setCorrectionMessage("");
    const formElement = event.currentTarget,
      form = new FormData(formElement),
      date = String(form.get("date")),
      reason = String(form.get("reason"));
    const localDateTime = (name: string) => {
      const value = String(form.get(name) || "");
      return value ? new Date(`${value}:00+05:30`).toISOString() : null;
    };
    try {
      await api.post("/api/hrms/me/attendance/corrections", {
        date,
        reason,
        checkInAt: localDateTime("checkInAt"),
        checkOutAt: localDateTime("checkOutAt"),
      });
      formElement.reset();
      setCorrectionMessage("Correction request sent for Super Admin review.");
      await load();
    } catch (e) {
      setCorrectionMessage(errorMessage(e));
    } finally {
      setCorrectionBusy(false);
    }
  }
  return (
    <section className="rounded-xl border bg-white p-5">
      <h2 className="text-lg font-semibold">Attendance</h2>
      <p className="mt-1 text-sm text-slate-600">
        {new Intl.DateTimeFormat("en-IN", {
          dateStyle: "full",
          timeZone: "UTC",
        }).format(new Date(`${scheduleDate}T00:00:00.000Z`))}{" "}
        · {eligibility?.status === "WEEKLY_OFF" ? "weekly off" : eligibility?.status === "APPROVED_FULL_DAY_LEAVE" ? "approved leave" : eligibility?.status === "UNAVAILABLE" ? "schedule unavailable" : "scheduled workday"} · India time
      </p>
      {loading ? (
        <p role="status" className="mt-3 text-sm text-slate-500">Loading your attendance eligibility…</p>
      ) : (
        <div className="mt-3 rounded-lg bg-slate-50 p-4 text-sm">
          <p>
            <strong>Status:</strong>{" "}
            {eligibility?.status === "WEEKLY_OFF"
              ? "Weekly off"
              : eligibility?.status === "APPROVED_FULL_DAY_LEAVE"
                ? "On approved leave"
                : attendance
              ? attendance.checkOutAt
                ? "Checked out"
                : isCheckedIn
                  ? usesAutomaticCheckout ? "Checked in · automatic checkout scheduled" : "Checked in"
                  : attendance.status
              : "Not checked in"}
          </p>
          <p>
            <strong>Check-in:</strong>{" "}
            {attendance?.checkInAt
              ? new Date(attendance.checkInAt).toLocaleTimeString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })
              : "—"}{" "}
            {attendance?.lateMinutes
              ? `· Late by ${formatLateDuration(attendance.lateMinutes, "compact")}`
              : ""}
          </p>
          <p>
            <strong>Check-out:</strong>{" "}
            {attendance?.checkOutAt
              ? new Date(attendance.checkOutAt).toLocaleTimeString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })
              : "—"}
            {attendance?.checkoutSource === "SYSTEM_AUTO_CHECKOUT" ? " · System automatic checkout" : ""}
          </p>
        </div>
      )}
      {!loading && eligibilityError && (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span>Attendance eligibility could not be confirmed. {eligibilityError}</span>
          <button type="button" onClick={() => void load()} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100">
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}
      {!loading && !eligibilityError && eligibility?.status === "WEEKLY_OFF" && (
        <div role="status" className="mt-3 flex items-start gap-3 rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-sm text-indigo-900">
          <CalendarDays size={18} className="mt-0.5 shrink-0" />
          <p>{eligibility.message || "Today is your scheduled weekly off. Attendance is not required."}</p>
        </div>
      )}
      {!loading && !eligibilityError && eligibility?.status === "APPROVED_FULL_DAY_LEAVE" && (
        <div role="status" className="mt-3 flex items-start gap-3 rounded-lg border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">
          <CalendarDays size={18} className="mt-0.5 shrink-0" />
          <div>
            <p>{eligibility.message || "You are on approved leave today. No check-in is required."}</p>
            {eligibility.leaveTypeName && <p className="mt-1 text-xs text-sky-800">{eligibility.leaveTypeName}{eligibility.leaveIsPaid === null ? "" : eligibility.leaveIsPaid ? " · Paid leave" : " · Unpaid leave"}</p>}
          </div>
        </div>
      )}
      {!loading && !eligibilityError && eligibility?.status === "UNAVAILABLE" && (
        <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span>{eligibility.message || "Your attendance schedule could not be determined."}</span>
          <button type="button" onClick={() => void load()} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100"><RefreshCw size={14} /> Retry</button>
        </div>
      )}
      {!loading && !eligibilityError && eligibility?.status === "AVAILABLE" && eligibility.halfDayLeave && (
        <div role="status" className="mt-3 flex items-start gap-3 rounded-lg border border-sky-100 bg-sky-50 p-3 text-sm text-sky-900">
          <CalendarDays size={18} className="mt-0.5 shrink-0" />
          <p>Approved half-day leave{eligibility.leaveTypeName ? ` · ${eligibility.leaveTypeName}` : ""}. Your existing half-day attendance rules still apply.</p>
        </div>
      )}
      {error && (
        <p
          role="alert"
          className="mt-3 rounded bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {phase !== "idle" && eligibility?.status === "AVAILABLE" && !loading && !eligibilityError && (
        <div className="mt-4 space-y-3">
          {!capturedFace && (
            <div
              className={`mx-auto w-full min-w-0 overflow-hidden rounded-xl border-8 border-[#9D174D] bg-black shadow-[0_0_12px_rgba(59,130,246,0.25)] ${
                portraitPreview
                  ? "aspect-[3/4] max-h-[70svh]"
                  : "aspect-video max-h-80"
              }`}
            >
              <video
                ref={videoRef}
                playsInline
                muted
                className="h-full w-full object-contain"
              />
            </div>
          )}
          {capturedFacePreview && (
            <Image
              src={capturedFacePreview}
              alt="Captured attendance face photo"
              width={capturedDimensions.width}
              height={capturedDimensions.height}
              unoptimized
              className="mx-auto max-h-80 w-full rounded-lg bg-black object-contain"
            />
          )}
          <p aria-live="polite" className="text-center text-sm font-medium">
            {phase === "verifying"
              ? "Verifying your attendance..."
              : landmarkerReady
                ? guide
                : "Starting face guidance…"}
          </p>
          {phase === "camera" &&
            (capturedFace ? (
              <div className="space-y-2">
                <button
                  disabled={!landmarkerReady}
                  onClick={retakeFace}
                  className="w-full rounded-lg border px-5 py-3 font-semibold disabled:opacity-50"
                >
                  Retake face photo
                </button>
                <button
                  onClick={() => void submit()}
                  className="w-full rounded-lg bg-[#9D174D] px-5 py-3 font-semibold text-white"
                >
                  Verify &amp; {isCheckedIn ? "Check Out" : "Check In"}
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  disabled={!landmarkerReady}
                  onClick={() => void captureFace()}
                  className="w-full rounded-lg bg-[#9D174D] px-5 py-3 font-semibold text-white disabled:opacity-50"
                >
                  Capture face photo
                </button>
                <button
                  onClick={() => {
                    void stopCamera();
                    setPhase("idle");
                    setGuide("Open the camera when you are ready.");
                  }}
                  className="w-full rounded-lg border px-5 py-3 font-semibold"
                >
                  Close camera
                </button>
              </div>
            ))}
        </div>
      )}
      {phase === "idle" && eligibility?.status === "AVAILABLE" && !loading && !eligibilityError && !attendance?.checkOutAt && !usesAutomaticCheckout && (
        <button
          disabled={loading}
          onClick={() => void startCamera()}
          className="mt-4 min-h-12 w-full rounded-lg bg-[#9D174D] px-5 py-3 font-semibold text-white disabled:opacity-50"
        >
          {isCheckedIn ? "Check Out" : "Check In"}
        </button>
      )}
      {phase === "idle" && eligibility?.status === "AVAILABLE" && isCheckedIn && usesAutomaticCheckout && (
        <p className="mt-4 rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
          You are checked in. The system will close this attendance at the scheduled shift end; no checkout action is needed.
        </p>
      )}
      {phase === "idle" && attendance?.checkOutAt && (
        <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">
          Attendance for today is complete.
        </p>
      )}
      {history.length > 0 && (
        <div className="mt-5">
          <h3 className="font-medium">Recent attendance</h3>
          <ul className="mt-2 divide-y">
            {history.map((row) => (
              <li
                key={row.attendanceDate}
                className="flex flex-wrap justify-between gap-2 py-2 text-sm"
              >
                <span>
                  {new Date(row.attendanceDate).toLocaleDateString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </span>
                <span>
                  {row.status}
                  {row.lateMinutes ? ` · ${formatLateDuration(row.lateMinutes, "compact")} late` : ""}
                </span>
                <span>
                  {row.checkInAt
                    ? new Date(row.checkInAt).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })
                    : "—"}{" "}
                  –{" "}
                  {row.checkOutAt
                    ? new Date(row.checkOutAt).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })
                    : "—"}
                  {row.checkoutSource === "SYSTEM_AUTO_CHECKOUT" ? " · System automatic checkout" : row.checkOutAt && !row.checkoutSource ? " · Historical checkout" : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <details className="mt-5 rounded-lg border p-4">
        <summary className="cursor-pointer font-medium">
          Request an attendance correction
        </summary>
        <form
          onSubmit={(event) => void requestCorrection(event)}
          className="mt-3 grid gap-3 sm:grid-cols-2"
        >
          <label className="text-sm">
            Attendance date
            <input
              name="date"
              type="date"
              required
              max={day()}
              className="mt-1 block w-full rounded border px-3 py-2"
            />
          </label>
          <label className="text-sm">
            Requested check-in (India time)
            <input
              name="checkInAt"
              type="datetime-local"
              className="mt-1 block w-full rounded border px-3 py-2"
            />
          </label>
          <label className="text-sm">
            Requested check-out (India time)
            <input
              name="checkOutAt"
              type="datetime-local"
              className="mt-1 block w-full rounded border px-3 py-2"
            />
          </label>
          <label className="text-sm sm:col-span-2">
            Reason
            <textarea
              name="reason"
              minLength={5}
              maxLength={1000}
              required
              className="mt-1 block w-full rounded border px-3 py-2"
            />
          </label>
          <button
            disabled={correctionBusy}
            className="rounded border px-4 py-2 text-sm disabled:opacity-50 sm:col-span-2"
          >
            {correctionBusy ? "Sending…" : "Submit for review"}
          </button>
          {correctionMessage && (
            <p className="text-sm sm:col-span-2">{correctionMessage}</p>
          )}
        </form>
        {corrections.length > 0 && (
          <ul className="mt-3 divide-y">
            {corrections.map((item) => (
              <li key={item.id} className="py-2 text-sm">
                {item.attendanceDate.slice(0, 10)} · {item.status} ·{" "}
                {item.reason}
                {item.reviewRemarks ? ` · ${item.reviewRemarks}` : ""}
              </li>
            ))}
          </ul>
        )}
      </details>
    </section>
  );
}
