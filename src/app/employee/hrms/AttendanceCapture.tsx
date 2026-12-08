"use client";

import { useEffect, useRef, useState } from "react";
import api from "@/lib/axios";

type Point = { x: number; y: number };
type Landmarker = { detectForVideo(video: HTMLVideoElement, time: number): { faceLandmarks?: Point[][] }; close(): void };
type Attendance = { attendanceDate: string; checkInAt: string | null; checkOutAt: string | null; lateMinutes: number; status: string };
type Correction = { id: string; attendanceDate: string; reason: string; status: string; createdAt: string; reviewRemarks: string | null };
const VERSION = "0.10.22";
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const day = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function capture(video: HTMLVideoElement): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(new File([blob], "attendance.jpg", { type: "image/jpeg" })) : reject(new Error("Camera capture failed.")), "image/jpeg", 0.9));
}

function validateGuidance(video: HTMLVideoElement, faces: Point[][]) {
  if (faces.length === 0) return "No face detected. Move into the frame and face the light.";
  if (faces.length > 1) return "More than one face detected. Please make sure you are alone in the frame.";
  const points = faces[0], xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  const width = Math.max(...xs) - Math.min(...xs), height = Math.max(...ys) - Math.min(...ys);
  if (points.length < 300 || [points[1], points[10], points[33], points[152], points[263]].some((point) => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) return "Keep your eyes, nose, and mouth visible.";
  if (width < 0.2 || height < 0.24) return "Move closer so your face is easy to see.";
  if (width > 0.78 || height > 0.84) return "Move farther away so your whole face fits in the frame.";
  const centerX = (Math.min(...xs) + Math.max(...xs)) / 2, centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  if (centerX < 0.25 || centerX > 0.75 || centerY < 0.2 || centerY > 0.8) return "Move your face to the centre of the frame.";
  const canvas = document.createElement("canvas"); canvas.width = 16; canvas.height = 16;
  const context = canvas.getContext("2d", { willReadFrequently: true }); context?.drawImage(video, 0, 0, 16, 16);
  const pixels = context?.getImageData(0, 0, 16, 16).data; let brightness = 0;
  if (pixels) for (let i = 0; i < pixels.length; i += 4) brightness += (pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114) / (pixels.length / 4);
  if (brightness < 30 || brightness > 230) return "The light is too low or too bright. Face a window or move away from strong light.";
  return null;
}

function errorMessage(error: unknown) {
  const response = (error as { response?: { data?: { error?: string | { message?: string } } } })?.response;
  const value = response?.data?.error;
  return typeof value === "string" ? value : value?.message || (error instanceof Error ? error.message : "Attendance action failed. Please try again.");
}

export default function AttendanceCapture() {
  const videoRef = useRef<HTMLVideoElement>(null), streamRef = useRef<MediaStream | null>(null), landmarkerRef = useRef<Landmarker | null>(null), busyRef = useRef(false);
  const [attendance, setAttendance] = useState<Attendance | null>(null), [history, setHistory] = useState<Attendance[]>([]);
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [capturedFace, setCapturedFace] = useState<File | null>(null);
  const [correctionMessage, setCorrectionMessage] = useState(""), [correctionBusy, setCorrectionBusy] = useState(false);
  const [phase, setPhase] = useState<"idle" | "camera" | "verifying">("idle"), [guide, setGuide] = useState("Open the camera when you are ready."), [error, setError] = useState("");
  const [landmarkerReady, setLandmarkerReady] = useState(false), [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try { const response = await api.get("/api/hrms/me/attendance", { headers: { "Cache-Control": "no-store" } }); setAttendance(response.data.today); setHistory(response.data.history || []); setError(""); void api.get("/api/hrms/me/attendance/corrections", { headers: { "Cache-Control": "no-store" } }).then((result) => setCorrections(result.data.items || [])).catch(() => undefined); }
    catch (e) { setError(errorMessage(e)); } finally { setLoading(false); }
  }
  useEffect(() => { void load(); return () => { void stopCamera(); }; }, []);

  async function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    landmarkerRef.current?.close(); landmarkerRef.current = null; setLandmarkerReady(false);
  }

  async function startCamera() {
    setError("");
    try {
      setPhase("camera");
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const media = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } } });
      streamRef.current = media;
      if (videoRef.current) { videoRef.current.srcObject = media; await videoRef.current.play(); }
      const importUrl = new Function("url", "return import(url)") as (url: string) => Promise<{ FilesetResolver: { forVisionTasks(url: string): Promise<unknown> }; FaceLandmarker: { createFromOptions(files: unknown, options: Record<string, unknown>): Promise<Landmarker> } }>;
      const vision = await importUrl(`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/vision_bundle.mjs`);
      const files = await vision.FilesetResolver.forVisionTasks(WASM);
      try { landmarkerRef.current = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: "GPU" }, runningMode: "VIDEO", numFaces: 2, minFaceDetectionConfidence: 0.6, minFacePresenceConfidence: 0.6, minTrackingConfidence: 0.6 }); }
      catch { landmarkerRef.current = await vision.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: "CPU" }, runningMode: "VIDEO", numFaces: 2, minFaceDetectionConfidence: 0.6, minFacePresenceConfidence: 0.6, minTrackingConfidence: 0.6 }); }
      setLandmarkerReady(true); setPhase("camera"); setGuide("Look at the camera. Keep only your face in the frame and use good lighting.");
    } catch { await stopCamera(); setPhase("idle"); setError("Camera or face guidance could not start. Check camera permission and try again."); }
  }

  async function submit() {
    if (busyRef.current || !videoRef.current || !landmarkerRef.current) return;
    setError("");
    if (!capturedFace) {
      try {
        const result = landmarkerRef.current.detectForVideo(videoRef.current, performance.now());
        const guidanceError = validateGuidance(videoRef.current, result.faceLandmarks || []);
        if (guidanceError) { setGuide(guidanceError); setError(guidanceError); return; }
        setCapturedFace(await capture(videoRef.current)); setGuide("Face photo captured. Now point the camera toward the office background and capture it separately.");
      }
      catch { setError("Camera capture failed. Please try again."); }
      return;
    }
    busyRef.current = true; setPhase("verifying"); setGuide("Verifying your attendance...");
    const start = Date.now();
    try {
      const backgroundImage = await capture(videoRef.current);
      const form = new FormData(); form.set("faceImage", capturedFace); form.set("backgroundImage", backgroundImage); form.set("idempotencyKey", crypto.randomUUID());
      const request = api.post(`/api/hrms/me/attendance/${attendance?.checkInAt ? "check-out" : "check-in"}`, form, { headers: { "Cache-Control": "no-store" } });
      const [response] = await Promise.all([request, wait(Math.max(0, 5000 - (Date.now() - start)))]);
      setAttendance(response.data.item); setGuide("Attendance recorded successfully."); await load();
    } catch (e) { setError(errorMessage(e)); setGuide("Please follow the guidance and try again."); }
    finally { await wait(Math.max(0, 5000 - (Date.now() - start))); await stopCamera(); setPhase("idle"); setCapturedFace(null); busyRef.current = false; }
  }

  const isCheckedIn = Boolean(attendance?.checkInAt && !attendance.checkOutAt);
  async function requestCorrection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (correctionBusy) return; setCorrectionBusy(true); setCorrectionMessage("");
    const formElement = event.currentTarget, form = new FormData(formElement), date = String(form.get("date")), reason = String(form.get("reason"));
    const localDateTime = (name: string) => { const value = String(form.get(name) || ""); return value ? new Date(`${value}:00+05:30`).toISOString() : null; };
    try { await api.post("/api/hrms/me/attendance/corrections", { date, reason, checkInAt: localDateTime("checkInAt"), checkOutAt: localDateTime("checkOutAt") }); formElement.reset(); setCorrectionMessage("Correction request sent for Super Admin review."); await load(); }
    catch (e) { setCorrectionMessage(errorMessage(e)); } finally { setCorrectionBusy(false); }
  }
  return <section className="rounded-xl border bg-white p-5">
    <h2 className="text-lg font-semibold">Attendance</h2>
    <p className="mt-1 text-sm text-slate-600">{new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "Asia/Kolkata" }).format(new Date())} · India time</p>
    {loading ? <p className="mt-3 text-sm text-slate-500">Loading your attendance…</p> : <div className="mt-3 rounded-lg bg-slate-50 p-4 text-sm"><p><strong>Status:</strong> {attendance ? attendance.checkOutAt ? "Checked out" : isCheckedIn ? "Checked in" : attendance.status : "Not checked in"}</p><p><strong>Check-in:</strong> {attendance?.checkInAt ? new Date(attendance.checkInAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"} {attendance?.lateMinutes ? `· ${attendance.lateMinutes} late minute(s)` : ""}</p><p><strong>Check-out:</strong> {attendance?.checkOutAt ? new Date(attendance.checkOutAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</p></div>}
    {error && <p role="alert" className="mt-3 rounded bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {phase !== "idle" && <div className="mt-4 space-y-3"><video ref={videoRef} playsInline muted className="mx-auto max-h-80 w-full rounded-lg bg-black"/><p aria-live="polite" className="text-center text-sm font-medium">{phase === "verifying" ? "Verifying your attendance..." : landmarkerReady ? guide : "Starting face guidance…"}</p>{phase === "camera" && <button disabled={!landmarkerReady} onClick={() => void submit()} className="w-full rounded-lg bg-[#572b30] px-5 py-3 font-semibold text-white disabled:opacity-50">{capturedFace ? "Capture office background and verify" : "Capture face photo"}</button>}</div>}
    {phase === "idle" && !attendance?.checkOutAt && <button disabled={loading} onClick={() => void startCamera()} className="mt-4 min-h-12 w-full rounded-lg bg-[#572b30] px-5 py-3 font-semibold text-white disabled:opacity-50">{isCheckedIn ? "Check Out" : "Check In"}</button>}
    {phase === "idle" && attendance?.checkOutAt && <p className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Attendance for today is complete.</p>}
    {history.length > 0 && <div className="mt-5"><h3 className="font-medium">Recent attendance</h3><ul className="mt-2 divide-y">{history.map((row) => <li key={row.attendanceDate} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{new Date(row.attendanceDate).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span><span>{row.status}{row.lateMinutes ? ` · ${row.lateMinutes}m late` : ""}</span><span>{row.checkInAt ? new Date(row.checkInAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"} – {row.checkOutAt ? new Date(row.checkOutAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</span></li>)}</ul></div>}
    <details className="mt-5 rounded-lg border p-4"><summary className="cursor-pointer font-medium">Request an attendance correction</summary><form onSubmit={(event) => void requestCorrection(event)} className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm">Attendance date<input name="date" type="date" required max={day()} className="mt-1 block w-full rounded border px-3 py-2"/></label><label className="text-sm">Requested check-in (India time)<input name="checkInAt" type="datetime-local" className="mt-1 block w-full rounded border px-3 py-2"/></label><label className="text-sm">Requested check-out (India time)<input name="checkOutAt" type="datetime-local" className="mt-1 block w-full rounded border px-3 py-2"/></label><label className="text-sm sm:col-span-2">Reason<textarea name="reason" minLength={5} maxLength={1000} required className="mt-1 block w-full rounded border px-3 py-2"/></label><button disabled={correctionBusy} className="rounded border px-4 py-2 text-sm disabled:opacity-50 sm:col-span-2">{correctionBusy ? "Sending…" : "Submit for review"}</button>{correctionMessage && <p className="text-sm sm:col-span-2">{correctionMessage}</p>}</form>{corrections.length > 0 && <ul className="mt-3 divide-y">{corrections.map((item) => <li key={item.id} className="py-2 text-sm">{item.attendanceDate.slice(0, 10)} · {item.status} · {item.reason}{item.reviewRemarks ? ` · ${item.reviewRemarks}` : ""}</li>)}</ul>}</details>
  </section>;
}
