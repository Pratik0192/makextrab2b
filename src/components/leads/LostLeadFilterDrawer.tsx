"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type LostLeadFilterKey = "reason" | "assignedToId" | "state" | "city" | "lostFrom" | "lostTo" | "reactivationStatus" | "reactivationFrom" | "reactivationTo";
type Executive = { id: string; firstName: string; lastName: string };
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  values: Record<LostLeadFilterKey, string>;
  onChange: (key: LostLeadFilterKey, value: string) => void;
  onReset: () => void;
  activeCount: number;
  executives: Executive[];
  showExecutive: boolean;
};

const reasons = ["PRICE_TOO_HIGH", "COMPETITOR_SELECTED", "NO_RESPONSE", "REQUIREMENT_CANCELLED", "PAYMENT_ISSUE", "PRODUCT_UNAVAILABLE", "BUYER_NOT_INTERESTED", "BUSINESS_NOT_VERIFIED", "DUPLICATE_LEAD", "OTHER"];
const reactivationStatuses = ["OVERDUE", "UPCOMING", "SCHEDULED", "NOT_SCHEDULED", "REACTIVATED"];
const control = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-700 outline-none transition focus:border-rose-400 focus-visible:ring-2 focus-visible:ring-rose-100";
const pretty = (value: string) => value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs font-medium text-slate-600">{label}<span className="mt-1.5 block">{children}</span></label>;
}

export default function LostLeadFilterDrawer({ open, onOpenChange, values, onChange, onReset, activeCount, executives, showExecutive }: Props) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="!left-auto !top-0 !translate-x-0 !translate-y-0 fixed inset-y-0 right-0 z-50 flex h-dvh w-full !max-w-none flex-col gap-0 overflow-hidden rounded-none border-slate-200 bg-white p-0 shadow-2xl duration-200 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right sm:!max-w-[470px] sm:rounded-l-2xl">
      <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
        <p className="text-[10px] font-semibold uppercase tracking-[.14em] text-rose-800">Customer &amp; sales</p>
        <DialogTitle className="mt-2 text-lg font-semibold tracking-tight text-slate-900">Filter lost leads</DialogTitle>
        <DialogDescription className="text-xs leading-5 text-slate-500">Filters apply as you make changes and keep the current lead query in sync.</DialogDescription>
        {activeCount > 0 && <span className="mt-1 inline-flex w-fit rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-semibold text-rose-800">{activeCount} active {activeCount === 1 ? "filter" : "filters"}</span>}
      </DialogHeader>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
        <Group title="Loss information"><div className="grid gap-3 sm:grid-cols-2"><Field label="Lost reason"><select value={values.reason} onChange={(event) => onChange("reason", event.target.value)} className={control}><option value="">All reasons</option>{reasons.map((reason) => <option key={reason} value={reason}>{pretty(reason)}</option>)}</select></Field>{showExecutive && <Field label="Sales executive"><select value={values.assignedToId} onChange={(event) => onChange("assignedToId", event.target.value)} className={control}><option value="">All sales executives</option>{executives.map((person) => <option key={person.id} value={person.id}>{person.firstName} {person.lastName}</option>)}</select></Field>}</div></Group>
        <Group title="Location"><div className="grid gap-3 sm:grid-cols-2"><Field label="State"><input value={values.state} onChange={(event) => onChange("state", event.target.value)} placeholder="Any state" className={control} /></Field><Field label="City"><input value={values.city} onChange={(event) => onChange("city", event.target.value)} placeholder="Any city" className={control} /></Field></div></Group>
        <Group title="Lost date"><div className="grid gap-3 sm:grid-cols-2"><Field label="Lost from"><input type="date" value={values.lostFrom} onChange={(event) => onChange("lostFrom", event.target.value)} className={control} /></Field><Field label="Lost to"><input type="date" value={values.lostTo} onChange={(event) => onChange("lostTo", event.target.value)} className={control} /></Field></div></Group>
        <Group title="Reactivation"><div className="grid gap-3 sm:grid-cols-2"><div className="sm:col-span-2"><Field label="Reactivation status"><select value={values.reactivationStatus} onChange={(event) => onChange("reactivationStatus", event.target.value)} className={control}><option value="">All reactivation states</option>{reactivationStatuses.map((status) => <option key={status} value={status}>{pretty(status)}</option>)}</select></Field></div><Field label="Reactivation from"><input type="date" value={values.reactivationFrom} onChange={(event) => onChange("reactivationFrom", event.target.value)} className={control} /></Field><Field label="Reactivation to"><input type="date" value={values.reactivationTo} onChange={(event) => onChange("reactivationTo", event.target.value)} className={control} /></Field></div></Group>
      </div>
      <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6"><button type="button" onClick={onReset} disabled={!activeCount} className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">Reset filters</button><button type="button" onClick={() => onOpenChange(false)} className="rounded-lg bg-[#9D174D] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2">Done</button></footer>
    </DialogContent>
  </Dialog>;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h3 className="mb-3 text-[11px] font-semibold uppercase tracking-[.12em] text-slate-400">{title}</h3>{children}</section>;
}
