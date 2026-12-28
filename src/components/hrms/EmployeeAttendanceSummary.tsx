"use client";

import { useEffect, useState } from "react";
import api from "@/lib/axios";

type Summary = { month: string; status: string; calculationStatus: string; blockingIssues: unknown; lockedAt?: string | null; result: { monthlyPolicy: Record<string, unknown>; counts: Record<string, number>; totals: Record<string, number>; salary: Record<string, string | number | null>; days: { date: string; status: string; actualCheckInAt: string | null; actualCheckOutAt: string | null; netWorkedMinutes: number | null; actualLateMinutes: number | null; actualEarlyDepartureMinutes: number | null; potentialOvertimeMinutes: number | null; paidDayContribution: number | null; exception: string | null }[] } };
const monthNow = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const duration = (minutes: number | null | undefined) => minutes === null || minutes === undefined ? "—" : `${Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)}h ` : ""}${minutes % 60}m`;

export default function EmployeeAttendanceSummary() {
  const [month, setMonth] = useState(monthNow());
  const [item, setItem] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get("/api/hrms/me/attendance/summary", { params: { month }, headers: { "Cache-Control": "no-store" } }).then((response) => {
      if (active) { setItem(response.data.item); setError(""); }
    }).catch((requestError) => {
      if (active) setError(requestError.response?.data?.error || "Could not load your attendance summary.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month]);
  const result = item?.result;
  return <section className="rounded-xl border bg-white p-5">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">My monthly attendance summary</h2><p className="text-sm text-slate-500">Read-only attendance estimate; not finalized payroll or net salary.</p></div><label className="text-xs font-medium">Month<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="mt-1 block rounded border px-3 py-2 text-sm"/></label></div>
    {loading ? <p className="mt-4 text-sm text-slate-500">Loading monthly summary…</p> : error ? <p role="alert" className="mt-4 text-sm text-rose-700">{error}</p> : !item ? <p className="mt-4 rounded bg-slate-50 p-3 text-sm text-slate-600">No summary is available for this month yet.</p> : <>
      <p className="mt-3 text-sm"><strong>Status:</strong> {item.status} · {item.calculationStatus}{item.status === "LOCKED" ? " · Locked for payroll" : " · Provisional / awaiting authorized review"}</p>
      {Array.isArray(item.blockingIssues) && item.blockingIssues.length > 0 && <ul className="mt-2 list-disc rounded bg-amber-50 p-3 pl-8 text-xs text-amber-900">{item.blockingIssues.map((issue, index) => <li key={index}>{String(issue)}</li>)}</ul>}
      {result && <><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Selected month", result.monthlyPolicy.selectedMonth ?? item.month.slice(0, 7)], ["Calendar days", result.monthlyPolicy.totalCalendarDays], ["Applicable weekly offs", result.monthlyPolicy.applicableWeeklyOffDays], ["Monthly working-day divisor", result.monthlyPolicy.salaryDivisor], ["Eligible working days", result.monthlyPolicy.eligibleWorkingDays], ["Fixed monthly salary", result.salary.monthlyFixedSalary], ["Daily salary rate", result.salary.dailySalaryRate], ["Per-minute rate", result.salary.perMinuteRate], ["Estimated earned salary", result.salary.estimatedEarnedFixedSalary], ["Attendance deductions", result.salary.totalAttendanceImpact]].map(([label, value]) => <div key={String(label)} className="rounded-lg border bg-slate-50 p-3"><p className="text-xs text-slate-500">{String(label)}</p><p className="mt-1 text-sm font-semibold">{value === null || value === undefined ? "—" : String(label).includes("salary") || String(label).includes("rate") || String(label).includes("deductions") ? `₹${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : String(value)}</p></div>)}</div><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">{[["Scheduled workdays", result.counts.scheduledWorkingDays], ["Present", result.counts.presentDays], ["Absent", result.counts.absentDays], ["Half-days", result.counts.halfDays], ["Paid leave days", result.counts.paidLeaveDays], ["Unpaid leave days", result.counts.unpaidLeaveDays], ["Weekly offs", result.counts.weeklyOffs], ["Holidays", result.counts.publicHolidays], ["Payable days", result.totals.paidDays], ["Late arrivals", result.totals.lateArrivals], ["Recorded late minutes", duration(result.totals.actualLateMinutes)], ["Chargeable late minutes", duration(result.totals.chargeableLateMinutes)], ["Early departures", result.totals.earlyDepartures], ["Recorded early minutes", duration(result.totals.actualEarlyDepartureMinutes)], ["Chargeable early minutes", duration(result.totals.chargeableEarlyDepartureMinutes)], ["Potential overtime", duration(result.totals.potentialOvertimeMinutes)]].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-sm font-semibold">{value ?? "—"}</p></div>)}</div>
        <div className="mt-4 overflow-x-auto rounded-lg border"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-slate-50"><tr>{["Date", "Status", "Check-in", "Check-out", "Worked", "Late", "Early", "Potential OT", "Paid day", "Exception"].map((label) => <th key={label} className="px-2 py-2">{label}</th>)}</tr></thead><tbody>{result.days.map((day) => <tr key={day.date} className="border-t"><td className="px-2 py-2">{day.date}</td><td className="px-2 py-2">{day.status}</td><td className="px-2 py-2">{day.actualCheckInAt ? new Date(day.actualCheckInAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</td><td className="px-2 py-2">{day.actualCheckOutAt ? new Date(day.actualCheckOutAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</td><td className="px-2 py-2">{duration(day.netWorkedMinutes)}</td><td className="px-2 py-2">{duration(day.actualLateMinutes)}</td><td className="px-2 py-2">{duration(day.actualEarlyDepartureMinutes)}</td><td className="px-2 py-2">{duration(day.potentialOvertimeMinutes)}</td><td className="px-2 py-2">{day.paidDayContribution ?? "—"}</td><td className="px-2 py-2">{day.exception || "—"}</td></tr>)}</tbody></table></div></>}
    </>}
  </section>;
}
