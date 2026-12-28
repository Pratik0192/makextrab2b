"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";
import { formatLateDuration } from "@/lib/hrms/schedule";
import AttendanceSummaryAdmin from "@/components/hrms/AttendanceSummaryAdmin";

type Row = {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  weeklyOffDay: string | null;
  isWeeklyOff: boolean;
  attendance: null | {
    id: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    policyVersion: string | null;
    checkoutSource: string | null;
    lateMinutes: number;
    status: string;
    weeklyOffOutcome: "ACCIDENTAL_NO_WORK" | "ACTUAL_WORK" | null;
    attempts: {
      status: string;
      score: number | null;
      threshold: number | null;
      reasonCode: string | null;
      createdAt: string;
    }[];
    evidence: { id: string; type: string; createdAt: string }[];
  };
};
type Correction = {
  id: string;
  attendanceDate: string;
  requestedCheckInAt: string | null;
  requestedCheckOutAt: string | null;
  previousCheckInAt: string | null;
  previousCheckOutAt: string | null;
  reason: string;
  createdAt: string;
  employee: { employeeCode: string; firstName: string; lastName: string };
};
type Data = {
  date: string;
  counts: Record<string, number>;
  employees: Row[];
  events: {
    id: string;
    employee: { employeeCode: string; firstName: string; lastName: string };
    eventType: string;
    occurredAt: string;
    details: unknown;
    attempt: {
      status: string;
      score: number | null;
      threshold: number | null;
      reasonCode: string | null;
      durationMs: number | null;
    } | null;
  }[];
  exceptions: {
    id: string;
    employee: { employeeCode: string; firstName: string; lastName: string };
    type: string;
    message: string;
    leaveApplicationId?: string | null;
    createdAt: string;
  }[];
};
type MonthData = {
  month: string;
  counts: Record<string, number>;
  employees: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    attendance: {
      attendanceDate: string;
      checkInAt: string | null;
      checkOutAt: string | null;
      lateMinutes: number;
      status: string;
      policyVersion: string | null;
      checkoutSource: string | null;
    }[];
  }[];
};
const day = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const monthNow = () => day().slice(0, 7);
const displayTime = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
    : "—";

