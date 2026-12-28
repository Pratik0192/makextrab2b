"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";

type DayResult = {
  date: string;
  status: string;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  actualCheckInAt: string | null;
  actualCheckOutAt: string | null;
  policyVersion: string | null;
  checkoutSource: string | null;
  automaticCheckoutProcessedAt: string | null;
  attendanceDurationMinutes: number | null;
  scheduledWorkingMinutes: number | null;
  grossWorkedMinutes: number | null;
  netWorkedMinutes: number | null;
  actualLateMinutes: number | null;
  chargeableLateMinutes: number | null;
  actualEarlyDepartureMinutes: number | null;
  chargeableEarlyDepartureMinutes: number | null;
  potentialOvertimeMinutes: number | null;
  approvedOvertimeMinutes: number;
  paidDayContribution: number | null;
  unpaidDayContribution: number | null;
  lateDeduction: string | null;
  earlyDepartureDeduction: string | null;
  exception: string | null;
};
type SummaryEmployee = {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  department: { name: string } | null;
  designation: { name: string } | null;
};
type Result = {
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string | null;
    designation: string | null;
  };
  counts: Record<string, number>;
  totals: Record<string, number>;
  monthlyPolicy?: { policyVersion: string; selectedMonth: string; totalCalendarDays: number; weeklyOffDates: string[]; applicableWeeklyOffDays: number; salaryDivisor: number | null; eligibleWorkingDays: number; referenceRule: string };
  salary: Record<string, string | number | null>;
  days: DayResult[];
};
type Summary = {
  id: string;
  month: string;
  status: string;
  calculationStatus: string;
  blockingIssues: unknown;
  configurationSnapshot?: unknown;
  result: Result;
  paidDays: string;
  totalAttendanceImpact: string;
  calculatedAt: string;
  reviewedAt: string | null;
  approvedAt: string | null;
  lockedAt: string | null;
  version: number;
  employee: SummaryEmployee;
};
type Master = { id: string; name: string };
const monthToday = () =>
  new Date()
    .toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
    .slice(0, 7);
