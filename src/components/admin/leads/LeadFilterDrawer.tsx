"use client";

import { SlidersHorizontal } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type LeadAdvancedFilterKey =
  | "from" | "to" | "state" | "city" | "age" | "followUpStatus" | "tag"
  | "productId" | "verificationStatus" | "duplicateStatus" | "followUpFrom"
  | "followUpTo" | "lastContactFrom" | "lastContactTo" | "assignmentStatus" | "assignedToId";

export type LeadAdvancedFilters = Record<LeadAdvancedFilterKey, string>;
type Executive = { id: string; firstName: string; lastName: string; email: string };
type Product = { id: string; name: string; sku: string };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  values: LeadAdvancedFilters;
  onChange: (key: LeadAdvancedFilterKey, value: string) => void;
  onReset: () => void;
  activeCount: number;
  executives: Executive[];
  products: Product[];
  productSearch: string;
  onProductSearchChange: (value: string) => void;
  sortBy: string;
  sortDirection: string;
  onSortByChange: (value: string) => void;
  onSortDirectionChange: (value: string) => void;
};

const controlClass = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-400 focus-visible:ring-2 focus-visible:ring-rose-100";
const labelClass = "block text-xs font-medium text-slate-600";
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className={labelClass}>{label}<span className="mt-1.5 block">{children}</span></label>;
}

