"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  FileText,
  History,
  IndianRupee,
  LayoutGrid,
  MapPin,
  Package,
  PackageCheck,
  PackageSearch,
  PauseCircle,
  PlayCircle,
  ReceiptText,
  Send,
  ShieldCheck,
  ShoppingBag,
  Eye,
  Search,
  ShoppingCart,
  Truck,
  Warehouse as WarehouseIcon,
  XCircle,
  X,
} from "lucide-react";
import api from "@/lib/axios";
import GenerateDispatchInvoice from "@/components/crm/GenerateDispatchInvoice";
import { usePrompt } from "@/components/common/PromptProvider";
import { toast } from "sonner";

type Order = Record<string, any>;
export default function SalesOrders() {
  const prompt = usePrompt();
  const path = usePathname();
  const params = useParams<{ id?: string }>();
  const base = path.startsWith("/sales") ? "/sales" : "/admin";
  const [items, setItems] = useState<Order[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState(false);
  const [record, setRecord] = useState<Order | null>(null);
  const [recordLoading, setRecordLoading] = useState(true);
  const [deliveryDraft, setDeliveryDraft] = useState<Record<string, string>>(
    {},
  );
  const [deliveryUnsaved, setDeliveryUnsaved] = useState(false);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [warehousesLoading, setWarehousesLoading] = useState(false);
  const [warehouseId, setWarehouseId] = useState("");
  const [availability, setAvailability] = useState<any>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<"overview" | "products" | "fulfilment" | "invoices" | "activity">("overview");
  const detailTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const loadOrders = useCallback(async () => {
    setListLoading(true);
    setListError(false);
    try {
      const response = await api.get("/api/sales-orders");
      setItems(response.data.items);
      setListTotal(response.data.total);
    } catch {
      setListError(true);
    } finally {
      setListLoading(false);
    }
  }, []);
  const load = useCallback(async () => {
    setRecordLoading(true);
    setError("");
    try {
      const response = await api.get(`/api/sales-orders/${params.id}`);
      setRecord(response.data);
      setDeliveryUnsaved(false);
      const order = response.data;
      setDeliveryDraft({
        deliveryAddress:
          order.deliveryAddress ??
          order.customer.deliveryAddress ??
          order.customer.businessAddress ??
          "",
        deliveryCity:
          order.deliveryCity ??
          order.customer.deliveryCity ??
          order.customer.city ??
          "",
        deliveryState:
          order.deliveryState ??
          order.customer.deliveryState ??
          order.customer.state ??
          "",
        deliveryPincode:
          order.deliveryPincode ??
          order.customer.deliveryPincode ??
          order.customer.pincode ??
          "",
        deliveryContactName:
          order.deliveryContactName ??
          order.customer.deliveryContactName ??
          order.customer.buyerName ??
          "",
        deliveryContactPhone:
          order.deliveryContactPhone ??
          order.customer.deliveryContactPhone ??
          order.customer.mobile ??
          "",
      });
    } catch (e) {
      const status = (e as any).response?.status;
      setError(status === 401 || status === 403 ? "You do not have permission to view this order." : status === 404 ? "Sales order not found." : "Unable to load sales order details. Please try again.");
    } finally {
      setRecordLoading(false);
    }
  }, [params.id]);
  useEffect(() => {
    if (params.id) {
      void load();
      setWarehousesLoading(true);
      api
        .get("/api/warehouse/warehouses")
        .then((r) => {
          if (base === "/admin") setWarehouses(r.data.items ?? []);
        })
        .catch(() => undefined)
        .finally(() => setWarehousesLoading(false));
    } else {
      void loadOrders();
    }
  }, [params.id, base, load, loadOrders]);
  useEffect(() => {
    if (params.id && warehouseId && base === "/admin") {
      setAvailabilityLoading(true);
      api
        .get(
          `/api/sales-orders/${params.id}/availability?warehouseId=${encodeURIComponent(warehouseId)}`,
        )
        .then((r) => setAvailability(r.data))
        .catch(() => setAvailability(null))
        .finally(() => setAvailabilityLoading(false));
    } else {
      setAvailability(null);
      setAvailabilityLoading(false);
    }
  }, [params.id, warehouseId, base]);
  useEffect(() => {
    setDetailTab("overview");
  }, [params.id]);
  async function action(name: string) {
    let reason = "";
    if (["CANCEL", "REJECT", "HOLD"].includes(name)) {
      reason =
        (await prompt({
          title:
            name === "CANCEL"
              ? "Cancel order"
              : name === "REJECT"
                ? "Reject order"
                : "Place order on hold",
          description:
            name === "CANCEL"
              ? "Cancellation reason (required)"
              : name === "REJECT"
                ? "Rejection reason (required)"
                : "Reason (optional)",
          required: ["CANCEL", "REJECT"].includes(name),
          multiline: true,
          confirmText:
            name === "CANCEL"
              ? "Cancel order"
              : name === "REJECT"
                ? "Reject order"
                : "Continue",
          variant: ["CANCEL", "REJECT"].includes(name)
            ? "destructive"
            : "default",
        })) || "";
      if (["CANCEL", "REJECT"].includes(name) && !reason.trim()) return;
    }
    const selectedWarehouse =
      name === "APPROVE" || name === "RETRY_RESERVATION"
        ? warehouseId ||
          (await prompt({
            title: "Select warehouse",
            description: "Enter the active warehouse ID to reserve stock from.",
            required: true,
          })) ||
          ""
        : "";
    setBusy(true);
    setError("");
    try {
      await api.post(`/api/sales-orders/${params.id}/actions`, {
        action: name,
        reason,
        warehouseId: selectedWarehouse,
      });
      await load();
      toast.success("Order action completed successfully.");
    } catch (e) {
      toast.error(
        (e as any).response?.data?.error?.message ||
          (e as any).response?.data?.error ||
          "Order action failed.",
      );
      await load();
    } finally {
      setBusy(false);
    }
  }
  async function saveDeliveryDetails() {
    if (!params.id) return;
    setBusy(true);
    try {
      await api.patch(`/api/sales-orders/${params.id}`, deliveryDraft);
      await load();
      setDeliveryUnsaved(false);
      toast.success("Order delivery details saved.");
    } catch (e) {
      toast.error(
        (e as any).response?.data?.error?.message ||
          (e as any).response?.data?.error ||
          "Delivery details could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!params.id) {
    const normalizedQuery = q.trim().toLocaleLowerCase();
    const visibleOrders = items.filter((order) =>
      `${order.orderNumber} ${order.customer.businessName}`
        .toLocaleLowerCase()
        .includes(normalizedQuery),
    );
    const loadedValue = items.reduce(
      (sum, order) => sum + Number(order.totalAmount || 0),
      0,
    );
    const confirmedLoaded = items.filter(
      (order) => order.status === "CONFIRMED",
    ).length;
    const averageLoaded = items.length ? loadedValue / items.length : null;
    const formatCurrency = (value: number) =>
      `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const statusTone = (status: string) =>
      status === "CONFIRMED"
        ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
        : status === "CANCELLED" || status === "REJECTED"
          ? "bg-rose-50 text-rose-700 ring-rose-100"
          : status === "ON_HOLD"
            ? "bg-amber-50 text-amber-800 ring-amber-100"
            : "bg-slate-100 text-slate-600 ring-slate-200";
    const reservations = (order: Order) => {
      const statuses = (order.reservations as Array<{ status: string }>).map(
        (reservation) => reservation.status,
      );
      return statuses.includes("SHORTAGE")
        ? "SHORTAGE"
        : statuses.includes("RESERVED")
          ? "RESERVED"
          : "—";
    };
    return (
      <div className="mx-auto max-w-[1500px] space-y-4 text-slate-800">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9a7547]">
              Customer &amp; sales
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[#452d2d]">
              Sales Orders
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              Manage customer orders, order values and stock reservations.
            </p>
          </div>
          <Link
            href={`${base}/orders/create`}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"
          >
            <ShoppingCart size={15} /> Create sales order
          </Link>
        </header>
        <section
          aria-label="Sales order summary"
          className="grid grid-cols-2 gap-3 xl:grid-cols-4"
        >
          {[
            {
              label: "Total orders",
              value: listTotal.toLocaleString("en-IN"),
              icon: ShoppingCart,
              tone: "bg-slate-100 text-slate-600",
            },
            {
              label: "Loaded order value",
              value: formatCurrency(loadedValue),
              icon: CircleCheck,
              tone: "bg-rose-50 text-[#9D174D]",
            },
            {
              label: "Confirmed · loaded",
              value: confirmedLoaded.toLocaleString("en-IN"),
              icon: CircleCheck,
              tone: "bg-emerald-50 text-emerald-700",
            },
            {
              label: "Average · loaded",
              value:
                averageLoaded === null ? "—" : formatCurrency(averageLoaded),
              icon: ShoppingCart,
              tone: "bg-sky-50 text-sky-700",
            },
          ].map((metric) => {
            const Icon = metric.icon;
            return (
              <article
                key={metric.label}
                className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm"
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
                  <p className="mt-0.5 truncate text-base font-semibold leading-5 text-slate-900">
                    {listLoading ? (
                      <span className="inline-block h-4 w-14 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
                    ) : listError ? (
                      "—"
                    ) : (
                      metric.value
                    )}
                  </p>
                </div>
              </article>
            );
          })}
        </section>
        <section
          aria-label="Sales order directory"
          className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
        >
          <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Order directory
              </h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Search within the loaded orders; order values below are scoped
                to this response.
              </p>
            </div>
            <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-slate-200 px-3 focus-within:border-rose-300 focus-within:ring-2 focus-within:ring-rose-100 sm:w-72">
              <Search size={14} className="shrink-0 text-slate-400" />
              <input
                aria-label="Search order reference or customer"
                placeholder="Search order reference or customer…"
                value={q}
                onChange={(event) => setQ(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400"
              />
              {q && (
                <button
                  type="button"
                  aria-label="Clear order search"
                  onClick={() => setQ("")}
                  className="rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X size={13} />
                </button>
              )}
            </label>
          </div>
          {q && (
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5 sm:px-4">
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 py-1 pl-2 pr-1.5 text-[10px] text-slate-600">
                <span className="font-semibold text-slate-700">Search:</span>
                <span className="max-w-48 truncate">{q}</span>
                <button
                  type="button"
                  aria-label="Remove search filter"
                  onClick={() => setQ("")}
                  className="rounded p-0.5 text-slate-400 hover:bg-white"
                >
                  <X size={12} />
                </button>
              </span>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-center text-xs">
              <thead className="bg-slate-50/80 text-[10px] uppercase tracking-[.08em] text-slate-500">
                <tr>
                  {[
                    "Order reference",
                    "Customer",
                    "Order date",
                    "Status",
                    "Reservation",
                    "Order value",
                    "Actions",
                  ].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className={`border-b border-slate-200 px-4 py-3 font-semibold ${heading === "Order value" ? "text-right" : ""}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listLoading ? (
                  Array.from({ length: 5 }, (_, index) => (
                    <OrderSkeletonRow key={`order-skeleton-${index}`} />
                  ))
                ) : listError ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-14">
                      <div
                        role="alert"
                        className="mx-auto flex max-w-md flex-col items-center text-center"
                      >
                        <span className="grid size-10 place-items-center rounded-full bg-rose-50 text-rose-700">
                          <AlertCircle size={18} />
                        </span>
                        <h3 className="mt-3 text-sm font-semibold text-slate-800">
                          Unable to load sales orders
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                          The order directory could not be retrieved.
                        </p>
                        <button
                          type="button"
                          onClick={() => void loadOrders()}
                          className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                        >
                          Try again
                        </button>
                      </div>
                    </td>
                  </tr>
                ) : visibleOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12">
                      <div className="mx-auto flex max-w-md flex-col items-center text-center">
                        <span className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500">
                          <ShoppingCart size={18} />
                        </span>
                        <h3 className="mt-3 text-sm font-semibold text-slate-800">
                          {items.length === 0
                            ? "No sales orders found"
                            : "No matching orders"}
                        </h3>
                        <p className="mt-1 text-xs text-slate-500">
                          {items.length === 0
                            ? "Sales orders will appear here once they are created."
                            : "Try searching with a different order reference or customer name."}
                        </p>
                        {q && (
                          <button
                            type="button"
                            onClick={() => setQ("")}
                            className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#9D174D] transition hover:bg-rose-50"
                          >
                            Clear search
                          </button>
                        )}
                        {items.length === 0 && (
                          <Link
                            href={`${base}/orders/create`}
                            className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#9D174D] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#83133f]"
                          >
                            Create sales order <ArrowUpRight size={13} />
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  visibleOrders.map((order) => (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-slate-50/70 motion-reduce:transition-none"
                    >
                      <td className="whitespace-nowrap px-4 py-3">
                        <Link
                          href={`${base}/orders/${order.id}`}
                          className="inline-flex items-center gap-2 font-semibold text-[#9D174D] hover:underline"
                        >
                          <span
                            aria-hidden="true"
                            className="grid size-8 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"
                          >
                            <ShoppingCart size={14} />
                          </span>
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700">
                        {order.customer.businessName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                        {new Intl.DateTimeFormat("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        }).format(new Date(order.orderDate))}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusTone(order.status)}`}
                        >
                          {humanizeStatus(order.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {reservations(order) === "—" ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={`inline-flex rounded-md px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${reservations(order) === "RESERVED" ? "bg-emerald-50 text-emerald-700 ring-emerald-100" : "bg-amber-50 text-amber-800 ring-amber-100"}`}
                          >
                            {reservations(order)}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-800">
                        {formatCurrency(Number(order.totalAmount))}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`${base}/orders/${order.id}`}
                          title={`View order ${order.orderNumber}`}
                          aria-label={`View order ${order.orderNumber}`}
                          className="inline-flex size-9 items-center justify-center rounded-lg border border-transparent text-slate-500 transition hover:border-rose-100 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                        >
                          <Eye size={17} />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {!listLoading && !listError && (
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">
              <span>
                {visibleOrders.length.toLocaleString("en-IN")} shown of{" "}
                {items.length.toLocaleString("en-IN")} loaded orders ·{" "}
                {listTotal.toLocaleString("en-IN")} total orders
              </span>
              <span>
                Loaded value and status summaries are limited to the current API
                response.
              </span>
            </footer>
          )}
        </section>
      </div>
    );
  }
  if (recordLoading && !record) return <OrderDetailSkeleton />;
  if (!record) return <OrderDetailError base={base} message={error} onRetry={() => void load()} />;

  const isAdmin = base === "/admin";
  const reservations = Array.isArray(record.reservations) ? record.reservations : [];
  const dispatches = Array.isArray(record.dispatches) ? record.dispatches : [];
  const packingRecords = Array.isArray(record.packingRecords) ? record.packingRecords : [];
  const orderItems = Array.isArray(record.items) ? record.items : [];
  const confirmedDispatches = dispatches.filter((dispatch: any) => dispatch.status === "CONFIRMED");
  const reserved = reservations.some((reservation: any) => reservation.status === "RESERVED");
  const shortage = reservations.some((reservation: any) => reservation.status === "SHORTAGE");
  const packingStatus = packingRecords.some((packing: any) => packing.status === "COMPLETED")
    ? "COMPLETED"
    : packingRecords.length ? "IN_PROGRESS" : "NOT_STARTED";
  const latestDelivery = dispatches.at(-1)?.deliveryStatus;
  const invoices = confirmedDispatches.filter((dispatch: any) => dispatch.invoice);
  const totalUnits = orderItems.reduce((sum: number, item: any) => sum + Number(item.quantity || 0), 0);
  type DetailTabId = "overview" | "products" | "fulfilment" | "invoices" | "activity";
  const tabs: Array<{ id: DetailTabId; label: string; icon: LucideIcon }> = [
    { id: "overview", label: "Overview", icon: LayoutGrid },
    { id: "products", label: "Products", icon: Package },
    { id: "fulfilment", label: "Fulfilment", icon: Truck },
    { id: "activity", label: "Activity", icon: History },
  ];
  if (isAdmin) tabs.splice(3, 0, { id: "invoices", label: "Invoices", icon: ReceiptText });
  const focusTab = (index: number) => {
    const nextIndex = (index + tabs.length) % tabs.length;
    setDetailTab(tabs[nextIndex].id);
    detailTabRefs.current[nextIndex]?.focus();
  };
  const tabIndex = tabs.findIndex((tab) => tab.id === detailTab);
  const activeTab = tabIndex < 0 ? tabs[0] : tabs[tabIndex];

  return (
    <section className="mx-auto w-full max-w-[1500px] space-y-5 text-slate-800">
      <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="flex min-w-0 items-start gap-3">
          <Link href={`${base}/orders`} aria-label="Back to sales orders" className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><ArrowLeft size={17} /></Link>
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="text-xs text-slate-500">Customer &amp; sales <span className="px-1.5 text-slate-300">/</span> <Link className="hover:text-[#9D174D]" href={`${base}/orders`}>Sales orders</Link> <span className="px-1.5 text-slate-300">/</span> Order details</nav>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="grid size-9 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><ShoppingBag size={18} /></span>
              <h1 className="break-all text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{record.orderNumber}</h1>
              <StatusBadge status={record.status} />
            </div>
            <p className="mt-1 pl-11 text-sm text-slate-600">{record.customer.businessName} <span className="text-slate-300">·</span> Created {formatDetailDate(record.createdAt ?? record.orderDate)}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {["DRAFT", "REJECTED"].includes(record.status) && <ActionButton disabled={busy || deliveryUnsaved} onClick={() => void action("SUBMIT")} icon={<Send size={15} />}>{record.status === "REJECTED" ? "Resubmit for approval" : "Submit for approval"}</ActionButton>}
          {isAdmin && record.status === "AWAITING_APPROVAL" && <><ActionButton disabled={busy} onClick={() => void action("APPROVE")} icon={<CheckCircle2 size={15} />} tone="success">Approve and reserve</ActionButton><ActionButton disabled={busy} onClick={() => void action("REJECT")} icon={<XCircle size={15} />} tone="neutral">Reject</ActionButton></>}
          {isAdmin && record.status === "ON_HOLD" && <><ActionButton disabled={busy} onClick={() => void action("RETRY_RESERVATION")} icon={<PackageCheck size={15} />} tone="success">Retry / reserve</ActionButton><ActionButton disabled={busy} onClick={() => void action("RESUME")} icon={<PlayCircle size={15} />} tone="neutral">Resume</ActionButton></>}
          {isAdmin && ["DRAFT", "AWAITING_APPROVAL", "CONFIRMED"].includes(record.status) && <ActionButton disabled={busy} onClick={() => void action("HOLD")} icon={<PauseCircle size={15} />} tone="neutral">Put on hold</ActionButton>}
          {isAdmin && record.status !== "CANCELLED" && <ActionButton disabled={busy} onClick={() => void action("CANCEL")} icon={<XCircle size={15} />} tone="danger">Cancel</ActionButton>}
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <section aria-label="Order summary" className={`grid grid-cols-2 gap-3 ${isAdmin ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        <DetailMetric label="Order value" value={formatDetailCurrency(record.totalAmount)} icon={<IndianRupee size={17} />} />
        <DetailMetric label="Total ordered quantity" value={`${totalUnits.toLocaleString("en-IN")} units`} icon={<Package size={17} />} />
        <DetailMetric label="Confirmed dispatches" value={confirmedDispatches.length.toLocaleString("en-IN")} icon={<Truck size={17} />} />
        {isAdmin && <DetailMetric label="Dispatch invoices" value={invoices.length.toLocaleString("en-IN")} icon={<ReceiptText size={17} />} />}
      </section>

      <section aria-labelledby="fulfilment-heading" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex items-center gap-2"><span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-600"><ClipboardList size={16} /></span><div><h2 id="fulfilment-heading" className="text-sm font-semibold text-slate-900">Fulfilment overview</h2><p className="text-xs text-slate-500">Independent operational statuses from this order.</p></div></div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <FulfilmentIndicator label="Picking" value={record.pickingList ? record.pickingList.status : "NOT_STARTED"} icon={<PackageSearch size={17} />} />
          <FulfilmentIndicator label="Packing" value={packingStatus} icon={<PackageCheck size={17} />} />
          <FulfilmentIndicator label="Confirmed dispatches" value={`${confirmedDispatches.length} confirmed`} icon={<Truck size={17} />} />
          <FulfilmentIndicator label="Latest delivery" value={latestDelivery} icon={<MapPin size={17} />} />
        </div>
      </section>

      {isAdmin && warehouses.length > 0 && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><div className="flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-700"><WarehouseIcon size={17} /></span><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold text-slate-900">Warehouse for approval reservation</h2><p className="mt-0.5 text-xs text-slate-500">Select a warehouse for the existing approval or retry action.</p><label className="mt-3 block text-xs font-medium text-slate-600">Warehouse<select value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} className="mt-1 block w-full max-w-xl rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100"><option value="">Choose warehouse</option>{warehouses.map((warehouse: any) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} · {warehouse.code}</option>)}</select></label>{warehousesLoading && <p className="mt-2 text-xs text-slate-500">Loading warehouses…</p>}{availabilityLoading && <p className="mt-2 text-xs text-slate-500">Checking stock availability…</p>}{availability && <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm"><p className={availability.canReserve ? "text-emerald-700" : "text-rose-700"}>{availability.canReserve ? "Stock is available for all items." : "Shortage found. This order will not reserve partial quantities."}</p>{availability.items.map((item: any) => <p key={`${item.productId}-${item.sku}`} className="mt-1 text-xs text-slate-600">{item.name} · {item.sku}: need {item.required}, available {item.available}{item.shortage ? `, short ${item.shortage}` : ""}</p>)}</div>}</div></div></section>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm admin-scrollbar">
        <div role="tablist" aria-label="Sales order details" className="flex min-w-max gap-1 p-2">
          {tabs.map((tab, index) => { const Icon = tab.icon; return <button key={tab.id} ref={(element) => { detailTabRefs.current[index] = element; }} type="button" role="tab" aria-selected={activeTab.id === tab.id} aria-controls={`order-panel-${tab.id}`} id={`order-tab-${tab.id}`} tabIndex={activeTab.id === tab.id ? 0 : -1} onClick={() => setDetailTab(tab.id)} onKeyDown={(event) => { if (event.key === "ArrowRight") { event.preventDefault(); focusTab(index + 1); } else if (event.key === "ArrowLeft") { event.preventDefault(); focusTab(index - 1); } else if (event.key === "Home") { event.preventDefault(); focusTab(0); } else if (event.key === "End") { event.preventDefault(); focusTab(tabs.length - 1); } }} className={`inline-flex h-10 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 sm:px-4 ${activeTab.id === tab.id ? "bg-rose-50 text-[#9D174D]" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"}`}><Icon size={15} />{tab.label}</button>; })}
        </div>
      </div>

      <div id={`order-panel-${activeTab.id}`} role="tabpanel" aria-labelledby={`order-tab-${activeTab.id}`} className="min-w-0">
        {activeTab.id === "overview" && <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,.8fr)]">
          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><SectionHeading icon={<Building2 size={17} />} title="Customer and delivery" /><div className="mt-4 grid gap-4 sm:grid-cols-2"><DetailField label="Business" value={record.customer.businessName} /><DetailField label="Customer reference" value={record.customer.customerCode} /><DetailField label="Buyer" value={record.customer.buyerName} /><DetailField label="Buyer phone" value={record.customer.mobile} /><DetailField label="Buyer email" value={record.customer.email} /><DetailField label="Assigned sales executive" value={[record.assignedSalesExecutive?.firstName, record.assignedSalesExecutive?.lastName].filter(Boolean).join(" ") || "Not assigned"} /></div><div className="mt-4 border-t border-slate-100 pt-4"><DetailField label="Delivery address" value={[record.deliveryAddress, record.deliveryCity, record.deliveryState, record.deliveryPincode].filter(Boolean).join(", ") || "No delivery address on file"} /><div className="mt-3 grid gap-3 sm:grid-cols-2"><DetailField label="Shipping contact" value={[record.deliveryContactName, record.deliveryContactPhone].filter(Boolean).join(" · ") || "No separate shipping contact"} /><DetailField label="Delivery instructions" value={record.deliveryInstructions || "No delivery instructions"} /></div></div>
          {(["DRAFT", "REJECTED"].includes(record.status)) && <form className="mt-5 space-y-3 border-t border-slate-100 pt-4" onSubmit={(event) => { event.preventDefault(); void saveDeliveryDetails(); }}><div><h3 className="text-sm font-semibold text-slate-900">Edit delivery details</h3><p className="mt-0.5 text-xs text-slate-500">Required fields must be saved before submission.</p></div><div className="grid gap-3 sm:grid-cols-2">{([ ["deliveryAddress", "Shipping address"], ["deliveryCity", "Shipping city"], ["deliveryState", "Shipping state"], ["deliveryPincode", "Shipping postal code"], ["deliveryContactName", "Shipping contact person"], ["deliveryContactPhone", "Shipping contact phone"] ] as const).map(([key, label]) => <label key={key} className="block text-xs font-medium text-slate-600">{label}<input required={!['deliveryContactName', 'deliveryContactPhone'].includes(key)} value={deliveryDraft[key] ?? ""} onChange={(event) => { setDeliveryUnsaved(true); setDeliveryDraft((current) => ({ ...current, [key]: event.target.value })); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-[#9D174D] focus:outline-none focus:ring-2 focus:ring-rose-100" /></label>)}</div><button disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"><ShieldCheck size={14} />{busy ? "Saving…" : "Save delivery details"}</button></form>}</article>
          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><SectionHeading icon={<IndianRupee size={17} />} title="Order summary" /><dl className="mt-4 space-y-3 text-sm"><MoneyField label="Subtotal" value={record.subtotal} /><MoneyField label="Discount" value={record.discountAmount} /><MoneyField label="Tax" value={record.taxAmount} /><div className="border-t border-slate-100 pt-3"><MoneyField label="Order total" value={record.totalAmount} strong /></div></dl><div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3"><span className="text-xs text-slate-500">Current reservation</span><ReservationBadge status={reserved ? "RESERVED" : shortage ? "SHORTAGE" : ""} /></div><p className="mt-2 text-xs text-slate-500">Historical reservation records are listed in Fulfilment.</p></article>
        </div>}
        {activeTab.id === "products" && <ProductsPanel items={orderItems} totalUnits={totalUnits} totalAmount={record.totalAmount} />}
        {activeTab.id === "fulfilment" && <FulfilmentPanel record={{ ...record, reservations, dispatches, packingRecords, items: orderItems }} />}
        {activeTab.id === "invoices" && isAdmin && <InvoicesPanel dispatches={confirmedDispatches} orderNumber={record.orderNumber} customerName={record.customer?.businessName} />}
        {activeTab.id === "activity" && <ActivityPanel events={Array.isArray(record.events) ? record.events : []} />}
      </div>
    </section>
  );
}

function formatDetailDate(value?: string | Date | null) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : new Intl.DateTimeFormat("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(date);
}

function formatDetailCurrency(value: unknown) {
  const amount = Number(value);
  return `₹${(Number.isFinite(amount) ? amount : 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function humanizeStatus(value?: unknown) {
  if (typeof value !== "string" || !value.trim()) return "Status unavailable";
  return value
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusTone(value?: unknown) {
  if (typeof value !== "string" || !value.trim()) return "bg-slate-100 text-slate-600 ring-slate-200";
  if (["CONFIRMED", "COMPLETED", "DELIVERED", "CONSUMED"].includes(value)) {
    return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  }
  if (["AWAITING_APPROVAL", "ON_HOLD", "IN_PROGRESS", "SHORTAGE", "OUT_FOR_DELIVERY"].includes(value)) {
    return "bg-amber-50 text-amber-800 ring-amber-200";
  }
  if (["CANCELLED", "REJECTED", "DELIVERY_FAILED", "RETURNED", "RELEASED"].includes(value)) {
    return "bg-rose-50 text-rose-700 ring-rose-200";
  }
  if (value === "DISPATCHED") return "bg-blue-50 text-blue-700 ring-blue-200";
  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function StatusBadge({ status }: { status?: unknown }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ring-1 ring-inset ${statusTone(status)}`}>{humanizeStatus(status)}</span>;
}

function ReservationBadge({ status }: { status?: unknown }) {
  return status ? <StatusBadge status={status} /> : <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600 ring-1 ring-inset ring-slate-200">Not reserved</span>;
}

function ActionButton({
  children,
  disabled,
  icon,
  onClick,
  tone = "primary",
}: {
  children: ReactNode;
  disabled: boolean;
  icon: ReactNode;
  onClick: () => void;
  tone?: "primary" | "success" | "neutral" | "danger";
}) {
  const tones = {
    primary: "bg-[#9D174D] text-white hover:bg-[#83133f]",
    success: "bg-emerald-700 text-white hover:bg-emerald-800",
    neutral: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
    danger: "border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100",
  };
  return <button type="button" disabled={disabled} onClick={onClick} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-50 ${tones[tone]}`}>{icon}{children}</button>;
}

function DetailMetric({ label, value, icon }: { label: string; value: string; icon: ReactNode }) {
  return <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4"><div className="flex items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">{icon}</span><p className="text-[11px] font-medium text-slate-500">{label}</p></div><p className="mt-3 truncate text-lg font-semibold tabular-nums text-slate-900">{value}</p></article>;
}

function FulfilmentIndicator({ label, value, icon }: { label: string; value?: unknown; icon: ReactNode }) {
  const valueText = typeof value === "string" && value.trim() ? value : undefined;
  const splitAt = valueText?.indexOf(" ") ?? -1;
  const status = splitAt >= 0 ? valueText?.slice(0, splitAt) : valueText;
  const detail = splitAt >= 0 ? valueText?.slice(splitAt + 1) : undefined;
  return <div className="flex min-w-0 items-start gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3"><span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-slate-600 shadow-sm">{icon}</span><div className="min-w-0"><p className="text-[11px] font-medium text-slate-500">{label}</p><div className="mt-1"><StatusBadge status={status} />{detail && <span className="ml-1 text-xs text-slate-600">{detail}</span>}</div></div></div>;
}

function SectionHeading({ icon, title }: { icon: ReactNode; title: string }) {
  return <div className="flex items-center gap-2"><span className="grid size-8 place-items-center rounded-lg bg-slate-100 text-slate-600">{icon}</span><h2 className="text-sm font-semibold text-slate-900">{title}</h2></div>;
}

function DetailField({ label, value }: { label: string; value?: string | null }) {
  return <div className="min-w-0"><dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</dt><dd className="mt-1 break-words text-sm text-slate-700">{value || "Not provided"}</dd></div>;
}

function MoneyField({ label, value, strong = false }: { label: string; value: unknown; strong?: boolean }) {
  return <div className={`flex items-center justify-between gap-3 ${strong ? "text-base font-semibold text-[#9D174D]" : "text-slate-600"}`}><dt>{label}</dt><dd className="text-right tabular-nums">{formatDetailCurrency(value)}</dd></div>;
}

function ProductsPanel({ items, totalUnits, totalAmount }: { items: any[]; totalUnits: number; totalAmount: unknown }) {
  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5"><div><h2 className="text-sm font-semibold text-slate-900">Order line items</h2><p className="mt-1 text-xs text-slate-500">{items.length} line items · {totalUnits.toLocaleString("en-IN")} ordered units</p></div><p className="text-xs text-slate-500">Order total <span className="ml-1 font-semibold tabular-nums text-slate-900">{formatDetailCurrency(totalAmount)}</span></p></header>{items.length ? <div className="overflow-x-auto admin-scrollbar"><table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 font-semibold">Product</th><th className="px-4 py-3 font-semibold">SKU</th><th className="px-4 py-3 text-right font-semibold">Quantity</th><th className="px-4 py-3 text-right font-semibold">Unit price / piece</th><th className="px-4 py-3 text-right font-semibold">Discount</th><th className="px-4 py-3 text-right font-semibold">Line total</th></tr></thead><tbody className="divide-y divide-slate-100">{items.map((item) => <tr key={item.id} className="hover:bg-slate-50/70"><td className="px-4 py-3 font-medium text-slate-800">{item.productNameSnapshot}</td><td className="px-4 py-3 text-xs text-slate-500">{item.skuSnapshot}</td><td className="px-4 py-3 text-right tabular-nums text-slate-700">{item.quantity}</td><td className="px-4 py-3 text-right tabular-nums text-slate-700">{formatDetailCurrency(item.unitPrice)}</td><td className="px-4 py-3 text-right tabular-nums text-slate-600">{formatDetailCurrency(item.discount)}</td><td className="px-4 py-3 text-right font-medium tabular-nums text-slate-800">{formatDetailCurrency(item.lineTotal)}</td></tr>)}</tbody></table></div> : <WorkspaceEmpty icon={<Package size={20} />} title="No products on this order" description="This order does not contain any line items." />}</section>;
}

function FulfilmentPanel({ record }: { record: any }) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <SectionHeading icon={<WarehouseIcon size={17} />} title="Reservation history" />
        {Array.isArray(record.reservations) && record.reservations.length ? (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {record.reservations.map((reservation: any) => (
              <article key={reservation.id} className="rounded-lg border border-slate-200 p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-50 text-slate-500"><Package size={16} /></span>
                    <div><p className="text-sm font-semibold text-slate-800">{reservation.product?.name ?? "Product"}</p><p className="mt-0.5 text-xs text-slate-500">{reservation.warehouse?.name ?? "Warehouse unavailable"}{reservation.warehouse?.code ? ` · ${reservation.warehouse.code}` : ""}</p></div>
                  </div>
                  <StatusBadge status={reservation.status} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
                  <DetailField label="Quantity" value={String(reservation.quantity)} />
                  <DetailField label="Consumed" value={String(reservation.consumedQuantity ?? 0)} />
                  <DetailField label="Recorded" value={formatDetailDate(reservation.createdAt)} />
                  {reservation.releasedAt && <DetailField label="Released" value={formatDetailDate(reservation.releasedAt)} />}
                  {reservation.shortageQuantity ? <DetailField label="Shortage" value={String(reservation.shortageQuantity)} /> : null}
                  {reservation.releaseReason ? <DetailField label="Release reason" value={reservation.releaseReason} /> : null}
                </dl>
              </article>
            ))}
          </div>
        ) : <WorkspaceEmpty icon={<WarehouseIcon size={20} />} title="No reservation history" description="Reservation records will appear here when stock is reserved or released." />}
      </section>

      {record.pickingList && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><SectionHeading icon={<PackageSearch size={17} />} title="Picking" /><div className="mt-3 flex flex-wrap items-center gap-2"><StatusBadge status={record.pickingList.status} /><span className="text-xs text-slate-500">{record.pickingList.reference}</span></div>{record.pickingList.items?.length > 0 && <div className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">{record.pickingList.items.map((item: any) => { const orderItem = record.items.find((candidate: any) => candidate.id === item.salesOrderItemId); return <div key={item.id} className="flex flex-wrap justify-between gap-2 px-3 py-2 text-xs"><span className="text-slate-700">{orderItem?.productNameSnapshot ?? "Order item"}</span><span className="text-slate-500">Reserved {item.reservedQuantity} · Picked {item.pickedQuantity}{item.discrepancyNote ? ` · ${item.discrepancyNote}` : ""}</span></div>; })}</div>}</section>}

      {record.packingRecords.length > 0 && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><SectionHeading icon={<PackageCheck size={17} />} title="Packing records" /><div className="mt-3 space-y-3">{record.packingRecords.map((packing: any) => <article key={packing.id} className="rounded-lg border border-slate-200 p-3"><div className="flex flex-wrap justify-between gap-2"><div><p className="text-sm font-medium text-slate-800">{packing.reference}</p><p className="mt-0.5 text-xs text-slate-500">{formatDetailDate(packing.packedAt ?? packing.createdAt)}{packing.notes ? ` · ${packing.notes}` : ""}</p></div><StatusBadge status={packing.status} /></div>{packing.packages?.length > 0 && <div className="mt-3 space-y-2">{packing.packages.map((pack: any) => <div key={pack.id} className="rounded-md bg-slate-50 px-3 py-2 text-xs"><p className="font-medium text-slate-700">Package {pack.packageNumber}{pack.description ? ` · ${pack.description}` : ""}{pack.weightKg ? ` · ${pack.weightKg} kg` : ""}</p>{pack.items?.map((item: any) => <p key={item.id} className="mt-1 text-slate-500">{item.salesOrderItem?.productNameSnapshot ?? "Order item"} · packed {item.packedQuantity}</p>)}</div>)}</div>}</article>)}</div></section>}

      {record.dispatches.length > 0 && <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><SectionHeading icon={<Truck size={17} />} title="Dispatches and delivery" /><div className="mt-4 space-y-3">{record.dispatches.map((dispatch: any) => <article key={dispatch.id} className="rounded-lg border border-slate-200 p-3.5"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-sm font-semibold text-slate-800">{dispatch.reference}</p><p className="mt-0.5 text-xs text-slate-500">{dispatch.warehouse?.name ?? "Warehouse unavailable"}{dispatch.warehouse?.code ? ` · ${dispatch.warehouse.code}` : ""} · {formatDetailDate(dispatch.dispatchedAt ?? dispatch.createdAt)}</p><p className="mt-1 text-xs text-slate-500">{dispatch.courierName ? `Courier: ${dispatch.courierName}` : "Courier not recorded"}{dispatch.trackingNumber ? ` · Tracking: ${dispatch.trackingNumber}` : ""}</p></div><div className="flex flex-wrap gap-1.5"><StatusBadge status={dispatch.status} /><StatusBadge status={dispatch.deliveryStatus} /></div></div>{dispatch.items?.length > 0 && <div className="mt-3 space-y-1 border-t border-slate-100 pt-2">{dispatch.items.map((item: any) => <p key={item.id} className="text-xs text-slate-600">{item.packageItem?.salesOrderItem?.productNameSnapshot ?? "Order item"} · dispatched {item.quantity}</p>)}</div>}{dispatch.notes && <p className="mt-2 text-xs text-slate-600">{dispatch.notes}</p>}{dispatch.deliveryEvents?.length > 0 && <div className="mt-3 border-t border-slate-100 pt-2">{dispatch.deliveryEvents.map((event: any) => <p key={event.id} className="py-1 text-xs text-slate-600"><span className="font-medium">{humanizeStatus(event.status)}</span>{event.note ? ` · ${event.note}` : ""} · {formatDetailDateTime(event.createdAt)}</p>)}</div>}</article>)}</div></section>}
    </div>
  );
}

function InvoicesPanel({ dispatches, orderNumber, customerName }: { dispatches: any[]; orderNumber?: string | null; customerName?: string | null }) {
  if (!dispatches.length) return <WorkspaceEmpty icon={<ReceiptText size={20} />} title="No dispatch invoices available" description="Invoices associated with this order's dispatches will appear here." />;
  return <section className="space-y-3">{dispatches.map((dispatch) => <article key={dispatch.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5"><div className="flex min-w-0 items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]"><FileText size={17} /></span><div className="min-w-0"><h2 className="break-all text-sm font-semibold text-slate-900">{dispatch.invoice?.invoiceNumber ?? "Invoice reference unavailable"}</h2><p className="mt-1 text-xs text-slate-500">Dispatch {dispatch.reference}</p><div className="mt-2"><StatusBadge status={dispatch.invoice?.status} /></div></div></div>{dispatch.invoice?.id ? <Link href={`/admin/invoices/${dispatch.invoice.id}`} title="View invoice" aria-label={`View invoice ${dispatch.invoice.invoiceNumber ?? ""}`} className="inline-flex size-9 shrink-0 items-center justify-center self-start rounded-lg border border-slate-200 text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 sm:self-center"><Eye size={16} /></Link> : <GenerateDispatchInvoice dispatchId={dispatch.id} dispatch={{ reference: dispatch.reference, orderNumber, customerName, quantity: (dispatch.items ?? []).reduce((sum: number, item: { quantity?: number | string | null }) => sum + Number(item.quantity || 0), 0), dispatchedAt: dispatch.dispatchedAt ?? dispatch.createdAt }} />}</article>)}</section>;
}

function ActivityPanel({ events }: { events: any[] }) {
  if (!events.length) return <WorkspaceEmpty icon={<History size={20} />} title="No order activity yet" description="Order actions and updates will appear here." />;
  return <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><h2 className="text-sm font-semibold text-slate-900">Order activity</h2><ol className="mt-4">{events.map((event, index) => <li key={event.id} className="relative flex gap-3 pb-6 last:pb-0"><span aria-hidden="true" className={`relative z-10 grid size-8 shrink-0 place-items-center rounded-full ${activityTone(event.action)}`}>{activityIcon(event.action)}</span>{index < events.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-4 top-8 w-px bg-slate-200" />}<div className="min-w-0 flex-1 pt-0.5"><div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><h3 className="text-sm font-semibold text-slate-800">{humanizeStatus(event.action)}</h3><time className="text-xs text-slate-500">{formatDetailDateTime(event.createdAt)}</time></div><p className="mt-1 text-xs text-slate-500">{[event.actor?.firstName, event.actor?.lastName].filter(Boolean).join(" ") || "System"}</p><ActivityDetails details={event.details} /></div></li>)}</ol></section>;
}

function activityIcon(action: string) {
  if (action.includes("APPROV")) return <CheckCircle2 size={15} />;
  if (action.includes("REJECT") || action.includes("CANCEL")) return <XCircle size={15} />;
  if (action.includes("DISPATCH")) return <Truck size={15} />;
  if (action.includes("RESERV")) return <WarehouseIcon size={15} />;
  if (action.includes("PACK")) return <PackageCheck size={15} />;
  return <History size={15} />;
}

function activityTone(action: string) {
  if (action.includes("APPROV") || action.includes("CONFIRM")) return "bg-emerald-50 text-emerald-700";
  if (action.includes("REJECT") || action.includes("CANCEL")) return "bg-rose-50 text-rose-700";
  if (action.includes("HOLD")) return "bg-amber-50 text-amber-700";
  return "bg-slate-100 text-slate-600";
}

function formatDetailDateTime(value?: string | Date | null) {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function ActivityDetails({ details }: { details?: Record<string, any> | null }) {
  if (!details || typeof details !== "object") return null;
  const entries: string[] = [];
  if (details.reason) entries.push(`Reason: ${details.reason}`);
  else if (details.note) entries.push(details.note);
  if (details.previousStatus || details.newStatus) entries.push(`${details.previousStatus ? humanizeStatus(details.previousStatus) : "—"} → ${details.newStatus ? humanizeStatus(details.newStatus) : "—"}`);
  if (details.packageCount !== undefined) entries.push(`${details.packageCount} packages`);
  if (details.releasedReservations !== undefined) entries.push(`${details.releasedReservations} reservations released`);
  if (Array.isArray(details.changedFields) && details.changedFields.length) entries.push(`Updated ${details.changedFields.filter((field: unknown): field is string => typeof field === "string").join(", ")}`);
  if (!entries.length && Array.isArray(details.items)) entries.push(`${details.items.length} order line${details.items.length === 1 ? "" : "s"} recorded`);
  return entries.length ? <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">{entries.join(" · ")}</p> : null;
}

function WorkspaceEmpty({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white px-5 py-12 text-center shadow-sm"><span className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-500">{icon}</span><h2 className="mt-3 text-sm font-semibold text-slate-800">{title}</h2><p className="mt-1 max-w-sm text-xs text-slate-500">{description}</p></div>;
}

function OrderDetailSkeleton() {
  return <section aria-label="Loading sales order details" className="mx-auto w-full max-w-[1500px] animate-pulse space-y-4 motion-reduce:animate-none"><div className="h-28 rounded-xl bg-slate-100" /><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-24 rounded-xl bg-slate-100" />)}</div><div className="h-32 rounded-xl bg-slate-100" /><div className="h-72 rounded-xl bg-slate-100" /></section>;
}

function OrderDetailError({ base, message, onRetry }: { base: string; message: string; onRetry: () => void }) {
  return <section className="mx-auto flex min-h-72 w-full max-w-[1500px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-center"><span className="grid size-11 place-items-center rounded-full bg-rose-50 text-rose-700"><CircleAlert size={19} /></span><h1 className="mt-3 text-base font-semibold text-slate-900">Unable to open this sales order</h1><p role="alert" className="mt-1 max-w-md text-sm text-slate-500">{message || "Sales order details could not be loaded."}</p><div className="mt-4 flex gap-2"><button type="button" onClick={onRetry} className="rounded-lg bg-[#9D174D] px-3 py-2 text-xs font-semibold text-white">Try again</button><Link href={`${base}/orders`} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Back to sales orders</Link></div></section>;
}

function OrderSkeletonRow() {
  return (
    <tr aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
      <td className="px-4 py-4">
        <span className="block h-8 w-28 rounded-lg bg-slate-100" />
      </td>
      <td className="px-4 py-4">
        <span className="block h-3 w-32 rounded bg-slate-100" />
      </td>
      <td className="px-4 py-4">
        <span className="block h-3 w-20 rounded bg-slate-100" />
      </td>
      <td className="px-4 py-4">
        <span className="block h-5 w-20 rounded-full bg-slate-100" />
      </td>
      <td className="px-4 py-4">
        <span className="block h-5 w-16 rounded-md bg-slate-100" />
      </td>
      <td className="px-4 py-4">
        <span className="ml-auto block h-3 w-20 rounded bg-slate-100" />
      </td>
      <td className="px-4 py-4">
        <span className="ml-auto block size-9 rounded-lg bg-slate-100" />
      </td>
    </tr>
  );
}