const readableMinutes = (value: number | null | undefined) => {
  if (value === null || value === undefined) return "—";
  const hours = Math.floor(value / 60),
    minutes = value % 60;
  return `${hours ? `${hours}h ` : ""}${minutes}m`;
};
const inr = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? `₹${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "—";
const errorText = (error: unknown) =>
  (error as { response?: { data?: { error?: string } } }).response?.data
    ?.error || "The attendance summary request failed.";
const blockersFor = (item: Summary) =>
  Array.isArray(item.blockingIssues)
    ? item.blockingIssues.filter((issue): issue is string => typeof issue === "string")
    : [];
const usesAutomaticPolicyOnly = (days: DayResult[]) => days.length > 0 && days.every((day) => day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" || day.status === "NOT_EMPLOYED" || day.status === "FUTURE");

export default function AttendanceSummaryAdmin() {
  const [month, setMonth] = useState(monthToday());
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [calculationStatus, setCalculationStatus] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [designationId, setDesignationId] = useState("");
  const [departments, setDepartments] = useState<Master[]>([]);
  const [designations, setDesignations] = useState<Master[]>([]);
  const [items, setItems] = useState<Summary[]>([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [pendingExceptions, setPendingExceptions] = useState(0);
  const [pendingCorrections, setPendingCorrections] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transitioning, setTransitioning] = useState<{ id: string; action: "review" | "approve" | "lock" | "reopen" } | null>(null);
  const [detail, setDetail] = useState<Summary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get("/api/hrms/attendance/summaries", {
        params: {
          month,
          page,
          q: query,
          status: status || undefined,
          calculationStatus: calculationStatus || undefined,
          departmentId: departmentId || undefined,
          designationId: designationId || undefined,
        },
        headers: { "Cache-Control": "no-store" },
      });
      setItems(response.data.items || []);
      setPages(response.data.pagination?.pages || 1);
      setTotal(response.data.pagination?.total || 0);
      setPendingExceptions(response.data.pendingExceptions || 0);
      setPendingCorrections(response.data.pendingCorrections || 0);
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [
    month,
    page,
    query,
    status,
    calculationStatus,
    departmentId,
    designationId,
  ]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    const refresh = () => {
      void load();
    };
    window.addEventListener("hrms-attendance-summary-refresh", refresh);
    return () =>
      window.removeEventListener("hrms-attendance-summary-refresh", refresh);
  }, [load]);
  useEffect(() => {
    void Promise.all([
      api.get("/api/hrms/departments"),
      api.get("/api/hrms/designations"),
    ])
      .then(([d, g]) => {
        setDepartments(d.data.items || []);
        setDesignations(g.data.items || []);
      })
      .catch(() => undefined);
  }, []);

  async function calculate(employeeId?: string) {
    if (busy) return;
    setBusy(true);
    try {
      const response = await api.post(
        "/api/hrms/attendance/summaries/calculate",
        { month, ...(employeeId ? { employeeId } : {}) },
      );
      toast.success(
        `Calculated ${response.data.calculated} employee summary${response.data.calculated === 1 ? "" : "ies"}.`,
      );
      await load();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function openDetail(item: Summary) {
    try {
      const response = await api.get(
        `/api/hrms/attendance/summaries/${item.id}`,
        { headers: { "Cache-Control": "no-store" } },
      );
      setDetail(response.data.item);
    } catch (error) {
      toast.error(errorText(error));
    }
  }

  async function transition(
    item: Summary,
    action: "review" | "approve" | "lock" | "reopen",
  ) {
    if ((action === "review" || action === "approve") && item.calculationStatus !== "READY") {
      const blockers = blockersFor(item);
      toast.error(
        blockers.length
          ? `This summary cannot be ${action === "review" ? "reviewed" : "approved"} yet: ${blockers.join(" · ")}`
          : "This summary has calculation blockers. Recalculate it and resolve the listed blockers before continuing.",
      );
      return;
    }
    let reason: string | undefined;
    if (action === "reopen") {
      const value = window.prompt("Reason for reopening this summary:");
      if (value === null) return;
      reason = value.trim();
      if (!reason) {
        toast.error("A reopening reason is required.");
        return;
      }
    } else if (
      !window.confirm(
        `${action[0].toUpperCase()}${action.slice(1)} attendance summary for ${item.employee.firstName} ${item.employee.lastName}?`,
      )
    )
      return;
    setBusy(true);
    setTransitioning({ id: item.id, action });
    try {
      const response = await api.post(
        `/api/hrms/attendance/summaries/${item.id}`,
        { action, version: item.version, reason },
      );
      toast.success(
        `Summary ${action === "review" ? "reviewed" : action === "approve" ? "approved" : action === "lock" ? "locked" : "reopened"}.`,
      );
      if (detail?.id === item.id) setDetail(response.data.item);
      await load();
    } catch (error) {
      toast.error(errorText(error));
    } finally {
      setTransitioning(null);
      setBusy(false);
    }
  }

  const overview = useMemo(
    () =>
      items.reduce(
        (totals, item) => {
          const result = item.result;
          for (const key of [
            "presentDays",
            "absentDays",
            "halfDays",
            "paidLeaveDays",
            "unpaidLeaveDays",
            "weeklyOffs",
            "lateArrivals",
            "actualLateMinutes",
            "actualEarlyDepartureMinutes",
            "potentialOvertimeMinutes",
          ]) {
            const source = key in result.counts ? result.counts : result.totals;
            totals[key] = (totals[key] || 0) + (Number(source[key]) || 0);
          }
          totals.totalAttendanceImpact =
            (totals.totalAttendanceImpact || 0) +
            (Number(item.totalAttendanceImpact) || 0);
          return totals;
        },
        {} as Record<string, number>,
      ),
    [items],
  );
  const automaticPolicyOnly = items.length > 0 && items.every((item) => usesAutomaticPolicyOnly(item.result.days));

  return (
    <section className="mt-6 space-y-4 rounded-xl border bg-white p-4 sm:p-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            Monthly attendance calculations
          </h2>
          <p className="text-sm text-slate-500">
            Payroll preparation estimates · INR · Asia/Kolkata
          </p>
        </div>
        <button
          disabled={busy || loading}
          onClick={() => void calculate()}
          className="rounded bg-[#572b30] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Working…" : "Calculate month"}
        </button>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-xs font-medium">
          Month
          <input
            type="month"
            value={month}
            onChange={(event) => {
              setMonth(event.target.value);
              setPage(1);
            }}
            className="mt-1 block w-full rounded border px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-medium">
          Employee
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(1);
            }}
            placeholder="Name or employee ID"
            className="mt-1 block w-full rounded border px-3 py-2 text-sm"
          />
        </label>
        <label className="text-xs font-medium">
          Department
          <select
            value={departmentId}
            onChange={(event) => {
              setDepartmentId(event.target.value);
              setPage(1);
            }}
            className="mt-1 block w-full rounded border px-3 py-2 text-sm"
          >
            <option value="">All departments</option>
            {departments.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium">
          Designation
          <select
            value={designationId}
            onChange={(event) => {
              setDesignationId(event.target.value);
              setPage(1);
            }}
            className="mt-1 block w-full rounded border px-3 py-2 text-sm"
          >
            <option value="">All designations</option>
            {designations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium">
          Review status
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 block w-full rounded border px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            {["DRAFT", "CALCULATED", "REVIEWED", "APPROVED", "LOCKED"].map(
              (value) => (
                <option key={value}>{value}</option>
              ),
            )}
          </select>
        </label>
        <label className="text-xs font-medium">
          Calculation
          <select
            value={calculationStatus}
            onChange={(event) => {
              setCalculationStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 block w-full rounded border px-3 py-2 text-sm"
          >
            <option value="">All calculations</option>
            <option>READY</option>
            <option>BLOCKED</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-6">
        {[
          ["Employees", total],
          ["Present", overview.presentDays],
          ["Absent", overview.absentDays],
          ["Paid leave", overview.paidLeaveDays],
          ["Unpaid leave", overview.unpaidLeaveDays],
          ["Late minutes", overview.actualLateMinutes],
          ["Early minutes", automaticPolicyOnly ? "Not tracked" : overview.actualEarlyDepartureMinutes],
          [
            "Potential overtime",
            automaticPolicyOnly ? "Not tracked" : readableMinutes(overview.potentialOvertimeMinutes),
          ],
          ["Attendance impact", inr(overview.totalAttendanceImpact)],
          ["Open exceptions", pendingExceptions],
          ["Pending corrections", pendingCorrections],
          [
            "Pending approvals",
            items.filter((item) =>
              ["CALCULATED", "REVIEWED"].includes(item.status),
            ).length,
          ],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-sm font-semibold">{value}</p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[1200px] text-left text-xs">
          <thead className="bg-slate-50">
            <tr>
              {[
                "Employee",
                "Working",
                "Present",
                "Absent",
                "Half-days",
                "Paid days",
                "Late",
                "Early",
                "Overtime",
                "Impact",
                "Review",
                "Actions",
              ].map((name) => (
                <th key={name} className="px-3 py-2 font-semibold">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const result = item.result;
              const totals = result.totals;
              const counts = result.counts;
              const revisedPolicy = usesAutomaticPolicyOnly(result.days);
              return (
                <tr key={item.id} className="border-t align-top">
                  <td className="px-3 py-2">
                    {item.employee.firstName} {item.employee.lastName}
                    <span className="block text-slate-500">
                      {item.employee.employeeCode} ·{" "}
                      {item.employee.department?.name || "—"}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {counts.scheduledWorkingDays ?? "—"}
                  </td>
                  <td className="px-3 py-2">{counts.presentDays ?? "—"}</td>
                  <td className="px-3 py-2">{counts.absentDays ?? "—"}</td>
                  <td className="px-3 py-2">{counts.halfDays ?? "—"}</td>
                  <td className="px-3 py-2">{item.paidDays}</td>
                  <td className="px-3 py-2">
                    {readableMinutes(totals.actualLateMinutes)}
                  </td>
                  <td className="px-3 py-2">
                    {revisedPolicy ? "Not tracked" : readableMinutes(totals.actualEarlyDepartureMinutes)}
                  </td>
                  <td className="px-3 py-2">
                    {revisedPolicy ? "Not tracked" : readableMinutes(totals.potentialOvertimeMinutes)}
                  </td>
                  <td className="px-3 py-2">
                    {inr(item.totalAttendanceImpact)}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={
                        item.calculationStatus === "BLOCKED"
                          ? "font-semibold text-rose-700"
                          : "text-emerald-700"
                      }
                    >
                      {item.status} · {item.calculationStatus}
                    </span>
                  </td>
                  <td className="space-x-2 px-3 py-2">
                    <button
                      className="text-[#7f303a] underline"
                      onClick={() => void openDetail(item)}
                    >
                      Breakdown
                    </button>
                    <button
                      className="text-[#7f303a] underline"
                      disabled={busy}
                      onClick={() => void calculate(item.employee.id)}
                    >
                      Recalculate
                    </button>
                    {item.status === "CALCULATED" && (
                      <button
                        className="text-[#7f303a] underline"
                        disabled={busy}
                        onClick={() => void transition(item, "review")}
                      >
                        {transitioning?.id === item.id && transitioning.action === "review" ? "Reviewing…" : "Review"}
                      </button>
                    )}
                    {item.status === "REVIEWED" && (
                      <button
                        className="text-[#7f303a] underline"
                        disabled={busy}
                        onClick={() => void transition(item, "approve")}
                      >
                        {transitioning?.id === item.id && transitioning.action === "approve" ? "Approving…" : "Approve"}
                      </button>
                    )}
                    {item.status === "APPROVED" && (
                      <button
                        className="text-[#7f303a] underline"
                        disabled={busy}
                        onClick={() => void transition(item, "lock")}
                      >
                        {transitioning?.id === item.id && transitioning.action === "lock" ? "Locking…" : "Lock"}
                      </button>
                    )}
                    {["APPROVED", "LOCKED"].includes(item.status) && (
                      <button
                        className="text-rose-700 underline"
                        disabled={busy}
                        onClick={() => void transition(item, "reopen")}
                      >
                        {transitioning?.id === item.id && transitioning.action === "reopen" ? "Reopening…" : "Reopen"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {loading && (
          <p className="p-4 text-sm text-slate-500">Loading summaries…</p>
        )}
        {!loading && !items.length && (
          <p className="p-4 text-sm text-slate-500">
            No summaries for this month. Calculate the month to generate them
            from attendance records.
          </p>
        )}
      </div>
      <div className="flex items-center justify-between">
        <span className="text-xs text-slate-500">
          Page {page} of {pages}
        </span>
        <div className="flex gap-2">
          <button
            disabled={page <= 1 || loading}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="rounded border px-3 py-1 text-sm disabled:opacity-40"
          >
            Previous
          </button>
          <button
            disabled={page >= pages || loading}
            onClick={() => setPage((value) => Math.min(pages, value + 1))}
            className="rounded border px-3 py-1 text-sm disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
      {detail && (
        <div className="space-y-3 rounded-lg border bg-slate-50 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">
                {detail.employee.firstName} {detail.employee.lastName} ·{" "}
                {detail.month.slice(0, 7)} breakdown
              </h3>
              <p className="text-xs text-slate-500">
                {detail.status} · version {detail.version} · calculated{" "}
                {new Date(detail.calculatedAt).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}
              </p>
            </div>
            <button
              onClick={() => setDetail(null)}
              className="rounded border px-3 py-1 text-sm"
            >
              Close
            </button>
          </div>
          {Array.isArray(detail.blockingIssues) &&
            detail.blockingIssues.length > 0 && (
              <div className="rounded border border-amber-300 bg-amber-50 p-3 text-sm">
                <strong>Approval blockers</strong>
                <ul className="mt-1 list-disc pl-5">
                  {detail.blockingIssues.map((issue, index) => (
                    <li key={index}>{String(issue)}</li>
                  ))}
                </ul>
              </div>
            )}
          <p className="text-sm">
            Fixed salary {inr(detail.result.salary.monthlyFixedSalary)} · Daily
            rate {inr(detail.result.salary.dailySalaryRate)} · Per minute{" "}
            {inr(detail.result.salary.perMinuteRate)} · Estimated earned fixed
            salary {inr(detail.result.salary.estimatedEarnedFixedSalary)} ·
            Estimated after time deductions{" "}
            {inr(detail.result.salary.estimatedAfterTimeDeductions)}
          </p>
          {detail.result.monthlyPolicy && (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Selected month", detail.result.monthlyPolicy.selectedMonth],
                ["Calendar days", detail.result.monthlyPolicy.totalCalendarDays],
                ["Applicable weekly offs", detail.result.monthlyPolicy.applicableWeeklyOffDays],
                ["Monthly working-day divisor", detail.result.monthlyPolicy.salaryDivisor ?? "Blocked: schedule unresolved"],
                ["Employee eligible working days", detail.result.monthlyPolicy.eligibleWorkingDays],
                ["Present days", detail.result.counts.presentDays],
                ["Paid leave days", detail.result.counts.paidLeaveDays],
                ["Half-day payable contribution", detail.result.days.filter((day) => day.status === "HALF_DAY").reduce((sum, day) => sum + (day.paidDayContribution ?? 0), 0)],
                ["Total payable days", detail.result.totals.paidDays],
                ["Fixed monthly salary", inr(detail.result.salary.monthlyFixedSalary)],
                ["Daily salary rate", inr(detail.result.salary.dailySalaryRate)],
                ["Per-minute salary rate", inr(detail.result.salary.perMinuteRate)],
                ["Estimated earned salary", inr(detail.result.salary.estimatedEarnedFixedSalary)],
                ["Applicable attendance deductions", inr(detail.result.salary.totalAttendanceImpact)],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded border bg-white p-2">
                  <p className="text-xs text-slate-500">{String(label)}</p>
                  <p className="mt-1 text-sm font-medium">{String(value ?? "—")}</p>
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-slate-600">
            Absence, unpaid leave, and half-day reductions are informational
            because those days already change paid days. Formula: monthly salary
            ÷ divisor × paid days; time deductions are added only when
            configured and not overlapping a partial-day reduction.
          </p>
          <p className="text-xs text-slate-500">For automatic-checkout policy rows, attendance duration is calculated from check-in to scheduled shift end and does not prove continuous physical presence.</p>
          {detail.configurationSnapshot !== undefined && (
            <details className="text-xs">
              <summary className="cursor-pointer">
                Calculation configuration snapshot
              </summary>
              <pre className="mt-1 overflow-x-auto rounded bg-white p-2">
                {JSON.stringify(detail.configurationSnapshot, null, 2)}
              </pre>
            </details>
          )}
          <div className="overflow-x-auto rounded border bg-white">
            <table className="w-full min-w-[1050px] text-left text-xs">
              <thead className="bg-slate-100">
                <tr>
                  {[
                    "Date",
                    "Status",
                    "Scheduled",
                    "Check-in",
                    "Check-out",
                    "Attendance duration (info)",
                    "Late actual/chargeable",
                    "Early actual/chargeable",
                    "Potential OT",
                    "Paid day",
                    "Deductions",
                    "Exception",
                  ].map((label) => (
                    <th key={label} className="px-2 py-2">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {detail.result.days.map((day) => (
                  <tr key={day.date} className="border-t">
                    <td className="px-2 py-2">{day.date}</td>
                    <td className="px-2 py-2">{day.status}</td>
                    <td className="px-2 py-2">
                      {day.scheduledStart
                        ? `${new Date(day.scheduledStart).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}–${new Date(day.scheduledEnd!).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}`
                        : "—"}
                    </td>
                    <td className="px-2 py-2">
                      {day.actualCheckInAt
                        ? new Date(day.actualCheckInAt).toLocaleTimeString(
                            "en-IN",
                            { timeZone: "Asia/Kolkata" },
                          )
                        : "—"}
                    </td>
                    <td className="px-2 py-2">
                      {day.actualCheckOutAt
                        ? new Date(day.actualCheckOutAt).toLocaleTimeString(
                            "en-IN",
                            { timeZone: "Asia/Kolkata" },
                          )
                        : "—"}
                      {day.checkoutSource === "SYSTEM_AUTO_CHECKOUT" && <small className="block text-slate-500">System automatic checkout</small>}
                      {day.automaticCheckoutProcessedAt && <small className="block text-slate-500">Processed {new Date(day.automaticCheckoutProcessedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</small>}
                      {day.checkoutSource === "ADMIN_CORRECTION" && <small className="block text-slate-500">Administrator correction</small>}
                      {day.actualCheckOutAt && !day.checkoutSource && <small className="block text-slate-500">Historical checkout · source not recorded</small>}
                    </td>
                    <td className="px-2 py-2">
                      {readableMinutes(day.attendanceDurationMinutes ?? day.netWorkedMinutes)}
                    </td>
                    <td className="px-2 py-2">
                      {readableMinutes(day.actualLateMinutes)} /{" "}
                      {readableMinutes(day.chargeableLateMinutes)}
                    </td>
                    <td className="px-2 py-2">
                      {day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : `${readableMinutes(day.actualEarlyDepartureMinutes)} / ${readableMinutes(day.chargeableEarlyDepartureMinutes)}`}
                    </td>
                    <td className="px-2 py-2">
                      {day.policyVersion === "CHECK_IN_LATE_DEDUCTION_V1" ? "Not tracked" : readableMinutes(day.potentialOvertimeMinutes)}
                    </td>
                    <td className="px-2 py-2">
                      {day.paidDayContribution ?? "—"}
                    </td>
                    <td className="px-2 py-2">
                      {day.lateDeduction ? inr(day.lateDeduction) : "—"} /{" "}
                      {day.earlyDepartureDeduction
                        ? inr(day.earlyDepartureDeduction)
                        : "—"}
                    </td>
                    <td className="px-2 py-2">{day.exception || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Link
            href="/admin/hrms/attendance"
            className="text-sm text-[#7f303a] underline"
          >
            Open attendance corrections and exceptions
          </Link>
        </div>
      )}
    </section>
  );
}
