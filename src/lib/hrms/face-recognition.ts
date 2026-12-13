import "server-only";
import path from "node:path";
import { InferenceSession, Tensor } from "onnxruntime-node";
import sharp, { type OutputInfo } from "sharp";
import { logAttendanceDiagnostic } from "@/lib/hrms/attendance-diagnostics";

type Face = { x: number; y: number; w: number; h: number; score: number; points: number[][] };
type Sessions = { detector: InferenceSession; recognizer: InferenceSession };
let sessionsPromise: Promise<Sessions> | undefined;

function modelPath(file: string) {
  const root = process.env.HRMS_FACE_MODEL_DIR || path.join(process.cwd(), "models", "hrms-face");
  return path.join(root, file);
}

type InferencePurpose = "REFERENCE" | "LIVE" | "CALIBRATION";
const purposePrefix = (purpose: InferencePurpose) => purpose === "CALIBRATION" ? "CALIBRATION" : "ATTENDANCE";
async function createSession(model: "YUNET" | "SFACE", file: string, requestId?: string, purpose: InferencePurpose = "LIVE") {
  logAttendanceDiagnostic(`${purposePrefix(purpose)}_${model}_INITIALIZATION_STARTED`, { requestId });
  try {
    const session = await InferenceSession.create(modelPath(file), { executionProviders: ["cpu"], logSeverityLevel: 3 });
    logAttendanceDiagnostic(`${purposePrefix(purpose)}_${model}_INITIALIZED`, { requestId });
    return session;
  } catch {
    logAttendanceDiagnostic(`${purposePrefix(purpose)}_${model}_INITIALIZATION_FAILED`, { requestId }, `${model}_MODEL_INIT_FAILED`, "error");
    throw new Error(`${model}_MODEL_UNAVAILABLE`);
  }
}

function sessions(requestId?: string, purpose: InferencePurpose = "LIVE") {
  if (!sessionsPromise) sessionsPromise = Promise.all([
    createSession("YUNET", "face_detection_yunet_2023mar.onnx", requestId, purpose),
    createSession("SFACE", "face_recognition_sface_2021dec.onnx", requestId, purpose),
  ]).then(([detector, recognizer]) => ({ detector, recognizer })).catch((error) => { sessionsPromise = undefined; throw error; });
  return sessionsPromise;
}

function iou(a: Face, b: Face) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return intersection / (a.w * a.h + b.w * b.h - intersection || 1);
}

