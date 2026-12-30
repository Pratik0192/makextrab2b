"use client";

import { Check, Copy, Info, LoaderCircle, ShieldCheck, UserRoundPlus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

export type SalesExecutiveFormValues = { firstName: string; lastName: string; email: string; phone: string };
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  values: SalesExecutiveFormValues;
  onChange: (field: keyof SalesExecutiveFormValues, value: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  submitting: boolean;
  activationUrl: string;
  executiveName: string;
  copied: boolean;
  onCopy: () => void;
  onClearLink: () => void;
};

export default function SalesExecutiveCreateDrawer({ open, onOpenChange, values, onChange, onSubmit, submitting, activationUrl, executiveName, copied, onCopy, onClearLink }: Props) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="!left-auto !top-0 !translate-x-0 !translate-y-0 fixed inset-y-0 right-0 z-50 flex h-dvh w-full !max-w-none flex-col gap-0 overflow-hidden rounded-none border-slate-200 bg-white p-0 shadow-2xl duration-200 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right sm:!max-w-[470px] sm:rounded-l-2xl">
      <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-5 pr-14 text-left sm:px-6 sm:pr-14">
        <span className="mb-2 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.14em] text-rose-800"><UserRoundPlus size={15} /> Sales team</span>
        <DialogTitle className="text-lg font-semibold tracking-tight text-slate-900">Create sales executive</DialogTitle>
        <DialogDescription className="text-xs leading-5 text-slate-500">Create an account and share its private, one-time setup link with the executive.</DialogDescription>
      </DialogHeader>
      {activationUrl ? <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-6">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
          <span className="grid size-10 place-items-center rounded-full bg-white text-emerald-700 shadow-sm"><Check size={19} /></span>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">Account created</h3>
          {executiveName && <p className="mt-1 text-xs text-slate-600">Setup link for <span className="font-semibold text-slate-800">{executiveName}</span>.</p>}
          <label className="mt-4 block text-[10px] font-semibold uppercase tracking-wide text-slate-500" htmlFor="executive-activation-link">One-time setup link</label>
          <div className="mt-1.5 flex gap-2"><Input id="executive-activation-link" readOnly value={activationUrl} onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white text-xs text-slate-700" /><button type="button" onClick={onCopy} aria-label="Copy one-time account setup link" className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300">{copied ? <Check size={14} className="text-emerald-700" /> : <Copy size={14} />}{copied ? "Copied" : "Copy"}</button></div>
          <p className="mt-2 text-[11px] leading-5 text-slate-600">Share this link privately. It expires after 24 hours.</p>
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-5 text-slate-600"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-slate-500" /><p>This one-time setup link is shown here. Closing this panel clears it from the page.</p></div>
        <button type="button" onClick={onClearLink} className="mt-4 rounded-lg px-3 py-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800">Clear setup link</button>
      </div> : <>
        <form id="create-sales-executive-form" onSubmit={onSubmit} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-4 sm:grid-cols-2"><Field label="First name"><Input required autoComplete="given-name" value={values.firstName} onChange={(event) => onChange("firstName", event.target.value)} placeholder="First name" className="rounded-lg border border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-rose-100" /></Field><Field label="Last name"><Input required autoComplete="family-name" value={values.lastName} onChange={(event) => onChange("lastName", event.target.value)} placeholder="Last name" className="rounded-lg border border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-rose-100" /></Field></div>
          <Field label="Email address"><Input required type="email" autoComplete="email" value={values.email} onChange={(event) => onChange("email", event.target.value)} placeholder="name@company.com" className="rounded-lg border border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-rose-100" /></Field>
          <Field label="Mobile number · optional"><Input type="tel" autoComplete="tel" value={values.phone} onChange={(event) => onChange("phone", event.target.value)} placeholder="Mobile number" className="rounded-lg border border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-rose-100" /></Field>
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5"><Info size={16} className="mt-0.5 shrink-0 text-slate-500" /><div><p className="text-xs font-semibold text-slate-700">Secure account setup</p><p className="mt-1 text-[11px] leading-5 text-slate-500">The account is created inactive. Share the one-time setup link privately; it expires after 24 hours.</p></div></div>
        </form>
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-6"><button type="button" disabled={submitting} onClick={() => onOpenChange(false)} className="rounded-lg px-3 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">Cancel</button><button type="submit" form="create-sales-executive-form" disabled={submitting} className="inline-flex min-w-36 items-center justify-center gap-2 rounded-lg bg-[#9D174D] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#83133f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">{submitting && <LoaderCircle size={14} className="animate-spin" />}{submitting ? "Creating account…" : "Create account"}</button></footer>
      </>}
    </DialogContent>
  </Dialog>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs font-medium text-slate-600">{label}<span className="mt-1.5 block">{children}</span></label>;
}
