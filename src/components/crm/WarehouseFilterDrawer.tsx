"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type WarehouseFilterKey = "sort";
type Warehouse = { id: string; name: string; code: string };
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warehouseId: string;
  dispatchStatus: string;
  from: string;
  to: string;
  sort: string;
  warehouses: Warehouse[];
  onFilter: (key: "warehouseId" | "dispatchStatus" | "from" | "to" | "sort", value: string) => void;
  onReset: () => void;
  activeCount: number;
};

const control = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-400 focus-visible:ring-2 focus-visible:ring-rose-100";
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-xs font-medium text-slate-600">{label}<span className="mt-1.5 block">{children}</span></label>; }

export default function WarehouseFilterDrawer({ open, onOpenChange, warehouseId, dispatchStatus, from, to, sort, warehouses, onFilter, onReset, activeCount }: Props) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="!left-auto !top-0 !translate-x-0 !translate-y-0 fixed inset-y-0 right-0 z-50 flex h-dvh w-full !max-w-none flex-col gap-0 overflow-hidden rounded-none border-slate-200 bg-white p-0 shadow-2xl duration-200 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right sm:!max-w-[470px] sm:rounded-l-2xl">
      <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14"><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-rose-800">Warehouse operations</p><DialogTitle className="mt-2 text-lg font-semibold tracking-tight text-slate-900">Filter dispatch orders</DialogTitle><DialogDescription className="text-xs leading-5 text-slate-500">These controls apply to the existing dashboard query and update as you change them.</DialogDescription>{activeCount > 0 && <span className="mt-1 inline-flex w-fit rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-semibold text-rose-800">{activeCount} active {activeCount === 1 ? "filter" : "filters"}</span>}</DialogHeader>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6"><section><h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">Warehouse</h3><Field label="Warehouse"><select value={warehouseId} onChange={(event) => onFilter("warehouseId", event.target.value)} className={control}><option value="">All warehouses</option>{warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name} · {warehouse.code}</option>)}</select></Field></section><section><h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">Dispatch status</h3><Field label="Status"><select value={dispatchStatus} onChange={(event) => onFilter("dispatchStatus", event.target.value)} className={control}><option value="ALL">All dispatch statuses</option><option value="AWAITING">Awaiting</option><option value="PARTIAL">Partial</option><option value="DISPATCHED">Dispatched</option></select></Field></section><section><h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">Order date range</h3><div className="grid gap-3 sm:grid-cols-2"><Field label="From date"><input type="date" value={from} onChange={(event) => onFilter("from", event.target.value)} className={control} /></Field><Field label="To date"><input type="date" value={to} onChange={(event) => onFilter("to", event.target.value)} className={control} /></Field></div></section><section><h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">Sorting</h3><Field label="Order by"><select value={sort} onChange={(event) => onFilter("sort", event.target.value)} className={control}><option value="NEWEST">Newest order first</option><option value="OLDEST">Oldest order first</option><option value="ORDER_ASC">Order reference A–Z</option></select></Field></section></div>
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6"><button type="button" onClick={onReset} disabled={!activeCount} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">Reset filters</button><button type="button" onClick={() => onOpenChange(false)} className="rounded-lg bg-[#9D174D] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2">Done</button></footer>
    </DialogContent>
  </Dialog>;
}
