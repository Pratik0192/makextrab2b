"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BriefcaseBusiness,
  CircleAlert,
  LoaderCircle,
  Search,
  ShieldCheck,
  UserRoundCheck,
  UserRoundPlus,
  UserRoundX,
  UsersRound,
  X,
} from "lucide-react";
import api from "@/lib/axios";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import SalesExecutiveCreateDrawer, {
  type SalesExecutiveFormValues,
} from "@/components/admin/sales-executives/SalesExecutiveCreateDrawer";

type Executive = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  _count: { assignedLeads: number };
};

const emptyForm: SalesExecutiveFormValues = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
};
const dateLabel = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
function initials(user: Pick<Executive, "firstName" | "lastName">) {
  return (
    `${user.firstName.trim()[0] ?? ""}${user.lastName.trim()[0] ?? ""}`.toUpperCase() ||
    "—"
  );
}
function messageFromError(error: unknown, fallback: string) {
  if (typeof error === "object" && error && "response" in error) {
    const response = (
      error as { response?: { data?: { error?: { message?: string } } } }
    ).response;
    return response?.data?.error?.message ?? fallback;
  }
  return fallback;
}

export default function SalesExecutivesPage() {
  const [items, setItems] = useState<Executive[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "ACTIVE" | "INACTIVE"
  >("ALL");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [form, setForm] = useState<SalesExecutiveFormValues>(emptyForm);
  const [submitting, setSubmitting] = useState(false);
  const [activationUrl, setActivationUrl] = useState("");
  const [createdExecutiveName, setCreatedExecutiveName] = useState("");
  const [copied, setCopied] = useState(false);
  const [statusUpdatingIds, setStatusUpdatingIds] = useState<string[]>([]);
  const [confirmExecutive, setConfirmExecutive] = useState<Executive | null>(
    null,
  );

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setLoadError(false);
    try {
      const response = await api.get("/api/admin/sales-executives");
      setItems(response.data.data.items);
    } catch {
      setLoadError(true);
      toast.error("Sales Executives could not be loaded.");
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const visibleItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return items.filter((user) => {
      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "ACTIVE" ? user.isActive : !user.isActive);
      const matchesQuery =
        !normalizedQuery ||
        `${user.firstName} ${user.lastName} ${user.email} ${user.phone ?? ""}`
          .toLocaleLowerCase()
          .includes(normalizedQuery);
      return matchesStatus && matchesQuery;
    });
  }, [items, query, statusFilter]);
  const activeCount = items.filter((user) => user.isActive).length;
  const inactiveCount = items.length - activeCount;
  const assignedLeadCount = items.reduce(
    (sum, user) => sum + (user._count?.assignedLeads ?? 0),
    0,
  );
  const hasDirectoryFilters = Boolean(query.trim() || statusFilter !== "ALL");

  function closeDrawer(open: boolean) {
    if (!open && submitting) return;
    setDrawerOpen(open);
    if (!open) {
      setActivationUrl("");
      setCreatedExecutiveName("");
      setCopied(false);
    }
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const response = await api.post("/api/admin/sales-executives", {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        phone: form.phone,
      });
      const { activationToken, user } = response.data.data;
      setActivationUrl(
        `${location.origin}/setup-account?token=${encodeURIComponent(activationToken)}`,
      );
      setCreatedExecutiveName(`${user.firstName} ${user.lastName}`);
      setForm(emptyForm);
      setCopied(false);
      toast.success("Account created. Copy the one-time activation link now.");
      await load(false);
    } catch (error) {
      toast.error(messageFromError(error, "Account could not be created."));
    } finally {
      setSubmitting(false);
    }
  }

  async function toggle(user: Executive) {
    if (statusUpdatingIds.includes(user.id)) return;
    setStatusUpdatingIds((current) => [...current, user.id]);
    try {
      await api.patch(`/api/admin/sales-executives/${user.id}`, {
        isActive: !user.isActive,
      });
      toast.success(`Account ${user.isActive ? "deactivated" : "activated"}.`);
      await load(false);
    } catch (error) {
      toast.error(
        messageFromError(error, "Account status could not be changed."),
      );
    } finally {
      setStatusUpdatingIds((current) => current.filter((id) => id !== user.id));
    }
  }

  async function copyActivationLink() {
    try {
      await navigator.clipboard.writeText(activationUrl);
      setCopied(true);
      toast.success("Copied to clipboard successfully.");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(
        "Could not copy the activation link. Check clipboard permissions and try again.",
      );
    }
  }

  const metrics = [
    {
      label: "Total executives",
      value: items.length,
      icon: UsersRound,
      tone: "bg-slate-100 text-slate-600",
    },
    {
      label: "Active accounts",
      value: activeCount,
      icon: UserRoundCheck,
      tone: "bg-emerald-50 text-emerald-700",
    },
    {
      label: "Inactive accounts",
      value: inactiveCount,
      icon: UserRoundX,
      tone: "bg-amber-50 text-amber-700",
    },
    {
      label: "Assigned leads",
      value: assignedLeadCount,
      icon: BriefcaseBusiness,
      tone: "bg-rose-50 text-[#9D174D]",
    },
  ];

  return (
    <div className="mx-auto max-w-[1500px] space-y-4 text-slate-800">
      <SalesExecutiveCreateDrawer
        open={drawerOpen}
        onOpenChange={closeDrawer}
        values={form}
        onChange={(field, value) =>
          setForm((current) => ({ ...current, [field]: value }))
        }
        onSubmit={(event) => void create(event)}
        submitting={submitting}
        activationUrl={activationUrl}
        executiveName={createdExecutiveName}
        copied={copied}
        onCopy={() => void copyActivationLink()}
        onClearLink={() => {
          setActivationUrl("");
          setCreatedExecutiveName("");
          setCopied(false);
        }}
      />
      <ConfirmDialog
        open={confirmExecutive !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmExecutive(null);
        }}
        title="Deactivate sales executive?"
        description={
          confirmExecutive
            ? `Confirm that you want to deactivate ${confirmExecutive.firstName} ${confirmExecutive.lastName}'s account.`
            : "Confirm that you want to deactivate this sales executive's account."
        }
        confirmText="Deactivate account"
        variant="destructive"
        onConfirm={() =>
          confirmExecutive ? toggle(confirmExecutive) : undefined
        }
      />

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9a7547]">
            Customer &amp; sales
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#452d2d]">
            Sales Executives
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Manage your sales team, account access and lead assignments.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"
        >
          <UserRoundPlus size={15} /> Add executive
        </button>
      </header>

      {loading ? (
        <section
          aria-label="Sales executive summary loading"
          className="grid grid-cols-2 gap-3 xl:grid-cols-4"
        >
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
            >
              <span className="size-9 animate-pulse rounded-lg bg-slate-100 motion-reduce:animate-none" />
              <span className="flex-1">
                <span className="mb-2 block h-2.5 w-24 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
                <span className="block h-5 w-10 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
              </span>
            </div>
          ))}
        </section>
      ) : (
        !loadError && (
          <section
            aria-label="Sales executive summary"
            className="grid grid-cols-2 gap-3 xl:grid-cols-4"
          >
            {metrics.map((metric) => {
              const Icon = metric.icon;
              return (
                <article
                  key={metric.label}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm transition-colors hover:border-slate-300"
                >
                  <span
                    className={`grid size-9 shrink-0 place-items-center rounded-lg ${metric.tone}`}
                  >
                    <Icon size={17} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-medium uppercase tracking-wide text-slate-400">
                      {metric.label}
                    </p>
                    <p className="mt-0.5 text-lg font-semibold leading-5 text-slate-900">
                      {metric.value.toLocaleString("en-IN")}
                    </p>
                  </div>
                </article>
              );
            })}
          </section>
        )
      )}

      <section
        aria-label="Sales team directory"
        className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Sales team directory
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {loading
                ? "Loading account directory…"
                : `${visibleItems.length.toLocaleString("en-IN")} ${visibleItems.length === 1 ? "executive" : "executives"} shown`}
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <label className="flex h-9 min-w-0 items-center gap-2 rounded-lg border border-slate-200 px-3 focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100 sm:w-64">
              <Search size={14} className="shrink-0 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search executives by name, email or mobile"
                placeholder="Search team…"
                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X size={13} />
                </button>
              )}
            </label>
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as typeof statusFilter)
              }
              aria-label="Filter by account status"
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none focus:border-rose-300 focus:ring-2 focus:ring-rose-100"
            >
              <option value="ALL">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
            {hasDirectoryFilters && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("ALL");
                }}
                className="h-9 rounded-lg px-3 text-xs font-semibold text-slate-500 transition hover:bg-slate-100"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] border-collapse text-center text-xs">
            <thead className="bg-slate-50/80 text-[10px] uppercase tracking-[.08em] text-slate-500">
              <tr>
                {[
                  "Executive",
                  "Contact information",
                  "Account status",
                  "Assigned leads",
                  "Created on",
                  "Actions",
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="border-b border-slate-200 px-4 py-3 font-semibold"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 5 }, (_, index) => (
                  <ExecutiveSkeletonRow key={`executive-skeleton-${index}`} />
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14">
                    <div
                      role="alert"
                      className="mx-auto flex max-w-md flex-col items-center text-center"
                    >
                      <span className="grid size-10 place-items-center rounded-full bg-rose-50 text-rose-700">
                        <CircleAlert size={18} />
                      </span>
                      <h3 className="mt-3 text-sm font-semibold text-slate-800">
                        Unable to load sales executives
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        The account directory could not be retrieved.
                      </p>
                      <button
                        type="button"
                        onClick={() => void load()}
                        className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                      >
                        Try again
                      </button>
                    </div>
                  </td>
                </tr>
              ) : visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12">
                    <div className="mx-auto flex max-w-md flex-col items-center text-center">
                      <span className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500">
                        {hasDirectoryFilters ? (
                          <Search size={18} />
                        ) : (
                          <UsersRound size={18} />
                        )}
                      </span>
                      <h3 className="mt-3 text-sm font-semibold text-slate-800">
                        {hasDirectoryFilters
                          ? "No matching executives"
                          : "No sales executives yet"}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {hasDirectoryFilters
                          ? "Try adjusting your search or account status filter."
                          : "Add your first sales executive to start managing your sales team."}
                      </p>
                      {hasDirectoryFilters ? (
                        <button
                          type="button"
                          onClick={() => {
                            setQuery("");
                            setStatusFilter("ALL");
                          }}
                          className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#9D174D] transition hover:bg-rose-50"
                        >
                          Clear filters
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDrawerOpen(true)}
                          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#9D174D] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#83133f]"
                        >
                          <UserRoundPlus size={13} /> Add executive
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                visibleItems.map((user) => {
                  const rowUpdating = statusUpdatingIds.includes(user.id);
                  const ActionIcon = user.isActive
                    ? UserRoundX
                    : UserRoundCheck;
                  return (
                    <tr
                      key={user.id}
                      className="transition-colors hover:bg-slate-50/70 motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-3">
                          <span
                            aria-hidden="true"
                            className="grid size-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-slate-50 text-[10px] font-semibold text-slate-600"
                          >
                            {initials(user)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-800">
                              {user.firstName} {user.lastName}
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              Sales Executive
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="block max-w-64 truncate font-medium text-slate-700">
                          {user.email}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-slate-500">
                          {user.phone || "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset transition-colors ${user.isActive ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : "bg-slate-100 text-slate-600 ring-slate-200"}`}
                        >
                          <span
                            className={`size-1.5 rounded-full ${user.isActive ? "bg-emerald-500" : "bg-slate-400"}`}
                          />
                          {user.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex min-w-10 items-center justify-center rounded-md px-2 py-1 font-semibold tabular-nums ${user._count.assignedLeads > 0 ? "bg-rose-50 text-[#9D174D]" : "bg-slate-50 text-slate-500"}`}
                        >
                          {user._count.assignedLeads}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                        {dateLabel(user.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          title={
                            user.isActive
                              ? `Deactivate ${user.firstName} ${user.lastName}`
                              : `Activate ${user.firstName} ${user.lastName}`
                          }
                          aria-label={
                            user.isActive
                              ? `Deactivate ${user.firstName} ${user.lastName}`
                              : `Activate ${user.firstName} ${user.lastName}`
                          }
                          disabled={rowUpdating}
                          onClick={() =>
                            user.isActive
                              ? setConfirmExecutive(user)
                              : void toggle(user)
                          }
                          className={`inline-flex size-9 items-center justify-center rounded-lg border border-transparent transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-wait disabled:opacity-50 ${user.isActive ? "text-slate-500 hover:border-rose-100 hover:bg-rose-50 hover:text-rose-700" : "text-emerald-700 hover:border-emerald-100 hover:bg-emerald-50"}`}
                        >
                          {rowUpdating ? (
                            <LoaderCircle size={16} className="animate-spin" />
                          ) : (
                            <ActionIcon size={17} />
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {!loading && !loadError && items.length > 0 && (
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">
            <span>
              {visibleItems.length.toLocaleString("en-IN")} of{" "}
              {items.length.toLocaleString("en-IN")} executives shown
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={13} className="text-slate-400" /> Account setup
              links are only shown immediately after creation.
            </span>
          </footer>
        )}
      </section>
    </div>
  );
}

function ExecutiveSkeletonRow() {
  return (
    <tr aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="size-9 rounded-full bg-slate-100" />
          <span>
            <span className="mb-2 block h-3 w-32 rounded bg-slate-100" />
            <span className="block h-2.5 w-20 rounded bg-slate-100" />
          </span>
        </div>
      </td>
      <td className="px-4 py-3">
        <span className="mb-2 block h-3 w-40 rounded bg-slate-100" />
        <span className="block h-2.5 w-24 rounded bg-slate-100" />
      </td>
      <td className="px-4 py-3">
        <span className="block h-5 w-16 rounded-full bg-slate-100" />
      </td>
      <td className="px-4 py-3">
        <span className="block h-6 w-10 rounded bg-slate-100" />
      </td>
      <td className="px-4 py-3">
        <span className="block h-3 w-20 rounded bg-slate-100" />
      </td>
      <td className="px-4 py-3">
        <span className="ml-auto block size-9 rounded-lg bg-slate-100" />
      </td>
    </tr>
  );
}
