"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, usePathname } from "next/navigation";
import api from "@/lib/axios";
import WarehouseDispatchDashboard from "@/components/crm/WarehouseDispatchDashboard";
import WarehouseOrderDetail, { type WarehouseOrderDetailData } from "@/components/crm/WarehouseOrderDetail";
import { toast } from "sonner";

type Warehouse = { id: string; name: string; code: string };
type DashboardOrder = {
  id: string;
  orderNumber: string;
  customer: { businessName: string };
  items: Array<{ quantity: number; productNameSnapshot: string; skuSnapshot: string }>;
  reservations: Array<{ warehouse: Warehouse | null }>;
  dispatches: Array<{ id: string; reference: string; status: string; dispatchedAt: string | null; createdAt: string; warehouse?: { name: string; code?: string } | null; items: Array<{ id: string; quantity: number }> }>;
};
type ProductSummary = { productKey: string; productName: string; sku: string; warehouseId: string; warehouseName: string; dispatched: number; pending: number; orderCount: number; latestDispatch: string | null };

function getApiError(error: unknown): { status?: number; message?: string } {
  if (typeof error !== "object" || error === null || !("response" in error)) return {};
  const response = error.response;
  if (typeof response !== "object" || response === null) return {};
  const status = "status" in response && typeof response.status === "number" ? response.status : undefined;
  const data = "data" in response && typeof response.data === "object" && response.data !== null ? response.data : undefined;
  if (!data || !("error" in data)) return { status };
  const errorValue = data.error;
  const message = typeof errorValue === "string"
    ? errorValue
    : typeof errorValue === "object" && errorValue !== null && "message" in errorValue && typeof errorValue.message === "string"
      ? errorValue.message
      : undefined;
  return { status, message };
}

export default function WarehouseOperations() {
  const params = useParams<{ id?: string }>();
  const path = usePathname();
  const base = path.startsWith("/admin") ? "/admin" : "/sales";
  const [rows, setRows] = useState<DashboardOrder[]>([]);
  const [order, setOrder] = useState<WarehouseOrderDetailData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [dispatchStatus, setDispatchStatus] = useState("ALL");
  const [sort, setSort] = useState("NEWEST");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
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
  const [productSummary, setProductSummary] = useState<ProductSummary[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const dispatchRequest = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );

  const loadOrder = useCallback(async () => {
    if (!params.id) return;
    setDetailLoading(true);
    try {
      const response = await api.get(`/api/sales-orders/${params.id}`);
      setOrder(response.data);
      setError("");
    } catch (e: unknown) {
      const { status } = getApiError(e);
      setOrder(null);
      setError(status === 404
        ? "Sales order not found."
        : status === 401 || status === 403
          ? "You do not have access to this order."
          : "Unable to load order and dispatch details. Please try again.");
    } finally {
      setDetailLoading(false);
    }
  }, [params.id]);
  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get(
        `/api/warehouse/orders?page=${page}&pageSize=20&q=${encodeURIComponent(q)}&warehouseId=${encodeURIComponent(warehouseId)}&from=${from}&to=${to}&dispatchStatus=${dispatchStatus}&sort=${sort}`,
      );
      setRows(response.data.items);
      setTotalRows(response.data.total ?? 0);
      setTotalPages(response.data.totalPages || 1);
      setSummary(response.data.summary);
      setProductSummary(response.data.productSummary ?? []);
      setWarehouses(response.data.warehouses ?? []);
      setError("");
    } catch {
      setError("Warehouse dashboard data could not be loaded.");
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
  if (!params.id) return <WarehouseDispatchDashboard base={base} rows={rows} productSummary={productSummary} warehouses={warehouses} summary={summary} loading={loading} error={error} page={page} totalPages={totalPages} total={totalRows} q={q} warehouseId={warehouseId} dispatchStatus={dispatchStatus} from={from} to={to} sort={sort} onSearch={(value) => { setQ(value); setPage(1); }} onFilter={(key, value) => { if (key === "warehouseId") setWarehouseId(value); else if (key === "dispatchStatus") setDispatchStatus(value); else if (key === "from") setFrom(value); else if (key === "to") setTo(value); else setSort(value); setPage(1); }} onReset={() => { setQ(""); setWarehouseId(""); setDispatchStatus("ALL"); setFrom(""); setTo(""); setSort("NEWEST"); setPage(1); }} onPageChange={setPage} onRetry={() => void loadRows()} />;
  async function submitDispatch() {
    if (!order || busy) return;
    const items = remainingRows
      .filter(({ item }) => (dispatchQty[item.id] ?? 0) > 0)
      .map(({ item }) => ({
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
    } catch (e: unknown) {
      const message = getApiError(e).message || "Dispatch failed.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }
  const reservations = (order?.reservations ?? []).filter(
    (reservation) => reservation.status === "RESERVED",
  );
  const remainingRows = (order?.items ?? []).map((item) => ({
    item,
    dispatched: dispatchStats.get(item.id) ?? 0,
    remaining: Math.max(0, item.quantity - (dispatchStats.get(item.id) ?? 0)),
    reserved: reservations
      .filter((reservation) => reservation.salesOrderItemId === item.id)
      .reduce(
        (quantity, reservation) =>
          quantity + reservation.quantity - reservation.consumedQuantity,
        0,
      ),
  }));
  return <WarehouseOrderDetail base={base} order={order} remainingRows={remainingRows} activeReservations={reservations} loading={detailLoading} error={error} busy={busy} dispatchQty={dispatchQty} courier={courier} tracking={tracking} onDispatchQtyChange={(itemId, quantity) => setDispatchQty((current) => ({ ...current, [itemId]: quantity }))} onCourierChange={setCourier} onTrackingChange={setTracking} onSubmitDispatch={() => void submitDispatch()} onRetry={() => void loadOrder()} />;
}
