"use client";

import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  from: string;
  to: string;
  sort: string;
  onCustomerIdChange: (value: string) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onReset: () => void;
  activeCount: number;
};

const controlClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-400 focus-visible:ring-2 focus-visible:ring-rose-100";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-medium text-slate-600">
      {label}
      <span className="mt-1.5 block">{children}</span>
    </label>
  );
}

export default function InvoiceFilterDrawer({
  open,
  onOpenChange,
  customerId,
  from,
  to,
  sort,
  onCustomerIdChange,
  onFromChange,
  onToChange,
  onSortChange,
  onReset,
  activeCount,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!left-auto !top-0 !translate-x-0 !translate-y-0 fixed inset-y-0 right-0 z-50 flex h-dvh w-full !max-w-none flex-col gap-0 overflow-hidden rounded-none border-slate-200 bg-white p-0 shadow-2xl duration-200 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right sm:!max-w-[470px] sm:rounded-l-2xl">
        <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
          <div className="mb-2 flex items-center gap-2 text-rose-800">
            <SlidersHorizontal size={16} aria-hidden="true" />
            <span className="text-[10px] font-semibold uppercase tracking-[.14em]">
              Invoice workspace
            </span>
          </div>
          <DialogTitle className="text-lg font-semibold tracking-tight text-slate-900">
            Filter invoices
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 text-slate-500">
            Filters apply as you make changes and keep the invoice register in sync.
          </DialogDescription>
          {activeCount > 0 && (
            <span className="mt-1 inline-flex w-fit rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-semibold text-rose-800">
              {activeCount} active {activeCount === 1 ? "filter" : "filters"}
            </span>
          )}
        </DialogHeader>

        <div className="admin-scrollbar min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          <section aria-labelledby="invoice-customer-filters">
            <h3 id="invoice-customer-filters" className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">
              Customer information
            </h3>
            <Field label="Customer ID">
              <input
                value={customerId}
                onChange={(event) => onCustomerIdChange(event.target.value)}
                placeholder="Enter customer ID"
                className={controlClass}
              />
            </Field>
          </section>

          <section aria-labelledby="invoice-date-filters">
            <h3 id="invoice-date-filters" className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">
              Date range
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="From date">
                <input type="date" value={from} onChange={(event) => onFromChange(event.target.value)} className={controlClass} />
              </Field>
              <Field label="To date">
                <input type="date" value={to} onChange={(event) => onToChange(event.target.value)} className={controlClass} />
              </Field>
            </div>
          </section>

          <section aria-labelledby="invoice-sort-filters">
            <h3 id="invoice-sort-filters" className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">
              Sorting
            </h3>
            <Field label="Sort by">
              <select value={sort} onChange={(event) => onSortChange(event.target.value)} className={controlClass}>
                <option value="createdAt">Newest created</option>
                <option value="invoiceDate">Invoice date</option>
                <option value="dueDate">Due date</option>
                <option value="grandTotal">Amount</option>
              </select>
            </Field>
          </section>
        </div>

        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={onReset}
            disabled={!activeCount}
            className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
          >
            Reset filters
          </button>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg bg-[#9D174D] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2"
          >
            Done
          </button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
