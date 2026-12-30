"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity, AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, BriefcaseBusiness,
  CalendarDays, CheckCircle2, ChevronDown, Clock3, ContactRound, Package,
  RefreshCw, ReceiptText, ShoppingCart, Users, Warehouse,
} from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import api from "@/lib/axios";
import { toast } from "sonner";

type TrendPoint = { date: string; leads: number; converted: number; invoiced: number };
type RecentLead = { id: string; referenceNumber: string; businessName: string; city: string; stage: string; createdAt: string };
type RecentOrder = { id: string; orderNumber: string; status: string; orderDate: string; totalAmount: number; customer: { businessName: string } };
type RecentInvoice = { id: string; invoiceNumber: string | null; status: string; issuedAt: string; grandTotal: number; customer: { businessName: string } };
type FollowUp = { id: string; dueAt: string; note: string; status: string; lead: { id: string; referenceNumber: string; businessName: string }; assignee: string; overdue: boolean; href: string };
type BusinessData = {
  generatedAt: string;
  range: { from: string; to: string };
  isDemoData: boolean;
  kpis: {
    leads: { total: number; created: number; previousCreated: number; qualified: number; converted: number; previousConverted: number };
    customers: number; newCustomers: number; confirmedOrders: number;
    invoiced: { amount: number; previousAmount: number; count: number };
    collected: { amount: number; count: number };
    outstanding: { amount: number | string; invoices: number };
    creditNotes: { amount: number; count: number };
  };
  crm: { pipeline: Record<string, number>; conversionRate: number; trend: TrendPoint[] };
  orders: Record<string, number>;
  sales: { trend: TrendPoint[]; topProducts: Array<{ name: string; sku: string; quantity: number; amount: number }> };
  inventory: {
    activeProducts: number; activeWarehouses: number; onHand: number; reserved: number; blocked: number; available: number;
    lowStock: Array<{ id: string; productName: string; sku: string; warehouseName: string; available: number; reorderLevel: number }>;
    movements: Array<{ movementType: string; quantity: number; count: number }>;
    recentMovements: Array<{ id: string; movementType: string; quantity: number; reference: string | null; createdAt: string; product: { name: string; sku: string }; warehouse: { name: string } }>;
  };
  followUps: FollowUp[];
  recent: { leads: RecentLead[]; orders: RecentOrder[]; invoices: RecentInvoice[] };
  dispatches: { open: number; recent: Array<{ id: string; reference: string; status: string; deliveryStatus: string; createdAt: string; warehouse: { name: string }; salesOrder: { orderNumber: string; customer: { businessName: string } } }> };
};
type HrmsData = {
  stats: { total: number; active: number; onboarding: number; departments: number; designations: number; pendingExits: number; archived: number };
  today: { date: string; present: number; onLeave: number; late: number; absent: number | null; absenceUnavailableReason: string; pendingCorrections: number; pendingLeave: number };
  payroll: null | { id: string; month: string; status: string; employeesIncluded: number; calculatedEmployees: number; exceptions: number; calculatedNet: number; deductions: number; finalisedPayable: number; effectivePaid: number; outstanding: number };
};

const brand = "#9D174D";
const palette = ["#9D174D", "#C98599", "#D9A1B1", "#78675E", "#6E8192", "#8F9A83", "#B7A88D"];
const money = (value: number | string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value) || 0);
const preciseMoney = (value: number | string) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
const number = (value: number) => new Intl.NumberFormat("en-IN").format(Number.isFinite(value) ? value : 0);
const periodChange = (current: number, previous: number) => previous > 0 ? (current - previous) / Math.abs(previous) * 100 : undefined;
const shortDate = (value: string) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));
const titleCase = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const todayKey = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const moveDate = (value: string, amount: number) => { const date = new Date(`${value}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + amount); return date.toISOString().slice(0, 10); };
function rangeFor(preset: string) {
  const today = todayKey();
  if (preset === "today") return { from: today, to: today };
  if (preset === "7d") return { from: moveDate(today, -6), to: today };
  if (preset === "month") return { from: `${today.slice(0, 7)}-01`, to: today };
  if (preset === "lastMonth") { const first = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); first.setUTCMonth(first.getUTCMonth() - 1); const last = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); last.setUTCDate(0); return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) }; }
  if (preset === "year") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  return { from: moveDate(today, -29), to: today };
}
const tabDefinitions = [
  { id: "inventory", label: "Inventory", icon: Package },
  { id: "crm", label: "CRM", icon: ContactRound },
  { id: "sales", label: "Sales Orders & Invoices", icon: ShoppingCart },
  { id: "hrms", label: "HRMS", icon: BriefcaseBusiness },
] as const;
type TabId = (typeof tabDefinitions)[number]["id"];

function Panel({ title, description, action, className = "", children }: { title: string; description?: string; action?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white shadow-[0_2px_12px_rgba(15,23,42,.035)] transition-colors duration-200 hover:border-slate-300 ${className}`}>
    <div className="flex min-h-[68px] items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
      <div className="min-w-0"><h2 className="text-sm font-semibold text-slate-800">{title}</h2>{description && <p className="mt-1 text-xs text-slate-500">{description}</p>}</div>{action}
    </div><div className="p-4 sm:p-5">{children}</div>
  </section>;
}

