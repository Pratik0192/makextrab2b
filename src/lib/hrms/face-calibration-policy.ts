export type CalibrationScore = { participantKey: string; score: number };
export type ImpostorScore = { participantAKey: string; participantBKey: string; score: number };
export type CalibrationMinimums = {
  employees: number;
  genuineComparisons: number;
  impostorComparisons: number;
  captureSessionsPerEmployee: number;
  deviceCategories: number;
  lightingCategories: number;
};

type PairSample = { employeeId: string; participantId: string; kind: "APPROVED_REFERENCE" | "CALIBRATION_CAPTURE" };
export function hasExplicitCalibrationConsent(consent: unknown, purposeVersion: unknown): boolean {
  return consent === true && purposeVersion === "calibration-consent-v1";
}

export function isValidCalibrationPair(a: PairSample, b: PairSample): boolean {
  const sameIdentity = a.employeeId === b.employeeId;
  if (sameIdentity && a.participantId !== b.participantId) return false;
  if (sameIdentity) return !(a.kind === "APPROVED_REFERENCE" && b.kind === "APPROVED_REFERENCE");
  return a.kind === "CALIBRATION_CAPTURE" || b.kind === "CALIBRATION_CAPTURE";
}


const DEFAULT_MINIMUMS: CalibrationMinimums = {
  employees: 20,
  genuineComparisons: 40,
  impostorComparisons: 190,
  captureSessionsPerEmployee: 2,
  deviceCategories: 2,
  lightingCategories: 2,
};

function positiveSetting(value: string | undefined, fallback: number): number {
  if (!value?.trim()) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 100_000 ? parsed : fallback;
}

export function getCalibrationMinimums(env: NodeJS.ProcessEnv = process.env): CalibrationMinimums {
  return {
    employees: positiveSetting(env.HRMS_FACE_CALIBRATION_MIN_EMPLOYEES, DEFAULT_MINIMUMS.employees),
    genuineComparisons: positiveSetting(env.HRMS_FACE_CALIBRATION_MIN_GENUINE_COMPARISONS, DEFAULT_MINIMUMS.genuineComparisons),
    impostorComparisons: positiveSetting(env.HRMS_FACE_CALIBRATION_MIN_IMPOSTOR_COMPARISONS, DEFAULT_MINIMUMS.impostorComparisons),
    captureSessionsPerEmployee: positiveSetting(env.HRMS_FACE_CALIBRATION_MIN_CAPTURE_SESSIONS, DEFAULT_MINIMUMS.captureSessionsPerEmployee),
    deviceCategories: positiveSetting(env.HRMS_FACE_CALIBRATION_MIN_DEVICE_CATEGORIES, DEFAULT_MINIMUMS.deviceCategories),
    lightingCategories: positiveSetting(env.HRMS_FACE_CALIBRATION_MIN_LIGHTING_CATEGORIES, DEFAULT_MINIMUMS.lightingCategories),
  };
}

function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * q, low = Math.floor(index), high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
}

function distribution(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const bins = Array.from({ length: 20 }, (_, index) => ({ from: -1 + index * 0.1, to: -1 + (index + 1) * 0.1, count: 0 }));
  for (const score of sorted) bins[Math.min(19, Math.max(0, Math.floor((score + 1) * 10)))].count++;
  const percentile = (q: number) => quantile(sorted, q);
  return {
    count: sorted.length,
    minimum: sorted[0],
    maximum: sorted.at(-1)!,
    mean: sorted.reduce((total, value) => total + value, 0) / sorted.length,
    median: percentile(0.5),
    p5: percentile(0.05), p10: percentile(0.1), p25: percentile(0.25), p75: percentile(0.75),
    p90: percentile(0.9), p95: percentile(0.95), p99: percentile(0.99),
    histogram: bins,
  };
}

function candidateThresholds(genuine: number[], impostor: number[]) {
  const unique = [...new Set([...genuine, ...impostor])].sort((a, b) => a - b);
  const candidates = new Set<number>([-1, 1, ...unique]);
  for (let index = 1; index < unique.length; index++) candidates.add((unique[index - 1] + unique[index]) / 2);
  return [...candidates].sort((a, b) => a - b);
}

