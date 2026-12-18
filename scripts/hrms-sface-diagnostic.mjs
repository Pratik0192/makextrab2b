#!/usr/bin/env node
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFile, stat } from "node:fs/promises";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.dirname(scriptDir);
const args = process.argv.slice(2);

function usage() {
  console.log(`Usage: node --experimental-strip-types scripts/hrms-sface-diagnostic.mjs <manifest.json> [--step=0.01]
       node --experimental-strip-types scripts/hrms-sface-diagnostic.mjs --check-loader

Manifest format (paths are relative to the manifest):
{
  "participants": [
    { "id": "p01", "approved": true, "consented": true, "captures": [
      { "path": "images/p01-a.jpg", "date": "2026-11-01", "device": "phone", "lighting": "daylight" },
      { "path": "images/p01-b.jpg", "date": "2026-11-03", "device": "laptop", "lighting": "indoor" },
      { "path": "images/p01-c.jpg", "date": "2026-11-05", "device": "phone", "lighting": "low-light" }
    ] }
  ]
}

Use only approved, consented test participants and independent captures. The tool reads files in place; it does not write images, embeddings, attendance records, or environment settings.`);
}

if (args.includes("--help") || args.includes("-h")) { usage(); process.exit(0); }
const manifestPathArg = args.find((arg) => !arg.startsWith("--"));
const stepArg = args.find((arg) => arg.startsWith("--step="))?.slice("--step=".length) ?? "0.01";
const step = Number(stepArg);
const checkLoader = args.includes("--check-loader");
if ((!manifestPathArg && !checkLoader) || !Number.isFinite(step) || step < 0.001 || step > 0.25) { usage(); process.exit(2); }

// Map only the two Next.js-only import conventions needed by the production module.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return nextResolve(new URL("../node_modules/next/dist/compiled/server-only/empty.js", import.meta.url).href, context);
    }
    if (specifier.startsWith("@/")) {
      const target = path.join(projectDir, "src", `${specifier.slice(2)}.ts`);
      return nextResolve(pathToFileURL(target).href, context);
    }
    return nextResolve(specifier, context);
  },
});

if (checkLoader) {
  await import("../src/lib/hrms/face-recognition.ts");
  console.log("Production YuNet + SFace module imports successfully. Inference was not run.");
  process.exit(0);
}

const manifestPath = path.resolve(manifestPathArg);
const manifestDir = path.dirname(manifestPath);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
if (!Array.isArray(manifest.participants) || manifest.participants.length < 2) {
  throw new Error("The manifest must contain at least two approved, consented participants.");
}

const seenIds = new Set();
const seenFiles = new Set();
const participants = [];
for (const participant of manifest.participants) {
  if (typeof participant.id !== "string" || !/^[a-zA-Z0-9_-]{1,32}$/.test(participant.id) || seenIds.has(participant.id)) {
    throw new Error("Participant IDs must be unique pseudonyms containing only letters, numbers, _ or - (max 32 characters).");
  }
  seenIds.add(participant.id);
  if (participant.approved !== true || participant.consented !== true) {
    throw new Error(`Participant ${participant.id} must be marked approved and consented.`);
  }
  if (!Array.isArray(participant.captures) || participant.captures.length < 3) {
    throw new Error(`Participant ${participant.id} needs at least three independent captures.`);
  }
  const captures = [];
  for (let index = 0; index < participant.captures.length; index++) {
    const capture = participant.captures[index];
    if (typeof capture.path !== "string" || !capture.path || !capture.date || !capture.device || !capture.lighting) {
      throw new Error(`Participant ${participant.id}, capture ${index + 1} needs a path, date, device, and lighting category.`);
    }
    const filePath = path.resolve(manifestDir, capture.path);
    const metadata = await stat(filePath);
    if (!metadata.isFile() || metadata.size < 8 || metadata.size > 2 * 1024 * 1024) {
      throw new Error(`Participant ${participant.id}, capture ${index + 1} must be a file between 8 bytes and 2 MB.`);
    }
    if (seenFiles.has(filePath)) throw new Error("Each capture must be a separate image file; duplicate files are not independent captures.");
    seenFiles.add(filePath);
    captures.push({
      path: filePath,
      date: String(capture.date),
      device: String(capture.device),
      lighting: String(capture.lighting),
    });
  }
  if (new Set(captures.map((capture) => capture.date)).size < 2) {
    throw new Error(`Participant ${participant.id} must have captures from at least two dates.`);
  }
  participants.push({ id: participant.id, captures });
}
if (new Set(participants.map((participant) => participant.captures.length)).size !== 1) {
  throw new Error("Use the same number of captures for every participant so capture-rich participants do not dominate the pair scores.");
}

