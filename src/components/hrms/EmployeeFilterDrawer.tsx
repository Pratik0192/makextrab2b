"use client";

import { SlidersHorizontal } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sort: string;
  onSortChange: (value: string) => void;
  onReset: () => void;
  activeCount: number;
};

const control = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-400 focus-visible:ring-2 focus-visible:ring-rose-100";
const sortOptions = [
  ["name", "Employee name A–Z"],
  ["joiningDate", "Joining date · newest first"],
  ["employeeCode", "Employee ID · A–Z"],
] as const;

export default function EmployeeFilterDrawer({ open, onOpenChange, sort, onSortChange, onReset, activeCount }: Props) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="!left-auto !top-0 !translate-x-0 !translate-y-0 fixed inset-y-0 right-0 z-50 flex h-dvh w-full !max-w-none flex-col gap-0 overflow-hidden rounded-none border-slate-200 bg-white p-0 shadow-2xl duration-200 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right sm:!max-w-[420px] sm:rounded-l-2xl">
      <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-4 pr-14 text-left sm:px-6 sm:pr-14">
        <div className="mb-2 flex items-center gap-2 text-rose-800"><SlidersHorizontal aria-hidden="true" size={16} /><span className="text-[10px] font-semibold uppercase tracking-[.14em]">Employee directory</span></div>
        <DialogTitle className="text-lg font-semibold tracking-tight text-slate-900">Advanced filters</DialogTitle>
        <DialogDescription className="text-xs leading-5 text-slate-500">Sorting applies to the server-paginated directory. Other filters remain in the toolbar.</DialogDescription>
        {activeCount > 0 && <span className="mt-1 inline-flex w-fit rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-semibold text-rose-800">{activeCount} active {activeCount === 1 ? "filter" : "filters"}</span>}
      </DialogHeader>
      <div className="admin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
        <section aria-labelledby="employee-sort-heading"><h3 id="employee-sort-heading" className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">Sorting</h3><label className="block text-xs font-medium text-slate-600">Sort by<span className="mt-1.5 block"><select aria-label="Sort employees by" value={sort} onChange={(event) => onSortChange(event.target.value)} className={control}>{sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></span></label></section>
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-3 sm:px-6"><button type="button" onClick={onReset} disabled={activeCount === 0} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Reset filters</button><button type="button" onClick={() => onOpenChange(false)} className="rounded-lg bg-[#9D174D] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2">Done</button></footer>
    </DialogContent>
  </Dialog>;
}
