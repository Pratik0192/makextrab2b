"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Boxes,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ChevronDown,
  History,
  LoaderCircle,
  PackageCheck,
  Search,
  SlidersHorizontal,
  Warehouse as WarehouseIcon,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorMessage } from "@/services/service-utils";
import {
  adjustStock,
  createStockTransfer,
  listInventory,
  listStockLedger,
  listStockTransfers,
  stockIn,
  stockOut,
} from "@/services/inventory.service";
import { listWarehouses } from "@/services/warehouse.service";
import { getAdminProducts } from "@/services/product.service";
import type {
  StockBalance,
  StockLedger,
  StockMovementType,
  StockTransfer,
} from "@/types/inventory";
import type { Warehouse } from "@/types/warehouse";
import type { AdminProduct } from "@/types/product";

type Mode = "in" | "out" | "adjustment";
type Summary = {
  records: number;
  onHand: number;
  available: number;
  lowStock: number;
};

const movementNames: Record<StockMovementType, string> = {
  OPENING_STOCK: "Opening stock",
  STOCK_IN: "Stock in",
  STOCK_OUT: "Stock out",
  ADJUSTMENT_IN: "Adjustment in",
  ADJUSTMENT_OUT: "Adjustment out",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
};

const fieldClass =
  "mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15 disabled:cursor-not-allowed disabled:bg-slate-50";
const textareaClass =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#9D174D] focus:ring-2 focus:ring-[#9D174D]/15";
const quietButton =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 shadow-sm transition hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:cursor-not-allowed disabled:opacity-50";
const primaryButton =
  "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#861440] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-55";

function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

function movementTone(type: StockMovementType) {
  if (type.endsWith("IN") || type === "OPENING_STOCK") {
    return "bg-emerald-50 text-emerald-700 ring-emerald-600/15";
  }
  if (type.endsWith("OUT")) return "bg-rose-50 text-rose-700 ring-rose-600/15";
  return "bg-slate-100 text-slate-700 ring-slate-500/15";
}

function stockTone(status: StockBalance["stockStatus"]) {
  if (status === "IN_STOCK") return "bg-emerald-50 text-emerald-700 ring-emerald-600/15";
  if (status === "LOW_STOCK") return "bg-amber-50 text-amber-800 ring-amber-600/15";
  return "bg-rose-50 text-rose-700 ring-rose-600/15";
}

function shortName(first?: string | null, last?: string | null) {
  return [first, last].filter(Boolean).join(" ") || "User unavailable";
}