function Metric({ label, value, note, icon: Icon, href, tone = "rose", change }: { label: string; value: string; note: string; icon: typeof Package; href: string; tone?: "rose" | "blue" | "green" | "amber"; change?: number }) {
  const iconTone = { rose: "bg-rose-50 text-rose-800", blue: "bg-blue-50 text-blue-700", green: "bg-emerald-50 text-emerald-700", amber: "bg-amber-50 text-amber-700" }[tone];
  return <Link href={href} className="group min-w-0 rounded-2xl border border-slate-200 bg-white p-4 transition duration-200 hover:-translate-y-0.5 hover:border-rose-200 hover:shadow-[0_8px_24px_rgba(15,23,42,.07)] motion-reduce:transform-none motion-reduce:transition-none sm:p-5">
    <div className="flex items-start justify-between gap-3"><span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${iconTone}`}><Icon size={18} strokeWidth={1.8} /></span><ArrowRight size={15} className="mt-1 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-rose-700 motion-reduce:transition-none" /></div>
    <p className="mt-4 text-xs font-medium text-slate-500">{label}</p><p className="mt-1 truncate text-2xl font-semibold tracking-tight text-slate-900 sm:text-[27px]">{value}</p>
    <p className="mt-2 flex min-h-4 items-center gap-1.5 text-[11px] text-slate-500">{typeof change === "number" && <span className={`inline-flex items-center gap-0.5 font-semibold ${change >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{change >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(change).toFixed(1)}%</span>}{note}</p>
  </Link>;
}

function SkeletonModule() { return <div aria-label="Loading dashboard module" className="space-y-5" role="status"><span className="sr-only">Loading dashboard data</span><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[1, 2, 3, 4].map((item) => <div key={item} className="h-36 animate-pulse rounded-2xl border border-slate-100 bg-white" />)}</div><div className="grid gap-4 xl:grid-cols-12"><div className="h-[330px] animate-pulse rounded-2xl border border-slate-100 bg-white xl:col-span-8" /><div className="h-[330px] animate-pulse rounded-2xl border border-slate-100 bg-white xl:col-span-4" /><div className="h-[270px] animate-pulse rounded-2xl border border-slate-100 bg-white xl:col-span-6" /><div className="h-[270px] animate-pulse rounded-2xl border border-slate-100 bg-white xl:col-span-6" /></div></div>; }

