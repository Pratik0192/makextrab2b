"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";

const STEPS = [
  { id: "STRAIGHT", title: "Look straight", help: "Look at the camera and keep your face inside the frame." },
  { id: "RIGHT", title: "Turn right", help: "Slowly turn your face to your right." },
  { id: "LEFT", title: "Turn left", help: "Slowly turn your face to your left." },
  { id: "UP", title: "Look up", help: "Gently tilt your face upwards." },
  { id: "DOWN", title: "Look down", help: "Gently tilt your face downwards." },
] as const;
type StepId = (typeof STEPS)[number]["id"];
type Capture = { file: File; previewUrl: string };
type Enrollment = { id: string; status: string; verificationStatus: string; livenessStatus: string; submittedAt: string | null; reenrollmentRequestedAt: string | null; reviewedAt: string | null; rejectionReason: string | null; revokedAt: string | null; revocationReason: string | null; audit: { action: string; reason: string | null; createdAt: string }[] };
type Point = { x: number; y: number };
type LandmarkResult = { faceLandmarks?: Point[][] };
type Landmarker = { detectForVideo(video: HTMLVideoElement, time: number): LandmarkResult; close(): void };
type MediaPipeModule = { FilesetResolver: { forVisionTasks(url: string): Promise<unknown> }; FaceLandmarker: { createFromOptions(files: unknown, options: Record<string, unknown>): Promise<Landmarker> } };
const MEDIAPIPE_VERSION = "0.10.22";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