function decodeDetections(out: Awaited<ReturnType<InferenceSession["run"]>>, sx: number, sy: number): Face[] {
  const candidates: Face[] = [];
  for (const stride of [8, 16, 32]) {
    const cls = out[`cls_${stride}`]?.data, obj = out[`obj_${stride}`]?.data, boxes = out[`bbox_${stride}`]?.data, kps = out[`kps_${stride}`]?.data;
    if (!cls || !obj || !boxes || !kps) throw new Error("Unexpected YuNet model output.");
    const grid = 640 / stride;
    for (let i = 0; i < grid * grid; i++) {
      const score = Number(cls[i]) * Number(obj[i]);
      if (score < 0.55) continue;
      const gx = i % grid, gy = Math.floor(i / grid), ax = gx + 0.5, ay = gy + 0.5, offset = i * 4, keyOffset = i * 10;
      const x = (ax + Number(boxes[offset])) * stride, y = (ay + Number(boxes[offset + 1])) * stride;
      const w = Math.exp(Number(boxes[offset + 2])) * stride, h = Math.exp(Number(boxes[offset + 3])) * stride;
      const points = Array.from({ length: 5 }, (_, j) => [(ax + Number(kps[keyOffset + j * 2])) * stride / sx, (ay + Number(kps[keyOffset + j * 2 + 1])) * stride / sy]);
      candidates.push({ x: x / sx, y: y / sy, w: w / sx, h: h / sy, score, points });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const kept: Face[] = [];
  for (const candidate of candidates) if (kept.every((item) => iou(item, candidate) < 0.3)) kept.push(candidate);
  return kept;
}

function similarityMatrix(src: number[][]) {
  const dst = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
  const sm = [0, 0], dm = [0, 0];
  for (let i = 0; i < 5; i++) { sm[0] += src[i][0] / 5; sm[1] += src[i][1] / 5; dm[0] += dst[i][0] / 5; dm[1] += dst[i][1] / 5; }
  let A = 0, B = 0, den = 0;
  for (let i = 0; i < 5; i++) { const x = src[i][0] - sm[0], y = src[i][1] - sm[1], u = dst[i][0] - dm[0], v = dst[i][1] - dm[1]; A += x * u + y * v; B += x * v - y * u; den += x * x + y * y; }
  A /= den; B /= den;
  return { A, B, tx: dm[0] - A * sm[0] + B * sm[1], ty: dm[1] - B * sm[0] - A * sm[1], den: A * A + B * B };
}

function alignCrop(rgb: Buffer, width: number, height: number, points: number[][]) {
  const { A, B, tx, ty, den } = similarityMatrix(points), output = new Float32Array(3 * 112 * 112);
  for (let y = 0; y < 112; y++) for (let x = 0; x < 112; x++) {
    const X = x - tx, Y = y - ty, sx = (A * X + B * Y) / den, sy = (-B * X + A * Y) / den;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), dx = sx - x0, dy = sy - y0;
    for (let c = 0; c < 3; c++) {
      const ch = 2 - c, at = (xx: number, yy: number) => xx < 0 || yy < 0 || xx >= width || yy >= height ? 0 : rgb[(yy * width + xx) * 3 + ch];
      output[c * 112 * 112 + y * 112 + x] = at(x0, y0) * (1 - dx) * (1 - dy) + at(x0 + 1, y0) * dx * (1 - dy) + at(x0, y0 + 1) * (1 - dx) * dy + at(x0 + 1, y0 + 1) * dx * dy;
    }
  }
  return output;
}

const diagnosticEvent = (purpose: InferencePurpose, event: string) => purpose === "CALIBRATION" ? `CALIBRATION_${event}` : `ATTENDANCE_${purpose}_${event}`;

async function embedding(bytes: Buffer, purpose: InferencePurpose, requestId?: string) {
  logAttendanceDiagnostic(diagnosticEvent(purpose, "IMAGE_DECODE_STARTED"), { requestId });
  if (bytes.length < 8 || bytes.length > 2 * 1024 * 1024) throw new Error("IMAGE_SIZE_INVALID");
  let decoded: { data: Buffer; info: OutputInfo };
  try { decoded = await sharp(bytes, { limitInputPixels: 16_000_000 }).rotate().removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true }); }
  catch { throw new Error("IMAGE_FORMAT_INVALID"); }
  if (decoded.info.channels !== 3 || decoded.info.width < 64 || decoded.info.height < 64) throw new Error("IMAGE_FORMAT_INVALID");
  logAttendanceDiagnostic(diagnosticEvent(purpose, "IMAGE_DECODED"), { requestId });
  const { detector, recognizer } = await sessions(requestId, purpose);
  const resized = await sharp(decoded.data, { raw: { width: decoded.info.width, height: decoded.info.height, channels: 3 } }).resize(640, 640, { fit: "fill" }).raw().toBuffer();
  const input = new Float32Array(3 * 640 * 640);
  for (let i = 0; i < 640 * 640; i++) { input[i] = resized[i * 3 + 2]; input[640 * 640 + i] = resized[i * 3 + 1]; input[2 * 640 * 640 + i] = resized[i * 3]; }
  let detections: Face[];
  try {
    detections = decodeDetections(await detector.run({ input: new Tensor("float32", input, [1, 3, 640, 640]) }), 640 / decoded.info.width, 640 / decoded.info.height);
  } catch {
    logAttendanceDiagnostic(diagnosticEvent(purpose, "YUNET_INFERENCE_FAILED"), { requestId }, "YUNET_INFERENCE_FAILED", "error");
    throw new Error("YUNET_INFERENCE_FAILED");
  }
  if (!detections.length) {
    logAttendanceDiagnostic(diagnosticEvent(purpose, "FACE_NOT_FOUND"), { requestId }, "FACE_NOT_FOUND", "error");
    throw new Error("FACE_NOT_FOUND");
  }
  if (detections.length !== 1) {
    logAttendanceDiagnostic(diagnosticEvent(purpose, "MULTIPLE_FACES"), { requestId }, "MULTIPLE_FACES", "error");
    throw new Error("MULTIPLE_FACES");
  }
  logAttendanceDiagnostic(diagnosticEvent(purpose, "FACE_DETECTED"), { requestId });
  const face = detections[0], aligned = alignCrop(decoded.data, decoded.info.width, decoded.info.height, face.points);
  let result: Awaited<ReturnType<InferenceSession["run"]>>;
  try { result = await recognizer.run({ data: new Tensor("float32", aligned, [1, 3, 112, 112]) }); }
  catch {
    logAttendanceDiagnostic(diagnosticEvent(purpose, "SFACE_INFERENCE_FAILED"), { requestId }, "SFACE_INFERENCE_FAILED", "error");
    throw new Error("SFACE_INFERENCE_FAILED");
  }
  const feature = result.fc1?.data;
  if (!feature || feature.length !== 128) throw new Error("UNEXPECTED_SFACE_OUTPUT");
  logAttendanceDiagnostic(diagnosticEvent(purpose, "EMBEDDING_GENERATED"), { requestId });
  return Float32Array.from(feature, Number);
}

export function compareFaceEmbeddings(a: Float32Array, b: Float32Array) {
  if (a.length !== 128 || b.length !== 128 || [...a, ...b].some((value) => !Number.isFinite(value))) return Number.NaN;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  const denominator = Math.sqrt(na * nb);
  return denominator ? dot / denominator : Number.NaN;
}

export async function compareFaces(reference: Buffer, live: Buffer, requestId?: string) {
  const started = performance.now();
  logAttendanceDiagnostic("ATTENDANCE_FACE_COMPARISON_STARTED", { requestId });
  const [referenceResult, liveResult] = await Promise.allSettled([embedding(reference, "REFERENCE", requestId), embedding(live, "LIVE", requestId)]);
  if (referenceResult.status === "rejected") throw new Error(`REFERENCE_${referenceResult.reason instanceof Error ? referenceResult.reason.message : "MODEL_UNAVAILABLE"}`);
  if (liveResult.status === "rejected") throw new Error(`LIVE_${liveResult.reason instanceof Error ? liveResult.reason.message : "MODEL_UNAVAILABLE"}`);
  const referenceEmbedding = referenceResult.value, liveEmbedding = liveResult.value;
  const score = compareFaceEmbeddings(referenceEmbedding, liveEmbedding);
  logAttendanceDiagnostic("ATTENDANCE_SIMILARITY_CALCULATED", { requestId });
  return { score, durationMs: Math.round(performance.now() - started) };
}

/** Calibration calls the exact attendance decode/detect/align/SFace pipeline, without invoking attendance APIs. */
export async function generateCalibrationFaceEmbedding(image: Buffer, requestId?: string): Promise<Float32Array> {
  return embedding(image, "CALIBRATION", requestId);
}