function Empty({ label }: { label: string }) { return <div className="grid min-h-[190px] place-items-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-5 text-center text-sm text-slate-500">{label}</div>; }
function ErrorPanel({ onRetry }: { onRetry: () => void }) { return <div role="alert" className="rounded-2xl border border-rose-200 bg-white p-8 text-center"><span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-rose-50 text-rose-700"><AlertCircle size={19} /></span><h2 className="mt-3 text-base font-semibold text-slate-900">This overview is unavailable</h2><p className="mt-1 text-sm text-slate-500">The module data could not be retrieved. Other modules remain available.</p><button type="button" onClick={onRetry} className="mt-4 rounded-lg bg-[#9D174D] px-4 py-2 text-sm font-medium text-white outline-none transition hover:bg-[#83133f] focus-visible:ring-2 focus-visible:ring-rose-300 focus-visible:ring-offset-2">Try again</button></div>; }
function Donut({ data, colors: chartColors = palette, formatValue = number, reducedMotion = false }: { data: Array<{ name: string; value: number }>; colors?: string[]; formatValue?: (value: number) => string; reducedMotion?: boolean }) {
  const visible = data.filter((item) => item.value > 0);
  if (!visible.length) return <Empty label="No data available for this period." />;
  return <div className="grid min-h-[220px] grid-cols-[minmax(140px,1fr)_minmax(110px,1fr)] items-center gap-2 sm:gap-4" role="img" aria-label={`Distribution chart: ${visible.map((item) => `${item.name} ${formatValue(item.value)}`).join(", ")}`}>
    <div className="h-[205px] min-w-0"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={visible} dataKey="value" nameKey="name" innerRadius="56%" outerRadius="78%" paddingAngle={3} stroke="#fff" strokeWidth={3} isAnimationActive={!reducedMotion} animationDuration={220}>{visible.map((item, index) => <Cell key={item.name} fill={chartColors[index % chartColors.length]} />)}</Pie><Tooltip formatter={(value) => formatValue(Number(value))} contentStyle={{ borderRadius: 12, borderColor: "#e2e8f0", fontSize: 12 }} /></PieChart></ResponsiveContainer></div>
    <ul className="space-y-3">{visible.map((item, index) => <li key={item.name} className="flex items-start gap-2 text-xs"><span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: chartColors[index % chartColors.length] }} /><span className="min-w-0 flex-1 text-slate-600">{item.name}</span><span className="font-semibold tabular-nums text-slate-900">{formatValue(item.value)}</span></li>)}</ul>
  </div>;
}
function ChartFrame({ children, label }: { children: React.ReactNode; label: string }) { return <div role="img" aria-label={label} className="h-[250px] min-w-0 sm:h-[285px]">{children}</div>; }
function DataTable({ headers, rows, empty }: { headers: string[]; rows: React.ReactNode[]; empty: string }) {
  if (!rows.length) return <Empty label={empty} />;
  return <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400">{headers.map((header) => <th key={header} className="px-2 pb-3 font-semibold first:pl-0">{header}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows}</tbody></table></div>;
}
function Status({ value }: { value: string }) { const good = ["CONFIRMED", "ISSUED", "ACTIVE", "APPROVED", "PAID", "CONVERTED"].includes(value); return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold ${good ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{titleCase(value)}</span>; }
function lineChart(data: Array<{ date: string; first: number; second: number }>, firstName: string, secondName: string, reducedMotion: boolean) { return <ResponsiveContainer width="100%" height="100%"><AreaChart data={data} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}><defs><linearGradient id="overviewPrimary" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={brand} stopOpacity={0.17} /><stop offset="95%" stopColor={brand} stopOpacity={0.01} /></linearGradient><linearGradient id="overviewSecondary" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6E8192" stopOpacity={0.15} /><stop offset="95%" stopColor="#6E8192" stopOpacity={0.01} /></linearGradient></defs><CartesianGrid stroke="#eef1f4" vertical={false} /><XAxis dataKey="date" tickFormatter={(value) => shortDate(String(value))} tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} minTickGap={22} /><YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} /><Tooltip content={({ active, payload, label }) => active && payload?.length ? <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md"><p className="mb-1 text-[11px] text-slate-500">{shortDate(String(label))}</p>{payload.map((item) => <p key={String(item.dataKey)} className="text-xs text-slate-700">{item.name}: <b>{number(Number(item.value))}</b></p>)}</div> : null} /><Area type="monotone" dataKey="first" name={firstName} stroke={brand} strokeWidth={2} fill="url(#overviewPrimary)" isAnimationActive={!reducedMotion} animationDuration={220} /><Area type="monotone" dataKey="second" name={secondName} stroke="#6E8192" strokeWidth={2} fill="url(#overviewSecondary)" isAnimationActive={!reducedMotion} animationDuration={220} /></AreaChart></ResponsiveContainer>; }

function InventoryDashboard({ data }: { data: BusinessData }) {
  const inv = data.inventory;
  const movement = inv.movements.reduce((result, row) => { const inbound = ["OPENING_STOCK", "STOCK_IN", "ADJUSTMENT_IN", "TRANSFER_IN"].includes(row.movementType); result[inbound ? "in" : "out"] += row.quantity; return result; }, { in: 0, out: 0 });
  return <div className="space-y-4" data-module="inventory"><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    <Metric label="Active products" value={number(inv.activeProducts)} note="Products available in catalogue" icon={Package} href="/admin/products" />
    <Metric label="Available units" value={number(inv.available)} note="On hand less reserved and blocked" icon={CheckCircle2} href="/admin/inventory" tone="green" />
    <Metric label="Reserved units" value={number(inv.reserved)} note="Currently allocated to orders" icon={ShoppingCart} href="/admin/inventory" tone="blue" />
    <Metric label="Active warehouses" value={number(inv.activeWarehouses)} note="Locations with active status" icon={Warehouse} href="/admin/warehouses" tone="amber" />
  </div><div className="grid gap-4 xl:grid-cols-12">
    <Panel title="Stock position" description="Current units · not a financial valuation" className="xl:col-span-7"><Donut data={[{ name: "Available", value: inv.available }, { name: "Reserved", value: inv.reserved }, { name: "Blocked", value: inv.blocked }]} /></Panel>
    <Panel title="Inventory movement" description="Ledger units in the selected reporting period" className="xl:col-span-5"><div className="grid grid-cols-2 gap-3">{[{ label: "Inward units", value: movement.in, color: "bg-emerald-500" }, { label: "Outward units", value: movement.out, color: "bg-rose-700" }].map((item) => <div key={item.label} className="rounded-xl bg-slate-50 p-4"><span className={`mb-3 block h-1 w-8 rounded-full ${item.color}`} /><p className="text-xs text-slate-500">{item.label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{number(item.value)}</p></div>)}</div><div className="mt-4 border-t border-slate-100 pt-4"><p className="text-xs leading-5 text-slate-500">Stock value is not shown because the dashboard has no authoritative inventory cost basis. Product wholesale prices are not treated as inventory cost.</p></div></Panel>
    <Panel title="Low-stock watch" description="Existing product reorder levels · showing returned records" action={<Link href="/admin/inventory" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">Inventory <ArrowRight size={13} /></Link>} className="xl:col-span-6"><DataTable headers={["Product", "Warehouse", "Available", "Reorder"]} empty="No low-stock products were returned." rows={inv.lowStock.map((row) => <tr key={row.id}><td className="px-2 py-3 first:pl-0"><Link href="/admin/products" className="font-medium text-slate-800 hover:text-rose-800">{row.productName}</Link><span className="mt-0.5 block text-[10px] text-slate-400">{row.sku}</span></td><td className="px-2 py-3 text-slate-600">{row.warehouseName}</td><td className="px-2 py-3 font-semibold tabular-nums text-slate-800">{number(row.available)}</td><td className="px-2 py-3 tabular-nums text-slate-500">{number(row.reorderLevel)}</td></tr>)}/></Panel>
    <Panel title="Recent stock movements" description="Recorded stock-ledger activity in the selected period" action={<Link href="/admin/inventory" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">Open inventory <ArrowRight size={13} /></Link>} className="xl:col-span-6"><DataTable headers={["Movement", "Product", "Warehouse", "Qty", "Date"]} empty="No inventory movements in this period." rows={inv.recentMovements.map((row) => <tr key={row.id}><td className="px-2 py-3 first:pl-0 font-medium text-slate-700">{titleCase(row.movementType)}</td><td className="px-2 py-3 text-slate-600">{row.product.name}<span className="block text-[10px] text-slate-400">{row.product.sku}</span></td><td className="px-2 py-3 text-slate-600">{row.warehouse.name}</td><td className="px-2 py-3 tabular-nums text-slate-800">{number(row.quantity)}</td><td className="px-2 py-3 whitespace-nowrap text-slate-500">{shortDate(row.createdAt)}</td></tr>)}/></Panel>
  </div></div>;
}

function CrmDashboard({ data, reducedMotion }: { data: BusinessData; reducedMotion: boolean }) {
  const leadTrend = data.crm.trend.map((point) => ({ date: point.date, first: point.leads, second: point.converted }));
  const pipeline = Object.entries(data.crm.pipeline).map(([stage, count]) => ({ name: titleCase(stage), count })).filter((item) => item.count > 0);
  return <div className="space-y-4" data-module="crm"><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    <Metric label="Active leads" value={number(data.kpis.leads.total)} note="Merged records excluded" icon={ContactRound} href="/admin/leads" />
    <Metric label="New leads" value={number(data.kpis.leads.created)} note="Created in selected period" icon={Activity} href="/admin/leads" tone="blue" change={periodChange(data.kpis.leads.created, data.kpis.leads.previousCreated)} />
    <Metric label="Customers" value={number(data.kpis.customers)} note={`${number(data.kpis.newCustomers)} added in period`} icon={Users} href="/admin/customers" tone="green" />
    <Metric label="Converted lead share" value={`${data.crm.conversionRate.toFixed(1)}%`} note="Share of current active lead base" icon={CheckCircle2} href="/admin/leads" tone="amber" />
  </div><div className="grid gap-4 xl:grid-cols-12">
    <Panel title="Lead activity" description="New leads and lead-to-customer conversions" className="xl:col-span-8">{leadTrend.length ? <ChartFrame label="Area chart comparing new leads and conversions over the selected period"><div className="h-full">{lineChart(leadTrend, "New leads", "Conversions", reducedMotion)}</div></ChartFrame> : <Empty label="No lead activity in the selected period." />}</Panel>
    <Panel title="Current pipeline" description="Active lead records by saved stage" className="xl:col-span-4">{pipeline.length ? <div role="img" aria-label={`Lead pipeline: ${pipeline.map((item) => `${item.name} ${number(item.count)}`).join(", ")}`} className="space-y-4">{pipeline.map((item, index) => { const max = Math.max(...pipeline.map((row) => row.count), 1); return <div key={item.name}><div className="mb-1.5 flex justify-between gap-2 text-xs"><span className="text-slate-600">{item.name}</span><strong className="tabular-nums text-slate-900">{number(item.count)}</strong></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.max(4, item.count / max * 100)}%`, backgroundColor: palette[index % palette.length] }} /></div></div>; })}</div> : <Empty label="No active leads are currently in the pipeline." />}</Panel>
    <Panel title="Follow-ups requiring attention" description="Pending follow-ups due or overdue within the next 14 days" action={<Link href="/admin/leads" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">Open leads <ArrowRight size={13} /></Link>} className="xl:col-span-6">{data.followUps.length ? <ul className="divide-y divide-slate-100">{data.followUps.slice(0, 6).map((item) => <li key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0"><Link href={item.href} className="block truncate text-xs font-semibold text-slate-800 hover:text-rose-800">{item.lead.businessName}</Link><p className="mt-1 truncate text-[11px] text-slate-500">{item.note || item.lead.referenceNumber} · {item.assignee}</p></div><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-medium ${item.overdue ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{item.overdue ? "Overdue" : shortDate(item.dueAt)}</span></li>)}</ul> : <Empty label="No pending follow-ups require attention." />}</Panel>
    <Panel title="Recently added leads" description="Latest leads created in the selected period" action={<Link href="/admin/leads" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">All leads <ArrowRight size={13} /></Link>} className="xl:col-span-6"><DataTable headers={["Business", "Reference", "Stage", "Created"]} empty="No leads were added in this period." rows={data.recent.leads.map((row) => <tr key={row.id}><td className="px-2 py-3 first:pl-0 font-medium text-slate-800">{row.businessName}<span className="block text-[10px] text-slate-400">{row.city}</span></td><td className="px-2 py-3 text-slate-500">{row.referenceNumber}</td><td className="px-2 py-3"><Status value={row.stage} /></td><td className="px-2 py-3 whitespace-nowrap text-slate-500">{shortDate(row.createdAt)}</td></tr>)}/></Panel>
  </div></div>;
}

function SalesDashboard({ data, reducedMotion }: { data: BusinessData; reducedMotion: boolean }) {
  const trend = data.sales.trend.map((point) => ({ date: point.date, amount: point.invoiced }));
  const orderStatuses = Object.entries(data.orders).map(([status, count]) => ({ name: titleCase(status), value: count })).filter((item) => item.value > 0);
  const averageInvoice = data.kpis.invoiced.count ? data.kpis.invoiced.amount / data.kpis.invoiced.count : 0;
  return <div className="space-y-4" data-module="sales"><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    <Metric label="Confirmed orders" value={number(data.kpis.confirmedOrders)} note="Orders in selected period" icon={ShoppingCart} href="/admin/orders" />
    <Metric label="Invoiced" value={money(data.kpis.invoiced.amount)} note={`${number(data.kpis.invoiced.count)} issued invoices in period`} icon={ReceiptText} href="/admin/invoices" tone="blue" change={periodChange(data.kpis.invoiced.amount, data.kpis.invoiced.previousAmount)} />
    <Metric label="Collected" value={money(data.kpis.collected.amount)} note={`${number(data.kpis.collected.count)} recorded payments in period`} icon={CheckCircle2} href="/admin/invoices" tone="green" />
    <Metric label="Outstanding" value={money(data.kpis.outstanding.amount)} note={`${number(data.kpis.outstanding.invoices)} invoices with a balance`} icon={Clock3} href="/admin/invoices" tone="amber" />
  </div><div className="grid gap-4 xl:grid-cols-12">
    <Panel title="Invoice trend" description={`Gross issued invoice value · ${number(data.kpis.creditNotes.count)} credit notes (${money(data.kpis.creditNotes.amount)}) tracked separately`} className="xl:col-span-8">{trend.length ? <ChartFrame label="Area chart of issued invoice amounts by date"><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}><defs><linearGradient id="invoiceArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={brand} stopOpacity={0.18} /><stop offset="95%" stopColor={brand} stopOpacity={0.01} /></linearGradient></defs><CartesianGrid stroke="#eef1f4" vertical={false} /><XAxis dataKey="date" tickFormatter={(value) => shortDate(String(value))} tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} minTickGap={24} /><YAxis tickFormatter={(value) => `₹${new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value))}`} tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={52} /><Tooltip formatter={(value) => preciseMoney(Number(value))} labelFormatter={(label) => shortDate(String(label))} contentStyle={{ borderRadius: 12, borderColor: "#e2e8f0", fontSize: 12 }} /><Area type="monotone" dataKey="amount" name="Invoiced" stroke={brand} fill="url(#invoiceArea)" strokeWidth={2} connectNulls isAnimationActive={!reducedMotion} animationDuration={220} /></AreaChart></ResponsiveContainer></ChartFrame> : <Empty label="No invoices were issued in the selected period." />}</Panel>
    <Panel title="Order status" description="Non-cancelled orders by current status in the selected period" className="xl:col-span-4"><Donut data={orderStatuses} reducedMotion={reducedMotion} /></Panel>
    <Panel title="Recent sales orders" description="Latest non-cancelled orders in the selected period" action={<Link href="/admin/orders" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">All orders <ArrowRight size={13} /></Link>} className="xl:col-span-7"><DataTable headers={["Order", "Customer", "Status", "Date", "Value"]} empty="No sales orders were found in this period." rows={data.recent.orders.map((row) => <tr key={row.id}><td className="px-2 py-3 first:pl-0 font-semibold text-slate-800">{row.orderNumber}</td><td className="px-2 py-3 text-slate-600">{row.customer.businessName}</td><td className="px-2 py-3"><Status value={row.status} /></td><td className="px-2 py-3 whitespace-nowrap text-slate-500">{shortDate(row.orderDate)}</td><td className="px-2 py-3 whitespace-nowrap font-medium tabular-nums text-slate-800">{money(row.totalAmount)}</td></tr>)}/></Panel>
    <Panel title="Recent invoices" description={`Average invoice value ${preciseMoney(averageInvoice)} · amount is not collected revenue`} action={<Link href="/admin/invoices" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">All invoices <ArrowRight size={13} /></Link>} className="xl:col-span-5"><DataTable headers={["Invoice", "Customer", "Status", "Issued", "Total"]} empty="No issued invoices were found in this period." rows={data.recent.invoices.map((row) => <tr key={row.id}><td className="px-2 py-3 first:pl-0 font-semibold text-slate-800">{row.invoiceNumber || "Invoice"}</td><td className="max-w-[130px] truncate px-2 py-3 text-slate-600">{row.customer.businessName}</td><td className="px-2 py-3"><Status value={row.status} /></td><td className="px-2 py-3 whitespace-nowrap text-slate-500">{shortDate(row.issuedAt)}</td><td className="px-2 py-3 whitespace-nowrap font-medium tabular-nums text-slate-800">{money(row.grandTotal)}</td></tr>)}/></Panel>
    <Panel title="Dispatches to watch" description={`${number(data.dispatches.open)} confirmed dispatches are not yet delivered · recent created records shown`} action={<Link href="/admin/warehouse/orders" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">Warehouse operations <ArrowRight size={13} /></Link>} className="xl:col-span-12"><DataTable headers={["Dispatch", "Order", "Customer", "Warehouse", "Delivery", "Created"]} empty="No dispatches were created in this period." rows={data.dispatches.recent.map((row) => <tr key={row.id}><td className="px-2 py-3 first:pl-0 font-semibold text-slate-800">{row.reference}</td><td className="px-2 py-3 text-slate-600">{row.salesOrder.orderNumber}</td><td className="px-2 py-3 text-slate-600">{row.salesOrder.customer.businessName}</td><td className="px-2 py-3 text-slate-600">{row.warehouse.name}</td><td className="px-2 py-3"><Status value={row.deliveryStatus} /></td><td className="px-2 py-3 whitespace-nowrap text-slate-500">{shortDate(row.createdAt)}</td></tr>)}/></Panel>
    <Panel title="Top invoiced products" description="Net invoice item value after issued credit-note quantities and amounts" className="xl:col-span-12"><DataTable headers={["Product", "SKU", "Qty invoiced", "Net item value"]} empty="No invoiced product lines were found in this period." rows={data.sales.topProducts.map((row) => <tr key={`${row.sku}-${row.name}`}><td className="px-2 py-3 first:pl-0 font-medium text-slate-800">{row.name}</td><td className="px-2 py-3 text-slate-500">{row.sku}</td><td className="px-2 py-3 tabular-nums text-slate-700">{number(row.quantity)}</td><td className="px-2 py-3 tabular-nums font-semibold text-slate-800">{money(row.amount)}</td></tr>)}/></Panel>
  </div></div>;
}

function HrmsDashboard({ data }: { data: HrmsData }) {
  const today = data.today;
  const payroll = data.payroll;
  const payrollItems = payroll ? [
    { name: "Calculated net", value: payroll.calculatedNet },
    { name: "Finalised payable", value: payroll.finalisedPayable },
    { name: "Effective paid", value: payroll.effectivePaid },
    { name: "Outstanding", value: payroll.outstanding },
  ] : [];
  return <div className="space-y-4" data-module="hrms"><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    <Metric label="Active employees" value={number(data.stats.active)} note={`${number(data.stats.total)} non-archived employees`} icon={Users} href="/admin/hrms/employees" />
    <Metric label="Present today" value={number(today.present)} note="Effective attendance records" icon={CheckCircle2} href="/admin/hrms/attendance" tone="green" />
    <Metric label="On approved leave" value={number(today.onLeave)} note="Approved leave contributions for today" icon={CalendarDays} href="/admin/hrms/leave" tone="blue" />
    <Metric label="Pending leave" value={number(today.pendingLeave)} note="Applications requiring review" icon={Clock3} href="/admin/hrms/leave" tone="amber" />
  </div><div className="grid gap-4 xl:grid-cols-12">
    <Panel title="Today’s attendance snapshot" description={`${shortDate(`${today.date}T12:00:00+05:30`)} · current employee records; absences are not inferred before an approved cutoff`} className="xl:col-span-5"><div className="grid grid-cols-2 gap-3">{[{ label: "Present", value: today.present, tone: "text-emerald-700 bg-emerald-50" }, { label: "Late arrivals", value: today.late, tone: "text-amber-700 bg-amber-50" }, { label: "On leave", value: today.onLeave, tone: "text-blue-700 bg-blue-50" }, { label: "Pending corrections", value: today.pendingCorrections, tone: "text-rose-800 bg-rose-50" }].map((item) => <div key={item.label} className="rounded-xl border border-slate-100 bg-slate-50/80 p-3"><span className={`inline-flex rounded-lg px-2 py-1 text-[10px] font-semibold ${item.tone}`}>{item.label}</span><p className="mt-2 text-xl font-semibold tabular-nums text-slate-900">{number(item.value)}</p></div>)}</div><p className="mt-3 text-[11px] leading-5 text-slate-500">Late arrivals are included in present attendance. Employees without a record are not labelled absent by this overview.</p></Panel>
    <Panel title="Payroll overview" description={payroll ? `${payroll.month} · existing preparation: ${titleCase(payroll.status)}` : "No payroll preparation exists for the current month"} action={<Link href="/admin/payroll" className="inline-flex items-center gap-1 text-xs font-medium text-rose-800">Payroll <ArrowRight size={13} /></Link>} className="xl:col-span-7">{payroll ? <><div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{[{ label: "Eligible", value: payroll.employeesIncluded }, { label: "Calculated", value: payroll.calculatedEmployees }, { label: "Exceptions", value: payroll.exceptions }, { label: "Additional deductions", value: money(payroll.deductions) }].map((item) => <div key={item.label} className="rounded-xl bg-slate-50 p-3"><p className="text-[10px] text-slate-500">{item.label}</p><p className="mt-1 truncate text-sm font-semibold tabular-nums text-slate-900">{typeof item.value === "number" ? number(item.value) : item.value}</p></div>)}</div><ChartFrame label="Bar chart of existing payroll calculated, finalised, paid and outstanding amounts in Indian rupees"><ResponsiveContainer width="100%" height="100%"><BarChart data={payrollItems} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}><CartesianGrid stroke="#eef1f4" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 10, fill: "#64748b" }} axisLine={false} tickLine={false} interval={0} /><YAxis tickFormatter={(value) => `₹${new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(Number(value))}`} tick={{ fontSize: 10, fill: "#94a3b8" }} axisLine={false} tickLine={false} width={54} /><Tooltip formatter={(value) => preciseMoney(Number(value))} contentStyle={{ borderRadius: 12, borderColor: "#e2e8f0", fontSize: 12 }} /><Bar dataKey="value" name="Amount" fill={brand} radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} /></BarChart></ResponsiveContainer></ChartFrame><p className="mt-2 text-[11px] text-slate-500">Existing preparation totals only. Opening this dashboard does not prepare, calculate, approve or finalise payroll.</p></> : <Empty label="Payroll will appear after an authorized preparation exists. This dashboard does not create one." />}</Panel>
    <Panel title="Workforce setup" description="Current structure and lifecycle queues" className="xl:col-span-6"><div className="grid grid-cols-2 gap-3">{[{ label: "Onboarding", value: data.stats.onboarding, href: "/admin/hrms/employees" }, { label: "Departments", value: data.stats.departments, href: "/admin/hrms/departments" }, { label: "Designations", value: data.stats.designations, href: "/admin/hrms/designations" }, { label: "Pending exits", value: data.stats.pendingExits, href: "/admin/hrms/employees" }].map((item) => <Link key={item.label} href={item.href} className="rounded-xl border border-slate-100 p-4 transition hover:border-rose-200 hover:bg-rose-50/30"><p className="text-xs text-slate-500">{item.label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{number(item.value)}</p></Link>)}</div></Panel>
    <Panel title="Policy-aware reporting" description="Attendance values follow the existing HRMS dashboard service" className="xl:col-span-6"><div className="flex gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-rose-50 text-rose-800"><Activity size={17} /></span><div><p className="text-sm font-semibold text-slate-800">Automatic checkout remains system-managed</p><p className="mt-1 text-xs leading-5 text-slate-500">The dashboard reads effective attendance counts and does not trigger attendance reconciliation, infer overtime, calculate early deductions or modify attendance. Late arrivals are a subset of present employees.</p><Link href="/admin/hrms/attendance" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-rose-800">Open attendance <ArrowRight size={13} /></Link></div></div></Panel>
  </div></div>;
}

export default function AdminDashboard({ adminName }: { adminName: string }) {
  const [tab, setTab] = useState<TabId>("inventory");
  const [preset, setPreset] = useState("30d");
  const [custom, setCustom] = useState(() => rangeFor("30d"));
  const range = useMemo(() => preset === "custom" ? custom : rangeFor(preset), [preset, custom]);
  const [business, setBusiness] = useState<BusinessData | null>(null);
  const [businessLoading, setBusinessLoading] = useState(true);
  const [businessError, setBusinessError] = useState(false);
  const [hrms, setHrms] = useState<HrmsData | null>(null);
  const [hrmsLoading, setHrmsLoading] = useState(false);
  const [hrmsError, setHrmsError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => { const query = window.matchMedia("(prefers-reduced-motion: reduce)"); const update = () => setReducedMotion(query.matches); update(); query.addEventListener("change", update); return () => query.removeEventListener("change", update); }, []);
  const loadBusiness = useCallback(async () => {
    if (!range.from || !range.to || range.from > range.to) { setBusinessError(true); return; }
    setBusinessLoading(true); setBusinessError(false);
    try { const result = await api.get<BusinessData>(`/api/admin/dashboard?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`); setBusiness(result.data); setUpdatedAt(new Date()); }
    catch (reason: unknown) { setBusinessError(true); const message = typeof reason === "object" && reason !== null && "response" in reason ? (reason as { response?: { data?: { error?: string } } }).response?.data?.error : undefined; toast.error(message || "Business overview could not be loaded."); }
    finally { setBusinessLoading(false); }
  }, [range.from, range.to]);
  const loadHrms = useCallback(async () => {
    setHrmsLoading(true); setHrmsError(false);
    try { const result = await api.get<HrmsData>("/api/hrms/dashboard"); setHrms(result.data); setUpdatedAt(new Date()); }
    catch (reason: unknown) { setHrmsError(true); const message = typeof reason === "object" && reason !== null && "response" in reason ? (reason as { response?: { data?: { error?: string } } }).response?.data?.error : undefined; toast.error(message || "HRMS overview could not be loaded."); }
    finally { setHrmsLoading(false); }
  }, []);
  useEffect(() => { void loadBusiness(); }, [loadBusiness]);

  function selectTab(next: TabId) { setTab(next); if (next === "hrms" && !hrms && !hrmsLoading) void loadHrms(); }
  function handleTabKey(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    let target = index;
    if (event.key === "ArrowRight") target = (index + 1) % tabDefinitions.length;
    else if (event.key === "ArrowLeft") target = (index - 1 + tabDefinitions.length) % tabDefinitions.length;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = tabDefinitions.length - 1;
    else return;
    event.preventDefault(); const next = tabDefinitions[target].id; tabRefs.current[target]?.focus(); selectTab(next);
  }
  function refreshCurrent() { if (tab === "hrms") void loadHrms(); else void loadBusiness(); }

  const nowLabel = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date());
  const dateLabel = `${shortDate(`${range.from}T12:00:00+05:30`)} – ${shortDate(`${range.to}T12:00:00+05:30`)}`;
  const activeLoading = tab === "hrms" ? hrmsLoading : businessLoading;

  return <main className="mx-auto max-w-[1600px] space-y-5 pb-8">
    <header className="rounded-2xl border border-slate-200 bg-white px-4 py-5 shadow-[0_2px_12px_rgba(15,23,42,.035)] sm:px-6 sm:py-6"><div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center"><div className="min-w-0"><div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[.16em] text-rose-800"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Super Admin overview</div><h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">Business Overview</h1><p className="mt-1 text-sm text-slate-500">Monitor performance, operations and workforce from one place, {adminName}.</p></div><div className="flex flex-wrap items-center gap-2">
      {tab !== "hrms" && <><label className="relative"><span className="sr-only">Reporting period</span><select value={preset} onChange={(event) => { setPreset(event.target.value); if (event.target.value !== "custom") setCustom(rangeFor(event.target.value)); }} className="h-10 min-w-[142px] appearance-none rounded-lg border border-slate-200 bg-white pl-3 pr-8 text-xs font-medium text-slate-700 outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="month">This month</option><option value="lastMonth">Last month</option><option value="year">This year</option><option value="custom">Custom range</option></select><ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-3.5 text-slate-400" /></label>{preset === "custom" && <div className="flex items-center gap-1.5"><input aria-label="Start date" type="date" value={custom.from} max={custom.to || todayKey()} onChange={(event) => setCustom((current) => ({ ...current, from: event.target.value }))} className="h-10 w-[125px] rounded-lg border border-slate-200 px-2 text-xs text-slate-700 focus-visible:ring-2 focus-visible:ring-rose-300" /><span className="text-slate-400">–</span><input aria-label="End date" type="date" value={custom.to} min={custom.from} max={todayKey()} onChange={(event) => setCustom((current) => ({ ...current, to: event.target.value }))} className="h-10 w-[125px] rounded-lg border border-slate-200 px-2 text-xs text-slate-700 focus-visible:ring-2 focus-visible:ring-rose-300" /></div>}</>}
      <button type="button" onClick={refreshCurrent} disabled={activeLoading} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-rose-200 hover:text-rose-800 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"><RefreshCw size={14} className={activeLoading ? "animate-spin motion-reduce:animate-none" : ""} /> <span className="hidden sm:inline">Refresh</span></button>
    </div></div><div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500"><span className="inline-flex items-center gap-1.5"><CalendarDays size={13} />{tab === "hrms" ? nowLabel : dateLabel}</span>{updatedAt && <span>Updated {new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(updatedAt)}</span>}</div></header>
    {business?.isDemoData && tab === "sales" && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">The company profile is marked Demo/Test. Treat these financial figures as test data.</div>}
    <nav aria-label="Business modules" role="tablist" className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-[0_2px_10px_rgba(15,23,42,.025)] scrollbar-thin">
      {tabDefinitions.map((item, index) => { const Icon = item.icon; const selected = tab === item.id; return <button key={item.id} ref={(element) => { tabRefs.current[index] = element; }} type="button" role="tab" id={`business-tab-${item.id}`} aria-selected={selected} aria-controls="business-panel" tabIndex={selected ? 0 : -1} onClick={() => selectTab(item.id)} onKeyDown={(event) => handleTabKey(event, index)} className={`relative inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-3 text-xs font-semibold outline-none transition duration-200 motion-reduce:transition-none sm:px-4 ${selected ? "bg-rose-50 text-rose-900" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"} focus-visible:ring-2 focus-visible:ring-rose-300`}>{selected && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[#9D174D]" />}<Icon size={16} strokeWidth={1.9} /><span>{item.label}</span></button>; })}
    </nav>
    {tab !== "hrms" && <p className="px-1 text-[11px] text-slate-500">The selected range applies to dated activity and transactions. Inventory balances are current; HRMS attendance is for today.</p>}
    {tab === "hrms" && hrmsError && hrms && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">The latest HRMS refresh failed; previously loaded values are still shown.<button type="button" onClick={() => void loadHrms()} className="font-semibold underline underline-offset-2">Retry</button></div>}
    {tab !== "hrms" && businessError && business && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">The latest overview refresh failed; previously loaded values are still shown.<button type="button" onClick={() => void loadBusiness()} className="font-semibold underline underline-offset-2">Retry</button></div>}
    <section role="tabpanel" id="business-panel" aria-labelledby={`business-tab-${tab}`} tabIndex={0} className="min-w-0 outline-none">
      {tab === "hrms" ? hrmsLoading && !hrms ? <SkeletonModule /> : hrmsError && !hrms ? <ErrorPanel onRetry={() => void loadHrms()} /> : hrms ? <HrmsDashboard data={hrms} /> : <SkeletonModule /> : businessLoading && !business ? <SkeletonModule /> : businessError && !business ? <ErrorPanel onRetry={() => void loadBusiness()} /> : business ? tab === "inventory" ? <InventoryDashboard data={business} /> : tab === "crm" ? <CrmDashboard data={business} reducedMotion={reducedMotion} /> : <SalesDashboard data={business} reducedMotion={reducedMotion} /> : <SkeletonModule />}
    </section>
  </main>;
}