export default function InventoryPage() {
  const [rows, setRows] = useState<StockBalance[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [search, setSearch] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [lowStock, setLowStock] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [mode, setMode] = useState<Mode | null>(null);
  const [openHeaderMenu, setOpenHeaderMenu] = useState<"operations" | "history" | null>(null);
  const headerMenuAreaRef = useRef<HTMLDivElement | null>(null);
  const headerMenuRef = useRef<HTMLDivElement | null>(null);
  const operationsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [ledger, setLedger] = useState<StockLedger[] | null>(null);
  const [ledgerBalance, setLedgerBalance] = useState<StockBalance | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [transferRows, setTransferRows] = useState<StockTransfer[] | null>(null);
  const [transferPage, setTransferPage] = useState(1);
  const [transferPages, setTransferPages] = useState(1);
  const [adjustDirection, setAdjustDirection] = useState<"increase" | "decrease">("increase");
  const [transferForm, setTransferForm] = useState({
    productId: "",
    sourceWarehouseId: "",
    destinationWarehouseId: "",
    quantity: "",
    reference: "",
    notes: "",
  });
  const [form, setForm] = useState({
    productId: "",
    warehouseId: "",
    quantity: "",
    reason: "",
    reference: "",
    notes: "",
    reorderLevel: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const result = await listInventory({
        page,
        pageSize: 20,
        search,
        warehouseId: warehouseId || undefined,
        lowStock,
      });
      setRows(result.items);
      setTotalPages(Math.max(1, result.pagination.totalPages));
      setTotalRecords(result.pagination.total);
    } catch (error) {
      setLoadError(true);
      toast.error(apiErrorMessage(error, "Could not load inventory."));
    } finally {
      setLoading(false);
    }
  }, [page, search, warehouseId, lowStock]);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    try {
      const first = await listInventory({ page: 1, pageSize: 100 });
      const remaining = await Promise.all(
        Array.from({ length: Math.max(0, first.pagination.totalPages - 1) }, (_, index) =>
          listInventory({ page: index + 2, pageSize: 100 }),
        ),
      );
      const allBalances = [first, ...remaining].flatMap((result) => result.items);
      setSummary({
        records: first.pagination.total,
        onHand: allBalances.reduce((sum, item) => sum + item.quantityOnHand, 0),
        available: allBalances.reduce((sum, item) => sum + item.availableQuantity, 0),
        lowStock: allBalances.filter((item) => item.stockStatus === "LOW_STOCK").length,
      });
    } catch {
      setSummary(null);
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  useEffect(() => void load(), [load]);
  useEffect(() => void loadSummary(), [loadSummary]);
  useEffect(() => {
    if (!openHeaderMenu) return;
    const focusFirstItem = requestAnimationFrame(() => {
      headerMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
    });
    const onPointerDown = (event: PointerEvent) => {
      if (!headerMenuAreaRef.current?.contains(event.target as Node)) setOpenHeaderMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        const trigger = openHeaderMenu === "operations" ? operationsTriggerRef.current : historyTriggerRef.current;
        setOpenHeaderMenu(null);
        trigger?.focus();
        return;
      }
      if (event.key === "Tab" && headerMenuRef.current?.contains(document.activeElement)) {
        setOpenHeaderMenu(null);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const menu = headerMenuRef.current;
      if (!menu?.contains(document.activeElement)) return;
      const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
      if (!items.length) return;
      const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
      let nextIndex = currentIndex;
      if (event.key === "ArrowDown") nextIndex = (currentIndex + 1) % items.length;
      if (event.key === "ArrowUp") nextIndex = (currentIndex - 1 + items.length) % items.length;
      if (event.key === "Home") nextIndex = 0;
      if (event.key === "End") nextIndex = items.length - 1;
      event.preventDefault();
      items[nextIndex]?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(focusFirstItem);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openHeaderMenu]);
  useEffect(() => {
    Promise.all([
      listWarehouses({ pageSize: 100, active: true }),
      getAdminProducts({ pageSize: 100, active: true }),
    ])
      .then(([warehouseResult, productResult]) => {
        setWarehouses(warehouseResult.items);
        setProducts(productResult.items);
      })
      .catch((error) =>
        toast.error(apiErrorMessage(error, "Could not load product and warehouse options.")),
      );
  }, []);

  const refreshInventory = async () => {
    await Promise.all([load(), loadSummary()]);
  };

  const start = (action: Mode) => {
    setForm({
      productId: "",
      warehouseId: warehouseId || "",
      quantity: "",
      reason: "",
      reference: "",
      notes: "",
      reorderLevel: "",
    });
    setAdjustDirection("increase");
    setMode(action);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mode || busy) return;
    setBusy(true);
    try {
      const qty = Number(form.quantity);
      const data = {
        productId: form.productId,
        warehouseId: form.warehouseId,
        quantity:
          mode === "adjustment" && adjustDirection === "decrease"
            ? -Math.abs(qty)
            : qty,
        reason: form.reason.trim(),
        reference: form.reference || undefined,
        notes: form.notes || undefined,
        ...(form.reorderLevel === "" ? {} : { reorderLevel: Number(form.reorderLevel) }),
      };
      if (mode === "in") await stockIn(data);
      else if (mode === "out") await stockOut(data);
      else await adjustStock(data);
      toast.success("Stock movement recorded.");
      setMode(null);
      await refreshInventory();
    } catch (error) {
      toast.error(apiErrorMessage(error, "Could not record the stock movement."));
    } finally {
      setBusy(false);
    }
  };

  const showLedger = async (balance?: StockBalance) => {
    try {
      const result = await listStockLedger({
        page: 1,
        pageSize: 50,
        productId: balance?.productId,
        warehouseId: balance?.warehouseId,
      });
      setLedgerBalance(balance ?? null);
      setLedger(result.items);
    } catch (error) {
      toast.error(apiErrorMessage(error, "Could not load stock ledger."));
    }
  };

  const showTransfers = async (nextPage = 1) => {
    try {
      const result = await listStockTransfers({ page: nextPage, pageSize: 20 });
      setTransferRows(result.items);
      setTransferPage(nextPage);
      setTransferPages(Math.max(1, result.pagination.totalPages));
    } catch (error) {
      toast.error(apiErrorMessage(error, "Could not load transfer history."));
    }
  };

  const submitTransfer = (event: React.FormEvent) => {
    event.preventDefault();
    const product = products.find((item) => item.id === transferForm.productId);
    const source = warehouses.find((item) => item.id === transferForm.sourceWarehouseId);
    const destination = warehouses.find((item) => item.id === transferForm.destinationWarehouseId);
    if (!product || !source || !destination) {
      toast.error("Choose a product and two warehouses.");
      return;
    }
    setTransferConfirmOpen(true);
  };

  const completeTransfer = async () => {
    const product = products.find((item) => item.id === transferForm.productId);
    const source = warehouses.find((item) => item.id === transferForm.sourceWarehouseId);
    const destination = warehouses.find((item) => item.id === transferForm.destinationWarehouseId);
    if (!product || !source || !destination || busy) return;
    setBusy(true);
    try {
      await createStockTransfer({
        productId: product.id,
        sourceWarehouseId: source.id,
        destinationWarehouseId: destination.id,
        quantity: Number(transferForm.quantity),
        reference: transferForm.reference || undefined,
        notes: transferForm.notes || undefined,
      });
      toast.success("Warehouse transfer completed and recorded.");
      setTransferConfirmOpen(false);
      setTransferOpen(false);
      await refreshInventory();
    } catch (error) {
      toast.error(apiErrorMessage(error, "Could not complete warehouse transfer."));
    } finally {
      setBusy(false);
    }
  };

  const selectedProduct = products.find((item) => item.id === transferForm.productId);
  const selectedSource = warehouses.find((item) => item.id === transferForm.sourceWarehouseId);
  const selectedDestination = warehouses.find((item) => item.id === transferForm.destinationWarehouseId);
  const operationTitle = mode === "in" ? "Stock in" : mode === "out" ? "Stock out" : "Stock adjustment";

  return (
    <section className="mx-auto max-w-[1500px] space-y-6 pb-8">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#9D174D]/[0.08] text-[#9D174D]">
              <Boxes size={23} strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#9D174D]">Catalogue &amp; inventory</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">Inventory</h1>
              <p className="mt-1 max-w-2xl text-sm text-slate-500">Manage stock availability, warehouse inventory and traceable stock movements.</p>
            </div>
          </div>
          <div ref={headerMenuAreaRef} className="relative z-30 flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
            <div className="relative">
              <button
                ref={historyTriggerRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openHeaderMenu === "history"}
                aria-controls="inventory-history-menu"
                onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); setOpenHeaderMenu("history"); } }}
                onClick={() => setOpenHeaderMenu((current) => current === "history" ? null : "history")}
                className={quietButton}
              ><History size={16} />History<ChevronDown size={15} className={`transition-transform ${openHeaderMenu === "history" ? "rotate-180" : ""}`} /></button>
              {openHeaderMenu === "history" && <div id="inventory-history-menu" ref={headerMenuRef} role="menu" aria-label="Inventory history" className="absolute right-0 top-full z-[70] mt-2 w-72 max-w-[calc(100vw_-_2rem)] overflow-hidden rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10">
                <button type="button" role="menuitem" onClick={() => { setOpenHeaderMenu(null); void showLedger(); }} className="flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-600"><History size={16}/></span><span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">Stock ledger</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">View recorded stock movements.</span></span></button>
                <button type="button" role="menuitem" onClick={() => { setOpenHeaderMenu(null); void showTransfers(); }} className="flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-600"><ArrowLeftRight size={16}/></span><span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">Transfer history</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">View completed warehouse transfers.</span></span></button>
              </div>}
            </div>
            <div className="relative">
              <button
                ref={operationsTriggerRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openHeaderMenu === "operations"}
                aria-controls="inventory-operations-menu"
                onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); setOpenHeaderMenu("operations"); } }}
                onClick={() => setOpenHeaderMenu((current) => current === "operations" ? null : "operations")}
                className={primaryButton}
              ><SlidersHorizontal size={16} />Stock operations<ChevronDown size={15} className={`transition-transform ${openHeaderMenu === "operations" ? "rotate-180" : ""}`} /></button>
              {openHeaderMenu === "operations" && <div id="inventory-operations-menu" ref={headerMenuRef} role="menu" aria-label="Stock operations" className="absolute right-0 top-full z-[70] mt-2 w-72 max-w-[calc(100vw_-_2rem)] overflow-hidden rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10">
                <button type="button" role="menuitem" onClick={() => { setOpenHeaderMenu(null); start("in"); }} className="flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-emerald-50 text-emerald-700"><ArrowDownToLine size={16}/></span><span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">Stock in</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">Receive stock into a warehouse.</span></span></button>
                <button type="button" role="menuitem" onClick={() => { setOpenHeaderMenu(null); start("out"); }} className="flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-amber-50 text-amber-700"><ArrowUpFromLine size={16}/></span><span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">Stock out</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">Remove available stock.</span></span></button>
                <button type="button" role="menuitem" onClick={() => { setOpenHeaderMenu(null); start("adjustment"); }} className="flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-violet-50 text-violet-700"><SlidersHorizontal size={16}/></span><span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">Stock adjustment</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">Correct inventory quantities.</span></span></button>
                <button type="button" role="menuitem" onClick={() => { setOpenHeaderMenu(null); setTransferForm({ productId: "", sourceWarehouseId: "", destinationWarehouseId: "", quantity: "", reference: "", notes: "" }); setTransferOpen(true); }} className="flex w-full items-start gap-3 rounded-md px-3 py-3 text-left transition hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"><span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-sky-50 text-sky-700"><ArrowLeftRight size={16}/></span><span className="min-w-0"><span className="block text-sm font-semibold text-slate-800">Transfer stock</span><span className="mt-0.5 block text-xs leading-5 text-slate-500">Move stock between warehouses.</span></span></button>
              </div>}
            </div>
          </div>
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard icon={<Boxes size={18} />} label="Stock records" value={summaryLoading ? "—" : summary?.records.toLocaleString() ?? "Unavailable"} />
        <SummaryCard icon={<PackageCheck size={18} />} label="Total on hand" value={summaryLoading ? "—" : summary?.onHand.toLocaleString() ?? "Unavailable"} />
        <SummaryCard icon={<Check size={18} />} label="Total available" value={summaryLoading ? "—" : summary?.available.toLocaleString() ?? "Unavailable"} />
        <SummaryCard icon={<CircleAlert size={18} />} label="Low-stock records" value={summaryLoading ? "—" : summary?.lowStock.toLocaleString() ?? "Unavailable"} />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-200 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Stock overview</h2>
            <p className="mt-0.5 text-sm text-slate-500">Stock balances by product and warehouse.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <label className="relative block min-w-0 sm:w-64">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => { setSearch(event.target.value); setPage(1); }}
                placeholder="Search product or SKU"
                className={`${fieldClass} pl-9`}
                aria-label="Search product or SKU"
              />
            </label>
            <select
              value={warehouseId}
              onChange={(event) => { setWarehouseId(event.target.value); setPage(1); }}
              className={`${fieldClass} sm:w-56`}
              aria-label="Filter by warehouse"
            >
              <option value="">All warehouses</option>
              {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} ({warehouse.code})</option>)}
            </select>
            <label className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 shadow-sm">
              <input type="checkbox" checked={lowStock} onChange={(event) => { setLowStock(event.target.checked); setPage(1); }} className="size-4 accent-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30" />
              Low stock only
            </label>
          </div>
        </div>
        <div className="admin-scrollbar overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 text-left">Product</th>
                <th className="px-5 py-3 text-left">Warehouse</th>
                <th className="px-3 py-3 text-center">On hand</th>
                <th className="px-3 py-3 text-center">Reserved</th>
                <th className="px-3 py-3 text-center">Blocked</th>
                <th className="px-3 py-3 text-center">Available</th>
                <th className="px-3 py-3 text-center">Reorder at</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={9} className="py-16 text-center"><LoaderCircle className="mx-auto animate-spin text-[#9D174D]" size={22} /><span className="mt-2 block text-sm text-slate-500">Loading stock balances…</span></td></tr>
              ) : loadError ? (
                <tr><td colSpan={9} className="py-14 text-center"><p className="font-medium text-slate-800">Inventory could not be loaded</p><p className="mt-1 text-sm text-slate-500">Check your connection and try again.</p><button onClick={() => void load()} className={`${quietButton} mt-4`}>Try again</button></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className="py-14 text-center"><div className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><WarehouseIcon size={19} /></div><p className="mt-3 font-medium text-slate-800">{search || warehouseId || lowStock ? "No matching stock balances" : "No inventory records yet"}</p><p className="mt-1 text-sm text-slate-500">{lowStock ? "No records match the low-stock filter." : warehouseId ? "No stock is recorded for this warehouse and search." : search ? "Try a different product name or SKU." : "Stock balances will appear here when inventory is recorded."}</p></td></tr>
              ) : rows.map((balance) => (
                <tr key={balance.id} className="transition-colors hover:bg-slate-50/80">
                  <td className="max-w-[260px] px-5 py-3.5 text-left">
                    <p className="truncate font-semibold text-slate-800">{balance.product?.name ?? "Product unavailable"}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{balance.product?.sku ?? "SKU unavailable"}</p>
                  </td>
                  <td className="max-w-[220px] px-5 py-3.5 text-left">
                    <p className="truncate font-medium text-slate-700">{balance.warehouse?.name ?? "Warehouse unavailable"}</p>
                    <p className="mt-0.5 text-xs text-slate-500">{balance.warehouse?.code ?? "Code unavailable"}</p>
                  </td>
                  <QuantityCell value={balance.quantityOnHand} subdued={balance.quantityOnHand === 0} />
                  <QuantityCell value={balance.quantityReserved} subdued={balance.quantityReserved === 0} />
                  <QuantityCell value={balance.quantityBlocked} subdued={balance.quantityBlocked === 0} />
                  <QuantityCell value={balance.availableQuantity} prominent />
                  <td className="px-3 py-3.5 text-center tabular-nums text-slate-600">{balance.reorderLevel ?? "—"}</td>
                  <td className="px-4 py-3.5 text-center"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${stockTone(balance.stockStatus)}`}>{(balance.stockStatus ?? "UNKNOWN").replaceAll("_", " ")}</span></td>
                  <td className="px-4 py-3.5 text-center"><button onClick={() => void showLedger(balance)} title="View stock ledger" aria-label={`View stock ledger for ${balance.product?.name ?? "product"} at ${balance.warehouse?.name ?? "warehouse"}`} className="inline-grid size-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-[#9D174D]/30 hover:bg-[#9D174D]/5 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30"><History size={16} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <p className="text-xs text-slate-500">{totalRecords.toLocaleString()} stock record{totalRecords === 1 ? "" : "s"} · Page {page} of {totalPages}</p>
          <div className="flex items-center justify-end gap-2">
            <button disabled={page <= 1 || loading} onClick={() => setPage(page - 1)} className={`${quietButton} h-9 px-3`}><ChevronLeft size={16} /> Previous</button>
            <button disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)} className={`${quietButton} h-9 px-3`}>Next <ChevronRight size={16} /></button>
          </div>
        </div>
      </section>

      <Dialog open={mode !== null} onOpenChange={(open) => { if (!open && !busy) setMode(null); }}>
        <DialogContent className="max-h-[92vh] max-w-2xl overflow-hidden border-slate-200 bg-white p-0 text-slate-800 shadow-2xl [&>button]:right-5 [&>button]:top-5 [&>button]:rounded-lg [&>button]:border [&>button]:border-slate-200 [&>button]:bg-white [&>button]:p-2 [&>button]:text-slate-500 [&>button]:opacity-100 [&>button]:hover:bg-slate-50 [&>button]:hover:text-slate-900">
          {mode && <form onSubmit={(event) => void submit(event)} className="flex max-h-[92vh] flex-col">
            <DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-5 pr-16 text-left sm:px-6">
              <div className="flex items-start gap-3">
                <div className={`grid size-10 shrink-0 place-items-center rounded-xl ${mode === "in" ? "bg-emerald-50 text-emerald-700" : mode === "out" ? "bg-amber-50 text-amber-700" : "bg-violet-50 text-violet-700"}`}>{mode === "in" ? <ArrowDownToLine size={19} /> : mode === "out" ? <ArrowUpFromLine size={19} /> : <SlidersHorizontal size={19} />}</div>
                <div><DialogTitle className="text-lg font-semibold text-slate-900">{operationTitle}</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">{mode === "in" ? "Record incoming inventory at the selected warehouse." : mode === "out" ? "Record outgoing inventory from the selected warehouse." : "Record a reasoned correction to the stock balance."}</DialogDescription></div>
              </div>
            </DialogHeader>
            <div className="admin-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">Product <span className="text-rose-600">*</span><select required value={form.productId} onChange={(event) => setForm({ ...form, productId: event.target.value })} className={fieldClass}><option value="">Select product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}</select></label>
                <label className="block text-sm font-medium text-slate-700">Warehouse <span className="text-rose-600">*</span><select required value={form.warehouseId} onChange={(event) => setForm({ ...form, warehouseId: event.target.value })} className={fieldClass}><option value="">Select warehouse</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} · {warehouse.code}</option>)}</select></label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">{mode === "adjustment" ? "Quantity difference" : "Quantity"} <span className="text-rose-600">*</span><input required type="number" min={1} step="1" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} className={fieldClass} />{mode === "adjustment" && <span className="mt-1.5 block text-xs font-normal text-slate-500">Choose whether the correction adds or removes stock.</span>}</label>
                {mode === "adjustment" ? <label className="block text-sm font-medium text-slate-700">Adjustment direction<select value={adjustDirection} onChange={(event) => setAdjustDirection(event.target.value as "increase" | "decrease")} className={fieldClass}><option value="increase">Increase</option><option value="decrease">Decrease</option></select></label> : mode === "in" ? <label className="block text-sm font-medium text-slate-700">Reorder level <span className="font-normal text-slate-400">(optional)</span><input type="number" min={0} step="1" value={form.reorderLevel} onChange={(event) => setForm({ ...form, reorderLevel: event.target.value })} className={fieldClass} /></label> : <div className="flex items-center rounded-lg bg-amber-50 px-3 text-sm text-amber-800">This operation reduces stock. Available quantity is validated by the server.</div>}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">Reason {mode === "in" ? <span className="font-normal text-slate-400">(optional)</span> : <span className="text-rose-600">*</span>}<input required={mode !== "in"} minLength={mode === "in" ? undefined : 2} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} placeholder={mode === "adjustment" ? "Why is stock being corrected?" : mode === "out" ? "Reason for stock out" : "Reason for receipt"} className={fieldClass} /></label>
                <label className="block text-sm font-medium text-slate-700">Reference <span className="font-normal text-slate-400">(optional)</span><input value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} className={fieldClass} /></label>
              </div>
              <label className="block text-sm font-medium text-slate-700">Notes <span className="font-normal text-slate-400">(optional)</span><textarea rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} className={textareaClass} /></label>
              <div className="flex gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-600"><History size={17} className="mt-0.5 shrink-0 text-slate-500" /><p>Every operation is recorded in the stock ledger with its movement details.</p></div>
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 bg-white px-5 py-4 sm:px-6">
              <button type="button" disabled={busy} onClick={() => setMode(null)} className={quietButton}>Cancel</button>
              <button disabled={busy} className={primaryButton}>{busy && <LoaderCircle size={15} className="animate-spin" />}{busy ? "Recording…" : mode === "in" ? "Record stock in" : mode === "out" ? "Record stock out" : "Record adjustment"}</button>
            </div>
          </form>}
        </DialogContent>
      </Dialog>

      <Dialog open={transferOpen} onOpenChange={(open) => { if (!open && !busy) setTransferOpen(false); }}>
        <DialogContent className="max-h-[92vh] max-w-2xl overflow-hidden border-slate-200 bg-white p-0 text-slate-800 shadow-2xl [&>button]:right-5 [&>button]:top-5 [&>button]:rounded-lg [&>button]:border [&>button]:border-slate-200 [&>button]:bg-white [&>button]:p-2 [&>button]:text-slate-500 [&>button]:opacity-100 [&>button]:hover:bg-slate-50 [&>button]:hover:text-slate-900">
          <form onSubmit={submitTransfer} className="flex max-h-[92vh] flex-col">
            <DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-5 pr-16 text-left sm:px-6"><div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700"><ArrowLeftRight size={19} /></div><div><DialogTitle className="text-lg font-semibold text-slate-900">Transfer stock</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">Move available inventory between active warehouses. Review and confirm before recording.</DialogDescription></div></div></DialogHeader>
            <div className="admin-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
              <label className="block text-sm font-medium text-slate-700">Product <span className="text-rose-600">*</span><select required value={transferForm.productId} onChange={(event) => setTransferForm({ ...transferForm, productId: event.target.value })} className={fieldClass}><option value="">Select product</option>{products.filter((product) => product.isActive).map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}</select></label>
              <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-end"><label className="block text-sm font-medium text-slate-700">From warehouse <span className="text-rose-600">*</span><select required value={transferForm.sourceWarehouseId} onChange={(event) => setTransferForm({ ...transferForm, sourceWarehouseId: event.target.value, destinationWarehouseId: event.target.value === transferForm.destinationWarehouseId ? "" : transferForm.destinationWarehouseId })} className={fieldClass}><option value="">Select source</option>{warehouses.filter((warehouse) => warehouse.isActive).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} · {warehouse.code}</option>)}</select></label><div className="hidden h-10 items-center text-slate-400 sm:flex"><ArrowLeftRight size={18} /></div><label className="block text-sm font-medium text-slate-700">To warehouse <span className="text-rose-600">*</span><select required value={transferForm.destinationWarehouseId} onChange={(event) => setTransferForm({ ...transferForm, destinationWarehouseId: event.target.value })} className={fieldClass}><option value="">Select destination</option>{warehouses.filter((warehouse) => warehouse.isActive && warehouse.id !== transferForm.sourceWarehouseId).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} · {warehouse.code}</option>)}</select></label></div>
              <label className="block text-sm font-medium text-slate-700">Quantity <span className="text-rose-600">*</span><input required type="number" min={1} step={1} value={transferForm.quantity} onChange={(event) => setTransferForm({ ...transferForm, quantity: event.target.value })} className={fieldClass} /></label>
              <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700">Reference <span className="font-normal text-slate-400">(optional)</span><input value={transferForm.reference} onChange={(event) => setTransferForm({ ...transferForm, reference: event.target.value })} className={fieldClass} /></label><label className="block text-sm font-medium text-slate-700">Notes <span className="font-normal text-slate-400">(optional)</span><textarea rows={1} value={transferForm.notes} onChange={(event) => setTransferForm({ ...transferForm, notes: event.target.value })} className={textareaClass} /></label></div>
              <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-sky-800">Transfer review</p><div className="mt-3 grid gap-3 sm:grid-cols-3"><div className="min-w-0"><p className="text-xs text-slate-500">Product</p><p className="mt-1 truncate text-sm font-semibold text-slate-800">{selectedProduct?.name ?? "Select a product"}</p></div><div><p className="text-xs text-slate-500">Quantity</p><p className="mt-1 text-sm font-semibold tabular-nums text-slate-800">{transferForm.quantity || "0"} units</p></div><div className="min-w-0"><p className="text-xs text-slate-500">Reference</p><p className="mt-1 truncate text-sm font-medium text-slate-700">{transferForm.reference || "—"}</p></div></div><div className="mt-3 flex flex-wrap items-center gap-2 border-t border-sky-100 pt-3 text-sm"><span className="font-medium text-slate-700">{selectedSource?.name ?? "Choose source"}</span><ArrowLeftRight size={15} className="text-sky-700" /><span className="font-medium text-slate-700">{selectedDestination?.name ?? "Choose destination"}</span></div></div>
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 bg-white px-5 py-4 sm:px-6"><button type="button" disabled={busy} onClick={() => setTransferOpen(false)} className={quietButton}>Cancel</button><button disabled={busy} className={primaryButton}>{busy ? "Transferring…" : "Review and transfer"}</button></div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={transferConfirmOpen}
        onOpenChange={setTransferConfirmOpen}
        title="Confirm warehouse transfer?"
        description={`Transfer ${transferForm.quantity} × ${selectedProduct?.name ?? "product"} from ${selectedSource?.name ?? "source warehouse"} to ${selectedDestination?.name ?? "destination warehouse"}?`}
        confirmText="Transfer stock"
        onConfirm={completeTransfer}
      />

      <Dialog open={transferRows !== null} onOpenChange={(open) => { if (!open) setTransferRows(null); }}>
        <DialogContent className="max-h-[90vh] max-w-6xl overflow-hidden border-slate-200 bg-white p-0 text-slate-800 shadow-2xl [&>button]:right-5 [&>button]:top-5 [&>button]:rounded-lg [&>button]:border [&>button]:border-slate-200 [&>button]:bg-white [&>button]:p-2 [&>button]:text-slate-500 [&>button]:opacity-100 [&>button]:hover:bg-slate-50 [&>button]:hover:text-slate-900">
          <DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-5 pr-16 text-left sm:px-6"><div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-700"><ArrowLeftRight size={19} /></div><div><DialogTitle className="text-lg font-semibold text-slate-900">Transfer history</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">Each record represents one completed warehouse transfer and its paired ledger entries.</DialogDescription></div></div></DialogHeader>
          <div className="admin-scrollbar min-h-0 flex-1 overflow-auto">
            <table className="w-full min-w-[760px] text-sm"><thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3 text-left">Product</th><th className="px-5 py-3 text-left">Route</th><th className="px-4 py-3 text-center">Quantity</th><th className="px-5 py-3 text-left">Created by</th><th className="px-5 py-3 text-left">Date</th></tr></thead><tbody className="divide-y divide-slate-100">{transferRows?.length === 0 ? <tr><td colSpan={5} className="py-14 text-center"><div className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><History size={18} /></div><p className="mt-3 font-medium text-slate-800">No transfers recorded</p><p className="mt-1 text-sm text-slate-500">Completed transfers will appear here.</p></td></tr> : transferRows?.map((item) => <tr key={item.transferGroupId} className="hover:bg-slate-50/70"><td className="px-5 py-3.5"><p className="font-semibold text-slate-800">{item.product?.name ?? "Product unavailable"}</p><p className="mt-0.5 text-xs text-slate-500">{item.product?.sku ?? "SKU unavailable"}</p></td><td className="px-5 py-3.5"><div className="flex flex-wrap items-center gap-2 text-slate-700"><span>{item.sourceWarehouse?.name ?? "Source unavailable"}</span><ArrowLeftRight size={14} className="shrink-0 text-slate-400" /><span>{item.destinationWarehouse?.name ?? "Destination unavailable"}</span></div></td><td className="px-4 py-3.5 text-center font-semibold tabular-nums text-slate-800">{item.quantity}</td><td className="px-5 py-3.5 text-slate-600">{shortName(item.createdBy?.firstName, item.createdBy?.lastName)}</td><td className="whitespace-nowrap px-5 py-3.5 text-slate-600">{displayDate(item.createdAt)}</td></tr>)}</tbody></table>
          </div>
          <div className="flex shrink-0 flex-col gap-3 border-t border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-slate-500">Page {transferPage} of {transferPages}</p><div className="flex justify-end gap-2"><button disabled={transferPage <= 1} onClick={() => void showTransfers(transferPage - 1)} className={`${quietButton} h-9 px-3`}><ChevronLeft size={15} /> Previous</button><button disabled={transferPage >= transferPages} onClick={() => void showTransfers(transferPage + 1)} className={`${quietButton} h-9 px-3`}>Next <ChevronRight size={15} /></button></div></div>
        </DialogContent>
      </Dialog>

      <Dialog open={ledger !== null} onOpenChange={(open) => { if (!open) { setLedger(null); setLedgerBalance(null); } }}>
        <DialogContent className="max-h-[90vh] max-w-7xl overflow-hidden border-slate-200 bg-white p-0 text-slate-800 shadow-2xl [&>button]:right-5 [&>button]:top-5 [&>button]:rounded-lg [&>button]:border [&>button]:border-slate-200 [&>button]:bg-white [&>button]:p-2 [&>button]:text-slate-500 [&>button]:opacity-100 [&>button]:hover:bg-slate-50 [&>button]:hover:text-slate-900">
          <DialogHeader className="shrink-0 border-b border-slate-200 px-5 py-5 pr-16 text-left sm:px-6"><div className="flex items-start gap-3"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#9D174D]/[0.08] text-[#9D174D]"><History size={19} /></div><div><DialogTitle className="text-lg font-semibold text-slate-900">Stock ledger</DialogTitle><DialogDescription className="mt-1 text-sm text-slate-500">Most recent 50 recorded movements{ledgerBalance ? ` · ${ledgerBalance.product?.name ?? "Product"} at ${ledgerBalance.warehouse?.name ?? "warehouse"}` : " across inventory"}.</DialogDescription></div></div></DialogHeader>
          <div className="admin-scrollbar min-h-0 flex-1 overflow-auto"><table className="w-full min-w-[950px] text-sm"><thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 text-left">Date</th><th className="px-4 py-3 text-left">Product</th><th className="px-4 py-3 text-left">Warehouse</th><th className="px-4 py-3 text-left">Movement</th><th className="px-4 py-3 text-center">Quantity</th><th className="px-4 py-3 text-left">Reason / reference</th><th className="px-4 py-3 text-left">User</th></tr></thead><tbody className="divide-y divide-slate-100">{ledger?.length === 0 ? <tr><td colSpan={7} className="py-14 text-center"><div className="mx-auto grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-500"><History size={18} /></div><p className="mt-3 font-medium text-slate-800">No ledger records</p><p className="mt-1 text-sm text-slate-500">Recorded stock movements will appear here.</p></td></tr> : ledger?.map((item) => { const outgoing = item.movementType.endsWith("OUT"); return <tr key={item.id} className="hover:bg-slate-50/70"><td className="whitespace-nowrap px-4 py-3.5 text-slate-600">{displayDate(item.createdAt)}</td><td className="px-4 py-3.5"><p className="font-semibold text-slate-800">{item.product?.name ?? "Product unavailable"}</p><p className="mt-0.5 text-xs text-slate-500">{item.product?.sku ?? "SKU unavailable"}</p></td><td className="px-4 py-3.5 text-slate-700">{item.warehouse?.name ?? "Warehouse unavailable"}</td><td className="px-4 py-3.5"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${movementTone(item.movementType)}`}>{movementNames[item.movementType] ?? "Stock movement"}</span></td><td className={`px-4 py-3.5 text-center font-semibold tabular-nums ${outgoing ? "text-rose-700" : "text-emerald-700"}`}>{outgoing ? "−" : "+"}{Math.abs(item.quantity)}</td><td className="max-w-[260px] px-4 py-3.5 text-slate-600">{item.reason || item.reference || item.notes || "—"}</td><td className="px-4 py-3.5 text-slate-600">{shortName(item.createdBy?.firstName, item.createdBy?.lastName)}</td></tr>; })}</tbody></table></div>
          <div className="shrink-0 border-t border-slate-200 px-5 py-3 text-xs text-slate-500">Ledger entries are read-only and retain their original movement details.</div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function SummaryCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-[#9D174D]">{icon}</div><div className="min-w-0"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 truncate text-xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</p></div></div>;
}

function QuantityCell({ value, subdued = false, prominent = false }: { value: number; subdued?: boolean; prominent?: boolean }) {
  return <td className={`px-3 py-3.5 text-center tabular-nums ${prominent ? "font-semibold text-slate-900" : subdued ? "text-slate-400" : "text-slate-700"}`}>{value}</td>;
}
