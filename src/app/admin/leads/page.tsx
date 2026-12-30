"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import api from "@/lib/axios";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  ChevronDown,
  LoaderCircle,
  MapPin,
  Search,
  SlidersHorizontal,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { getAdminLeads } from "@/services/lead.service";
import { apiErrorMessage } from "@/services/service-utils";
import type { Pagination } from "@/types/api";
import type { LeadListItem, LeadSource, LeadStage } from "@/types/lead";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import LeadFilterDrawer, {
  type LeadAdvancedFilterKey,
  type LeadAdvancedFilters,
} from "@/components/admin/leads/LeadFilterDrawer";

const sources: LeadSource[] = [
  "WEBSITE",
  "WHATSAPP",
  "MANUAL",
  "PHONE",
  "SOCIAL_CAMPAIGN",
  "REFERRAL",
  "WALK_IN",
  "EXISTING_CUSTOMER",
  "IMPORT",
];
const stages: LeadStage[] = [
  "NEW",
  "ASSIGNED",
  "CONTACT_ATTEMPTED",
  "CONTACTED",
  "VERIFICATION_PENDING",
  "QUALIFIED",
  "QUOTATION_ORDER_DISCUSSION",
  "CONVERTED",
  "LOST",
  "ON_HOLD",
];
const labelFor = (value: string) =>
  value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
const dateLabel = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