export default function LeadFilterDrawer(props: Props) {
  const { open, onOpenChange, values, onChange, onReset, activeCount, executives, products, productSearch, onProductSearchChange, sortBy, sortDirection, onSortByChange, onSortDirectionChange } = props;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="!left-auto !top-0 !translate-x-0 !translate-y-0 fixed inset-y-0 right-0 z-50 flex h-dvh w-full !max-w-none flex-col gap-0 overflow-hidden rounded-none border-slate-200 bg-white p-0 shadow-2xl duration-200 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right sm:!max-w-[470px] sm:rounded-l-2xl">
      <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
        <div className="mb-2 flex items-center gap-2 text-rose-800"><SlidersHorizontal size={16} /><span className="text-[10px] font-semibold uppercase tracking-[.14em]">Lead workspace</span></div>
        <DialogTitle className="text-lg font-semibold tracking-tight text-slate-900">Filter leads</DialogTitle>
        <DialogDescription className="text-xs leading-5 text-slate-500">Filters apply as you make changes and keep the current lead query in sync.</DialogDescription>
        {activeCount > 0 && <span className="mt-1 inline-flex w-fit rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-semibold text-rose-800">{activeCount} active {activeCount === 1 ? "filter" : "filters"}</span>}
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
        <FilterGroup title="Lead information">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Created from"><input type="date" value={values.from} onChange={(event) => onChange("from", event.target.value)} className={controlClass} /></Field>
            <Field label="Created to"><input type="date" value={values.to} onChange={(event) => onChange("to", event.target.value)} className={controlClass} /></Field>
            <Field label="Lead age"><select value={values.age} onChange={(event) => onChange("age", event.target.value)} className={controlClass}><option value="">Any lead age</option>{["0-7", "8-15", "16-30", "30+"].map((value) => <option key={value} value={value}>{value} days</option>)}</select></Field>
            <Field label="Tag"><input value={values.tag} onChange={(event) => onChange("tag", event.target.value)} placeholder="Tag name" className={controlClass} /></Field>
          </div>
        </FilterGroup>
        <FilterGroup title="Location and product">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="State"><input value={values.state} onChange={(event) => onChange("state", event.target.value)} placeholder="Any state" className={controlClass} /></Field>
            <Field label="City"><input value={values.city} onChange={(event) => onChange("city", event.target.value)} placeholder="Any city" className={controlClass} /></Field>
            <div className="sm:col-span-2"><Field label="Search products"><input value={productSearch} onChange={(event) => onProductSearchChange(event.target.value)} placeholder="Find product by name or SKU" className={controlClass} /></Field></div>
            <div className="sm:col-span-2"><Field label="Product interest"><select value={values.productId} onChange={(event) => onChange("productId", event.target.value)} className={controlClass}><option value="">Any product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}</select></Field></div>
          </div>
        </FilterGroup>
        <FilterGroup title="Assignment and ownership">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Assignment status"><select value={values.assignmentStatus} onChange={(event) => onChange("assignmentStatus", event.target.value)} className={controlClass}><option value="">All assignment states</option><option value="UNASSIGNED">Unassigned</option><option value="ASSIGNED">Assigned</option></select></Field>
            <Field label="Sales executive"><select value={values.assignedToId} onChange={(event) => onChange("assignedToId", event.target.value)} className={controlClass}><option value="">All sales executives</option>{executives.map((executive) => <option key={executive.id} value={executive.id}>{executive.firstName} {executive.lastName}</option>)}</select></Field>
          </div>
        </FilterGroup>
        <FilterGroup title="Follow-up and activity">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Follow-up status"><select value={values.followUpStatus} onChange={(event) => onChange("followUpStatus", event.target.value)} className={controlClass}><option value="">Any follow-up</option>{["PENDING", "OVERDUE", "COMPLETED"].map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select></Field>
            <Field label="Follow-up from"><input type="date" value={values.followUpFrom} onChange={(event) => onChange("followUpFrom", event.target.value)} className={controlClass} /></Field>
            <Field label="Follow-up to"><input type="date" value={values.followUpTo} onChange={(event) => onChange("followUpTo", event.target.value)} className={controlClass} /></Field>
            <Field label="Last contact from"><input type="date" value={values.lastContactFrom} onChange={(event) => onChange("lastContactFrom", event.target.value)} className={controlClass} /></Field>
            <Field label="Last contact to"><input type="date" value={values.lastContactTo} onChange={(event) => onChange("lastContactTo", event.target.value)} className={controlClass} /></Field>
          </div>
        </FilterGroup>
        <FilterGroup title="Verification and duplicate management">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Verification status"><select value={values.verificationStatus} onChange={(event) => onChange("verificationStatus", event.target.value)} className={controlClass}><option value="">Any verification status</option>{["PENDING", "VERIFIED", "NEEDS_MORE_INFORMATION", "NOT_APPLICABLE"].map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select></Field>
            <Field label="Duplicate status"><select value={values.duplicateStatus} onChange={(event) => onChange("duplicateStatus", event.target.value)} className={controlClass}><option value="">Any duplicate status</option>{["PENDING", "CONFIRMED_DUPLICATE", "DISMISSED", "NONE"].map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select></Field>
          </div>
        </FilterGroup>
        <FilterGroup title="Sorting">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Sort by"><select value={sortBy} onChange={(event) => onSortByChange(event.target.value)} className={controlClass}>{["createdAt", "updatedAt", "priority", "nextFollowUpDate", "lastContactAt", "leadAge", "businessName"].map((value) => <option key={value} value={value}>{pretty(value)}</option>)}</select></Field>
            <Field label="Direction"><select value={sortDirection} onChange={(event) => onSortDirectionChange(event.target.value)} className={controlClass}><option value="desc">Descending</option><option value="asc">Ascending</option></select></Field>
          </div>
        </FilterGroup>
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
        <button type="button" onClick={onReset} disabled={!activeCount} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Reset filters</button>
        <button type="button" onClick={() => onOpenChange(false)} className="rounded-lg bg-[#9D174D] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2">Done</button>
      </footer>
    </DialogContent>
  </Dialog>;
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <section aria-labelledby={`filter-${title.replaceAll(" ", "-").toLowerCase()}`}><h3 id={`filter-${title.replaceAll(" ", "-").toLowerCase()}`} className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">{title}</h3>{children}</section>;
}
function pretty(value: string) { return value.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()); }
