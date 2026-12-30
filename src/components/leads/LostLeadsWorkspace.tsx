"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ArrowRight, ArrowUpRight, CalendarClock, Inbox, MapPin, Search, SlidersHorizontal, UserRoundX, X } from "lucide-react";
import api from "@/lib/axios";
import LostLeadFilterDrawer, { type LostLeadFilterKey } from "@/components/leads/LostLeadFilterDrawer";

type LostLead = {
  id: string;
  referenceNumber: string;
  businessName: string;
  buyerName: string;
  mobile: string;
  city: string;
  state: string;
  assignedTo: { firstName: string; lastName: string } | null;
  lostHistory: Array<{
    reason: string;
    notes: string | null;
    competitorName: string | null;
    priceObjection: string | null;
    lostAt: string;
    reactivationDueAt: string | null;
    reactivatedAt: string | null;
    reactivationStage: string | null;
    reactivationNote: string | null;
  }>;
};

const reasons = ["PRICE_TOO_HIGH", "COMPETITOR_SELECTED", "NO_RESPONSE", "REQUIREMENT_CANCELLED", "PAYMENT_ISSUE", "PRODUCT_UNAVAILABLE", "BUYER_NOT_INTERESTED", "BUSINESS_NOT_VERIFIED", "DUPLICATE_LEAD", "OTHER"];
const reactivationStatuses = ["OVERDUE", "UPCOMING", "SCHEDULED", "NOT_SCHEDULED", "REACTIVATED"];
const label = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());
const date = (value: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export default function LostLeadsWorkspace({ detailBase, salesExecutive = false }: { detailBase: string; salesExecutive?: boolean }) {
  const [items, setItems] = useState<LostLead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [lostFrom, setLostFrom] = useState("");
  const [lostTo, setLostTo] = useState("");
  const [reactivationStatus, setReactivationStatus] = useState("");
  const [reactivationFrom, setReactivationFrom] = useState("");
  const [reactivationTo, setReactivationTo] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [executives, setExecutives] = useState<Array<{ id: string; firstName: string; lastName: string }>>([]);

  useEffect(() => {
    if (!salesExecutive) void api.get("/api/admin/sales-executives").then((response) => setExecutives(response.data.data.items.filter((user: { isActive: boolean }) => user.isActive))).catch(() => {});
  }, [salesExecutive]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      for (const [key, value] of Object.entries({ search, reason, state, city, lostFrom, lostTo, reactivationStatus, reactivationFrom, reactivationTo, assignedToId })) if (value) query.set(key, value);
      const response = await api.get(`/api/admin/leads/lost?${query}`);
      setItems(response.data.data.items);
      setTotal(response.data.data.pagination.total);
    } catch {
      setError("Lost leads could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, reason, state, city, lostFrom, lostTo, reactivationStatus, reactivationFrom, reactivationTo, assignedToId]);

  useEffect(() => { void load(); }, [load]);

  const values: Record<LostLeadFilterKey, string> = { reason, assignedToId, state, city, lostFrom, lostTo, reactivationStatus, reactivationFrom, reactivationTo };
  const activeCount = Object.values(values).filter(Boolean).length;
  const hasFilters = Boolean(search || activeCount);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const resultStart = total ? (page - 1) * pageSize + 1 : 0;
  const resultEnd = Math.min(page * pageSize, total);

  function setFilter(key: LostLeadFilterKey, value: string) {
    setPage(1);
    switch (key) {
      case "reason": setReason(value); break;
      case "assignedToId": setAssignedToId(value); break;
      case "state": setState(value); break;
      case "city": setCity(value); break;
      case "lostFrom": setLostFrom(value); break;
      case "lostTo": setLostTo(value); break;
      case "reactivationStatus": setReactivationStatus(value); break;
      case "reactivationFrom": setReactivationFrom(value); break;
      case "reactivationTo": setReactivationTo(value); break;
    }
  }

  function resetFilters() {
    setSearch(""); setReason(""); setState(""); setCity(""); setLostFrom(""); setLostTo("");
    setReactivationStatus(""); setReactivationFrom(""); setReactivationTo(""); setAssignedToId(""); setPage(1);
  }

  const chips: Array<{ key: LostLeadFilterKey | "search"; title: string; value: string }> = [];
  if (search) chips.push({ key: "search", title: "Search", value: search });
  const chipLabels: Record<LostLeadFilterKey, string> = { reason: "Reason", assignedToId: "Executive", state: "State", city: "City", lostFrom: "Lost from", lostTo: "Lost to", reactivationStatus: "Reactivation", reactivationFrom: "Reactivation from", reactivationTo: "Reactivation to" };
  for (const key of Object.keys(values) as LostLeadFilterKey[]) {
    const value = values[key];
    if (!value) continue;
    let display = value;
    if (key === "reason" || key === "reactivationStatus") display = label(value);
    if (key === "assignedToId") {
      const person = executives.find((executive) => executive.id === value);
      display = person ? `${person.firstName} ${person.lastName}` : "Selected executive";
    }
    if (["lostFrom", "lostTo", "reactivationFrom", "reactivationTo"].includes(key)) display = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));
    chips.push({ key, title: chipLabels[key], value: display });
  }

  function removeChip(key: (typeof chips)[number]["key"]) {
    if (key === "search") { setSearch(""); setPage(1); }
    else setFilter(key, "");
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 text-slate-800">
      <LostLeadFilterDrawer open={filtersOpen} onOpenChange={setFiltersOpen} values={values} onChange={setFilter} onReset={resetFilters} activeCount={activeCount} executives={executives} showExecutive={!salesExecutive} />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9a7547]">Customer &amp; sales</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#452d2d]">Lost Leads</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Review lost opportunities, understand loss reasons and manage scheduled reactivations.</p>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <span className="grid size-9 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><UserRoundX size={17} /></span>
          <div><p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{hasFilters ? "Matching leads" : "Total lost leads"}</p><p className="text-lg font-semibold leading-5 text-slate-900">{loading ? <span className="inline-block h-5 w-10 animate-pulse rounded bg-slate-100 align-middle motion-reduce:animate-none" /> : total.toLocaleString("en-IN")}</p></div>
        </div>
      </header>

      <section aria-label="Lost leads workspace" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-3 sm:p-4">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-slate-200 px-3 transition focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100">
              <Search size={16} className="shrink-0 text-slate-400" />
              <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search lost leads…" aria-label="Search by reference, business, buyer, phone or email" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400" />
              {search && <button type="button" onClick={() => { setSearch(""); setPage(1); }} aria-label="Clear search" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={14} /></button>}
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
              <select value={reason} onChange={(event) => setFilter("reason", event.target.value)} aria-label="Filter by lost reason" className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100"><option value="">All reasons</option>{reasons.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select>
              <select value={reactivationStatus} onChange={(event) => setFilter("reactivationStatus", event.target.value)} aria-label="Filter by reactivation status" className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100"><option value="">All reactivation states</option>{reactivationStatuses.map((value) => <option key={value} value={value}>{label(value)}</option>)}</select>
              {!salesExecutive && <select value={assignedToId} onChange={(event) => setFilter("assignedToId", event.target.value)} aria-label="Filter by sales executive" className="col-span-2 h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100 sm:col-span-1"><option value="">All executives</option>{executives.map((person) => <option key={person.id} value={person.id}>{person.firstName} {person.lastName}</option>)}</select>}
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog" className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 sm:flex-none"><SlidersHorizontal size={15} /> Advanced{activeCount > 0 && <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">{activeCount}</span>}</button>
              {hasFilters && <button type="button" onClick={resetFilters} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"><X size={14} /> Reset</button>}
            </div>
          </div>
          {chips.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3" aria-label="Active filters"><span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Filters</span>{chips.map((chip) => <span key={`${chip.key}-${chip.value}`} className="inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-1 pl-2 pr-1.5 text-[10px] text-slate-600"><span className="font-semibold text-slate-700">{chip.title}:</span><span className="max-w-48 truncate">{chip.value}</span><button type="button" onClick={() => removeChip(chip.key)} aria-label={`Remove ${chip.title} filter`} className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><X size={12} /></button></span>)}<button type="button" onClick={resetFilters} className="ml-1 rounded px-2 py-1 text-[10px] font-semibold text-[#9D174D] transition hover:bg-rose-50">Clear all</button></div>}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
            <thead className="bg-slate-50/80 text-[10px] uppercase tracking-[.08em] text-slate-500"><tr>{["Reference", "Business / buyer", "Mobile", "Location", "Reason", "Lost date", "Executive", "Competitor / price", "Reactivation", "Actions"].map((heading) => <th key={heading} scope="col" className="border-b border-slate-200 px-3 py-3 font-semibold">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? Array.from({ length: Math.min(pageSize, 6) }, (_, index) => <LostLeadSkeletonRow key={`skeleton-${index}`} />) : error ? <tr><td colSpan={10} className="px-4 py-14"><div role="alert" className="mx-auto flex max-w-md flex-col items-center text-center"><span className="grid size-10 place-items-center rounded-full bg-rose-50 text-rose-700"><AlertCircle size={19} /></span><h2 className="mt-3 text-sm font-semibold text-slate-800">Unable to load lost leads</h2><p className="mt-1 text-xs text-slate-500">{error}</p><button type="button" onClick={() => void load()} className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200">Try again</button></div></td></tr> : items.length === 0 ? <tr><td colSpan={10} className="px-4 py-12"><div className="mx-auto flex max-w-md flex-col items-center text-center"><span className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500">{hasFilters ? <Inbox size={19} /> : <UserRoundX size={19} />}</span><h2 className="mt-3 font-semibold text-slate-800">{hasFilters ? "No matching lost leads" : "No lost leads"}</h2><p className="mt-1 text-xs text-slate-500">{hasFilters ? "Try adjusting your search or filters to find the opportunities you are looking for." : "Lost opportunities will appear here along with their reasons and scheduled reactivation dates."}</p>{hasFilters && <button type="button" onClick={resetFilters} className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-[#9D174D] transition hover:bg-rose-50">Clear filters</button>}</div></td></tr> : items.map((lead) => {
                const cycle = lead.lostHistory[0];
                const overdue = Boolean(cycle?.reactivationDueAt && !cycle.reactivatedAt && new Date(cycle.reactivationDueAt) < new Date());
                const initials = lead.businessName.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "—";
                return <tr key={lead.id} className="align-top transition-colors hover:bg-slate-50/70 motion-reduce:transition-none">
                  <td className="whitespace-nowrap px-3 py-3 font-semibold text-[#9D174D]">{lead.referenceNumber}</td>
                  <td className="min-w-52 px-3 py-3"><div className="flex items-start gap-2.5"><span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-[9px] font-semibold text-slate-600">{initials}</span><span className="min-w-0"><strong className="block max-w-48 truncate text-slate-800" title={lead.businessName}>{lead.businessName}</strong><span className="mt-0.5 block max-w-48 truncate text-[10px] text-slate-500" title={lead.buyerName}>{lead.buyerName}</span></span></div></td>
                  <td className="whitespace-nowrap px-3 py-3 text-slate-600">{lead.mobile || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3"><span className="inline-flex items-center gap-1.5 text-slate-700"><MapPin size={12} className="text-slate-400" />{lead.city || "—"}</span><span className="mt-0.5 block pl-[18px] text-[10px] text-slate-400">{lead.state || ""}</span></td>
                  <td className="max-w-52 px-3 py-3"><span className="inline-flex rounded-md bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-800 ring-1 ring-inset ring-rose-100">{cycle ? label(cycle.reason) : "—"}</span>{cycle?.notes && <span className="mt-1 block max-w-48 truncate text-[10px] text-slate-500" title={cycle.notes}>{cycle.notes}</span>}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-slate-500">{cycle ? date(cycle.lostAt) : "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3">{lead.assignedTo ? <span className="inline-flex items-center gap-2 text-slate-700"><span className="grid size-7 place-items-center rounded-full bg-slate-100 text-[9px] font-semibold text-slate-600">{`${lead.assignedTo.firstName[0] ?? ""}${lead.assignedTo.lastName[0] ?? ""}`.toUpperCase()}</span>{lead.assignedTo.firstName} {lead.assignedTo.lastName}</span> : <span className="text-slate-400">Unassigned</span>}</td>
                  <td className="max-w-48 px-3 py-3"><span className="block truncate text-slate-700" title={cycle?.competitorName || undefined}>{cycle?.competitorName || "—"}</span>{cycle?.priceObjection && <span className="mt-0.5 block max-w-44 truncate text-[10px] text-slate-500" title={cycle.priceObjection}>{cycle.priceObjection}</span>}</td>
                  <td className="min-w-40 px-3 py-3">{cycle?.reactivatedAt ? <><span className="inline-flex rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-100">Reactivated</span>{cycle.reactivationStage && <span className="mt-1 block text-[10px] text-slate-500">{label(cycle.reactivationStage)}</span>}{cycle.reactivationNote && <span className="mt-1 block max-w-40 truncate text-[10px] text-slate-500" title={cycle.reactivationNote}>{cycle.reactivationNote}</span>}</> : cycle?.reactivationDueAt ? <><span className={`inline-flex rounded-md px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${overdue ? "bg-rose-50 text-rose-700 ring-rose-100" : "bg-amber-50 text-amber-800 ring-amber-100"}`}>{overdue ? "Overdue" : "Upcoming"}</span><span className="mt-1 block whitespace-nowrap text-[10px] text-slate-600"><CalendarClock size={11} className="mr-1 inline" />{date(cycle.reactivationDueAt)}</span></> : <span className="inline-flex rounded-md bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200">Not scheduled</span>}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right"><Link href={`${detailBase}/${lead.id}`} aria-label={`Open lead ${lead.referenceNumber}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200">Open <ArrowUpRight size={13} /></Link></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>

        <footer className="flex flex-col gap-3 border-t border-slate-100 px-3 py-3 text-xs text-slate-500 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><span>{total ? `Showing ${resultStart.toLocaleString("en-IN")}–${resultEnd.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")} leads` : "No results"}</span><label className="flex items-center gap-1.5">Rows<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} aria-label="Rows per page" className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">{[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}</select></label><span>Page {total ? page : 0} of {total ? totalPages : 0}</span></div>
          <div className="flex items-center gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Previous</button><button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Next <ArrowRight size={13} /></button></div>
        </footer>
      </section>
    </div>
  );
}

function LostLeadSkeletonRow() {
  return <tr aria-hidden="true" className="animate-pulse motion-reduce:animate-none">{Array.from({ length: 10 }, (_, index) => <td key={index} className="px-3 py-4"><span className={`block h-3 rounded bg-slate-100 ${index === 1 ? "w-40" : index === 8 ? "h-6 w-24" : "w-20"}`} /></td>)}</tr>;
}