export default function AdminLeadsPage({
  basePath = "/admin/leads",
}: {
  basePath?: string;
}) {
  const [items, setItems] = useState<LeadListItem[]>([]);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 0,
  });
  const [page, setPage] = useState(1);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<LeadSource | "">("");
  const [stage, setStage] = useState<LeadStage | "">("");
  const [priority, setPriority] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [executives, setExecutives] = useState<
    Array<{ id: string; firstName: string; lastName: string; email: string }>
  >([]);
  const [assignedToId, setAssignedToId] = useState("");
  const [assignmentStatus, setAssignmentStatus] = useState("");
  const [pageSize, setPageSize] = useState(20);
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [age, setAge] = useState("");
  const [followUpStatus, setFollowUpStatus] = useState("");
  const [tag, setTag] = useState("");
  const [lastContactFrom, setLastContactFrom] = useState("");
  const [lastContactTo, setLastContactTo] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortDirection, setSortDirection] = useState("desc");
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkOperation, setBulkOperation] = useState("ASSIGN");
  const [bulkValue, setBulkValue] = useState("");
  const [bulkTag, setBulkTag] = useState("");
  const [verificationStatus, setVerificationStatus] = useState("");
  const [productId, setProductId] = useState("");
  const [followUpFrom, setFollowUpFrom] = useState("");
  const [followUpTo, setFollowUpTo] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [productOptions, setProductOptions] = useState<
    Array<{ id: string; name: string; sku: string }>
  >([]);
  const [duplicateStatus, setDuplicateStatus] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [assigningLeadId, setAssigningLeadId] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setPage(Number(q.get("page")) || 1);
    setPageSize(Number(q.get("pageSize")) || 20);
    setSearch(q.get("search") ?? "");
    setSource((q.get("source") as LeadSource) ?? "");
    setStage((q.get("stage") as LeadStage) ?? "");
    setPriority(q.get("priority") ?? "");
    setFrom(q.get("from") ?? "");
    setTo(q.get("to") ?? "");
    setAssignedToId(q.get("assignedToId") ?? "");
    setAssignmentStatus(q.get("assignmentStatus") ?? "");
    setState(q.get("state") ?? "");
    setCity(q.get("city") ?? "");
    setAge(q.get("age") ?? "");
    setFollowUpStatus(q.get("followUpStatus") ?? "");
    setTag(q.get("tag") ?? "");
    setLastContactFrom(q.get("lastContactFrom") ?? "");
    setLastContactTo(q.get("lastContactTo") ?? "");
    setSortBy(q.get("sortBy") ?? "createdAt");
    setSortDirection(q.get("sortDirection") ?? "desc");
    setVerificationStatus(q.get("verificationStatus") ?? "");
    setProductId(q.get("productId") ?? "");
    setFollowUpFrom(q.get("followUpFrom") ?? "");
    setFollowUpTo(q.get("followUpTo") ?? "");
    setDuplicateStatus(q.get("duplicateStatus") ?? "");
    setHydrated(true);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ pageSize: "50" });
      if (productSearch.trim()) params.set("search", productSearch.trim());
      void api
        .get(`/api/products?${params}`)
        .then((r) => setProductOptions(r.data.data.items))
        .catch(() => setProductOptions([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [productSearch]);
  useEffect(() => {
    void api
      .get("/api/admin/sales-executives")
      .then((r) =>
        setExecutives(
          r.data.data.items.filter((u: { isActive: boolean }) => u.isActive),
        ),
      )
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await getAdminLeads({
        page,
        pageSize,
        search,
        source,
        stage,
        priority,
        from,
        to,
        assignedToId,
        assignmentStatus,
        state,
        city,
        age,
        followUpStatus,
        tag,
        lastContactFrom,
        lastContactTo,
        sortBy,
        sortDirection,
        verificationStatus,
        productId,
        followUpFrom,
        followUpTo,
        duplicateStatus,
      });
      setItems(result.items);
      setPagination(result.pagination);
    } catch (caught) {
      setError(apiErrorMessage(caught, "Leads could not be loaded right now."));
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    search,
    source,
    stage,
    priority,
    from,
    to,
    assignedToId,
    assignmentStatus,
    state,
    city,
    age,
    followUpStatus,
    tag,
    lastContactFrom,
    lastContactTo,
    sortBy,
    sortDirection,
    verificationStatus,
    productId,
    followUpFrom,
    followUpTo,
    duplicateStatus,
  ]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => void load(), search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search, hydrated]);

  function clearFilters() {
    setSearch("");
    setSource("");
    setStage("");
    setPriority("");
    setFrom("");
    setTo("");
    setAssignedToId("");
    setAssignmentStatus("");
    setState("");
    setCity("");
    setAge("");
    setFollowUpStatus("");
    setTag("");
    setLastContactFrom("");
    setLastContactTo("");
    setVerificationStatus("");
    setProductId("");
    setFollowUpFrom("");
    setFollowUpTo("");
    setDuplicateStatus("");
    setPage(1);
  }

  const hasFilters = Boolean(
    search ||
    source ||
    stage ||
    priority ||
    from ||
    to ||
    assignedToId ||
    assignmentStatus ||
    state ||
    city ||
    age ||
    followUpStatus ||
    tag ||
    lastContactFrom ||
    lastContactTo ||
    verificationStatus ||
    productId ||
    followUpFrom ||
    followUpTo ||
    duplicateStatus,
  );
  const activeFilterCount = [
    search,
    source,
    stage,
    priority,
    from,
    to,
    assignedToId,
    assignmentStatus,
    state,
    city,
    age,
    followUpStatus,
    tag,
    lastContactFrom,
    lastContactTo,
    verificationStatus,
    productId,
    followUpFrom,
    followUpTo,
    duplicateStatus,
  ].filter(Boolean).length;
  const isAdmin = basePath.startsWith("/admin");
  const pageLeadIds = items.map((item) => item.id);
  const selectedOnPage = pageLeadIds.filter((id) =>
    selected.includes(id),
  ).length;
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate =
        selectedOnPage > 0 && selectedOnPage < pageLeadIds.length;
    }
  }, [pageLeadIds.length, selectedOnPage]);

  const advancedFilters: LeadAdvancedFilters = {
    from,
    to,
    state,
    city,
    age,
    followUpStatus,
    tag,
    productId,
    verificationStatus,
    duplicateStatus,
    followUpFrom,
    followUpTo,
    lastContactFrom,
    lastContactTo,
    assignmentStatus,
    assignedToId,
  };

  function updateAdvancedFilter(key: LeadAdvancedFilterKey, value: string) {
    setPage(1);
    switch (key) {
      case "from":
        setFrom(value);
        break;
      case "to":
        setTo(value);
        break;
      case "state":
        setState(value);
        break;
      case "city":
        setCity(value);
        break;
      case "age":
        setAge(value);
        break;
      case "followUpStatus":
        setFollowUpStatus(value);
        break;
      case "tag":
        setTag(value);
        break;
      case "productId":
        setProductId(value);
        break;
      case "verificationStatus":
        setVerificationStatus(value);
        break;
      case "duplicateStatus":
        setDuplicateStatus(value);
        break;
      case "followUpFrom":
        setFollowUpFrom(value);
        break;
      case "followUpTo":
        setFollowUpTo(value);
        break;
      case "lastContactFrom":
        setLastContactFrom(value);
        break;
      case "lastContactTo":
        setLastContactTo(value);
        break;
      case "assignmentStatus":
        setAssignmentStatus(value);
        if (value) setAssignedToId("");
        break;
      case "assignedToId":
        setAssignedToId(value);
        if (value) setAssignmentStatus("");
        break;
    }
  }

  const filterChips: Array<{
    key: LeadAdvancedFilterKey | "search" | "source" | "priority" | "stage";
    label: string;
    value: string;
  }> = [];
  if (search)
    filterChips.push({ key: "search", label: "Search", value: search });
  if (source)
    filterChips.push({
      key: "source",
      label: "Source",
      value: labelFor(source),
    });
  if (priority)
    filterChips.push({
      key: "priority",
      label: "Priority",
      value: labelFor(priority),
    });
  if (stage)
    filterChips.push({ key: "stage", label: "Stage", value: labelFor(stage) });
  const advancedLabels: Record<LeadAdvancedFilterKey, string> = {
    from: "Created from",
    to: "Created to",
    state: "State",
    city: "City",
    age: "Lead age",
    followUpStatus: "Follow-up",
    tag: "Tag",
    productId: "Product",
    verificationStatus: "Verification",
    duplicateStatus: "Duplicate",
    followUpFrom: "Follow-up from",
    followUpTo: "Follow-up to",
    lastContactFrom: "Last contact from",
    lastContactTo: "Last contact to",
    assignmentStatus: "Assignment",
    assignedToId: "Executive",
  };
  for (const key of Object.keys(advancedFilters) as LeadAdvancedFilterKey[]) {
    const value = advancedFilters[key];
    if (!value) continue;
    let displayValue = value;
    if (key === "assignedToId") {
      const executive = executives.find((item) => item.id === value);
      displayValue = executive
        ? `${executive.firstName} ${executive.lastName}`
        : "Selected executive";
    } else if (key === "productId") {
      const product = productOptions.find((item) => item.id === value);
      displayValue = product
        ? `${product.name} · ${product.sku}`
        : "Selected product";
    } else if (
      [
        "assignmentStatus",
        "followUpStatus",
        "verificationStatus",
        "duplicateStatus",
      ].includes(key)
    ) {
      displayValue = labelFor(value);
    } else if (
      [
        "from",
        "to",
        "followUpFrom",
        "followUpTo",
        "lastContactFrom",
        "lastContactTo",
      ].includes(key)
    ) {
      displayValue = new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(`${value}T00:00:00Z`));
    } else if (key === "age") displayValue = `${value} days`;
    filterChips.push({ key, label: advancedLabels[key], value: displayValue });
  }

  function removeFilterChip(key: (typeof filterChips)[number]["key"]) {
    if (key === "search") setSearch("");
    else if (key === "source") setSource("");
    else if (key === "priority") setPriority("");
    else if (key === "stage") setStage("");
    else updateAdvancedFilter(key, "");
    setPage(1);
  }
  useEffect(() => {
    if (!hydrated) return;
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries({
      page,
      pageSize,
      search,
      source,
      stage,
      priority,
      from,
      to,
      assignedToId,
      assignmentStatus,
      state,
      city,
      age,
      followUpStatus,
      tag,
      lastContactFrom,
      lastContactTo,
      sortBy,
      sortDirection,
      verificationStatus,
      productId,
      followUpFrom,
      followUpTo,
      duplicateStatus,
    }))
      if (value) query.set(key, String(value));
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${query}`,
    );
  }, [
    hydrated,
    page,
    pageSize,
    search,
    source,
    stage,
    priority,
    from,
    to,
    assignedToId,
    assignmentStatus,
    state,
    city,
    age,
    followUpStatus,
    tag,
    lastContactFrom,
    lastContactTo,
    sortBy,
    sortDirection,
    verificationStatus,
    productId,
    followUpFrom,
    followUpTo,
    duplicateStatus,
  ]);
  function runBulk() {
    if (
      bulkSubmitting ||
      !selected.length ||
      (!bulkValue &&
        bulkOperation !== "ADD_TAGS" &&
        bulkOperation !== "REMOVE_TAGS") ||
      (!bulkTag && ["ADD_TAGS", "REMOVE_TAGS"].includes(bulkOperation))
    )
      return;
    setBulkConfirmOpen(true);
  }

  async function performBulk() {
    if (bulkSubmitting) return;
    setBulkConfirmOpen(false);
    setBulkSubmitting(true);
    try {
      const field =
        bulkOperation === "ASSIGN"
          ? { assignedToId: bulkValue }
          : bulkOperation === "PRIORITY"
            ? { priority: bulkValue }
            : bulkOperation === "STAGE"
              ? { stage: bulkValue }
              : { tags: [bulkTag] };
      const result = await api.post("/api/admin/leads/bulk", {
        leadIds: selected,
        operation: bulkOperation,
        ...field,
      });
      const data = result.data.data;
      toast.success(
        `${data.updated} updated, ${data.unchanged} unchanged, ${data.failed} rejected.`,
      );
      if (data.failed)
        toast.error(
          data.results
            .filter((item: { status: string }) => item.status === "REJECTED")
            .map(
              (item: { leadId: string; message: string }) =>
                `${item.leadId}: ${item.message}`,
            )
            .join("\n"),
        );
      setSelected([]);
      await load();
    } catch {
      toast.error("Bulk action failed.");
    } finally {
      setBulkSubmitting(false);
    }
  }

  async function assignLead(leadId: string, assignedToId: string) {
    if (!assignedToId || assigningLeadId) return;
    setAssigningLeadId(leadId);
    try {
      await api.patch(`/api/admin/leads/${leadId}/assign`, { assignedToId });
      toast.success("Lead assigned.");
      await load();
    } catch {
      toast.error("Assignment failed.");
    } finally {
      setAssigningLeadId(null);
    }
  }

  const allPageSelected =
    pageLeadIds.length > 0 && selectedOnPage === pageLeadIds.length;
  const resultStart = pagination.total ? (page - 1) * pageSize + 1 : 0;
  const resultEnd = Math.min(page * pageSize, pagination.total);

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 text-slate-800">
      <ConfirmDialog
        open={bulkConfirmOpen}
        onOpenChange={setBulkConfirmOpen}
        title="Apply bulk action?"
        description={`Apply ${bulkOperation.toLowerCase()} to ${selected.length} selected leads?`}
        confirmText={bulkSubmitting ? "Applying…" : "Apply action"}
        onConfirm={performBulk}
      />
      <LeadFilterDrawer
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        values={advancedFilters}
        onChange={updateAdvancedFilter}
        onReset={clearFilters}
        activeCount={activeFilterCount}
        executives={executives}
        products={productOptions}
        productSearch={productSearch}
        onProductSearchChange={setProductSearch}
        sortBy={sortBy}
        sortDirection={sortDirection}
        onSortByChange={(value) => {
          setSortBy(value);
          setPage(1);
        }}
        onSortDirectionChange={(value) => {
          setSortDirection(value);
          setPage(1);
        }}
      />

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9a7547]">
            Customer &amp; sales
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#452d2d]">
            Leads
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Manage wholesale enquiries, track opportunities and assign leads to
            your sales team.
          </p>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <span className="grid size-9 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">
            <Users size={17} />
          </span>
          <div>
            <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
              Total leads
            </p>
            <p className="text-lg font-semibold leading-5 text-slate-900">
              {pagination.total.toLocaleString("en-IN")}
            </p>
          </div>
        </div>
      </header>

      <section
        aria-label="Leads workspace"
        className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="border-b border-slate-100 p-3 sm:p-4">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 transition focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100">
              <Search size={16} className="shrink-0 text-slate-400" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search business, buyer, phone, email or reference"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
                aria-label="Search leads"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={14} />
                </button>
              )}
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
              <select
                value={source}
                onChange={(event) => {
                  setSource(event.target.value as LeadSource | "");
                  setPage(1);
                }}
                aria-label="Filter by source"
                className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
              >
                <option value="">All sources</option>
                {sources.map((item) => (
                  <option key={item} value={item}>
                    {labelFor(item)}
                  </option>
                ))}
              </select>
              <select
                value={priority}
                onChange={(event) => {
                  setPriority(event.target.value);
                  setPage(1);
                }}
                aria-label="Filter by priority"
                className="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
              >
                <option value="">All priorities</option>
                {["LOW", "NORMAL", "MEDIUM", "HIGH", "URGENT"].map((value) => (
                  <option key={value} value={value}>
                    {labelFor(value)}
                  </option>
                ))}
              </select>
              <select
                value={stage}
                onChange={(event) => {
                  setStage(event.target.value as LeadStage | "");
                  setPage(1);
                }}
                aria-label="Filter by stage"
                className="col-span-2 h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-300 focus:ring-2 focus:ring-rose-100 sm:col-span-1"
              >
                <option value="">All stages</option>
                {stages.map((item) => (
                  <option key={item} value={item}>
                    {labelFor(item)}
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
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                    {activeFilterCount}
                  </span>
                )}
              </button>
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                >
                  <X size={14} /> Reset
                </button>
              )}
            </div>
          </div>
          {filterChips.length > 0 && (
            <div
              className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3"
              aria-label="Active filters"
            >
              <span className="mr-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Filters
              </span>
              {filterChips.map((chip) => (
                <span
                  key={`${chip.key}-${chip.value}`}
                  className="inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-1 pl-2 pr-1.5 text-[10px] text-slate-600 transition-colors motion-reduce:transition-none"
                >
                  <span className="font-semibold text-slate-700">
                    {chip.label}:
                  </span>
                  <span className="max-w-48 truncate">{chip.value}</span>
                  <button
                    type="button"
                    onClick={() => removeFilterChip(chip.key)}
                    aria-label={`Remove ${chip.label} filter`}
                    className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-white hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={clearFilters}
                className="ml-1 rounded px-2 py-1 text-[10px] font-semibold text-[#9D174D] transition hover:bg-rose-50"
              >
                Clear all
              </button>
            </div>
          )}
        </div>

        {isAdmin && selected.length > 0 && (
          <section
            aria-label="Bulk lead actions"
            className="flex flex-col gap-2 border-b border-rose-100 bg-rose-50/60 px-3 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:px-4"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span className="grid size-7 place-items-center rounded-md bg-white text-[#9D174D] shadow-sm">
                <Check size={14} />
              </span>
              {selected.length} selected
            </div>
            <select
              value={bulkOperation}
              onChange={(event) => {
                setBulkOperation(event.target.value);
                setBulkValue("");
              }}
              disabled={bulkSubmitting}
              aria-label="Bulk action"
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs"
            >
              <option value="ASSIGN">Assign owner</option>
              <option value="PRIORITY">Set priority</option>
              <option value="STAGE">Set stage</option>
              <option value="ADD_TAGS">Add tag</option>
              <option value="REMOVE_TAGS">Remove tag</option>
            </select>
            {["ADD_TAGS", "REMOVE_TAGS"].includes(bulkOperation) ? (
              <input
                value={bulkTag}
                onChange={(event) => setBulkTag(event.target.value)}
                disabled={bulkSubmitting}
                placeholder="Tag name"
                className="h-9 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-xs sm:w-40"
              />
            ) : bulkOperation === "ASSIGN" ? (
              <select
                value={bulkValue}
                onChange={(event) => setBulkValue(event.target.value)}
                disabled={bulkSubmitting}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs"
              >
                <option value="">Select executive</option>
                {executives.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.firstName} {person.lastName}
                  </option>
                ))}
              </select>
            ) : (
              <select
                value={bulkValue}
                onChange={(event) => setBulkValue(event.target.value)}
                disabled={bulkSubmitting}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs"
              >
                <option value="">Choose value</option>
                {(bulkOperation === "PRIORITY"
                  ? ["LOW", "MEDIUM", "HIGH", "URGENT"]
                  : stages.filter(
                      (item) => item !== "CONVERTED" && item !== "LOST",
                    )
                ).map((value) => (
                  <option key={value} value={value}>
                    {labelFor(value)}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={bulkSubmitting}
              onClick={() => setSelected([])}
              className="h-9 rounded-lg px-3 text-xs text-slate-500 transition hover:bg-white disabled:opacity-50"
            >
              Clear selection
            </button>
            <button
              type="button"
              disabled={bulkSubmitting || !selected.length}
              onClick={runBulk}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-xs font-semibold text-white transition hover:bg-[#83133f] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {bulkSubmitting && (
                <LoaderCircle size={13} className="animate-spin" />
              )}
              {bulkSubmitting ? "Applying…" : "Apply action"}
            </button>
          </section>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-center text-xs">
            <thead className="bg-slate-50/80 text-[10px] uppercase tracking-[.08em] text-slate-500">
              <tr>
                {isAdmin && (
                  <th
                    scope="col"
                    className="w-10 border-b border-slate-200 px-3 py-3"
                  >
                    <input
                      ref={selectAllRef}
                      aria-label="Select all leads on this page"
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={(event) =>
                        setSelected((current) => {
                          const next = event.target.checked
                            ? [...new Set([...current, ...pageLeadIds])]
                            : current.filter((id) => !pageLeadIds.includes(id));
                          if (next.length > 100) {
                            toast.error(
                              "Bulk actions are limited to 100 leads.",
                            );
                            return current;
                          }
                          return next;
                        })
                      }
                      className="size-4 rounded border-slate-300 accent-[#9D174D] focus-visible:ring-2 focus-visible:ring-rose-300"
                    />
                  </th>
                )}
                <th
                  scope="col"
                  className="border-b border-slate-200 px-3 py-3 font-semibold"
                >
                  Lead
                </th>
                <th
                  scope="col"
                  className="border-b border-slate-200 px-3 py-3 font-semibold"
                >
                  Location
                </th>
                <th
                  scope="col"
                  className="border-b border-slate-200 px-3 py-3 font-semibold"
                >
                  Priority
                </th>
                <th
                  scope="col"
                  className="border-b border-slate-200 px-3 py-3 font-semibold"
                >
                  Stage
                </th>
                <th
                  scope="col"
                  className="border-b border-slate-200 px-3 py-3 font-semibold"
                >
                  Created
                </th>
                <th
                  scope="col"
                  className="border-b border-slate-200 px-3 py-3 font-semibold"
                >
                  Assigned to
                </th>
                <th
                  scope="col"
                  className="border-b border-slate-200 px-3 py-3 font-semibold"
                >
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: Math.min(pageSize, 7) }, (_, index) => (
                  <LeadSkeletonRow key={`skeleton-${index}`} admin={isAdmin} />
                ))
              ) : error ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-14">
                    <div
                      role="alert"
                      className="mx-auto flex max-w-md flex-col items-center text-center"
                    >
                      <span className="grid size-10 place-items-center rounded-full bg-rose-50 text-rose-700">
                        <AlertCircle size={19} />
                      </span>
                      <h2 className="mt-3 text-sm font-semibold text-slate-800">
                        Leads could not be loaded
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">{error}</p>
                      <button
                        type="button"
                        onClick={() => void load()}
                        className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                      >
                        Try again
                      </button>
                    </div>
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="px-4 py-16">
                    <div className="mx-auto flex max-w-md flex-col items-center text-center">
                      <span className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500">
                        <Building2 size={19} />
                      </span>
                      <h2 className="mt-3 font-semibold text-slate-800">
                        {pagination.total === 0 && !hasFilters
                          ? "No leads yet"
                          : "No leads match these filters"}
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">
                        {pagination.total === 0 && !hasFilters
                          ? "New wholesale enquiries will appear here."
                          : "Try adjusting your search or clearing the active filters."}
                      </p>
                      {hasFilters && (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-[#9D174D] transition hover:bg-rose-50"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((lead) => {
                  const duplicate = [
                    ...(lead.duplicateMatchesAsA ?? []),
                    ...(lead.duplicateMatchesAsB ?? []),
                  ].some((match) => match.status !== "DISMISSED");
                  const initials = getBusinessInitials(lead.businessName);
                  const priorityStyle =
                    lead.priority === "URGENT" || lead.priority === "HIGH"
                      ? "bg-amber-50 text-amber-800 ring-amber-100"
                      : lead.priority === "MEDIUM"
                        ? "bg-sky-50 text-sky-700 ring-sky-100"
                        : "bg-slate-100 text-slate-600 ring-slate-200";
                  const stageStyle =
                    lead.stage === "CONVERTED" || lead.stage === "QUALIFIED"
                      ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
                      : lead.stage === "LOST"
                        ? "bg-rose-50 text-rose-700 ring-rose-100"
                        : lead.stage === "NEW"
                          ? "bg-sky-50 text-sky-700 ring-sky-100"
                          : "bg-slate-100 text-slate-600 ring-slate-200";
                  const assigned = lead.assignedTo;
                  const assignedAvailable =
                    assigned &&
                    executives.some((person) => person.id === assigned.id);
                  return (
                    <tr
                      key={lead.id}
                      className="group transition-colors hover:bg-slate-50/70 motion-reduce:transition-none"
                    >
                      {isAdmin && (
                        <td className="px-3 py-3 align-middle">
                          <input
                            aria-label={`Select ${lead.referenceNumber}`}
                            type="checkbox"
                            checked={selected.includes(lead.id)}
                            onChange={(event) =>
                              setSelected((current) => {
                                if (
                                  event.target.checked &&
                                  current.length >= 100
                                ) {
                                  toast.error(
                                    "Bulk actions are limited to 100 leads.",
                                  );
                                  return current;
                                }
                                return event.target.checked
                                  ? [...current, lead.id]
                                  : current.filter((id) => id !== lead.id);
                              })
                            }
                            className="size-4 rounded border-slate-300 accent-[#9D174D] focus-visible:ring-2 focus-visible:ring-rose-300"
                          />
                        </td>
                      )}
                      <td className="min-w-56 px-3 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-gradient-to-br from-white to-slate-100 text-[10px] font-semibold text-slate-600"
                          >
                            {initials}
                          </span>
                          <div className="min-w-0">
                            <p
                              className="truncate font-semibold text-slate-800"
                              title={lead.businessName}
                            >
                              {lead.businessName}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-slate-500">
                              <span>{lead.referenceNumber}</span>
                              {duplicate && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                                  <AlertCircle size={10} /> Possible duplicate
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 text-slate-700">
                          <MapPin size={12} className="text-slate-400" />
                          {lead.city || "—"}
                        </span>
                        <span className="mt-0.5 block pl-[18px] text-[10px] text-slate-400">
                          {lead.state || ""}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${priorityStyle}`}
                        >
                          {labelFor(lead.priority)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${stageStyle}`}
                        >
                          {labelFor(lead.stage)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-slate-500">
                        {dateLabel(lead.createdAt)}
                      </td>
                      <td className="min-w-44 px-3 py-3 items-center justify-center">
                        {isAdmin && executives.length > 0 ? (
                          <label
                            className={`flex h-9 items-center gap-2 rounded-lg border border-transparent px-1.5 transition hover:border-slate-200 hover:bg-white ${assigningLeadId === lead.id ? "opacity-60" : ""}`}
                          >
                            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-[9px] font-semibold text-slate-600">
                              {assigned ? (
                                getBusinessInitials(
                                  `${assigned.firstName} ${assigned.lastName}`,
                                )
                              ) : (
                                <UserRound size={13} />
                              )}
                            </span>
                            <select
                              aria-label={`Assign ${lead.referenceNumber}`}
                              disabled={assigningLeadId !== null}
                              className="min-w-0 flex-1 bg-transparent text-[11px] text-slate-700 outline-none disabled:cursor-wait"
                              value={assigned?.id ?? ""}
                              onChange={(event) =>
                                void assignLead(lead.id, event.target.value)
                              }
                            >
                              {!assigned && (
                                <option value="">Unassigned</option>
                              )}
                              {assigned && !assignedAvailable && (
                                <option value={assigned.id}>
                                  {assigned.firstName} {assigned.lastName}
                                </option>
                              )}
                              {executives.map((person) => (
                                <option key={person.id} value={person.id}>
                                  {person.firstName} {person.lastName}
                                </option>
                              ))}
                            </select>
                          </label>
                        ) : (
                          <span className="inline-flex items-center gap-2 text-[11px] text-slate-600">
                            {assigned ? (
                              <>
                                <span className="grid size-7 place-items-center rounded-full bg-slate-100 text-[9px] font-semibold">
                                  {getBusinessInitials(
                                    `${assigned.firstName} ${assigned.lastName}`,
                                  )}
                                </span>
                                {assigned.firstName} {assigned.lastName}
                              </>
                            ) : (
                              <span className="text-slate-400">Unassigned</span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <Link
                          href={`${basePath}/${lead.id}`}
                          aria-label={`View lead ${lead.referenceNumber}`}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                        >
                          View <ArrowUpRight size={13} />
                        </Link>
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
              {pagination.total
                ? `Showing ${resultStart.toLocaleString("en-IN")}–${resultEnd.toLocaleString("en-IN")} of ${pagination.total.toLocaleString("en-IN")} leads`
                : "No results"}
            </span>
            <label className="flex items-center gap-1.5">
              Rows
              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
                aria-label="Rows per page"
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
              Page {pagination.totalPages ? page : 0} of {pagination.totalPages}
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
              disabled={page >= pagination.totalPages || loading}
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

function getBusinessInitials(value: string) {
  const words = value.trim().split(/\s+/).filter(Boolean);
  return words.length === 0
    ? "—"
    : words
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase() ?? "")
        .join("");
}

function LeadSkeletonRow({ admin }: { admin: boolean }) {
  return (
    <tr aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
      {admin && (
        <td className="px-3 py-4">
          <span className="block size-4 rounded bg-slate-100" />
        </td>
      )}
      <td className="px-3 py-4">
        <div className="flex items-center gap-3">
          <span className="size-9 rounded-lg bg-slate-100" />
          <span>
            <span className="mb-2 block h-3 w-36 rounded bg-slate-100" />
            <span className="block h-2.5 w-20 rounded bg-slate-100" />
          </span>
        </div>
      </td>
      <td className="px-3 py-4">
        <span className="block h-3 w-20 rounded bg-slate-100" />
      </td>
      <td className="px-3 py-4">
        <span className="block h-5 w-14 rounded-md bg-slate-100" />
      </td>
      <td className="px-3 py-4">
        <span className="block h-5 w-20 rounded-md bg-slate-100" />
      </td>
      <td className="px-3 py-4">
        <span className="block h-3 w-16 rounded bg-slate-100" />
      </td>
      <td className="px-3 py-4">
        <span className="block h-8 w-28 rounded-lg bg-slate-100" />
      </td>
      <td className="px-3 py-4">
        <span className="ml-auto block h-8 w-14 rounded-lg bg-slate-100" />
      </td>
    </tr>
  );
}
