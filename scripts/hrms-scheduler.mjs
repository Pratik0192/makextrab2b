import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const DEFAULT_INTERVAL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 15_000;
const ENDPOINT_PATH = "/api/hrms/attendance/auto-checkout";

export function loadSchedulerConfig(env = process.env) {
  const secret = env.HRMS_AUTO_CHECKOUT_CRON_SECRET?.trim();
  if (!secret) throw new Error("HRMS_AUTO_CHECKOUT_CRON_SECRET is required.");

  const baseUrlValue = env.HRMS_SCHEDULER_BASE_URL?.trim()
    || env.NEXT_PUBLIC_API_BASE_URL?.trim()
    || "http://localhost:3000";
  let baseUrl;
  try {
    baseUrl = new URL(baseUrlValue);
  } catch {
    throw new Error("HRMS_SCHEDULER_BASE_URL must be a valid HTTP or HTTPS URL.");
  }
  if (!["http:", "https:"].includes(baseUrl.protocol) || !baseUrl.hostname || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw new Error("HRMS_SCHEDULER_BASE_URL must be an HTTP or HTTPS base URL without credentials, query or fragment.");
  }

  const intervalText = env.HRMS_AUTO_CHECKOUT_INTERVAL_MS?.trim();
  const intervalMs = intervalText ? Number(intervalText) : DEFAULT_INTERVAL_MS;
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1_000 || intervalMs > 86_400_000) {
    throw new Error("HRMS_AUTO_CHECKOUT_INTERVAL_MS must be a whole number from 1000 to 86400000.");
  }

  baseUrl.pathname = `${baseUrl.pathname.replace(/\/$/, "")}${ENDPOINT_PATH}`;
  return { endpointUrl: baseUrl.toString(), secret, intervalMs, requestTimeoutMs: REQUEST_TIMEOUT_MS };
}

function responseCounts(payload) {
  if (!payload || payload.ok !== true) throw new Error("endpoint returned an unexpected response");
  const counts = {};
  for (const key of ["examined", "closed", "skipped"]) {
    if (!Number.isSafeInteger(payload[key]) || payload[key] < 0) throw new Error("endpoint returned an unexpected response");
    counts[key] = payload[key];
  }
  return counts;
}

export async function requestReconciliation(config, {
  fetchImpl = fetch,
  timeoutMs = config.requestTimeoutMs,
  AbortSignalImpl = AbortSignal,
  shutdownSignal = null,
} = {}) {
  const timeoutSignal = AbortSignalImpl.timeout(timeoutMs);
  const signal = shutdownSignal
    ? AbortSignalImpl.any([shutdownSignal, timeoutSignal])
    : timeoutSignal;
  let response;
  try {
    response = await fetchImpl(config.endpointUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.secret}`, Accept: "application/json" },
      cache: "no-store",
      signal,
    });
  } catch {
    if (signal.aborted && signal.reason?.name === "TimeoutError") {
      throw Object.assign(new Error("Automatic checkout request timed out."), { category: "timeout" });
    }
    if (signal.aborted) throw Object.assign(new Error("Scheduler request was stopped."), { category: "shutdown" });
    throw Object.assign(new Error("Automatic checkout endpoint is temporarily unreachable."), { category: "network" });
  }
  if (response.status === 401) throw Object.assign(new Error("Endpoint authentication failed; verify HRMS_AUTO_CHECKOUT_CRON_SECRET."), { category: "authentication" });
  if (!response.ok) {
    const category = response.status >= 500 ? "server" : "rejected";
    throw Object.assign(new Error(`Automatic checkout endpoint returned HTTP ${response.status}.`), { category });
  }
  try {
    return responseCounts(await response.json());
  } catch {
    throw Object.assign(new Error("Automatic checkout endpoint returned an invalid success response."), { category: "response" });
  }
}

export function createScheduler(config, {
  fetchImpl = fetch,
  logger = console,
  setIntervalImpl = setInterval,
  clearIntervalImpl = clearInterval,
} = {}) {
  let intervalHandle = null;
  let inFlight = null;
  let requestController = null;
  let stopped = true;
  let lastFailure = null;

  const logFailure = (error) => {
    const category = error?.category || "unexpected";
    const message = error instanceof Error ? error.message : "Unexpected scheduler error.";
    const signature = `${category}:${message}`;
    if (signature !== lastFailure) logger.error(`[HRMS Scheduler] ${message}`);
    lastFailure = signature;
  };

  async function execute() {
    if (stopped) return { status: "stopped" };
    if (inFlight) return { status: "overlapping" };
    requestController = new AbortController();
    inFlight = requestReconciliation(config, { fetchImpl, shutdownSignal: requestController.signal }).then((counts) => {
      lastFailure = null;
      logger.log("[HRMS Scheduler] Automatic checkout reconciliation successful");
      logger.log(`[HRMS Scheduler] Processed: ${counts.closed}`);
      return { status: "success", counts };
    }).catch((error) => {
      if (error?.category !== "shutdown" && !stopped) logFailure(error);
      return { status: "failure", category: error?.category || "unexpected" };
    }).finally(() => {
      inFlight = null;
      requestController = null;
    });
    return inFlight;
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      logger.log("[HRMS Scheduler] Started");
      logger.log(`[HRMS Scheduler] Interval: ${config.intervalMs}ms`);
      void execute();
      intervalHandle = setIntervalImpl(() => { void execute(); }, config.intervalMs);
    },
    execute,
    async stop() {
      if (stopped) return;
      stopped = true;
      if (intervalHandle !== null) clearIntervalImpl(intervalHandle);
      intervalHandle = null;
      requestController?.abort();
      if (inFlight) await inFlight;
      logger.log("[HRMS Scheduler] Stopped");
    },
  };
}

async function runOnce(config) {
  console.log("[HRMS Scheduler] Running one reconciliation");
  const counts = await requestReconciliation(config);
  console.log("[HRMS Scheduler] Automatic checkout reconciliation successful");
  console.log(`[HRMS Scheduler] Processed: ${counts.closed}`);
}

async function main() {
  let config;
  try {
    config = loadSchedulerConfig();
  } catch (error) {
    console.error(`[HRMS Scheduler] Configuration error: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  if (process.argv.includes("--once")) {
    try {
      await runOnce(config);
    } catch (error) {
      console.error(`[HRMS Scheduler] ${error.message}`);
      process.exitCode = 1;
    }
    return;
  }

  const scheduler = createScheduler(config);
  scheduler.start();
  const shutdown = async () => {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    await scheduler.stop();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void main();
}
