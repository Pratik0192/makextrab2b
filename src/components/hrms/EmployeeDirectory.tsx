"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Archive, CalendarDays, ChevronLeft, ChevronRight, Eye, Search, SlidersHorizontal, UserCheck, UserPlus, UsersRound, Clock3, X } from "lucide-react";
import api from "@/lib/axios";
import EmployeeOnboardingForm from "@/components/hrms/EmployeeOnboardingForm";
import EmployeeFilterDrawer from "@/components/hrms/EmployeeFilterDrawer";

type Employee = {
  id: string; employeeCode: string; firstName: string; lastName: string; joiningDate: string;
  employmentType: string; status: string; weeklyOffDay: string | null; archivedAt: string | null;
  department: { name: string } | null; designation: { name: string } | null;
  shift: { name: string; startTime: string; endTime: string } | null;
};
type DirectoryResponse = { items: Employee[]; pagination: { page: number; pageSize: number; total: number; pages: number } };
type Summary = { total?: number; active?: number; onboarding?: number; archived?: number; departments?: number; designations?: number };

const input = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100";
const employmentLabels: Record<string, string> = { FULL_TIME: "Full-time", PART_TIME: "Part-time", CONTRACT: "Contract", INTERN: "Intern" };
const statusLabels: Record<string, string> = { ONBOARDING: "Onboarding", ACTIVE: "Active", INACTIVE: "Inactive", RESIGNED: "Resigned", TERMINATED: "Terminated" };
const statusTone: Record<string, string> = { ONBOARDING: "border-blue-200 bg-blue-50 text-blue-800", ACTIVE: "border-emerald-200 bg-emerald-50 text-emerald-800", INACTIVE: "border-slate-200 bg-slate-100 text-slate-700", RESIGNED: "border-amber-200 bg-amber-50 text-amber-800", TERMINATED: "border-slate-300 bg-slate-100 text-slate-700" };
const countFormatter = new Intl.NumberFormat("en-IN");

function dateLabel(value: string) {
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}
function timeLabel(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value;
  const date = new Date(Date.UTC(2020, 0, 1, hours, minutes));
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" }).format(date);
}
function initials(employee: Employee) {
  return `${employee.firstName.trim().charAt(0)}${employee.lastName.trim().charAt(0)}`.toUpperCase() || "EM";
}
function apiMessage(error: unknown) {
  const response = (error as { response?: { data?: { error?: string } } } | null)?.response;
  return response?.data?.error || "Could not load employee records. Check your connection and try again.";
}

function Metric({ title, value, detail, icon: Icon, tone, loading }: { title: string; value: number | undefined; detail: string; icon: typeof UsersRound; tone: string; loading: boolean }) {
  return <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-500 sm:text-sm">{title}</span><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}><Icon aria-hidden="true" className="h-4 w-4" /></span></div>{loading && value === undefined ? <span aria-hidden="true" className="mt-3 block h-8 w-16 rounded bg-slate-100 motion-safe:animate-pulse" /> : <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{value === undefined ? "—" : countFormatter.format(value)}</p>}<p className="mt-1 text-[11px] text-slate-400">{detail}</p></div>;
}

