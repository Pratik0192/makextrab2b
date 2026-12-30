"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  MapPin,
  Search,
  SlidersHorizontal,
  UsersRound,
  X,
} from "lucide-react";
import api from "@/lib/axios";
import CustomerFilterDrawer, {
  type CustomerFilterKey,
} from "@/components/crm/CustomerFilterDrawer";

type Row = {
  id: string;
  customerCode: string;
  businessName: string;
  businessType: string;
  source: "LEAD" | "MANUAL";
  buyerName: string;
  mobile: string;
  email: string;
  gstin: string | null;
  city: string;
  state: string;
  status: string;
  convertedAt: string;
  assignedSalesExecutive?: { firstName: string; lastName: string } | null;
  convertedFromLead?: { referenceNumber: string } | null;
};

const businessTypes = [
  "WHOLESALER",
  "RETAILER",
  "BOUTIQUE",
  "DISTRIBUTOR",
  "RESELLER",
  "OTHER",
];
const humanize = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
const dateLabel = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
function initials(value: string) {
  return (
    value
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "—"
  );
}

export default function CustomerWorkspace() {
  const pathname = usePathname();
  const base = pathname.startsWith("/sales") ? "/sales" : "/admin";
  const [items, setItems] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [source, setSource] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sort, setSort] = useState("newest");
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    let current = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(false);
      void api
        .get("/api/customers", {
          params: {
            q,
            status,
            city,
            state,
            businessType,
            source,
            from,
            to,
            assignedTo,
            page,
            pageSize,
            sort,
          },
        })
        .then((response) => {
          if (!current) return;
          setItems(response.data.items);
          setTotal(response.data.total);
        })
        .catch(() => {
          if (current) setError(true);
        })
        .finally(() => {
          if (current) setLoading(false);
        });
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [
    q,
    status,
    city,
    state,
    businessType,
    source,
    from,
    to,
    assignedTo,
    page,
    pageSize,
    sort,
    retry,
  ]);

  const values: Record<CustomerFilterKey, string> = {
    status,
    businessType,
    source,
    city,
    state,
    assignedTo,
    from,
    to,
    sort,
  };
  const activeCount = [
    status,
    businessType,
    source,
    city,
    state,
    assignedTo,
    from,
    to,
    sort !== "newest" ? sort : "",
  ].filter(Boolean).length;
  const hasFilters = Boolean(q || activeCount);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const resultStart = total ? (page - 1) * pageSize + 1 : 0;
  const resultEnd = Math.min(page * pageSize, total);

  function updateFilter(key: CustomerFilterKey, value: string) {
    setPage(1);
    switch (key) {
      case "status":
        setStatus(value);
        break;
      case "businessType":
        setBusinessType(value);
        break;
      case "source":
        setSource(value);
        break;
      case "city":
        setCity(value);
        break;
      case "state":
        setState(value);
        break;
      case "assignedTo":
        setAssignedTo(value);
        break;
      case "from":
        setFrom(value);
        break;
      case "to":
        setTo(value);
        break;
      case "sort":
        setSort(value);
        break;
    }
  }
  function resetFilters() {
    setQ("");
    setStatus("");
    setCity("");
    setState("");
    setBusinessType("");
    setSource("");
    setFrom("");
    setTo("");
    setAssignedTo("");
    setSort("newest");
    setPage(1);
  }

  const chips: Array<{
    key: CustomerFilterKey | "q";
    label: string;
    value: string;
  }> = [];
  if (q) chips.push({ key: "q", label: "Search", value: q });
  const labels: Record<CustomerFilterKey, string> = {
    status: "Status",
    businessType: "Business type",
    source: "Source",
    city: "City",
    state: "State",
    assignedTo: "Executive ID",
    from: "Converted from",
    to: "Converted to",
    sort: "Sort",
  };
  for (const key of Object.keys(values) as CustomerFilterKey[]) {
    let value = values[key];
    if (!value || (key === "sort" && value === "newest")) continue;
    if (["status", "businessType", "source", "sort"].includes(key))
      value = humanize(value);
    if (key === "from" || key === "to")
      value = new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(`${value}T00:00:00Z`));
    chips.push({ key, label: labels[key], value });
  }
  function removeChip(key: (typeof chips)[number]["key"]) {
    if (key === "q") {
      setQ("");
      setPage(1);
    } else updateFilter(key, key === "sort" ? "newest" : "");
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 text-slate-800">
      <CustomerFilterDrawer
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        values={values}
        onChange={updateFilter}
        onReset={resetFilters}
        activeCount={activeCount}
      />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9a7547]">
            Customer &amp; sales
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#452d2d]">
            Customers
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Manage customer relationships, business profiles and sales
            ownership.
          </p>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <span className="grid size-9 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">
            <UsersRound size={17} />
          </span>
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
              {hasFilters ? "Matching customers" : "Total customers"}
            </p>
            <p className="text-lg font-semibold leading-5 text-slate-900">
              {loading ? (
                <span className="inline-block h-5 w-10 animate-pulse rounded bg-slate-100 align-middle motion-reduce:animate-none" />
              ) : error ? (
                "—"
              ) : (
                total.toLocaleString("en-IN")
              )}
            </p>
          </div>
        </div>
      </header>

      <section
        aria-label="Customer directory"
        className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="border-b border-slate-100 p-3 sm:p-4">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-slate-200 px-3 transition focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100">
              <Search size={16} className="shrink-0 text-slate-400" />
              <input
                aria-label="Search customer code, business, buyer, phone or email"
                value={q}
                onChange={(event) => {
                  setQ(event.target.value);
                  setPage(1);
                }}
                placeholder="Search customers…"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
              />
              {q && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setQ("");
                    setPage(1);
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X size={14} />
                </button>
              )}
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
              <select
                aria-label="Filter customer status"
                value={status}
                onChange={(event) => updateFilter("status", event.target.value)}
                className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
              >
                <option value="">All statuses</option>
                {["ACTIVE", "INACTIVE", "BLOCKED"].map((value) => (
                  <option key={value} value={value}>
                    {humanize(value)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter customer source"
                value={source}
                onChange={(event) => updateFilter("source", event.target.value)}
                className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
              >
                <option value="">All sources</option>
                <option value="LEAD">Lead</option>
                <option value="MANUAL">Manual</option>
              </select>
              <select
                aria-label="Filter customer business type"
                value={businessType}
                onChange={(event) =>
                  updateFilter("businessType", event.target.value)
                }
                className="col-span-2 h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100 sm:col-span-1"
              >
                <option value="">All business types</option>
                {businessTypes.map((value) => (
                  <option key={value} value={value}>
                    {humanize(value)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => setFiltersOpen(true)}
                aria-haspopup="dialog"
                className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 sm:flex-none"
              >
                <SlidersHorizontal size={15} /> Advanced
                {activeCount > 0 && (
                  <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                    {activeCount}
                  </span>
                )}
              </button>
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                >
                  <X size={14} /> Reset
                </button>
              )}
            </div>
          </div>
          {chips.length > 0 && (
            <div
              className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3"
              aria-label="Active customer filters"
            >
              <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Filters
              </span>
              {chips.map((chip) => (
                <span
                  key={`${chip.key}-${chip.value}`}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-1 pl-2 pr-1.5 text-[10px] text-slate-600"
                >
                  <span className="font-semibold text-slate-700">
                    {chip.label}:
                  </span>
                  <span className="max-w-48 truncate">{chip.value}</span>
                  <button
                    type="button"
                    onClick={() => removeChip(chip.key)}
                    aria-label={`Remove ${chip.label} filter`}
                    className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={resetFilters}
                className="ml-1 rounded px-2 py-1 text-[10px] font-semibold text-[#9D174D] transition hover:bg-rose-50"
              >
                Clear all
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] border-collapse text-center text-xs">
            <thead className="bg-slate-50/80 text-[10px] uppercase tracking-[.08em] text-slate-500">
              <tr>
                {[
                  "Customer",
                  "Source",
                  "Business type",
                  "Buyer",
                  "Contact",
                  "GSTIN",
                  "Location",
                  "Executive",
                  "Status",
                  "Added",
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="border-b border-slate-200 px-3 py-3 font-semibold"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: Math.min(pageSize, 6) }, (_, index) => (
                  <CustomerSkeletonRow key={`customer-skeleton-${index}`} />
                ))
              ) : error ? (
                <tr>
                  <td colSpan={10} className="px-4 py-14">
                    <div
                      role="alert"
                      className="mx-auto flex max-w-md flex-col items-center text-center"
                    >
                      <span className="grid size-10 place-items-center rounded-full bg-rose-50 text-rose-700">
                        <AlertCircle size={18} />
                      </span>
                      <h2 className="mt-3 text-sm font-semibold text-slate-800">
                        Unable to load customers
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">
                        Customer records could not be retrieved.
                      </p>
                      <button
                        type="button"
                        onClick={() => setRetry((current) => current + 1)}
                        className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                      >
                        Try again
                      </button>
                    </div>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12">
                    <div className="mx-auto flex max-w-md flex-col items-center text-center">
                      <span className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500">
                        {hasFilters ? (
                          <Search size={18} />
                        ) : (
                          <Building2 size={18} />
                        )}
                      </span>
                      <h2 className="mt-3 text-sm font-semibold text-slate-800">
                        {hasFilters
                          ? "No matching customers"
                          : "No customers found"}
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">
                        {hasFilters
                          ? "Try adjusting your search or filters."
                          : "Customer records will appear here as they are created or converted from leads."}
                      </p>
                      {hasFilters && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#9D174D] transition hover:bg-rose-50"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((customer) => {
                  const statusTone =
                    customer.status === "ACTIVE"
                      ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
                      : customer.status === "BLOCKED"
                        ? "bg-rose-50 text-rose-700 ring-rose-100"
                        : "bg-slate-100 text-slate-600 ring-slate-200";
                  return (
                    <tr
                      key={customer.id}
                      className="transition-colors hover:bg-slate-50/70 motion-reduce:transition-none"
                    >
                      <td className="min-w-56 px-3 py-3">
                        <div className="flex items-center justify-center gap-2.5">
                          <span
                            aria-hidden="true"
                            className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-[9px] font-semibold text-slate-600"
                          >
                            {initials(customer.businessName)}
                          </span>
                          <span className="min-w-0 text-left">
                            <span
                              className="block max-w-48 truncate font-semibold text-slate-800"
                              title={customer.businessName}
                            >
                              {customer.businessName}
                            </span>
                            <Link
                              className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-[#9D174D] hover:underline"
                              href={`${base}/customers/${customer.id}`}
                            >
                              {customer.customerCode}
                              <ArrowUpRight size={11} />
                            </Link>
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-md px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${customer.source === "LEAD" ? "bg-violet-50 text-violet-700 ring-violet-100" : "bg-slate-100 text-slate-600 ring-slate-200"}`}
                        >
                          {customer.source === "LEAD"
                            ? "Lead"
                            : customer.source === "MANUAL"
                              ? "Manual"
                              : humanize(customer.source)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                        {humanize(customer.businessType)}
                      </td>
                      <td className="px-3 py-3 font-medium text-slate-700">
                        {customer.buyerName || "—"}
                      </td>
                      <td className="px-3 py-3">
                        <span className="block whitespace-nowrap font-medium text-slate-700">
                          {customer.mobile || "—"}
                        </span>
                        <span
                          className="mt-0.5 block max-w-40 truncate text-[10px] text-slate-500"
                          title={customer.email}
                        >
                          {customer.email || "—"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-[10px] text-slate-600">
                        {customer.gstin || "—"}
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 text-slate-700">
                          <MapPin size={12} className="text-slate-400" />
                          {customer.city || "—"}
                        </span>
                        <span className="mt-0.5 block pl-[18px] text-[10px] text-slate-400">
                          {customer.state || ""}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {customer.assignedSalesExecutive ? (
                          <span className="inline-flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className="grid size-7 place-items-center rounded-full bg-slate-100 text-[9px] font-semibold text-slate-600"
                            >
                              {initials(
                                `${customer.assignedSalesExecutive.firstName} ${customer.assignedSalesExecutive.lastName}`,
                              )}
                            </span>
                            <span className="text-slate-700">
                              {customer.assignedSalesExecutive.firstName}{" "}
                              {customer.assignedSalesExecutive.lastName}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400">Unassigned</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusTone}`}
                        >
                          {humanize(customer.status)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-500">
                        {dateLabel(customer.convertedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <footer className="flex flex-col gap-3 border-t border-slate-100 px-3 py-3 text-xs text-slate-500 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span>
              {total
                ? `Showing ${resultStart.toLocaleString("en-IN")}–${resultEnd.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")} customers`
                : "No results"}
            </span>
            <label className="flex items-center gap-1.5">
              Rows
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700"
              >
                {[10, 20, 50, 100].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <span>
              Page {total ? page : 0} of {total ? totalPages : 0}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => current - 1)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || !total || loading}
              onClick={() => setPage((current) => current + 1)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next <ArrowRight size={13} />
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}

function CustomerSkeletonRow() {
  return (
    <tr aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
      <td className="px-3 py-4">
        <div className="flex items-center gap-2">
          <span className="size-9 rounded-lg bg-slate-100" />
          <span>
            <span className="mb-2 block h-3 w-32 rounded bg-slate-100" />
            <span className="block h-2.5 w-20 rounded bg-slate-100" />
          </span>
        </div>
      </td>
      {Array.from({ length: 9 }, (_, index) => (
        <td key={index} className="px-3 py-4">
          <span
            className={`block h-3 rounded bg-slate-100 ${index === 3 ? "w-24" : "w-16"}`}
          />
        </td>
      ))}
    </tr>
  );
}