const { compareFaces } = await import("../src/lib/hrms/face-recognition.ts");
const originalInfo = console.info, originalError = console.error;
console.info = () => undefined;
console.error = () => undefined;
const genuine = [];
const impostor = [];
try {
  for (const participant of participants) {
    for (let i = 0; i < participant.captures.length; i++) {
      for (let j = i + 1; j < participant.captures.length; j++) {
        const result = await compareFaces(await readFile(participant.captures[i].path), await readFile(participant.captures[j].path));
        genuine.push(result.score);
      }
    }
  }
  for (let a = 0; a < participants.length; a++) {
    for (let b = a + 1; b < participants.length; b++) {
      for (const left of participants[a].captures) for (const right of participants[b].captures) {
        const result = await compareFaces(await readFile(left.path), await readFile(right.path));
        impostor.push(result.score);
      }
    }
  }
} catch (error) {
  const code = error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : "IMAGE_OR_MODEL_PROCESSING_FAILED";
  throw new Error(`Recognition stopped safely (${code}); no scores or image paths were written.`);
} finally {
  console.info = originalInfo;
  console.error = originalError;
}

function quantile(sorted, p) {
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * p, lower = Math.floor(position), upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}
function describe(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    min: sorted[0], max: sorted.at(-1), median: quantile(sorted, 0.5),
    p05: quantile(sorted, 0.05), p25: quantile(sorted, 0.25), p75: quantile(sorted, 0.75), p95: quantile(sorted, 0.95),
  };
}
const genuineStats = describe(genuine), impostorStats = describe(impostor);
const candidates = [];
const candidateValues = [];
for (let i = 0; -1 + i * step < 1; i++) candidateValues.push(Number((-1 + i * step).toFixed(6)));
candidateValues.push(1);
for (const threshold of candidateValues) {
  const falseMatches = impostor.filter((score) => score >= threshold).length;
  const falseRejects = genuine.filter((score) => score < threshold).length;
  candidates.push({
    threshold: Number(threshold.toFixed(6)),
    falseMatchRate: falseMatches / impostor.length,
    falseRejectionRate: falseRejects / genuine.length,
    falseMatches, falseRejects,
    zeroFalseMatchUpper95IfNoFalseMatches: falseMatches === 0 ? 1 - Math.pow(0.05, 1 / impostor.length) : null,
  });
}

const categories = (key) => new Set(participants.flatMap((p) => p.captures.map((c) => c[key]))).size;
const distinctParticipantPairs = participants.length * (participants.length - 1) / 2;
const independentComparisonsForZeroFalseMatchUnder001 = Math.ceil(Math.log(0.05) / Math.log(0.999));
console.log(JSON.stringify({
  method: "production compareFaces (YuNet detection, production alignment/preprocessing, SFace embedding, production cosine)",
  participants: participants.length,
  captures: participants.reduce((sum, participant) => sum + participant.captures.length, 0),
  distinctDates: new Set(participants.flatMap((p) => p.captures.map((c) => c.date))).size,
  deviceCategories: categories("device"),
  lightingCategories: categories("lighting"),
  genuine: genuineStats,
  impostor: impostorStats,
  genuineScores: [...genuine].sort((a, b) => a - b),
  impostorScores: [...impostor].sort((a, b) => a - b),
  distinctParticipantPairs,
  independentComparisonsForZeroFalseMatchUnder001,
  sufficiency: "Pair observations sharing participants/captures are correlated. Use participant-level held-out evaluation and an explicitly chosen acceptable false-match target; pair count alone does not demonstrate population-level safety.",
  candidateThresholds: candidates,
  recommendation: "No automatic threshold recommendation. Set an acceptable false-match risk before selecting a threshold; these repeated capture pairs are correlated and do not establish an independent population-level error bound.",
}, null, 2));
