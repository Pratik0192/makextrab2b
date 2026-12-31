"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  Building2,
  CalendarCheck,
  Check,
  CircleCheck,
  Clock3,
  ContactRound,
  FileClock,
  HeartPulse,
  Landmark,
  UserCheck,
  UserPlus,
  UsersRound,
  Wallet,
  XCircle,
} from "lucide-react";

type DashboardData = {
  today?: {
    date: string;
    present: number;
    absent: number | null;
    absenceUnavailableReason?: string;
    onLeave: number;
    late: number;
    pendingCorrections: number;
    pendingLeave: number;
  };
  payroll?: {
    id: string;
    month: string;
    status: string;
    employeesIncluded: number;
    calculatedEmployees: number;
    exceptions: number;
    calculatedNet: number;
    deductions: number;
    finalisedPayable: number;
    effectivePaid: number;
    outstanding: number;
  } | null;
};

type HrmsDashboardProps = {
  stats: Record<string, number>;
  summary: DashboardData;
  salary: number | null;
  loading: boolean;
  dashboardError: string | null;
  salaryError: string | null;
  onRetry: () => void;
};

const payrollStages = ["DRAFT", "CALCULATED", "REVIEWED", "APPROVED", "FINALISED", "PAID"] as const;
const stageNames = ["Draft", "Calculated", "Reviewed", "Approved", "Finalised", "Paid"];
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

function formatDate(value?: string) {
  if (!value) return "Date unavailable";
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "UTC" }).format(date);
}

function metricValue(value: number | undefined) {
  return value === undefined ? "—" : number.format(value);
}