export default function AttendanceAdmin() {
  const [data, setData] = useState<Data | null>(null),
    [corrections, setCorrections] = useState<Correction[]>([]),
    [date, setDate] = useState(day()),
    [query, setQuery] = useState(""),
    [loading, setLoading] = useState(false),
    [month, setMonth] = useState(monthNow()),
    [monthData, setMonthData] = useState<MonthData | null>(null),
    [monthLoading, setMonthLoading] = useState(false),
    [weeklyOffOutcomeBusyId, setWeeklyOffOutcomeBusyId] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [result, pending] = await Promise.all([
        api.get("/api/hrms/attendance", {
          params: { date, q: query },
          headers: { "Cache-Control": "no-store" },
        }),
        api.get("/api/hrms/attendance/corrections", {
          headers: { "Cache-Control": "no-store" },
        }),
      ]);
      setData(result.data);
      setCorrections(pending.data.items);
    } catch (error) {
      const e = error as {
        response?: { data?: { error?: string | { message?: string } } };
      };
      const value = e.response?.data?.error;
      toast.error(
        typeof value === "string"
          ? value
          : value?.message || "Could not load attendance administration.",
      );
    } finally {
      setLoading(false);
    }
  }, [date, query]);
  useEffect(() => {
    void load();
  }, [load]);
  async function loadMonth() {
    setMonthLoading(true);
    try {
      const response = await api.get("/api/hrms/attendance/monthly", {
        params: { month },
        headers: { "Cache-Control": "no-store" },
      });
      setMonthData(response.data);
    } catch {
      toast.error("Could not load the monthly attendance register.");
    } finally {
      setMonthLoading(false);
    }
  }
  async function review(id: string, action: "approve" | "reject") {
    const remarks = window.prompt(
      action === "approve"
        ? "Review remarks (optional)"
        : "Reason for rejection",
    );
    if (remarks === null) return;
    try {
      await api.post(`/api/hrms/attendance/corrections/${id}`, {
        action,
        remarks,
      });
      toast.success(
        action === "approve" ? "Correction approved." : "Correction rejected.",
      );
      await load();
    } catch (error) {
      const e = error as {
        response?: { data?: { error?: string | { message?: string } } };
      };
      const value = e.response?.data?.error;
      toast.error(
        typeof value === "string"
          ? value
          : value?.message || "Could not review correction.",
      );
    }
  }
  async function resolveException(id: string, leaveConflict = false) {
    let leaveResolution: string | undefined;
    if (leaveConflict) {
      const selected = window.prompt(
        "Which record prevails? Enter ATTENDANCE or LEAVE:",
      );
      if (selected === null) return;
      if (
        selected.toUpperCase() !== "ATTENDANCE" &&
        selected.toUpperCase() !== "LEAVE"
      ) {
        toast.error("Enter ATTENDANCE or LEAVE.");
        return;
      }
      leaveResolution =
        selected.toUpperCase() === "ATTENDANCE"
          ? "ATTENDANCE_PREVAILS"
          : "LEAVE_PREVAILS";
    }
    const reason = window.prompt("Resolution reason:");
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("A resolution reason is required.");
      return;
    }
    if (
      !window.confirm(
        "Resolve this attendance exception and keep the decision in its audit record?",
      )
    )
      return;
    try {
      await api.post(`/api/hrms/attendance/exceptions/${id}`, {
        action: "resolve",
        reason: reason.trim(),
        leaveResolution,
      });
      toast.success(
        "Attendance exception resolved. Recalculate the affected summary.",
      );
      await load();
      window.dispatchEvent(new Event("hrms-attendance-summary-refresh"));
    } catch (error) {
      const e = error as {
        response?: { data?: { error?: string | { message?: string } } };
      };
      const value = e.response?.data?.error;
      toast.error(
        typeof value === "string"
          ? value
          : value?.message || "Could not resolve attendance exception.",
      );
    }
  }
  async function recordWeeklyOffOutcome(id: string, outcome: "ACCIDENTAL_NO_WORK" | "ACTUAL_WORK" | "REOPEN_REVIEW") {
    const reason = window.prompt("Required Super Admin reason for this weekly-off attendance outcome:");
    if (reason === null) return;
    if (!reason.trim()) { toast.error("A reason is required."); return; }
    const confirmation = outcome === "ACCIDENTAL_NO_WORK"
      ? "Confirm that no work occurred. The original attendance record and verification evidence will be preserved, and the day will be calculated as a weekly off. Continue?"
      : outcome === "ACTUAL_WORK"
        ? "Confirm that work occurred. The date will remain blocked until an approved weekly-off work and compensation policy exists. Continue?"
        : "Reopen this weekly-off outcome for review? The day will be blocked again. Continue?";
    if (!window.confirm(confirmation)) return;
    setWeeklyOffOutcomeBusyId(id);
    try {
      await api.post(`/api/hrms/attendance/${id}/weekly-off-outcome`, { outcome, reason: reason.trim() });
      toast.success(outcome === "ACCIDENTAL_NO_WORK" ? "Accidental weekly-off attendance recorded. Recalculate the affected summary." : outcome === "ACTUAL_WORK" ? "Weekly-off work recorded. The summary remains blocked pending an approved policy." : "Weekly-off outcome reopened. Recalculate the affected summary.");
      await load();
      window.dispatchEvent(new Event("hrms-attendance-summary-refresh"));
    } catch (error) {
      const e = error as { response?: { data?: { error?: string | { message?: string } } } };
      const value = e.response?.data?.error;
      toast.error(typeof value === "string" ? value : value?.message || "Could not record the weekly-off attendance outcome.");
    } finally {
      setWeeklyOffOutcomeBusyId(null);
    }
  }
  const labels: Record<string, string> = {
    active: "Active employees",
    expectedWorkdays: "Expected workdays",
    weeklyOff: "Weekly off",
    present: "Present",
    absent: "Absent",
    late: "Late",
    currentlyCheckedIn: "Currently checked in",
    missingCheckOut: "Missing check-out",
    failures: "Face failures",
    cameraFailures: "Camera failures",
    exceptions: "Open exceptions",
    pendingCorrections: "Pending corrections",
  };
  return (
    <main className="min-h-screen bg-[#f6f5f3] p-5 text-slate-900 sm:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[.15em] text-[#9a7547]">
              Makextra Wholesale · HRMS
            </p>
            <h1 className="mt-1 text-2xl font-semibold">Attendance register</h1>
            <p className="mt-1 text-sm text-slate-600">
              Private attendance review · Asia/Kolkata
            </p>
          </div>
          <Link
            href="/admin/hrms"
            className="rounded border bg-white px-4 py-2 text-sm"
          >
            HRMS home
          </Link>
        </header>
        <section className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-4">
          <label className="text-sm">
            Date
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="mt-1 block rounded border px-3 py-2"
            />
          </label>
          <label className="min-w-52 flex-1 text-sm">
            Search employee
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name or employee ID"
              className="mt-1 block w-full rounded border px-3 py-2"
            />
          </label>
          <button
            onClick={() => void load()}
            className="rounded bg-[#572b30] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            disabled={loading}
          >
            Refresh
          </button>
        </section>
        {data && (
          <>
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {Object.entries(labels).map(([key, label]) => (
                <div key={key} className="rounded-xl border bg-white p-4">
                  <p className="text-sm text-slate-500">{label}</p>
                  <p className="mt-1 text-2xl font-semibold">
                    {data.counts[key] ?? 0}
                  </p>
                </div>
              ))}
            </section>
            <section className="overflow-x-auto rounded-xl border bg-white">
              <h2 className="p-4 font-semibold">
                Daily register · {data.date}
              </h2>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    {[
                      "Employee",
                      "Status",
                      "Check-in",
                      "Check-out",
                      "Late",
                      "Verification",
                      "Private evidence",
                      "Weekly-off outcome",
                    ].map((x) => (
                      <th key={x} className="px-3 py-2 font-medium">
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.employees.map((row) => (
                    <tr key={row.id} className="border-t">
                      <td className="px-3 py-3">
                        {row.firstName} {row.lastName}
                        <span className="block text-xs text-slate-500">
                          {row.employeeCode} · Weekly off:{" "}
                          {row.weeklyOffDay || "Unassigned"}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {row.isWeeklyOff && row.attendance?.weeklyOffOutcome === "ACCIDENTAL_NO_WORK" ? (
                          <>
                            <span className="font-medium">WEEKLY_OFF</span>
                            <span className="block text-xs text-slate-500">Original record retained: {row.attendance.status}</span>
                          </>
                        ) : (
                          <>
                            {row.attendance ? row.attendance.status : row.isWeeklyOff ? "Weekly off" : "Absent"}
                            {row.attendance?.checkInAt && !row.attendance.checkOutAt && row.attendance.policyVersion !== "CHECK_IN_LATE_DEDUCTION_V1" && date !== day() ? " · Missing check-out" : ""}
                          </>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {displayTime(row.attendance?.checkInAt || null)}
                      </td>
                      <td className="px-3 py-3">
                        {displayTime(row.attendance?.checkOutAt || null)}
                        {row.attendance?.checkoutSource === "SYSTEM_AUTO_CHECKOUT" && <span className="block text-xs text-slate-500">System automatic checkout</span>}
                        {row.attendance?.checkoutSource === "ADMIN_CORRECTION" && <span className="block text-xs text-slate-500">Administrator correction</span>}
                        {row.attendance?.checkOutAt && !row.attendance.checkoutSource && <span className="block text-xs text-slate-500">Historical checkout · source not recorded</span>}
                      </td>
                      <td className="px-3 py-3">
                        {formatLateDuration(row.attendance?.lateMinutes || 0)}
                      </td>
                      <td className="px-3 py-3">
                        {row.attendance?.attempts[0]
                          ? `${row.attendance.attempts[0].status}${row.attendance.attempts[0].reasonCode ? ` · ${row.attendance.attempts[0].reasonCode}` : ""}`
                          : "—"}
                      </td>
                      <td className="px-3 py-3">
                        {row.attendance?.evidence.map((item) => (
                          <a
                            key={item.id}
                            className="mr-2 text-[#7f303a] underline"
                            target="_blank"
                            rel="noreferrer"
                            href={`/api/hrms/attendance/evidence/${item.id}`}
                          >
                            {item.type.replaceAll("_", " ")}
                          </a>
                        ))}
                      </td>
                      <td className="px-3 py-3">
                        {row.isWeeklyOff && row.attendance ? (
                          <div className="space-y-1">
                            {row.attendance.weeklyOffOutcome ? <p>{row.attendance.weeklyOffOutcome === "ACCIDENTAL_NO_WORK" ? "Confirmed accidental · no work" : "Confirmed actual work · policy review required"}</p> : <p className="text-amber-800">Outcome review required</p>}
                            {row.attendance.weeklyOffOutcome ? (
                              <button disabled={weeklyOffOutcomeBusyId === row.attendance.id} onClick={() => void recordWeeklyOffOutcome(row.attendance!.id, "REOPEN_REVIEW")} className="text-xs text-[#7f303a] underline disabled:opacity-50">{weeklyOffOutcomeBusyId === row.attendance.id ? "Saving…" : "Reopen outcome review"}</button>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                <button disabled={weeklyOffOutcomeBusyId === row.attendance.id} onClick={() => void recordWeeklyOffOutcome(row.attendance!.id, "ACCIDENTAL_NO_WORK")} className="text-xs text-[#7f303a] underline disabled:opacity-50">{weeklyOffOutcomeBusyId === row.attendance.id ? "Saving…" : "Confirm accidental"}</button>
                                <button disabled={weeklyOffOutcomeBusyId === row.attendance.id} onClick={() => void recordWeeklyOffOutcome(row.attendance!.id, "ACTUAL_WORK")} className="text-xs text-[#7f303a] underline disabled:opacity-50">Confirm actual work</button>
                              </div>
                            )}
                          </div>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.employees.length && (
                <p className="p-4 text-sm text-slate-500">
                  No employees match this search.
                </p>
              )}
            </section>
            <details
              className="rounded-xl border bg-white p-4"
              onToggle={(event) => {
                if (event.currentTarget.open && !monthData) void loadMonth();
              }}
            >
              <summary className="cursor-pointer font-semibold">
                Monthly attendance register
              </summary>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <label className="text-sm">
                  Month
                  <input
                    type="month"
                    value={month}
                    onChange={(event) => {
                      setMonth(event.target.value);
                      setMonthData(null);
                    }}
                    className="mt-1 block rounded border px-3 py-2"
                  />
                </label>
                <button
                  onClick={() => void loadMonth()}
                  disabled={monthLoading}
                  className="rounded border px-4 py-2 text-sm disabled:opacity-50"
                >
                  {monthLoading ? "Loading…" : "Load month"}
                </button>
              </div>
              {monthData && (
                <>
                  <div className="mt-3 flex flex-wrap gap-4 text-sm">
                    {Object.entries(monthData.counts).map(([key, value]) => (
                      <span key={key}>
                        <strong>{value}</strong>{" "}
                        {key.replaceAll(/([A-Z])/g, " $1").toLowerCase()}
                      </span>
                    ))}
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50">
                        <tr>
                          {[
                            "Date",
                            "Employee",
                            "Status",
                            "Check-in",
                            "Check-out",
                            "Late by",
                          ].map((x) => (
                            <th key={x} className="px-3 py-2 font-medium">
                              {x}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {monthData.employees.flatMap((employee) =>
                          employee.attendance.map((record) => (
                            <tr
                              key={`${employee.id}-${record.attendanceDate}`}
                              className="border-t"
                            >
                              <td className="px-3 py-2">
                                {record.attendanceDate.slice(0, 10)}
                              </td>
                              <td className="px-3 py-2">
                                {employee.firstName} {employee.lastName} ·{" "}
                                {employee.employeeCode}
                              </td>
                              <td className="px-3 py-2">{record.status}</td>
                              <td className="px-3 py-2">
                                {displayTime(record.checkInAt)}
                              </td>
                              <td className="px-3 py-2">
                                {displayTime(record.checkOutAt)}
                                {record.checkoutSource === "SYSTEM_AUTO_CHECKOUT" && <span className="block text-xs text-slate-500">System automatic checkout</span>}
                                {record.checkOutAt && !record.checkoutSource && <span className="block text-xs text-slate-500">Historical checkout · source not recorded</span>}
                              </td>
                              <td className="px-3 py-2">
                                {formatLateDuration(record.lateMinutes)}
                              </td>
                            </tr>
                          )),
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </details>
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border bg-white p-4">
                <h2 className="font-semibold">
                  Exceptions and verification events
                </h2>
                <ul className="mt-3 divide-y">
                  {[
                    ...data.exceptions.map((item) => ({
                      id: item.id,
                      label: item.type,
                      when: item.createdAt,
                      who: `${item.employee.firstName} ${item.employee.lastName} (${item.employee.employeeCode})`,
                      detail: item.message,
                      canResolve: true,
                      leaveConflict: item.type === "LEAVE_ATTENDANCE_CONFLICT",
                    })),
                    ...data.events.map((item) => ({
                      id: item.id,
                      label: item.eventType,
                      when: item.occurredAt,
                      who: `${item.employee.firstName} ${item.employee.lastName} (${item.employee.employeeCode})`,
                      detail:
                        [
                          item.attempt?.reasonCode,
                          item.attempt?.score !== null &&
                          item.attempt?.score !== undefined
                            ? `cosine ${item.attempt.score.toFixed(4)} (threshold ${item.attempt.threshold})`
                            : null,
                          item.attempt?.durationMs
                            ? `${item.attempt.durationMs}ms`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Recorded server-side",
                      canResolve: false,
                      leaveConflict: false,
                    })),
                  ].map((item) => (
                    <li key={item.id} className="py-2 text-sm">
                      <strong>{item.label}</strong> · {item.who}
                      <span className="block text-xs text-slate-500">
                        {displayTime(item.when)} · {item.detail}
                      </span>
                      {item.canResolve && (
                        <button
                          onClick={() =>
                            void resolveException(item.id, item.leaveConflict)
                          }
                          className="mt-1 text-xs text-[#7f303a] underline"
                        >
                          {item.leaveConflict
                            ? "Resolve attendance vs leave"
                            : "Resolve with reason"}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border bg-white p-4">
                <h2 className="font-semibold">Pending correction requests</h2>
                <ul className="mt-3 divide-y">
                  {corrections.map((item) => (
                    <li key={item.id} className="py-3 text-sm">
                      <strong>
                        {item.employee.firstName} {item.employee.lastName} ·{" "}
                        {item.employee.employeeCode}
                      </strong>
                      <p>
                        {item.attendanceDate.slice(0, 10)} · Requested check-in{" "}
                        {displayTime(item.requestedCheckInAt)} · check-out{" "}
                        {displayTime(item.requestedCheckOutAt)}
                      </p>
                      <p className="text-slate-600">{item.reason}</p>
                      <div className="mt-2 flex gap-2">
                        <button
                          onClick={() => void review(item.id, "approve")}
                          className="rounded bg-emerald-700 px-3 py-1.5 text-white"
                        >
                          Approve
                        </button>
                        <button
                          onClick={() => void review(item.id, "reject")}
                          className="rounded border px-3 py-1.5"
                        >
                          Reject
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                {!corrections.length && (
                  <p className="mt-2 text-sm text-slate-500">
                    No pending correction requests.
                  </p>
                )}
              </div>
            </section>
          </>
        )}
        <AttendanceSummaryAdmin />
      </div>
    </main>
  );
}
