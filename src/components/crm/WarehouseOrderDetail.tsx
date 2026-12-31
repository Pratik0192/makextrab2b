"use client";

import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  ClipboardList,
  FileText,
  Info,
  Package,
  PackageCheck,
  PackageSearch,
  ReceiptText,
  ShoppingBag,
  Truck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import GenerateDispatchInvoice from "@/components/crm/GenerateDispatchInvoice";
import { Input } from "@/components/ui/input";

type Warehouse = { id?: string; name: string; code?: string | null };
type OrderItem = {
  id: string;
  quantity: number;
  productNameSnapshot: string;
  skuSnapshot: string;
  product?: { name?: string | null; sku?: string | null } | null;
};
type Reservation = {
  salesOrderItemId: string;
  quantity: number;
  consumedQuantity: number;
  status: string;
  warehouse: Warehouse | null;
};
type DispatchItem = {
  id: string;
  quantity: number;
  packageItem?: {
    salesOrderItem?: {
      id?: string | null;
      productNameSnapshot?: string | null;
      skuSnapshot?: string | null;
    } | null;
  } | null;
};
type Dispatch = {
  id: string;
  reference: string;
  status: string;
  dispatchedAt: string | null;
  createdAt: string;
  warehouse: Warehouse | null;
  createdBy: { firstName: string; lastName: string } | null;
  courierName: string | null;
  trackingNumber: string | null;
  invoice?: { id: string; invoiceNumber: string; status: string } | null;
  items: DispatchItem[];
};
export type WarehouseOrderDetailData = {
  id: string;
  orderNumber: string;
  status: string;
  customer: { businessName: string };
  items: OrderItem[];
  reservations: Reservation[];
  dispatches: Dispatch[];
};
type RemainingRow = {
  item: OrderItem;
  dispatched: number;
  remaining: number;
  reserved: number;
};

type Props = {
  base: "/admin" | "/sales";
  order: WarehouseOrderDetailData | null;
  remainingRows: RemainingRow[];
  activeReservations: Reservation[];
  loading: boolean;
  error: string;
  busy: boolean;
  dispatchQty: Record<string, number>;
  courier: string;
  tracking: string;
  onDispatchQtyChange: (itemId: string, quantity: number) => void;
  onCourierChange: (value: string) => void;
  onTrackingChange: (value: string) => void;
  onSubmitDispatch: () => void;
  onRetry: () => void;
};

const formatNumber = (value: number) =>
  Number.isFinite(value) ? value.toLocaleString("en-IN") : "—";

function formatDateTime(value?: string | null) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function Skeleton() {
  return (
    <main
      className="mx-auto w-full max-w-[1500px] space-y-5 p-4 sm:p-6 lg:p-8"
      aria-label="Loading order dispatch details"
      aria-busy="true"
    >
      <div className="h-5 w-56 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="h-4 w-32 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
        <div className="mt-4 h-8 w-64 animate-pulse rounded bg-slate-200 motion-reduce:animate-none" />
        <div className="mt-3 h-4 w-80 max-w-full animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none"
          />
        ))}
      </div>
      <div className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none" />
      <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white motion-reduce:animate-none" />
    </main>
  );
}

function MetricCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  tone: string;
}) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/[0.02] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">
            {formatNumber(value)}{" "}
            <span className="text-xs font-medium text-slate-500">units</span>
          </p>
        </div>
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-lg ${tone}`}
        >
          <Icon size={17} aria-hidden="true" />
        </span>
      </div>
    </section>
  );
}

function StatusBadge({
  status,
  tone,
}: {
  status: string;
  tone: "amber" | "blue" | "green" | "slate";
}) {
  const classes = {
    amber: "bg-amber-50 text-amber-800 ring-amber-200",
    blue: "bg-sky-50 text-sky-800 ring-sky-200",
    green: "bg-emerald-50 text-emerald-800 ring-emerald-200",
    slate: "bg-slate-100 text-slate-700 ring-slate-200",
  }[tone];
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${classes}`}
    >
      {status}
    </span>
  );
}