function payrollStatusLabel(status: string) {
  return status.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function SectionTitle({ eyebrow, title }: { eyebrow?: string; title: string }) {
  return <div className="mb-4 flex items-end justify-between gap-3"><div>{eyebrow && <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{eyebrow}</p>}<h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2></div></div>;
}

export default function HrmsDashboard({ stats, summary, salary, loading, dashboardError, salaryError, onRetry }: HrmsDashboardProps) {
  const today = summary.today;
  const payroll = summary.payroll;
  const stageIndex = payroll ? payrollStages.indexOf(payroll.status as (typeof payrollStages)[number]) : -1;
  const payrollFinalised = payroll ? ["FINALISED", "PAID"].includes(payroll.status) : false;
  const actionItems = [
    { label: "Pending leave requests", count: today?.pendingLeave, href: "/admin/hrms/leave", icon: CalendarCheck, tone: "amber" as const },
    { label: "Attendance corrections", count: today?.pendingCorrections, href: "/admin/hrms/attendance", icon: FileClock, tone: "amber" as const },
    { label: "Payroll exceptions", count: payroll?.exceptions, href: "/admin/payroll", icon: AlertCircle, tone: "rose" as const },
    { label: "Pending onboarding", count: stats.onboarding, href: "/admin/hrms/employees?status=ONBOARDING", icon: UserPlus, tone: "blue" as const },
    { label: "Pending employee exits", count: stats.pendingExits, href: "/admin/hrms/employees", icon: XCircle, tone: "rose" as const },
  ].sort((a, b) => Number((b.count ?? 0) > 0) - Number((a.count ?? 0) > 0));
  const hasActions = actionItems.some((item) => (item.count ?? 0) > 0);
  const hasDashboardData = Object.keys(stats).length > 0 || Boolean(today) || summary.payroll !== undefined;

  const payrollHasCalculation = payroll ? ["CALCULATED", "REVIEWED", "APPROVED", "FINALISED", "PAID"].includes(payroll.status) : false;

  return <main className="mx-auto w-full min-w-0 max-w-[1500px] space-y-6">
    <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-pink-100 bg-pink-50 text-[#9D174D]"><HeartPulse aria-hidden="true" className="h-7 w-7" /></div>
        <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-[#9D174D]">Human Resources</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">HRMS Dashboard</h1><p className="mt-1 text-sm text-slate-500">Monitor your workforce, attendance, employee lifecycle and payroll operations.</p><p className="mt-2 text-xs font-medium text-slate-500">Business date · {formatDate(today?.date)}</p></div>
      </div>
      <Link href="/admin/hrms/employees/new" className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2"><UserPlus aria-hidden="true" className="h-4 w-4" />Add employee</Link>
    </header>

    {dashboardError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{dashboardError}</span><button onClick={onRetry} className="rounded-md border border-rose-300 bg-white px-3 py-1.5 font-medium hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500">Retry dashboard</button></div>}

    <section>
      <SectionTitle eyebrow="People and organization" title="Workforce overview" />
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Total employees", value: stats.total, href: "/admin/hrms/employees", icon: UsersRound, style: "bg-blue-50 text-blue-700", note: "Employee records" },
          { label: "Active employees", value: stats.active, href: "/admin/hrms/employees?status=ACTIVE", icon: UserCheck, style: "bg-emerald-50 text-emerald-700", note: "Currently active" },
          { label: "Departments", value: stats.departments, href: "/admin/hrms/departments", icon: Building2, style: "bg-violet-50 text-violet-700", note: "Active departments" },
          { label: "Designations", value: stats.designations, href: "/admin/hrms/designations", icon: ContactRound, style: "bg-amber-50 text-amber-700", note: "Active designations" },
        ].map((item) => <Link key={item.label} href={item.href} className="group min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2 sm:p-5">
          <div className="flex items-start justify-between gap-3"><span className={`flex h-10 w-10 items-center justify-center rounded-xl ${item.style}`}><item.icon aria-hidden="true" className="h-5 w-5" /></span><ArrowRight aria-hidden="true" className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#9D174D]" /></div>
          <p className="mt-4 text-sm font-medium text-slate-500">{item.label}</p>{item.value === undefined && loading ? <span aria-hidden="true" className="mt-2 block h-8 w-20 rounded bg-slate-100 motion-safe:animate-pulse" /> : <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900">{metricValue(item.value)}</p>}<p className="mt-1 text-xs text-slate-400">{item.note}</p>
        </Link>)}
      </div>
    </section>

    <div className="grid min-w-0 gap-5 xl:grid-cols-[1.2fr_0.8fr]">
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Daily snapshot</p><h2 className="mt-1 text-lg font-semibold text-slate-900">Today&apos;s attendance</h2><p className="mt-1 text-sm text-slate-500">{today ? formatDate(today.date) : "Attendance snapshot"}</p></div><Link href="/admin/hrms/attendance" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 transition hover:border-[#9D174D] hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]">View attendance register <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link></div>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: "Present", value: today?.present, detail: "Late arrivals included", icon: UserCheck, tone: "emerald" },
            { label: "Absent", value: today?.absent, detail: today?.absent === null ? "Unavailable" : "Scheduled employees", icon: XCircle, tone: "slate" },
            { label: "On leave", value: today?.onLeave, detail: "Approved leave", icon: CalendarCheck, tone: "blue" },
            { label: "Late arrivals", value: today?.late, detail: "Subset of present", icon: Clock3, tone: "amber" },
          ].map((item) => <div key={item.label} className={`min-w-0 rounded-xl border p-3 ${item.tone === "emerald" ? "border-emerald-100 bg-emerald-50/60" : item.tone === "blue" ? "border-blue-100 bg-blue-50/60" : item.tone === "amber" ? "border-amber-100 bg-amber-50/60" : "border-slate-200 bg-slate-50"}`}>
            <div className="flex items-center gap-2"><item.icon aria-hidden="true" className={`h-4 w-4 ${item.tone === "emerald" ? "text-emerald-700" : item.tone === "blue" ? "text-blue-700" : item.tone === "amber" ? "text-amber-700" : "text-slate-500"}`} /><span className="truncate text-xs font-medium text-slate-600">{item.label}</span></div>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{item.value === null ? "Unavailable" : metricValue(item.value)}</p><p className="mt-0.5 text-[11px] text-slate-500">{item.value === null ? "Not classified" : item.detail}</p>
          </div>)}
        </div>
        {today?.absent === null && <div className="mt-4 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900"><AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" /><p><span className="font-semibold">Absence count unavailable.</span> {today.absenceUnavailableReason || "A daily absence determination point is not configured."}</p></div>}
        {!today && !loading && !dashboardError && <p className="mt-4 text-sm text-slate-500">Today&apos;s attendance summary is not available.</p>}
      </section>

      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Needs attention</p><h2 className="mt-1 text-lg font-semibold text-slate-900">Action centre</h2></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{hasActions ? `${actionItems.filter((item) => (item.count ?? 0) > 0).length} open` : "Up to date"}</span></div>
        {hasActions ? <div className="divide-y divide-slate-100">{actionItems.filter((item) => (item.count ?? 0) > 0).map((item) => <Link key={item.label} href={item.href} className="group flex min-w-0 items-center gap-3 py-3 first:pt-1 last:pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9D174D]"><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${item.tone === "rose" ? "bg-rose-50 text-rose-700" : item.tone === "amber" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700"}`}><item.icon aria-hidden="true" className="h-4 w-4" /></span><span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700">{item.label}</span><span className={`min-w-8 rounded-md px-2 py-1 text-center text-sm font-semibold ${item.tone === "rose" ? "bg-rose-50 text-rose-700" : item.tone === "amber" ? "bg-amber-50 text-amber-800" : "bg-blue-50 text-blue-700"}`}>{metricValue(item.count)}</span><ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-[#9D174D]" /></Link>)}</div> : !hasDashboardData && loading ? <div aria-label="Loading pending actions" className="space-y-3 py-2">{[0, 1, 2].map((key) => <div key={key} className="h-10 rounded-lg bg-slate-50 motion-safe:animate-pulse" />)}</div> : dashboardError ? <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Action counts are unavailable until dashboard data loads.</p> : <div className="flex items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-4"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-emerald-700"><CircleCheck aria-hidden="true" className="h-5 w-5" /></span><div><p className="text-sm font-semibold text-emerald-900">All clear</p><p className="mt-0.5 text-xs text-emerald-800">No outstanding actions are currently reported.</p></div></div>}
      </section>
    </div>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-4 py-4 sm:px-5">
        <div className="flex min-w-0 items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-pink-50 text-[#9D174D]"><Wallet aria-hidden="true" className="h-5 w-5" /></span><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Compensation</p><h2 className="mt-0.5 truncate text-lg font-semibold text-slate-900">Payroll overview · {payroll?.month || "Current month"}</h2><p className="mt-0.5 text-xs text-slate-500">{payroll ? `${payrollStatusLabel(payroll.status)} · ${payrollFinalised ? "Finalised payroll" : "Provisional calculation"}` : "No payroll run for the current month"}</p></div></div>
        <Link href="/admin/payroll" className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-[#9D174D] px-3.5 text-sm font-semibold text-white transition hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2"><Banknote aria-hidden="true" className="h-4 w-4" />Open payroll register</Link>
      </div>
      {payroll ? <>
        <div className="grid gap-x-5 gap-y-4 px-4 py-5 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
          <div className="rounded-xl bg-pink-50/70 p-4 sm:col-span-2 lg:col-span-1"><p className="text-xs font-medium text-slate-600">{payrollFinalised ? "Finalised payable" : payrollHasCalculation ? "Calculated net · provisional" : "Calculated net"}</p><p className="mt-1 break-words text-2xl font-semibold tracking-tight text-[#831341]">{payrollFinalised ? currency.format(payroll.finalisedPayable) : payrollHasCalculation ? currency.format(payroll.calculatedNet) : "Not calculated"}</p><p className="mt-1 text-[11px] text-slate-500">{payrollFinalised ? "Authoritative finalised amount" : payrollHasCalculation ? "Subject to approval and finalisation" : "Payroll calculation has not run"}</p></div>
          {[
            ["Employees included", metricValue(payroll.employeesIncluded)],
            ["Calculated employees", metricValue(payroll.calculatedEmployees)],
            ["Additional deductions", payrollHasCalculation ? currency.format(payroll.deductions) : "Not calculated"],
            ["Effective paid", payrollFinalised ? currency.format(payroll.effectivePaid) : "Not finalised"],
            ["Outstanding", payrollFinalised ? currency.format(payroll.outstanding) : "Not finalised"],
            ["Payroll exceptions", metricValue(payroll.exceptions)],
          ].map(([label, value]) => <div key={label} className="min-w-0 self-center"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 break-words text-base font-semibold text-slate-800">{value}</p></div>)}
        </div>
        <div className="border-t border-slate-100 px-4 py-4 sm:px-5"><div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold text-slate-800">Payroll workflow</h3><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${payrollFinalised ? "bg-emerald-50 text-emerald-800" : stageIndex >= 0 ? "bg-pink-50 text-[#831341]" : "bg-amber-50 text-amber-800"}`}>{payrollStatusLabel(payroll.status)}</span></div>
          {stageIndex >= 0 ? <ol aria-label={`Payroll workflow, current stage ${stageNames[stageIndex]}`} className="flex min-w-0 gap-1 overflow-x-auto pb-1">{stageNames.map((label, index) => { const completed = index < stageIndex || (index === stageIndex && payroll.status === "PAID"); const current = index === stageIndex && payroll.status !== "PAID"; return <li key={label} aria-current={current ? "step" : undefined} className="flex min-w-[76px] flex-1 items-center"><div className="flex min-w-0 flex-col items-center gap-1.5 text-center"><span className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold ${completed ? "border-emerald-600 bg-emerald-600 text-white" : current ? "border-[#9D174D] bg-[#9D174D] text-white ring-4 ring-pink-100" : "border-slate-200 bg-white text-slate-400"}`}>{completed ? <Check aria-hidden="true" className="h-4 w-4" /> : index + 1}</span><span className={`whitespace-nowrap text-[11px] ${completed ? "font-medium text-emerald-800" : current ? "font-semibold text-[#831341]" : "text-slate-400"}`}>{label}</span></div>{index < stageNames.length - 1 && <span aria-hidden="true" className={`mb-5 mx-1 h-px min-w-3 flex-1 ${index < stageIndex ? "bg-emerald-400" : "bg-slate-200"}`} />}</li>; })}</ol> : <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">This payroll has an exceptional status. Review its authoritative state in the payroll register; no workflow stage is inferred.</p>}
          {payroll.status === "FINALISED" && <p className="mt-2 text-xs text-slate-500">Payroll is finalised. Payment is tracked separately and is not shown as paid until the settlement workflow reports PAID.</p>}
        </div>
      </> : <div className="px-4 py-8 text-center sm:px-5"><span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Landmark aria-hidden="true" className="h-5 w-5" /></span><p className="mt-3 text-sm font-semibold text-slate-800">No payroll run exists for the current month</p><p className="mt-1 text-xs text-slate-500">This dashboard does not create or calculate payroll.</p></div>}
    </section>

    <div className="grid min-w-0 gap-5 lg:grid-cols-2">
      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><SectionTitle eyebrow="Employee lifecycle" title="Workforce changes" /><div className="divide-y divide-slate-100">
        {[
          { label: "Employees in onboarding", value: stats.onboarding, href: "/admin/hrms/employees?status=ONBOARDING", icon: UserPlus, style: "bg-blue-50 text-blue-700" },
          { label: "Pending exits", value: stats.pendingExits, href: "/admin/hrms/employees", icon: XCircle, style: "bg-amber-50 text-amber-700" },
          { label: "Archived employees", value: stats.archived, href: "/admin/hrms/employees", icon: UsersRound, style: "bg-slate-100 text-slate-600" },
        ].map((item) => <Link key={item.label} href={item.href} className="group flex items-center gap-3 py-3 first:pt-0 last:pb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#9D174D]"><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${item.style}`}><item.icon aria-hidden="true" className="h-4 w-4" /></span><span className="min-w-0 flex-1 text-sm font-medium text-slate-700">{item.label}</span><span className="text-sm font-semibold text-slate-900">{metricValue(item.value)}</span><ArrowRight aria-hidden="true" className="h-4 w-4 text-slate-300 group-hover:text-[#9D174D]" /></Link>)}
      </div></section>

      <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div><div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><Wallet aria-hidden="true" className="h-5 w-5" /></span><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Read-only configuration</p><h2 className="mt-1 text-lg font-semibold text-slate-900">Fixed monthly salary</h2></div></div><div className="mt-5">{salaryError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-rose-700"><span>{salaryError}</span><button onClick={onRetry} className="rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500">Retry</button></div> : salary === null ? <p className="text-sm text-slate-500">{loading ? "Loading salary configuration…" : "Salary configuration unavailable."}</p> : <p className="break-words text-2xl font-semibold tracking-tight text-slate-900">{currency.format(salary)}</p>}</div></div><div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"><span className="text-xs text-slate-500">Managed in HRMS settings</span><Link href="/admin/hrms/settings" className="inline-flex items-center gap-1 text-sm font-semibold text-[#9D174D] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]">View HRMS settings <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link></div></section>
    </div>
    {loading && !hasDashboardData && <p aria-live="polite" className="sr-only">Loading HRMS dashboard</p>}
  </main>;
}