function statusLabel(status: string) { return status.replaceAll("_", " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase()); }

export default function FaceEnrollmentWizard({ profilePhotoUrl }: { profilePhotoUrl: string | null }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraGenerationRef = useRef(0);
  const landmarkerRef = useRef<Landmarker | null>(null);
  const frameRef = useRef<number | null>(null);
  const cameraStartingRef = useRef(false);
  const stableSinceRef = useRef<number | null>(null);
  const lastVideoTimeRef = useRef(-1);
  const lightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const capturedRef = useRef<Partial<Record<StepId, Capture>>>({});
  const [items, setItems] = useState<Enrollment[]>([]);
  const [manualReviewEnabled, setManualReviewEnabled] = useState(false);
  const [retentionDays, setRetentionDays] = useState(30);
  const [phase, setPhase] = useState<"idle" | "camera" | "review">("idle");
  const [stepIndex, setStepIndex] = useState(0);
  const [captures, setCaptures] = useState<Partial<Record<StepId, Capture>>>({});
  const [cameraError, setCameraError] = useState("");
  const [blockReason, setBlockReason] = useState("");
  const [guide, setGuide] = useState("Choose Start enrollment when you are ready. The camera will only start after you tap it.");
  const [stableFrames, setStableFrames] = useState(0);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await api.get("/api/hrms/me/face-enrollments", { headers: { "Cache-Control": "no-store" } });
      setItems(response.data.items);
      setManualReviewEnabled(response.data.manualReviewEnabled === true);
      setRetentionDays(response.data.retentionDays || 30);
      setBlockReason("");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string | { message?: string } } } }).response?.data?.error;
      const text = typeof message === "string" ? message : message?.message || "Could not load face enrollment status.";
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 404 || status === 409) setBlockReason(text);
      else toast.error(text);
    }
  }, []);

  const stopCamera = useCallback(() => {
    cameraGenerationRef.current++;
    cameraStartingRef.current = false;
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
    if ("serviceWorker" in navigator && window.isSecureContext) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/employee/hrms" }).catch(() => undefined);
    }
    return () => {
      stopCamera();
      Object.values(capturedRef.current).forEach((capture) => capture && URL.revokeObjectURL(capture.previewUrl));
    };
  }, [load, stopCamera]);

  const beginEnrollment = async () => {
    if (blockReason) return;
    if (cameraStartingRef.current) return;
    cameraStartingRef.current = true;
    const generation = ++cameraGenerationRef.current;
    setCameraError("");
    setGuide("Requesting camera access…");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access needs a supported browser on a secure connection. Open this page in Chrome, Edge, Safari, or Firefox using HTTPS.");
      cameraStartingRef.current = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (generation !== cameraGenerationRef.current) { stream.getTracks().forEach((track) => track.stop()); cameraStartingRef.current = false; return; }
      streamRef.current = stream;
      setPhase("camera");
      setStepIndex(0);
      setGuide("Loading the face guide. Keep this page open and stay connected to the internet.");
      const importUrl = new Function("url", "return import(url)") as (url: string) => Promise<MediaPipeModule>;
      const vision = await importUrl(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`);
      if (generation !== cameraGenerationRef.current) return;
      const files = await vision.FilesetResolver.forVisionTasks(WASM_URL);
      let landmarker: Landmarker;
      try {
        landmarker = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" }, runningMode: "VIDEO", numFaces: 2, minFaceDetectionConfidence: 0.6, minFacePresenceConfidence: 0.6, minTrackingConfidence: 0.6, outputFacialTransformationMatrixes: true });
      } catch {
        landmarker = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" }, runningMode: "VIDEO", numFaces: 2, minFaceDetectionConfidence: 0.6, minFacePresenceConfidence: 0.6, minTrackingConfidence: 0.6, outputFacialTransformationMatrixes: true });
      }
      if (generation !== cameraGenerationRef.current) { landmarker.close(); return; }
      landmarkerRef.current = landmarker;
      if (!videoRef.current) throw new Error("Camera preview is unavailable. Please retry.");
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setGuide(STEPS[0].help);
      setStableFrames(0);
      stableSinceRef.current = null;
      cameraStartingRef.current = false;
      frameRef.current = requestAnimationFrame(scanFrame);
    } catch (error) {
      if (generation !== cameraGenerationRef.current) { cameraStartingRef.current = false; return; }
      stopCamera();
      setPhase("idle");
      cameraStartingRef.current = false;
      const name = (error as { name?: string }).name;
      const message = name === "NotAllowedError" ? "Camera permission was denied. Allow camera access in your browser settings, then retry." : name === "NotFoundError" ? "No camera was found on this device." : name === "NotReadableError" ? "The camera is busy in another app. Close that app and retry." : error instanceof Error ? error.message : "The camera could not start. Check your browser and retry.";
      setCameraError(message);
      setGuide("The camera did not start.");
    }
  };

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
    try {
      const result = landmarker.detectForVideo(video, performance.now());
      const faces = result.faceLandmarks || [];
      if (faces.length === 0) {
        setGuide("No face detected. Move into the frame and face the light.");
        stableSinceRef.current = null;
        setStableFrames(0);
      } else if (faces.length > 1) {
        setGuide("More than one face detected. Please make sure you are alone in the frame.");
        stableSinceRef.current = null;
        setStableFrames(0);
      } else {
        const points = faces[0];
        const xs = points.map((point) => point.x);
        const ys = points.map((point) => point.y);
        const width = Math.max(...xs) - Math.min(...xs);
        const height = Math.max(...ys) - Math.min(...ys);
        const keyPoints = [points[1], points[10], points[33], points[152], points[263]];
        if (points.length < 300 || keyPoints.some((point) => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
          setGuide("Keep your eyes, nose, and mouth visible. Move anything covering your face.");
          stableSinceRef.current = null;
          setStableFrames(0);
        } else if (width < 0.2 || height < 0.24) {
          setGuide("Move a little closer so your face is easy to see.");
          stableSinceRef.current = null;
          setStableFrames(0);
        } else if (width > 0.78 || height > 0.84) {
          setGuide("Move a little farther away so your whole face fits in the frame.");
          stableSinceRef.current = null;
          setStableFrames(0);
        } else {
          const lightCanvas = lightCanvasRef.current || (lightCanvasRef.current = document.createElement("canvas"));
          lightCanvas.width = 16; lightCanvas.height = 16;
          const lightContext = lightCanvas.getContext("2d", { willReadFrequently: true });
          lightContext?.drawImage(video, 0, 0, 16, 16);
          const pixels = lightContext?.getImageData(0, 0, 16, 16).data;
          let brightness = 0;
          if (pixels) for (let i = 0; i < pixels.length; i += 4) brightness += (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) / (pixels.length / 4);
          if (brightness < 30 || brightness > 230) {
            setGuide("The light is too low or too bright. Face a window or move away from strong light.");
            stableSinceRef.current = null;
            setStableFrames(0);
          } else {
            const eyeLine = (points[33].y + points[263].y) / 2;
            const eyeDistance = Math.max(0.001, Math.abs(points[33].x - points[263].x));
            const yaw = (points[1].x - (points[33].x + points[263].x) / 2) / eyeDistance;
            const pitch = (points[1].y - eyeLine) / Math.max(0.001, points[152].y - eyeLine);
            const step = STEPS[stepIndex];
            const inPosition = step.id === "STRAIGHT" ? Math.abs(yaw) < 0.1 && pitch > 0.32 && pitch < 0.51 : step.id === "RIGHT" ? yaw < -0.16 : step.id === "LEFT" ? yaw > 0.16 : step.id === "UP" ? pitch < 0.29 : pitch > 0.54;
            if (!inPosition) {
              setGuide(step.help);
              stableSinceRef.current = null;
              setStableFrames(0);
            } else {
              const now = performance.now();
              if (stableSinceRef.current === null) stableSinceRef.current = now;
              const count = Math.min(100, Math.round(((now - stableSinceRef.current) / 850) * 100));
              setStableFrames(count);
              setGuide(count >= 100 ? "Hold still… capturing now." : "Good. Hold still for a moment.");
              if (count >= 100) void captureCurrentStep(video);
            }
          }
        }
      }
    } catch {
      setCameraError("The face guide stopped unexpectedly. Retry the camera to continue.");
      stopCamera();
      setPhase("idle");
      return;
    }
    frameRef.current = requestAnimationFrame(scanFrame);
  };

  const captureCurrentStep = async (video: HTMLVideoElement) => {
    if (stableSinceRef.current === null) return;
    stableSinceRef.current = null;
    const step = STEPS[stepIndex];
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) { setGuide("The camera could not capture this position. Please retry."); return; }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) { setGuide("The camera could not capture this position. Please retry."); return; }
      const capture = { file: new File([blob], `${step.id.toLowerCase()}.jpg`, { type: "image/jpeg" }), previewUrl: URL.createObjectURL(blob) };
      capturedRef.current[step.id] = capture;
      setCaptures({ ...capturedRef.current });
      const next = stepIndex + 1;
      if (next >= STEPS.length) {
        stopCamera();
        setPhase("review");
        setGuide("All five positions are captured. Review them before submitting.");
      } else {
        setStepIndex(next);
        setStableFrames(0);
        setGuide(`${step.title} captured. ${STEPS[next].help}`);
      }
    }, "image/jpeg", 0.9);
  };

  const cancel = () => {
    stopCamera();
    Object.values(capturedRef.current).forEach((capture) => capture && URL.revokeObjectURL(capture.previewUrl));
    capturedRef.current = {};
    setCaptures({}); setConsent(false); setPhase("idle"); setCameraError(""); setStepIndex(0);
    setGuide("Enrollment cancelled. Your captures have not been submitted.");
  };

  const submit = async () => {
    if (busy || !consent || STEPS.some((step) => !captures[step.id])) return;
    setBusy(true);
    const form = new FormData();
    form.append("consent", "true");
    STEPS.forEach((step) => form.append(step.id, captures[step.id]!.file));
    try {
      const response = await api.post("/api/hrms/me/face-enrollments", form, { headers: { "Cache-Control": "no-store" } });
      toast.success(response.data.message || "Face enrollment submitted.");
      cancel();
      await load();
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string | { message?: string } } } }).response?.data?.error;
      toast.error(typeof message === "string" ? message : message?.message || "Enrollment could not be submitted. Your captures are still available to retry.");
    } finally { setBusy(false); }
  };

  const requestReenrollment = async (enrollmentId: string) => {
    setBusy(true);
    try {
      const response = await api.post("/api/hrms/me/face-enrollments/request-reenrollment", { enrollmentId });
      toast.success(response.data.message || "Request sent to a Super Admin.");
      await load();
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string | { message?: string } } } }).response?.data?.error;
      toast.error(typeof message === "string" ? message : message?.message || "Could not request re-enrollment.");
    } finally { setBusy(false); }
  };

  const latest = items[0];
  const canStart = !latest || ["REJECTED", "REVOKED", "RE_ENROLLMENT_REQUIRED"].includes(latest.status);
  const currentStep = STEPS[stepIndex];

  return <section className="space-y-4 rounded-xl border bg-white p-5 shadow-sm">
    <div><p className="text-xs font-semibold uppercase tracking-[.14em] text-[#9a7547]">Face enrollment</p><h2 className="mt-1 text-xl font-semibold">Attendance identity setup</h2><p className="mt-1 text-sm text-slate-600">This setup prepares your face enrollment for review. It does not record attendance.</p></div>
    {latest && phase === "idle" && <div className="rounded-lg border bg-slate-50 p-4"><p className="font-medium">Status: {statusLabel(latest.status)}</p><p className="mt-1 text-sm text-slate-600">Identity check: {statusLabel(latest.verificationStatus)} · Liveness check: {statusLabel(latest.livenessStatus)}</p>{latest.status === "PENDING_VERIFICATION" && (latest.verificationStatus === "FAILED" || latest.livenessStatus === "FAILED" ? <p className="mt-2 text-sm text-amber-800">One or more verification checks did not pass. Your enrollment is not approved; contact a Super Admin.</p> : <p className="mt-2 text-sm text-amber-800">A face matching and live-person provider has not been configured. Your enrollment is not approved.</p>)}{latest.status === "PENDING_APPROVAL" && !manualReviewEnabled && <p className="mt-2 text-sm text-amber-800">The server has not enabled manual review. Approval remains blocked until a verification provider is configured.</p>}{latest.rejectionReason && <p className="mt-2 text-sm">Reason: {latest.rejectionReason}</p>}{latest.revocationReason && <p className="mt-2 text-sm">Reason: {latest.revocationReason}</p>}{latest.reenrollmentRequestedAt && <p className="mt-2 text-sm text-blue-800">Your re-enrollment request is awaiting Super Admin review.</p>}{latest.status === "APPROVED" && !latest.reenrollmentRequestedAt && <button disabled={busy} className="mt-3 rounded-lg border px-4 py-2 text-sm disabled:opacity-50" onClick={() => void requestReenrollment(latest.id)}>Request re-enrollment</button>}</div>}
    {phase === "idle" && <div className="space-y-3"><p className="text-sm text-slate-600">We will guide you through five camera positions. Good lighting and a clear view of your face help the capture. Your captures are encrypted before private upload and will not be available offline.</p>{blockReason && <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{blockReason}</div>}{cameraError && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{cameraError}</div>}{canStart && !blockReason && <button disabled={busy} className="w-full rounded-lg bg-[#572b30] px-5 py-3 font-semibold text-white disabled:opacity-50" onClick={() => void beginEnrollment()}>Start enrollment</button>}{!canStart && latest?.status !== "APPROVED" && <p className="text-sm text-slate-500">Your current enrollment needs review before you can submit another one.</p>}</div>}
    {phase === "camera" && <div className="space-y-3"><div className="relative overflow-hidden rounded-xl bg-slate-950"><video ref={videoRef} className="aspect-[3/4] w-full object-cover sm:aspect-video" playsInline muted aria-label="Camera preview"/><div className="pointer-events-none absolute inset-[12%] rounded-[45%] border-4 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,.22)]"/><div className="absolute inset-x-3 top-3 flex justify-between text-xs font-semibold text-white"><span>{currentStep.title}</span><span>{stepIndex + 1} / {STEPS.length}</span></div></div><p aria-live="polite" className="min-h-12 text-center text-sm font-medium">{guide}</p><div className="h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-[#9a7547] transition-all" style={{ width: `${(stepIndex / STEPS.length) * 100 + stableFrames / STEPS.length}%` }}/></div><button className="w-full rounded-lg border px-4 py-2" onClick={cancel}>Cancel enrollment</button></div>}
    {phase === "review" && <div className="space-y-4"><p className="text-sm text-slate-600">Review your profile photo and the five captures. If anything looks unclear, retake the enrollment.</p><div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><figure className="space-y-1"><img src={profilePhotoUrl || "/icons/employee-192.png"} alt="Your registered employee profile photo" className="aspect-square w-full rounded-lg bg-slate-100 object-cover"/><figcaption className="text-xs text-slate-600">Profile photo reference</figcaption></figure>{STEPS.map((step) => <figure key={step.id} className="space-y-1"><img src={captures[step.id]?.previewUrl} alt={`Face capture: ${step.title}`} className="aspect-square w-full rounded-lg bg-slate-100 object-cover"/><figcaption className="text-xs text-slate-600">{step.title} · Captured</figcaption></figure>)}</div><label className="flex gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-950"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1 h-4 w-4"/><span>I consent to use my existing employee profile photo and these five face images to prepare enrollment for future attendance identity checks. Captures are encrypted at rest, visible only to authorized Super Admin reviewers, and deleted after {retentionDays} days. I can ask HR to revoke my enrollment. Guided movement alone does not verify who I am or prove that I am a live person.</span></label><p className="text-xs text-slate-500">The system cannot approve enrollment from MediaPipe results. The server keeps it unapproved unless configured identity and liveness checks pass, or an explicitly enabled Super Admin manual review approves it.</p><div className="flex flex-col gap-2 sm:flex-row"><button disabled={!consent || busy} className="flex-1 rounded-lg bg-[#572b30] px-5 py-3 font-semibold text-white disabled:opacity-50" onClick={() => void submit()}>{busy ? "Submitting…" : "Submit for review"}</button><button disabled={busy} className="rounded-lg border px-5 py-3" onClick={() => { cancel(); void beginEnrollment(); }}>Retake enrollment</button><button disabled={busy} className="rounded-lg border px-5 py-3" onClick={cancel}>Cancel</button></div></div>}
    <details className="rounded-lg border p-3"><summary className="cursor-pointer text-sm font-medium">Enrollment history</summary>{items.length ? <ul className="mt-3 space-y-2">{items.map((item) => <li key={item.id} className="border-t pt-2 text-sm"><span className="font-medium">{statusLabel(item.status)}</span>{item.submittedAt && <span className="ml-2 text-slate-500">{new Date(item.submittedAt).toLocaleString()}</span>}{item.audit.map((event, index) => <p key={`${event.action}-${index}`} className="text-xs text-slate-500">{statusLabel(event.action)} · {new Date(event.createdAt).toLocaleString()}{event.reason ? ` · ${event.reason}` : ""}</p>)}</li>)}</ul> : <p className="mt-2 text-sm text-slate-500">No enrollment history yet.</p>}</details>
  </section>;
}