function ErrorState({
  message,
  onRetry,
  backHref,
}: {
  message: string;
  onRetry: () => void;
  backHref: string;
}) {
  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-5 p-4 sm:p-6 lg:p-8">
      <Link
        href={backHref}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
      >
        <ArrowLeft size={16} />
        Back to dispatch dashboard
      </Link>
      <section
        role="alert"
        className="rounded-xl border border-rose-200 bg-white p-6 shadow-sm"
      >
        <span className="grid size-10 place-items-center rounded-lg bg-rose-50 text-rose-700">
          <AlertCircle size={19} />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-slate-900">
          Order details unavailable
        </h1>
        <p className="mt-1 text-sm text-slate-600">{message}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white transition hover:bg-[#861442] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"
        >
          Try again
        </button>
      </section>
    </main>
  );
}

export default function WarehouseOrderDetail(props: Props) {
  const {
    base,
    order,
    remainingRows,
    activeReservations,
    loading,
    error,
    busy,
    dispatchQty,
    courier,
    tracking,
    onDispatchQtyChange,
    onCourierChange,
    onTrackingChange,
    onSubmitDispatch,
    onRetry,
  } = props;
  const backHref = `${base}/warehouse/orders`;
  if (loading) return <Skeleton />;
  if (!order)
    return (
      <ErrorState
        message={error || "Unable to load order and dispatch details."}
        onRetry={onRetry}
        backHref={backHref}
      />
    );

  const orderedUnits = order.items.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );
  const dispatchedUnits = remainingRows.reduce(
    (sum, row) => sum + row.dispatched,
    0,
  );
  const remainingUnits = remainingRows.reduce(
    (sum, row) => sum + row.remaining,
    0,
  );
  const reservedUnits = remainingRows.reduce(
    (sum, row) => sum + row.reserved,
    0,
  );
  const activeWarehouseNames = Array.from(
    new Set(
      activeReservations.map((reservation) =>
        reservation.warehouse
          ? `${reservation.warehouse.name}${reservation.warehouse.code ? ` (${reservation.warehouse.code})` : ""}`
          : "Active reservation warehouse unavailable",
      ),
    ),
  );
  const progress =
    orderedUnits > 0 &&
    Number.isFinite(orderedUnits) &&
    Number.isFinite(dispatchedUnits)
      ? Math.min(100, Math.max(0, (dispatchedUnits / orderedUnits) * 100))
      : null;
  const allOrderedUnitsDispatched =
    orderedUnits > 0 &&
    remainingRows.length > 0 &&
    remainingRows.every((row) => row.remaining <= 0);
  const orderStatusConfirmed = order.status === "CONFIRMED";
  const dispatchAvailable =
    orderStatusConfirmed &&
    activeReservations.length > 0 &&
    !allOrderedUnitsDispatched;
  const dispatchedStatus = allOrderedUnitsDispatched
    ? { label: "Fully dispatched", tone: "green" as const }
    : dispatchedUnits > 0
      ? { label: "Partially dispatched", tone: "blue" as const }
      : order.status === "CONFIRMED"
        ? { label: "Awaiting dispatch", tone: "amber" as const }
        : {
            label: order.status
              .replaceAll("_", " ")
              .toLowerCase()
              .replace(/^./, (letter) => letter.toUpperCase()),
            tone: "slate" as const,
          };
  const selectedEntries = remainingRows.map(({ item, remaining, reserved }) => {
    const quantity = dispatchQty[item.id] ?? 0;
    const max = Math.min(remaining, reserved);
    return {
      quantity,
      max,
      valid:
        Number.isFinite(quantity) &&
        Number.isInteger(quantity) &&
        quantity >= 0 &&
        quantity <= max,
    };
  });
  const selectionValid = selectedEntries.every((entry) => entry.valid);
  const selectedUnits = selectionValid
    ? selectedEntries.reduce((sum, entry) => sum + entry.quantity, 0)
    : null;

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-5 ">
      <nav
        aria-label="Breadcrumb"
        className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 sm:text-sm"
      >
        <Link href={backHref} className="hover:text-[#9D174D]">
          Warehouse Operations
        </Link>
        <span aria-hidden="true">/</span>
        <Link href={backHref} className="hover:text-[#9D174D]">
          Dispatch
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="font-medium text-slate-700">
          Order details
        </span>
      </nav>

      <header className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/[0.02] sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-[#9D174D]">
            <ReceiptText size={19} />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[.12em] text-slate-500">
              Warehouse dispatch
            </p>
            <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              {order.orderNumber}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {order.customer.businessName}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <StatusBadge
                status={dispatchedStatus.label}
                tone={dispatchedStatus.tone}
              />
              <span className="text-xs text-slate-500">
                Sales order status:{" "}
                {order.status
                  .replaceAll("_", " ")
                  .toLowerCase()
                  .replace(/^./, (letter) => letter.toUpperCase())}
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:pl-13">
          <Link
            href={backHref}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            <ArrowLeft size={16} />
            Back to dispatch
          </Link>
          <Link
            href={`${base}/orders/${order.id}`}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            <ClipboardList size={16} className="text-[#9D174D]" />
            Sales order details
          </Link>
        </div>
      </header>

      <section
        aria-label="Order quantity summary"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <MetricCard
          label="Ordered units"
          value={orderedUnits}
          icon={ShoppingBag}
          tone="bg-slate-100 text-slate-600"
        />
        <MetricCard
          label="Dispatched units"
          value={dispatchedUnits}
          icon={PackageCheck}
          tone="bg-emerald-50 text-emerald-700"
        />
        <MetricCard
          label="Remaining units"
          value={remainingUnits}
          icon={Package}
          tone={
            remainingUnits > 0
              ? "bg-amber-50 text-amber-700"
              : "bg-slate-100 text-slate-500"
          }
        />
        <MetricCard
          label="Reserved units"
          value={reservedUnits}
          icon={Boxes}
          tone="bg-sky-50 text-sky-700"
        />
      </section>

      <section
        aria-labelledby="fulfilment-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/[0.02] sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2
              id="fulfilment-heading"
              className="text-base font-semibold text-slate-900"
            >
              Order fulfilment
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Confirmed dispatch quantities against the ordered units.
            </p>
          </div>
          <StatusBadge
            status={dispatchedStatus.label}
            tone={dispatchedStatus.tone}
          />
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <p className="text-sm text-slate-600">
            Ordered{" "}
            <strong className="ml-1 font-semibold tabular-nums text-slate-900">
              {formatNumber(orderedUnits)}
            </strong>
          </p>
          <p className="text-sm text-slate-600">
            Dispatched{" "}
            <strong className="ml-1 font-semibold tabular-nums text-emerald-700">
              {formatNumber(dispatchedUnits)}
            </strong>
          </p>
          <p className="text-sm text-slate-600">
            Remaining{" "}
            <strong
              className={`ml-1 font-semibold tabular-nums ${remainingUnits > 0 ? "text-amber-800" : "text-slate-500"}`}
            >
              {formatNumber(remainingUnits)}
            </strong>
          </p>
        </div>
        {progress === null ? (
          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
            Fulfilment progress is unavailable because the order quantity is
            zero or incomplete.
          </p>
        ) : (
          <div
            className="mt-4"
            aria-label={`Fulfilment progress ${Math.round(progress)} percent`}
          >
            <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
              <span>Dispatch progress</span>
              <span className="font-semibold tabular-nums text-slate-700">
                {Math.round(progress)}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none ${allOrderedUnitsDispatched ? "bg-emerald-500" : dispatchedUnits > 0 ? "bg-sky-500" : "bg-amber-400"}`}
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}
        <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 text-slate-400">
              <Boxes size={16} />
            </span>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Active reservation warehouse
              </p>
              <p className="mt-1 text-sm font-medium text-slate-800">
                {activeWarehouseNames.length
                  ? activeWarehouseNames.join(", ")
                  : "No active reservation warehouse"}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 text-slate-400">
              <Truck size={16} />
            </span>
            <div>
              <p className="text-xs font-medium text-slate-500">
                Previous dispatch warehouses
              </p>
              <p className="mt-1 text-sm text-slate-700">
                {order.dispatches.filter(
                  (dispatch) => dispatch.status === "CONFIRMED",
                ).length
                  ? Array.from(
                      new Set(
                        order.dispatches
                          .filter((dispatch) => dispatch.status === "CONFIRMED")
                          .map((dispatch) => dispatch.warehouse?.name)
                          .filter((name): name is string => Boolean(name)),
                      ),
                    ).join(", ") || "Warehouse not recorded"
                  : "No confirmed dispatches yet"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertCircle size={17} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {allOrderedUnitsDispatched ? (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-emerald-700">
              <CheckCircle2 size={19} />
            </span>
            <div>
              <h2 className="font-semibold text-emerald-950">
                Dispatch completed
              </h2>
              <p className="mt-1 text-sm text-emerald-900/80">
                All ordered units have been dispatched. Previous dispatch
                records and associated invoices are available below.
              </p>
            </div>
          </div>
        </section>
      ) : !dispatchAvailable ? (
        <section
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50/70 p-5"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-amber-700">
              <AlertCircle size={18} />
            </span>
            <div>
              <h2 className="font-semibold text-slate-900">
                Dispatch currently unavailable
              </h2>
              <p className="mt-1 text-sm text-slate-700">
                {!orderStatusConfirmed
                  ? "This order must be confirmed before dispatch can continue."
                  : "No remaining active reservation is available for dispatch."}
              </p>
              <p className="mt-2 text-xs text-slate-600">
                The existing order and reservation eligibility checks remain in
                effect.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <div
        className={
          dispatchAvailable
            ? "grid items-start gap-5 2xl:grid-cols-[minmax(0,1.65fr)_minmax(340px,.75fr)]"
            : "space-y-5"
        }
      >
        <section
          aria-labelledby="dispatch-quantities-heading"
          className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-950/[0.02]"
        >
          <div className="border-b border-slate-100 p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-[#9D174D]">
                <PackageSearch size={18} />
              </span>
              <div>
                <h2
                  id="dispatch-quantities-heading"
                  className="font-semibold text-slate-900"
                >
                  Dispatch quantities
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {dispatchAvailable
                    ? "Manage the quantities reserved for this order."
                    : "Review ordered, dispatched, remaining and reserved quantities."}
                </p>
              </div>
            </div>
            <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
              <Info size={15} className="mt-0.5 shrink-0 text-slate-500" />
              <p>
                Partial dispatches are supported. Only successfully dispatched
                quantities reduce physical stock.
              </p>
            </div>
          </div>
          {!remainingRows.length ? (
            <div className="p-8 text-center">
              <Package size={22} className="mx-auto text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-700">
                No product records are available
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    {[
                      "Product",
                      "SKU",
                      "Ordered",
                      "Dispatched",
                      "Remaining",
                      "Reserved",
                      ...(dispatchAvailable ? ["Dispatch now"] : []),
                    ].map((heading) => (
                      <th
                        scope="col"
                        key={heading}
                        className={`border-b border-slate-200 px-4 py-3 ${["Ordered", "Dispatched", "Remaining", "Reserved", "Dispatch now"].includes(heading) ? "text-right" : ""}`}
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {remainingRows.map(
                    ({ item, dispatched, remaining, reserved }) => (
                      <tr
                        key={item.id}
                        className="transition-colors hover:bg-slate-50/70 motion-reduce:transition-none"
                      >
                        <th
                          scope="row"
                          className="max-w-64 px-4 py-3 text-left font-medium text-slate-900"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">
                              <Package size={15} />
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate">
                                {item.productNameSnapshot ||
                                  item.product?.name ||
                                  "Product"}
                              </span>
                              <span className="mt-0.5 block text-xs font-normal text-slate-500">
                                {item.skuSnapshot ||
                                  item.product?.sku ||
                                  "SKU unavailable"}
                              </span>
                            </span>
                          </span>
                        </th>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                          {item.skuSnapshot || item.product?.sku || "—"}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                          {formatNumber(item.quantity)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums font-medium text-emerald-700">
                          {formatNumber(dispatched)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right tabular-nums font-medium ${remaining > 0 ? "text-amber-800" : "text-slate-400"}`}
                        >
                          {formatNumber(remaining)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-sky-800">
                          {formatNumber(reserved)}
                        </td>
                        {dispatchAvailable && (
                          <td className="px-4 py-3 text-right">
                            <label
                              className="sr-only"
                              htmlFor={`dispatch-quantity-${item.id}`}
                            >
                              Dispatch quantity for {item.productNameSnapshot}
                            </label>
                            <Input
                              id={`dispatch-quantity-${item.id}`}
                              type="number"
                              inputMode="numeric"
                              min="0"
                              max={Math.min(remaining, reserved)}
                              step="1"
                              value={dispatchQty[item.id] ?? ""}
                              onChange={(event) =>
                                onDispatchQtyChange(
                                  item.id,
                                  Number(event.target.value),
                                )
                              }
                              disabled={busy}
                              className="ml-auto h-10 w-24 rounded-lg border-slate-300 bg-white text-right tabular-nums focus-visible:ring-2 focus-visible:ring-rose-200 disabled:bg-slate-50"
                            />
                          </td>
                        )}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
          {dispatchAvailable && (
            <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
              Enter quantities only for products included in the active
              reservation. Existing server-side quantity validation still
              applies.
            </p>
          )}
        </section>

        {dispatchAvailable && (
          <section
            aria-labelledby="transport-heading"
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/[0.02] sm:p-6"
          >
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-sky-50 text-sky-700">
                <Truck size={18} />
              </span>
              <div>
                <h2
                  id="transport-heading"
                  className="font-semibold text-slate-900"
                >
                  Transport details
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Optional logistics information for this dispatch.
                </p>
              </div>
            </div>
            <div className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Transport / courier{" "}
                <span className="font-normal text-slate-500">(optional)</span>
                <Input
                  value={courier}
                  onChange={(event) => onCourierChange(event.target.value)}
                  autoComplete="organization"
                  placeholder="Enter transport or courier"
                  disabled={busy}
                  className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white focus-visible:ring-2 focus-visible:ring-rose-200"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                Tracking reference{" "}
                <span className="font-normal text-slate-500">(optional)</span>
                <Input
                  value={tracking}
                  onChange={(event) => onTrackingChange(event.target.value)}
                  placeholder="Enter tracking reference"
                  disabled={busy}
                  className="mt-1.5 h-10 rounded-lg border-slate-300 bg-white focus-visible:ring-2 focus-visible:ring-rose-200"
                />
              </label>
            </div>
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">
                Selected dispatch quantity
              </p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">
                {selectedUnits === null
                  ? "Review quantities"
                  : `${formatNumber(selectedUnits)} units`}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                This is a form summary. Dispatch eligibility and quantity
                validation remain server-checked.
              </p>
            </div>
            <div className="mt-5 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={
                  busy || !activeReservations.length || !orderStatusConfirmed
                }
                onClick={onSubmitDispatch}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#861442] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Truck size={17} />
                {busy ? "Dispatching…" : "Confirm dispatch"}
              </button>
              {busy && (
                <p
                  role="status"
                  className="mt-2 text-center text-xs text-slate-500"
                >
                  Confirming dispatch. Please keep this page open.
                </p>
              )}
            </div>
          </section>
        )}
      </div>

      <section
        aria-labelledby="dispatch-history-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/[0.02] sm:p-6"
      >
        <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
          <span className="grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-600">
            <Truck size={18} />
          </span>
          <div>
            <h2
              id="dispatch-history-heading"
              className="font-semibold text-slate-900"
            >
              Dispatch history
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Each confirmed dispatch remains listed as a separate event.
            </p>
          </div>
        </div>
        {order.dispatches.filter((dispatch) => dispatch.status === "CONFIRMED")
          .length ? (
          <ol className="mt-5 space-y-0">
            {order.dispatches
              .filter((dispatch) => dispatch.status === "CONFIRMED")
              .map((dispatch, index, events) => (
                <li
                  key={dispatch.id}
                  className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3 pb-6 last:pb-0"
                >
                  <div className="relative flex justify-center">
                    <span className="z-10 grid size-9 place-items-center rounded-full border border-slate-200 bg-white text-[#9D174D]">
                      <PackageCheck size={16} />
                    </span>
                    {index < events.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 top-9 w-px bg-slate-200"
                      />
                    )}
                  </div>
                  <article className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="break-all text-sm font-semibold text-slate-900">
                            {dispatch.reference}
                          </h3>
                          <StatusBadge status="Confirmed" tone="green" />
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatDateTime(
                            dispatch.dispatchedAt ?? dispatch.createdAt,
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {base === "/admin" &&
                          (dispatch.invoice?.id ? (
                            <Link
                              href={`/admin/invoices/${dispatch.invoice.id}`}
                              title="View invoice"
                              aria-label="View invoice"
                              className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                            >
                              <FileText size={17} aria-hidden="true" />
                            </Link>
                          ) : (
                            <GenerateDispatchInvoice dispatchId={dispatch.id} dispatch={{ reference: dispatch.reference, orderNumber: order.orderNumber, customerName: order.customer.businessName, quantity: dispatch.items.reduce((sum, item) => sum + item.quantity, 0), dispatchedAt: dispatch.dispatchedAt ?? dispatch.createdAt }} />
                          ))}
                      </div>
                    </div>
                    <div className="mt-4 grid gap-3 border-y border-slate-100 py-3 sm:grid-cols-2 xl:grid-cols-4">
                      <Meta
                        label="Warehouse"
                        value={
                          dispatch.warehouse
                            ? `${dispatch.warehouse.name}${dispatch.warehouse.code ? ` (${dispatch.warehouse.code})` : ""}`
                            : "Warehouse not recorded"
                        }
                      />
                      <Meta
                        label="Units dispatched"
                        value={`${formatNumber(dispatch.items.reduce((sum, item) => sum + item.quantity, 0))} units`}
                      />
                      <Meta
                        label="Dispatched by"
                        value={
                          dispatch.createdBy
                            ? `${dispatch.createdBy.firstName} ${dispatch.createdBy.lastName}`
                            : "User unavailable"
                        }
                      />
                      <Meta
                        label="Transport"
                        value={dispatch.courierName || "Transport not set"}
                      />
                      <Meta
                        label="Tracking reference"
                        value={dispatch.trackingNumber || "Not set"}
                      />
                    </div>
                    <div className="mt-4">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Products dispatched
                      </p>
                      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/60">
                        {dispatch.items.map((line) => (
                          <li
                            key={line.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-slate-800">
                                {line.packageItem?.salesOrderItem
                                  ?.productNameSnapshot || "Product"}
                              </span>
                              <span className="mt-0.5 block text-xs text-slate-500">
                                SKU{" "}
                                {line.packageItem?.salesOrderItem
                                  ?.skuSnapshot || "—"}
                              </span>
                            </span>
                            <span className="shrink-0 rounded-md bg-white px-2 py-1 text-xs font-semibold tabular-nums text-slate-700 ring-1 ring-inset ring-slate-200">
                              {formatNumber(line.quantity)} units
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </article>
                </li>
              ))}
          </ol>
        ) : (
          <div className="py-10 text-center">
            <span className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500">
              <Truck size={18} />
            </span>
            <p className="mt-3 text-sm font-semibold text-slate-800">
              No dispatches recorded yet
            </p>
            <p className="mt-1 text-sm text-slate-500">
              Dispatch records will appear here after successful dispatch
              operations.
            </p>
          </div>
        )}
      </section>
    </main>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-1 break-words text-sm text-slate-800">{value}</p>
    </div>
  );
}