export default function EmployeeDirectory() {
  const searchParams = useSearchParams();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [archived, setArchived] = useState(false);
  const [sort, setSort] = useState("name");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary>({});
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const loadDirectory = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await api.get<DirectoryResponse>("/api/hrms/employees", { params: { q: query || undefined, page, pageSize: 20, status: status || undefined, archived: archived ? "true" : undefined, sort } });
      setEmployees(response.data.items); setTotal(response.data.pagination.total); setTotalPages(Math.max(1, response.data.pagination.pages));
    } catch (reason) { setError(apiMessage(reason)); }
    finally { setLoading(false); }
  }, [query, page, status, archived, sort]);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true); setSummaryError(null);
    try { const response = await api.get("/api/hrms/dashboard", { headers: { "Cache-Control": "no-store" } }); setSummary(response.data.stats); }
    catch (reason) { setSummaryError(apiMessage(reason)); }
    finally { setSummaryLoading(false); }
  }, []);

  useEffect(() => { void loadDirectory(); }, [loadDirectory]);
  useEffect(() => { void loadSummary(); }, [loadSummary]);
  useEffect(() => { setPage(1); setStatus(searchParams.get("status") ?? ""); }, [searchParams]);

  async function created() {
    setOnboardingOpen(false);
    await Promise.all([loadDirectory(), loadSummary()]);
  }
  const activeAdvancedCount = sort === "name" ? 0 : 1;
  function resetAdvancedFilters() { setSort("name"); setPage(1); }

  return <main className="mx-auto w-full min-w-0 max-w-[1500px] space-y-5">
    <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"><div className="flex min-w-0 items-center gap-4"><span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-pink-100 bg-pink-50 text-[#9D174D]"><UsersRound aria-hidden="true" className="h-7 w-7" /></span><div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-[#9D174D]">Human Resources</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">Employees</h1><p className="mt-1 text-sm text-slate-500">Manage employee records, employment details and workforce assignments.</p></div></div><button type="button" onClick={() => setOnboardingOpen(true)} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D] focus-visible:ring-offset-2"><UserPlus aria-hidden="true" className="h-4 w-4" />Add employee</button></header>

    <section aria-label="Employee workforce summary" className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Total employees" value={summary.total} detail="Current employee records" icon={UsersRound} tone="bg-blue-50 text-blue-700" loading={summaryLoading} /><Metric title="Active employees" value={summary.active} detail="Currently active" icon={UserCheck} tone="bg-emerald-50 text-emerald-700" loading={summaryLoading} /><Metric title="Employees in onboarding" value={summary.onboarding} detail="Onboarding status" icon={UserPlus} tone="bg-violet-50 text-violet-700" loading={summaryLoading} /><Metric title="Archived employees" value={summary.archived} detail="Archived records" icon={Archive} tone="bg-slate-100 text-slate-600" loading={summaryLoading} />{summaryError && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:col-span-2 xl:col-span-4"><span>Workforce summary unavailable. {summaryError}</span><button onClick={() => void loadSummary()} className="rounded border border-amber-300 bg-white px-2.5 py-1.5 font-semibold">Retry</button></div>}</section>

    <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">People operations</p><h2 className="mt-1 text-lg font-semibold text-slate-900">Employee directory</h2><p className="mt-1 text-sm text-slate-500">Search and manage workforce records and assignments.</p></div><p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700">{total === null ? "Count unavailable" : `${countFormatter.format(total)} ${archived ? `archived record${total === 1 ? "" : "s"}` : `employee${total === 1 ? "" : "s"}`} in this view`}</p></div>
      <div className="mt-4 flex flex-col gap-2.5 lg:flex-row lg:items-center"><label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 transition focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100"><Search aria-hidden="true" size={16} className="shrink-0 text-slate-400" /><input value={query} onChange={(event) => { setPage(1); setQuery(event.target.value); }} placeholder="Search employee ID, name or email" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400" aria-label="Search employees" />{query && <button type="button" onClick={() => { setQuery(""); setPage(1); }} aria-label="Clear search" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"><X aria-hidden="true" size={14} /></button>}</label><div className="flex flex-wrap gap-2"><label><span className="sr-only">Filter by employee status</span><select className={`${input} min-w-[140px]`} value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}><option value="">All statuses</option>{Object.entries(statusLabels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label><label><span className="sr-only">Filter current or archived employees</span><select className={`${input} min-w-[170px]`} value={archived ? "archived" : "current"} onChange={(event) => { setPage(1); setArchived(event.target.value === "archived"); }}><option value="current">Current employees</option><option value="archived">Archived employees</option></select></label><button type="button" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog" className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"><SlidersHorizontal aria-hidden="true" size={15} />Advanced{activeAdvancedCount > 0 && <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">{activeAdvancedCount}</span>}</button></div></div></div>

      <div className="overflow-x-auto"><table className="w-full min-w-[920px] text-left text-sm"><thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500"><tr>{["Employee", "Department / designation", "Joining date", "Employment type", "Shift", "Weekly off", "Status", "Actions"].map((heading) => <th key={heading} scope="col" className="px-4 py-3">{heading}</th>)}</tr></thead><tbody>{loading ? Array.from({ length: 6 }, (_, index) => <tr key={index} className="border-t border-slate-100"><td colSpan={8} className="px-4 py-4"><div className="h-8 rounded bg-slate-100 motion-safe:animate-pulse" /></td></tr>) : employees.map((employee) => { const employeeStatus = employee.archivedAt ? "ARCHIVED" : employee.status; const employeeStatusLabel = employeeStatus === "ARCHIVED" ? "Archived" : statusLabels[employeeStatus] || employeeStatus.replaceAll("_", " "); const employeeStatusTone = employeeStatus === "ARCHIVED" ? "border-slate-200 bg-slate-100 text-slate-700" : statusTone[employeeStatus] || "border-slate-200 bg-slate-100 text-slate-700"; return <tr key={employee.id} className="border-t border-slate-100 align-middle transition-colors hover:bg-slate-50/70"><td className="px-4 py-3"><div className="flex min-w-[180px] items-center gap-3"><span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-pink-50 text-xs font-bold text-[#831341] ring-1 ring-pink-100">{initials(employee)}</span><div className="min-w-0"><Link href={`/admin/hrms/employees/${employee.id}`} className="block truncate font-semibold text-slate-900 hover:text-[#9D174D] focus-visible:outline-none focus-visible:underline">{employee.firstName} {employee.lastName}</Link><span className="mt-0.5 block text-xs font-medium text-[#9D174D]">{employee.employeeCode}</span></div></div></td><td className="px-4 py-3"><span className="block font-medium text-slate-800">{employee.department?.name || <span className="text-slate-400">Unassigned</span>}</span><span className="mt-0.5 block text-xs text-slate-500">{employee.designation?.name || "No designation"}</span></td><td className="whitespace-nowrap px-4 py-3 text-slate-700"><span className="inline-flex items-center gap-1.5"><CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-slate-400" />{dateLabel(employee.joiningDate)}</span></td><td className="whitespace-nowrap px-4 py-3 text-slate-700">{employmentLabels[employee.employmentType] || employee.employmentType.replaceAll("_", " ").toLowerCase()}</td><td className="px-4 py-3">{employee.shift ? <><span className="block font-medium text-slate-800">{employee.shift.name}</span><span className="mt-0.5 inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-500"><Clock3 aria-hidden="true" className="h-3 w-3" />{timeLabel(employee.shift.startTime)} – {timeLabel(employee.shift.endTime)}</span></> : <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Unassigned</span>}</td><td className="px-4 py-3">{employee.weeklyOffDay ? <span className="font-medium text-slate-700">{employee.weeklyOffDay[0] + employee.weeklyOffDay.slice(1).toLowerCase()}</span> : <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">Unassigned</span>}</td><td className="px-4 py-3"><span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${employeeStatusTone}`}>{employeeStatusLabel}</span></td><td className="px-4 py-3"><Link aria-label={`View ${employee.firstName} ${employee.lastName}`} href={`/admin/hrms/employees/${employee.id}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 transition hover:border-[#9D174D] hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]"><Eye aria-hidden="true" className="h-4 w-4" />View</Link></td></tr>; })}</tbody></table>
        {!loading && error && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"><span>{error}</span><button onClick={() => void loadDirectory()} className="rounded-md border border-rose-300 bg-white px-3 py-2 font-semibold">Retry</button></div>}
        {!loading && !error && employees.length === 0 && <div className="px-5 py-12 text-center"><span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-500"><UsersRound aria-hidden="true" className="h-5 w-5" /></span><h3 className="mt-3 font-semibold text-slate-900">{query || status ? "No matching employees" : archived ? "No archived employees" : "No employees yet"}</h3><p className="mt-1 text-sm text-slate-500">{query || status ? "Try another search or adjust the filters." : archived ? "Archived employee records will appear here." : "Create an onboarding record to start building the directory."}</p>{!query && !status && !archived && <button onClick={() => setOnboardingOpen(true)} className={`mt-4 ${primaryButton}`}>Add employee</button>}</div>}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-sm"><p className="text-xs text-slate-500">{total === null ? "Directory count unavailable" : total === 0 ? "No records in this view" : `Showing ${countFormatter.format((page - 1) * 20 + 1)}–${countFormatter.format(Math.min(page * 20, total))} of ${countFormatter.format(total)}`}</p><div className="flex items-center gap-2"><button aria-label="Previous page" disabled={page <= 1 || loading} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => setPage((current) => current - 1)}><ChevronLeft className="h-4 w-4" />Previous</button><span className="min-w-20 text-center text-xs text-slate-600">Page {page} of {totalPages}</span><button aria-label="Next page" disabled={page >= totalPages || loading} className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => setPage((current) => current + 1)}>Next<ChevronRight className="h-4 w-4" /></button></div></footer>
    </section>
    <EmployeeFilterDrawer open={filtersOpen} onOpenChange={setFiltersOpen} sort={sort} onSortChange={(value) => { setSort(value); setPage(1); }} onReset={resetAdvancedFilters} activeCount={activeAdvancedCount} />
    {onboardingOpen && <EmployeeOnboardingForm presentation="dialog" onCancel={() => setOnboardingOpen(false)} onCreated={created} />}
  </main>;
}

const primaryButton = "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white hover:bg-[#831341] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]";
