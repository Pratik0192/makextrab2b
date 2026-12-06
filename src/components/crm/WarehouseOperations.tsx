"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import api from "@/lib/axios";
import GenerateDispatchInvoice from "@/components/crm/GenerateDispatchInvoice";
import { toast } from "sonner";

type Row = Record<string, any>;
const fmt = (date?: string | Date | null) =>
  date ? new Date(date).toLocaleString() : "—";

export default function WarehouseOperations() {
  const params = useParams<{ id?: string }>();
  const path = usePathname();
  const base = path.startsWith("/admin") ? "/admin" : "/sales";
  const [rows, setRows] = useState<Row[]>([]);
  const [order, setOrder] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [dispatchStatus, setDispatchStatus] = useState("ALL");
  const [sort, setSort] = useState("NEWEST");
  const [tab, setTab] = useState<"orders" | "history" | "products">("orders");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [dispatchQty, setDispatchQty] = useState<Record<string, number>>({});
  const [courier, setCourier] = useState("");
  const [tracking, setTracking] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [summary, setSummary] = useState({
    awaiting: 0,
    partial: 0,
    fully: 0,
    pending: 0,
    dispatched: 0,
  });
  const [productSummary, setProductSummary] = useState<Row[]>([]);
  const [warehouses, setWarehouses] = useState<Row[]>([]);
  const dispatchRequest = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );

  const loadOrder = useCallback(async () => {
    if (!params.id) return;
    try {
      const response = await api.get(`/api/sales-orders/${params.id}`);
      setOrder(response.data);
      setError("");
    } catch (e: any) {
      setError(
        e.response?.data?.error || "Unable to load order and dispatch details.",
      );
    }
  }, [params.id]);
  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get(
        `/api/warehouse/orders?page=${page}&pageSize=20&q=${encodeURIComponent(q)}&warehouseId=${encodeURIComponent(warehouseId)}&from=${from}&to=${to}&dispatchStatus=${dispatchStatus}&sort=${sort}`,
      );
      setRows(response.data.items);
      setTotalPages(response.data.totalPages || 1);
      setSummary(response.data.summary);
      setProductSummary(response.data.productSummary ?? []);
      setWarehouses(response.data.warehouses ?? []);
      setError("");
    } catch (e: any) {
      setError(
        e.response?.data?.error ||
          "Unable to load warehouse dispatch dashboard.",
      );
    } finally {
      setLoading(false);
    }
  }, [page, q, warehouseId, from, to, dispatchStatus, sort]);
  useEffect(() => {
    if (params.id) void loadOrder();
    else void loadRows();
  }, [params.id, loadOrder, loadRows]);

  const dispatchStats = useMemo(() => {
    if (!order) return new Map<string, number>();
    const result = new Map<string, number>();
    for (const dispatch of order.dispatches ?? [])
      if (dispatch.status === "CONFIRMED")
        for (const item of dispatch.items ?? []) {
          const id = item.packageItem?.salesOrderItem?.id;
          if (id) result.set(id, (result.get(id) ?? 0) + item.quantity);
        }
    return result;
  }, [order]);
  const dispatched = summary.dispatched;

  if (!params.id)
    return (
      <main className="mx-auto max-w-7xl space-y-5">
        <header>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#9D174D]">
            Warehouse operations
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-[#9D174D]">
            Dispatch dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Orders remain visible after dispatch. Open an order to dispatch
            remaining reserved quantities or inspect its history.
          </p>
        </header>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ["Awaiting dispatch", summary.awaiting],
            ["Partially dispatched", summary.partial],
            ["Fully dispatched", summary.fully],
            ["Units dispatched", dispatched],
            ["Units pending", summary.pending],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-lg border bg-[#2c2e35] border-[#3e3f47] hover:border-[#56575E] transition p-4">
              <p className="text-xs text-slate-400">{label}</p>
              <p className="mt-1 text-2xl text-slate-300 font-semibold">{value}</p>
            </div>
          ))}
        </section>
        <nav className="flex gap-2">
            {(
              [
                ["orders", "Orders"],
                ["history", "Dispatch history"],
                ["products", "Product outgoing"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                onClick={() => setTab(value)}
                className={`rounded px-3 py-2 text-sm ${tab === value ? "bg-[#9D174D] text-white" : "border text-slate-500 border-gray-700"}`}
              >
                {label}
              </button>
            ))}
          </nav>
        <section className="flex flex-wrap items-center gap-3">
          
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search order, customer, product or dispatch"
            className="min-w-[25%] h-10 rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2 text-sm"
          />
          <input
            type="date"
            aria-label="From date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              setPage(1);
            }}
            className="rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2 text-sm text-gray-400"
          />{" "}
          <input
            type="date"
            aria-label="To date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              setPage(1);
            }}
            className="rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2 text-sm text-gray-400"
          />
          <select
            value={warehouseId}
            onChange={(e) => {
              setWarehouseId(e.target.value);
              setPage(1);
            }}
            className="rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2 text-sm text-gray-400"
          >
            <option value="">All warehouses</option>
            {warehouses.map((w: Row) => (
              <option key={w.id} value={w.id}>
                {w.name} · {w.code}
              </option>
            ))}
          </select>
          <select
            value={dispatchStatus}
            onChange={(e) => {
              setDispatchStatus(e.target.value);
              setPage(1);
            }}
            className="rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2 text-sm text-gray-400"
          >
            <option value="ALL">All dispatch statuses</option>
            <option value="AWAITING">Awaiting</option>
            <option value="PARTIAL">Partial</option>
            <option value="DISPATCHED">Dispatched</option>
          </select>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className="rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2 text-sm text-gray-400"
          >
            <option value="NEWEST">Newest order first</option>
            <option value="OLDEST">Oldest order first</option>
            <option value="ORDER_ASC">Order reference A–Z</option>
          </select>
        </section>
        <p className="-mt-3 text-xs text-slate-500">
          The date range scopes orders by order date; dispatched unit and
          product totals use dispatch date.
        </p>
        {error && (
          <div
            role="alert"
            className="rounded bg-rose-50 p-3 text-sm text-rose-700"
          >
            {error}{" "}
            <button className="ml-2 underline" onClick={() => void loadRows()}>
              Retry
            </button>
          </div>
        )}
        {loading && (
          <div
            className="space-y-2 rounded-lg border bg-[#1F1F23] p-5"
            aria-label="Loading warehouse data"
          >
            <div className="h-4 w-1/3 animate-pulse rounded bg-[#2c2e35]" />
            <div className="h-10 animate-pulse rounded bg-[#2c2e35]" />
            <div className="h-10 animate-pulse rounded bg-[#2c2e35]" />
          </div>
        )}
        {tab === "orders" && (
          <div className="overflow-x-auto rounded-lg border bg-[#2c2e35] border-[#3e3f47]">
            <table className="w-full min-w-[950px] text-left text-sm">
              <thead className="bg-[#2c2e35] text-xs uppercase text-slate-200">
                <tr>
                  {[
                    "Order",
                    "Customer",
                    "Warehouse",
                    "Products",
                    "Ordered",
                    "Dispatched",
                    "Remaining",
                    "Status",
                    "Last dispatch",
                    "Action",
                  ].map((x) => (
                    <th className="p-3" key={x}>
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const total = row.items.reduce(
                    (n: number, i: Row) => n + i.quantity,
                    0,
                  );
                  const sent = (row.dispatches ?? [])
                    .filter((d: Row) => d.status === "CONFIRMED")
                    .flatMap((d: Row) => d.items)
                    .reduce((n: number, i: Row) => n + i.quantity, 0);
                  const wh = [
                    ...new Map(
                      (row.reservations ?? []).map((x: Row) => [
                        x.warehouse.id,
                        x.warehouse,
                      ]),
                    ).values(),
                  ] as any[];
                  const last = row.dispatches
                    ?.filter((d: Row) => d.status === "CONFIRMED")
                    .at(-1);
                  return (
                    <tr key={row.id} className="border-t border-[#3e3f47] text-gray-400">
                      <td className="p-3 font-medium">{row.orderNumber}</td>
                      <td className="p-3">{row.customer.businessName}</td>
                      <td className="p-3">
                        {wh.map((x) => x.name).join(", ") || "—"}
                      </td>
                      <td className="p-3">{row.items.length}</td>
                      <td className="p-3">{total}</td>
                      <td className="p-3">{sent}</td>
                      <td className="p-3">{Math.max(0, total - sent)}</td>
                      <td className="p-3">
                        <span className="rounded-full bg-gray-700 px-2 py-1 text-xs">
                          {sent === 0
                            ? "Awaiting"
                            : sent >= total
                              ? "Dispatched"
                              : "Partial"}
                        </span>
                      </td>
                      <td className="p-3">
                        {last
                          ? new Date(
                              last.dispatchedAt ?? last.createdAt,
                            ).toLocaleDateString()
                          : "—"}
                      </td>
                      <td className="p-3">
                        <Link
                          className="font-medium text-pink-600 underline"
                          href={`${base}/warehouse/orders/${row.id}`}
                        >
                          {sent >= total ? "View history" : "View / Dispatch"}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-slate-500">
                      No confirmed reserved orders match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {tab === "history" && (
          <div className="space-y-3">
            {rows.flatMap((row) =>
              (row.dispatches ?? [])
                .filter((d: Row) => d.status === "CONFIRMED")
                .map((d: Row) => (
                  <Link
                    key={d.id}
                    href={`${base}/warehouse/orders/${row.id}`}
                    className="flex flex-wrap justify-between gap-3 rounded-lg border border-[#3e3f47] bg-[#2c2e35] p-4 hover:border-[#56575E]"
                  >
                    <div>
                      <p className="font-semibold text-gray-300">
                        {d.reference} · {row.orderNumber}
                      </p>
                      <p className="text-sm text-slate-400">
                        {row.customer.businessName} ·{" "}
                        {d.warehouse?.name ?? "Warehouse"}
                      </p>
                    </div>
                    <div className="text-sm text-slate-500">
                      {d.items.reduce((n: number, x: Row) => n + x.quantity, 0)}{" "}
                      units · {fmt(d.dispatchedAt)}
                    </div>
                  </Link>
                )),
            )}
            {!rows.some((r) =>
              r.dispatches?.some((d: Row) => d.status === "CONFIRMED"),
            ) && (
              <p className="rounded border bg-white p-8 text-center text-sm text-slate-500">
                No dispatches on this page.
              </p>
            )}
          </div>
        )}
        {tab === "products" && (
          <div className="overflow-x-auto rounded-lg border border-[#56575E] bg-[#2c2e35]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#2c2e35] text-slate-200 text-xs">
                <tr>
                  {[
                    "Product",
                    "SKU",
                    "Warehouse",
                    "Dispatched",
                    "Pending",
                    "Orders",
                    "Latest dispatch",
                  ].map((x) => (
                    <th key={x} className="p-3">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {productSummary.map((item: Row, index: number) => (
                  <tr
                    className="border-t border-[#56575E] text-gray-400"
                    key={`${item.productKey}-${item.warehouseId}-${index}`}
                  >
                    <td className="p-3">{item.productName}</td>
                    <td className="p-3">{item.sku}</td>
                    <td className="p-3">{item.warehouseName}</td>
                    <td className="p-3">{item.dispatched}</td>
                    <td className="p-3">{item.pending}</td>
                    <td className="p-3">{item.orderCount}</td>
                    <td className="p-3">{fmt(item.latestDispatch)}</td>
                  </tr>
                ))}
                {!productSummary.length && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-500">
                      No outgoing or pending product quantities found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-end gap-3 text-sm">
          <button
            className="rounded border border-gray-600 px-3 py-2 disabled:opacity-40"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <span className="text-pink-600">
            Page {page} of {totalPages}
          </span>
          <button
            className="rounded border border-gray-600 px-3 py-2 disabled:opacity-40"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      </main>
    );

  if (!order)
    return (
      <div className="mx-auto max-w-5xl p-6">{error || "Loading order…"}</div>
    );
  const reservations = order.reservations.filter(
    (r: Row) => r.status === "RESERVED",
  );
  const warehouse = reservations[0]?.warehouse;
  const completed = order.dispatches.filter(
    (d: Row) => d.status === "CONFIRMED",
  );
  const remainingRows = order.items.map((item: Row) => ({
    item,
    dispatched: dispatchStats.get(item.id) ?? 0,
    remaining: Math.max(0, item.quantity - (dispatchStats.get(item.id) ?? 0)),
    reserved: reservations
      .filter((r: Row) => r.salesOrderItemId === item.id)
      .reduce((n: number, r: Row) => n + r.quantity - r.consumedQuantity, 0),
  }));
  async function submitDispatch() {
    if (!order || busy) return;
    const items = remainingRows
      .filter(({ item }: any) => (dispatchQty[item.id] ?? 0) > 0)
      .map(({ item }: any) => ({
        salesOrderItemId: item.id,
        quantity: dispatchQty[item.id],
      }));
    if (!items.length) {
      toast.error("Enter at least one dispatch quantity.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = { items, courierName: courier, trackingNumber: tracking };
      const fingerprint = JSON.stringify({ orderId: order.id, ...payload });
      if (dispatchRequest.current?.fingerprint !== fingerprint)
        dispatchRequest.current = { fingerprint, key: crypto.randomUUID() };
      await api.post(`/api/warehouse/orders/${order.id}/dispatches`, {
        ...payload,
        idempotencyKey: dispatchRequest.current.key,
      });
      dispatchRequest.current = null;
      setDispatchQty({});
      setCourier("");
      setTracking("");
      toast.success("Dispatch confirmed and reserved stock deducted.");
      await loadOrder();
    } catch (e: any) {
      const message = e.response?.data?.error || "Dispatch failed.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-5xl space-y-5">
      <header>
        <Link
          className="text-sm text-pink-600 underline"
          href={`${base}/warehouse/orders`}
        >
          ← Warehouse dashboard
        </Link>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl text-slate-200 font-semibold">{order.orderNumber}</h1>
            <p className="text-sm text-slate-400">
              {order.customer.businessName} ·{" "}
              {warehouse?.name ?? "Reservation warehouse unavailable"}{" "}
              {warehouse?.code ? `(${warehouse.code})` : ""}
            </p>
          </div>
          <Link
            href={`${base}/orders/${order.id}`}
            className="text-sm underline text-slate-400"
          >
            Sales order details
          </Link>
        </div>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded bg-[#2c2e35] p-3 text-sm text-pink-600"
        >
          {error}
        </p>
      )}
      <section className="rounded-lg border border-[#56575E] bg-[#2c2e35] p-5">
        <h2 className="font-semibold text-slate-300">Dispatch quantities</h2>
        <p className="mt-1 text-sm text-slate-400">
          Partial dispatches are supported. Only successfully dispatched
          quantities reduce physical stock.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[650px] text-left text-sm">
            <thead className="bg-[#1F1F23] text-xs">
              <tr>
                {[
                  "Product",
                  "SKU",
                  "Ordered",
                  "Dispatched",
                  "Remaining",
                  "Reserved",
                  "Dispatch now",
                ].map((x) => (
                  <th key={x} className="p-3 text-slate-300">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {remainingRows.map(
                ({ item, dispatched, remaining, reserved }: any) => (
                  <tr key={item.id} className="border-t border-[#3e3f47] text-slate-300">
                    <td className="p-3">{item.productNameSnapshot}</td>
                    <td className="p-3">{item.skuSnapshot}</td>
                    <td className="p-3">{item.quantity}</td>
                    <td className="p-3">{dispatched}</td>
                    <td className="p-3">{remaining}</td>
                    <td className="p-3">{reserved}</td>
                    <td className="p-3">
                      <input
                        aria-label={`Dispatch quantity for ${item.productNameSnapshot}`}
                        type="number"
                        min="0"
                        max={Math.min(remaining, reserved)}
                        step="1"
                        value={dispatchQty[item.id] ?? ""}
                        onChange={(e) =>
                          setDispatchQty({
                            ...dispatchQty,
                            [item.id]: Number(e.target.value),
                          })
                        }
                        className="w-24 rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2"
                      />
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <input
            value={courier}
            onChange={(e) => setCourier(e.target.value)}
            placeholder="Transport / courier (optional)"
            className="rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2"
          />
          <input
            value={tracking}
            onChange={(e) => setTracking(e.target.value)}
            placeholder="Tracking reference (optional)"
            className="rounded border bg-[#2c2e35] border-[#3e3f47] focus:border-[#398a88] focus:outline-none focus:ring-0 p-2"
          />
        </div>
        <button
          disabled={
            busy || !reservations.length || order.status !== "CONFIRMED"
          }
          onClick={() => void submitDispatch()}
          className="mt-4 rounded bg-[#9D174D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Dispatching…" : "Confirm dispatch"}
        </button>
        {!reservations.length && (
          <p className="mt-2 text-sm text-slate-500">
            No remaining active reservation is available for dispatch.
          </p>
        )}
      </section>
      <section className="rounded-lg border border-[#56575E] bg-[#2c2e35] p-5">
        <h2 className="font-semibold text-slate-300">Dispatch history</h2>
        {completed.length ? (
          completed.map((dispatch: Row) => (
            <div key={dispatch.id} className="mt-3 border-t border-[#56575E] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-400">
                    {dispatch.reference} ·{" "}
                    {dispatch.warehouse?.name ?? "Warehouse"}
                  </p>
                  <p className="text-sm text-slate-500">
                    {dispatch.items.reduce(
                      (n: number, item: Row) => n + item.quantity,
                      0,
                    )}{" "}
                    units · {fmt(dispatch.dispatchedAt)} ·{" "}
                    {dispatch.createdBy
                      ? `${dispatch.createdBy.firstName} ${dispatch.createdBy.lastName}`
                      : "User"}{" "}
                    · {dispatch.courierName || "Transport not set"}{" "}
                    {dispatch.trackingNumber || ""}
                  </p>
                </div>
                {base === "/admin" && (
                  <GenerateDispatchInvoice
                    dispatchId={dispatch.id}
                    existingInvoiceId={dispatch.invoice?.id}
                  />
                )}
              </div>
              <ul className="mt-2 flex flex-wrap gap-2">
                {dispatch.items.map((line: Row) => (
                  <li
                    key={line.id}
                    className="rounded bg-[#1F1F23] text-gray-200 px-2 py-1 text-xs"
                  >
                    {line.packageItem?.salesOrderItem?.productNameSnapshot ??
                      "Product"}{" "}
                    · {line.packageItem?.salesOrderItem?.skuSnapshot ?? ""} ×{" "}
                    {line.quantity}
                  </li>
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p className="mt-2 text-sm text-slate-500">
            No dispatches recorded yet.
          </p>
        )}
      </section>
    </main>
  );
}
