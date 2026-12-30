import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createScheduler, loadSchedulerConfig, requestReconciliation } from "./hrms-scheduler.mjs";

const config = (overrides = {}) => loadSchedulerConfig({
  HRMS_AUTO_CHECKOUT_CRON_SECRET: "test-secret",
  HRMS_SCHEDULER_BASE_URL: "http://localhost:3000",
  ...overrides,
});
const okResponse = (counts = { examined: 2, closed: 1, skipped: 1 }) => ({ ok: true, status: 200, json: async () => ({ ok: true, ...counts }) });

test("scheduler configuration requires the endpoint secret", () => {
  assert.throws(() => loadSchedulerConfig({ HRMS_SCHEDULER_BASE_URL: "http://localhost:3000" }), /HRMS_AUTO_CHECKOUT_CRON_SECRET is required/);
});

test("scheduler configuration rejects invalid URL and interval", () => {
  assert.throws(() => config({ HRMS_SCHEDULER_BASE_URL: "file:///tmp" }), /HTTP or HTTPS/);
  assert.throws(() => config({ HRMS_AUTO_CHECKOUT_INTERVAL_MS: "nope" }), /whole number/);
  assert.throws(() => config({ HRMS_AUTO_CHECKOUT_INTERVAL_MS: "999" }), /whole number/);
});

test("scheduler uses the existing protected endpoint and response fields", async () => {
  let called;
  const counts = await requestReconciliation(config(), { fetchImpl: async (url, options) => {
    called = { url, options };
    return okResponse({ examined: 4, closed: 2, skipped: 2 });
  } });
  assert.equal(called.url, "http://localhost:3000/api/hrms/attendance/auto-checkout");
  assert.equal(called.options.method, "POST");
  assert.equal(called.options.headers.Authorization, "Bearer test-secret");
  assert.deepEqual(counts, { examined: 4, closed: 2, skipped: 2 });
});

test("scheduler reports transient network failures without leaking request details", async () => {
  await assert.rejects(requestReconciliation(config(), { fetchImpl: async () => { throw new Error("socket failed with token test-secret"); } }), /temporarily unreachable/);
});

test("scheduler request times out", async () => {
  const server = createServer(() => {});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await assert.rejects(requestReconciliation({ ...config(), endpointUrl: `http://127.0.0.1:${port}/slow`, requestTimeoutMs: 20 }, { timeoutMs: 20 }), (error) => error.category === "timeout");
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("scheduler distinguishes endpoint authentication failure", async () => {
  await assert.rejects(requestReconciliation(config(), { fetchImpl: async () => ({ ok: false, status: 401 }) }), (error) => error.category === "authentication");
});

test("scheduler prevents overlapping requests and starts immediately", async () => {
  let resolveFetch;
  let intervalCallback;
  let calls = 0;
  const scheduler = createScheduler(config(), {
    fetchImpl: () => { calls++; return new Promise((resolve) => { resolveFetch = () => resolve(okResponse({ examined: 0, closed: 0, skipped: 0 })); }); },
    logger: { log() {}, error() {} },
    setIntervalImpl: (callback) => { intervalCallback = callback; return 1; },
    clearIntervalImpl() {},
  });
  scheduler.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 1);
  intervalCallback();
  assert.equal((await scheduler.execute()).status, "overlapping");
  assert.equal(calls, 1);
  resolveFetch();
  await new Promise((resolve) => setImmediate(resolve));
  await scheduler.stop();
});

test("scheduler shuts down gracefully and aborts an in-flight request", async () => {
  let receivedSignal;
  let cleared = false;
  const scheduler = createScheduler(config(), {
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      receivedSignal = options.signal;
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    }),
    logger: { log() {}, error() {} },
    setIntervalImpl: () => 9,
    clearIntervalImpl: () => { cleared = true; },
  });
  scheduler.start();
  await new Promise((resolve) => setImmediate(resolve));
  await scheduler.stop();
  assert.equal(cleared, true);
  assert.equal(receivedSignal.aborted, true);
});