export function buildFaceCalibrationReport(input: {
  genuine: CalibrationScore[];
  impostor: ImpostorScore[];
  uniqueEmployees: number;
  employeeCaptureCounts: number[];
  employeeSampleCounts?: number[];
  deviceCategories: string[];
  lightingCategories: string[];
  rejectedSamples: number;
  minimums: CalibrationMinimums;
}) {
  const genuine = input.genuine.filter((row) => Number.isFinite(row.score) && row.score >= -1 && row.score <= 1);
  const impostor = input.impostor.filter((row) => Number.isFinite(row.score) && row.score >= -1 && row.score <= 1 && row.participantAKey !== row.participantBKey);
  const genuineDistribution = distribution(genuine.map((row) => row.score));
  const impostorDistribution = distribution(impostor.map((row) => row.score));
  const identityPairs = new Set(impostor.map((row) => [row.participantAKey, row.participantBKey].sort().join("|")));
  const employeesWithEnoughCaptureSessions = input.employeeCaptureCounts.filter((count) => count >= input.minimums.captureSessionsPerEmployee).length;
  const qualityWarnings: string[] = [];
  if (input.uniqueEmployees < input.minimums.employees) qualityWarnings.push("TOO_FEW_UNIQUE_EMPLOYEES");
  if (genuine.length < input.minimums.genuineComparisons) qualityWarnings.push("TOO_FEW_GENUINE_COMPARISONS");
  if (identityPairs.size < input.minimums.impostorComparisons) qualityWarnings.push("TOO_FEW_DISTINCT_IMPOSTOR_EMPLOYEE_PAIRS");
  if (employeesWithEnoughCaptureSessions < input.uniqueEmployees) qualityWarnings.push("TOO_FEW_INDEPENDENT_CAPTURE_SESSIONS");
  const sampleCounts = input.employeeSampleCounts || [];
  if (sampleCounts.length > 1 && Math.max(...sampleCounts) > Math.max(1, Math.min(...sampleCounts)) * 2) qualityWarnings.push("UNBALANCED_EMPLOYEE_SAMPLE_DISTRIBUTION");
  if (new Set(input.deviceCategories).size < input.minimums.deviceCategories) qualityWarnings.push("MISSING_DEVICE_VARIATION");
  if (new Set(input.lightingCategories).size < input.minimums.lightingCategories) qualityWarnings.push("MISSING_LIGHTING_VARIATION");
  const notices = input.rejectedSamples > 0 ? ["REJECTED_SAMPLES_PRESENT"] : [];

  const candidates = candidateThresholds(genuine.map((row) => row.score), impostor.map((row) => row.score));
  const genuineByEmployee = new Map<string, number[]>();
  for (const row of genuine) genuineByEmployee.set(row.participantKey, [...(genuineByEmployee.get(row.participantKey) || []), row.score]);
  const impostorByEmployee = new Map<string, number[]>();
  for (const row of impostor) for (const key of [row.participantAKey, row.participantBKey]) impostorByEmployee.set(key, [...(impostorByEmployee.get(key) || []), row.score]);
  const evaluations = candidates.map((threshold) => {
    const fnmr = genuine.length ? genuine.filter((row) => row.score < threshold).length / genuine.length : null;
    const fmr = impostor.length ? impostor.filter((row) => row.score >= threshold).length / impostor.length : null;
    const groupedFnmr = [...genuineByEmployee.values()].map((rows) => rows.filter((score) => score < threshold).length / rows.length);
    const groupedFmr = [...impostorByEmployee.values()].map((rows) => rows.filter((score) => score >= threshold).length / rows.length);
    return {
      threshold,
      falseMatchRate: fmr,
      falseNonMatchRate: fnmr,
      genuineAcceptanceRate: fnmr === null ? null : 1 - fnmr,
      impostorAcceptanceRate: fmr,
      totalComparisons: genuine.length + impostor.length,
      employeeGroupedFalseMatchRate: groupedFmr.length ? groupedFmr.reduce((a, b) => a + b, 0) / groupedFmr.length : null,
      employeeGroupedFalseNonMatchRate: groupedFnmr.length ? groupedFnmr.reduce((a, b) => a + b, 0) / groupedFnmr.length : null,
    };
  });

  const sufficient = qualityWarnings.length === 0 && Boolean(genuineDistribution && impostorDistribution);
  const nonOverlapping = Boolean(genuineDistribution && impostorDistribution && impostorDistribution.maximum < genuineDistribution.minimum);
  let qualityStatus = "INSUFFICIENT_CALIBRATION_DATA";
  let recommendedThreshold: number | null = null;
  if (sufficient && !nonOverlapping) qualityStatus = "DISTRIBUTIONS_OVERLAP";
  if (sufficient && nonOverlapping && genuineDistribution && impostorDistribution) {
    qualityStatus = "PROVISIONAL_RECOMMENDATION_AVAILABLE";
    recommendedThreshold = (impostorDistribution.maximum + genuineDistribution.minimum) / 2;
  }
  return {
    qualityStatus,
    recommendedThreshold,
    qualityWarnings,
    notices,
    quality: {
      uniqueEmployees: input.uniqueEmployees,
      employeesWithEnoughCaptureSessions,
      employeeSampleCounts: sampleCounts,
      distinctImpostorEmployeePairs: identityPairs.size,
      rejectedSamples: input.rejectedSamples,
      deviceCategories: new Set(input.deviceCategories).size,
      lightingCategories: new Set(input.lightingCategories).size,
      minimums: input.minimums,
      comparisonsShareParticipantsAndSamples: true,
    },
    genuine: genuineDistribution,
    impostor: impostorDistribution,
    candidates: evaluations.length <= 200 ? evaluations : evaluations.filter((_, index) => index % Math.ceil(evaluations.length / 200) === 0),
  };
}

export function hasCalibrationAdminRole(role: string): boolean {
  return role === "SUPER_ADMIN";
}
