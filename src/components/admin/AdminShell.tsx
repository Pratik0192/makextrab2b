"use client";

import {
  Activity,
  Archive,
  ArrowDownToLine,
  BarChart3,
  BriefcaseBusiness,
  Boxes,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Clock,
  FileClock,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Package,
  Receipt,
  FileMinus2,
  Settings,
  ShoppingBag,
  ShoppingCart,
  ScanFace,
  ShieldCheck,
  Store,
  UserPlus,
  UserRound,
  Users,
  Wallet,
  X,
  KeyRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import api from "@/lib/axios";
import type { AuthenticatedUser } from "@/types/auth";
import { toast } from "sonner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type NavigationItem = { label: string; href: string; icon: LucideIcon; activeWhen?: { searchParam: string; value: string } };
type NavigationGroup = { label: string; items: NavigationItem[] };

const navigation: NavigationGroup[] = [
  {
    label: "Overview",
    items: [{ label: "Dashboard", href: "/admin", icon: LayoutDashboard }],
  },
  {
    label: "Customer & Sales",
    items: [
      { label: "Leads", href: "/admin/leads", icon: Users },
      { label: "Lost Leads", href: "/admin/leads/lost", icon: FileClock },
      {
        label: "Sales Executives",
        href: "/admin/sales-executives",
        icon: UserRound,
      },
      { label: "Customers", href: "/admin/customers", icon: UserRound },
      { label: "Sales Orders", href: "/admin/orders", icon: ShoppingCart },
      {
        label: "Warehouse & Dispatch",
        href: "/admin/warehouse/orders",
        icon: Boxes,
      },
    ],
  },
  {
    label: "Catalogue & Inventory",
    items: [
      { label: "Products", href: "/admin/products", icon: Package },
      { label: "Categories", href: "/admin/categories", icon: Boxes },
      { label: "Collections", href: "/admin/collections", icon: Archive },
      { label: "Inventory", href: "/admin/inventory", icon: ClipboardList },
      { label: "Warehouses", href: "/admin/warehouse", icon: Building2 },
    ],
  },
  {
    label: "Purchasing & Billing",
    items: [
      { label: "Suppliers", href: "/admin/suppliers", icon: Store },
      {
        label: "Purchase Orders",
        href: "/admin/purchase-orders",
        icon: ShoppingBag,
      },
      {
        label: "Goods Receipt",
        href: "/admin/goods-receipt",
        icon: ArrowDownToLine,
      },
      { label: "Invoices", href: "/admin/invoices", icon: Receipt },
      { label: "Credit Notes", href: "/admin/credit-notes", icon: FileMinus2 },
      { label: "Payments", href: "/admin/payments", icon: CreditCard },
    ],
  },
  {
    label: "Human Resources (HRMS)",
    items: [
      { label: "HRMS Dashboard", href: "/admin/hrms", icon: LayoutDashboard },
      { label: "Employees", href: "/admin/hrms/employees", icon: Users },
      { label: "Departments", href: "/admin/hrms/departments", icon: Building2 },
      { label: "Designations", href: "/admin/hrms/designations", icon: BriefcaseBusiness },
      { label: "Face Enrollments", href: "/admin/hrms/face-enrollments", icon: ScanFace },
      { label: "Shifts", href: "/admin/hrms/shifts", icon: Clock },
      { label: "Attendance", href: "/admin/hrms/attendance", icon: CalendarCheck },
      { label: "Leave Management", href: "/admin/hrms/leave", icon: CalendarDays },
      { label: "Payroll", href: "/admin/payroll", icon: Wallet },
      { label: "HRMS Reports", href: "/admin/hrms/reports", icon: ChartNoAxesCombined },
      { label: "Settings & Audit", href: "/admin/hrms/settings", icon: ShieldCheck },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "POS", href: "/admin/pos", icon: Store },
    ],
  },
  {
    label: "Finance & Analytics",
    items: [
      { label: "Expenses", href: "/admin/expenses", icon: CreditCard },
      { label: "Finance", href: "/admin/finance", icon: BarChart3 },
      { label: "Reports", href: "/admin/reports", icon: ChartNoAxesCombined },
    ],
  },
  {
    label: "Administration",
    items: [
      { label: "Users & Access", href: "/admin/users-access", icon: UserRound },
    ],
  },
  {
    label: "Company Settings",
    items: [
      {
        label: "Password Manager",
        href: "/admin/settings/password",
        icon: KeyRound,
      },
      {
        label: "Company Profile",
        href: "/admin/settings/company",
        icon: Building2,
      },
      {
        label: "GST Configuration",
        href: "/admin/settings/gst",
        icon: Settings,
      },
      {
        label: "HSN / SAC Master",
        href: "/admin/settings/hsn",
        icon: Settings,
      },
      {
        label: "Product Tax Mapping",
        href: "/admin/settings/product-tax",
        icon: Package,
      },
      {
        label: "Financial Year & Numbering",
        href: "/admin/settings/financial-year",
        icon: CalendarDays,
      },
      {
        label: "Charges & Rounding",
        href: "/admin/settings/charges",
        icon: Settings,
      },
      { label: "Audit Logs", href: "/admin/audit-logs", icon: Activity },
    ],
  },
];

function titleForPath(pathname: string, onboarding: boolean): string {
  if (onboarding && pathname === "/admin/hrms/employees") return "Onboarding";
  const items = navigation
    .flatMap((group) => group.items)
    .filter(
      (entry) =>
        entry.href === pathname ||
        (entry.href !== "/admin" && pathname.startsWith(`${entry.href}/`)),
    );
  return (
    items.sort((a, b) => b.href.length - a.href.length)[0]?.label ?? "Dashboard"
  );
}

function Navigation({
  onNavigate,
  role,
  collapsed = false,
}: {
  onNavigate?: () => void;
  role: AuthenticatedUser["role"];
  collapsed?: boolean;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const groups =
    role === "SALES_EXECUTIVE"
      ? [
          {
            label: "Customer & Sales",
            items: [
              { label: "Leads", href: "/admin/leads", icon: Users },
              {
                label: "Lost Leads",
                href: "/admin/leads/lost",
                icon: FileClock,
              },
              {
                label: "My Customers",
                href: "/sales/customers",
                icon: UserRound,
              },
              { label: "My Orders", href: "/sales/orders", icon: ShoppingCart },
            ],
          },
        ]
      : navigation;
  const activeHref = groups
    .flatMap((group) => group.items)
    .filter(
      (item) => item.activeWhen
        ? pathname === item.href.split("?")[0] && searchParams.get(item.activeWhen.searchParam) === item.activeWhen.value
        : (pathname === item.href.split("?")[0] ||
          (item.href.split("?")[0] !== "/admin" && pathname.startsWith(`${item.href.split("?")[0]}/`))) &&
          !(pathname === "/admin/hrms/employees" && searchParams.get("status") === "ONBOARDING"),
    )
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Administration navigation" className={`${collapsed ? "space-y-2 px-2 pb-4" : "space-y-6 px-3 pb-5"}`}>
      {groups.map((group) => (
        <div key={group.label} className={collapsed ? "border-t border-slate-100 pt-3 first:border-t-0 first:pt-0" : ""}>
          <h2 className={`overflow-hidden whitespace-nowrap text-[10px] font-semibold uppercase tracking-[.17em] text-slate-600 transition-[height,margin,opacity] duration-[250ms] ease-in-out motion-reduce:transition-none ${collapsed ? "mb-0 h-0 opacity-0" : "mb-2 h-3 px-3 opacity-100"}`}>
            {group.label}
          </h2>
          <ul className={collapsed ? "space-y-1" : "space-y-1"}>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeHref === item.href;
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-label={collapsed ? item.label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex h-10 items-center rounded-md text-[13px] transition-colors duration-200 ease-in-out motion-reduce:transition-none ${collapsed ? "mx-auto w-10 justify-center px-0" : "gap-3 px-3"} ${active ? "bg-[#e3e1e6] font-medium text-pink-700" : "text-slate-500 hover:bg-[#e3e1e6] hover:text-pink-700"}`}
                >
                  <Icon className="shrink-0" size={17} strokeWidth={1.8} />
                  <span className={`overflow-hidden whitespace-nowrap transition-[opacity,max-width] duration-200 ease-in-out motion-reduce:transition-none ${collapsed ? "pointer-events-none max-w-0 opacity-0" : "max-w-48 opacity-100"}`}>
                    {item.label}
                  </span>
                  {active && !collapsed && <ChevronRight className="ml-auto shrink-0" size={14} />}
                </Link>
              );
              return (
                <li key={item.href}>
                  {collapsed ? <Tooltip><TooltipTrigger asChild>{link}</TooltipTrigger><TooltipContent side="right" align="center" sideOffset={9} className="z-[80] border border-[#9D174D] bg-[#9D174D] px-3 py-2 text-xs font-medium text-white shadow-lg">{item.label}</TooltipContent></Tooltip> : link}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export default function AdminShell({
  user,
  children,
}: {
  user: AuthenticatedUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarPreferenceLoaded, setSidebarPreferenceLoaded] = useState(false);
  const pageTitle = useMemo(() => titleForPath(pathname, searchParams.get("status") === "ONBOARDING"), [pathname, searchParams]);

  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem("makextra-admin-sidebar-collapsed") === "true");
    } catch {
      setSidebarCollapsed(false);
    } finally {
      setSidebarPreferenceLoaded(true);
    }
  }, []);
  useEffect(() => {
    if (!sidebarPreferenceLoaded) return;
    try {
      window.localStorage.setItem("makextra-admin-sidebar-collapsed", String(sidebarCollapsed));
    } catch {
      // Sidebar state remains usable when browser storage is unavailable.
    }
  }, [sidebarCollapsed, sidebarPreferenceLoaded]);

  async function logout() {
    setLoggingOut(true);
    try {
      await api.post("/api/auth/logout");
      router.replace("/");
      router.refresh();
    } catch {
      setLoggingOut(false);
      toast.error("Logout failed. Please try again.");
    }
  }

  const renderSidebar = (collapsed: boolean, mobile = false) => (
    <TooltipProvider delayDuration={140} skipDelayDuration={100}>
      <div className={`flex h-[78px] shrink-0 items-center border-b border-[#D9A3BA] transition-[padding] duration-300 ease-in-out motion-reduce:transition-none ${collapsed ? "justify-center px-2" : "justify-between gap-2 px-4"}`}>
        <div className={`min-w-0 overflow-hidden transition-[max-width,opacity] duration-[250ms] ease-in-out motion-reduce:transition-none ${collapsed ? "max-w-0 opacity-0" : "max-w-[190px] opacity-100"}`} aria-hidden={collapsed}>
          <Link href={user.role === "SALES_EXECUTIVE" ? "/admin/leads" : "/admin"} tabIndex={collapsed ? -1 : undefined} className="block whitespace-nowrap text-[12px] font-bold tracking-[.13em] text-pink-600">MAKEXTRA WHOLESALE</Link>
          <p className="mt-1 whitespace-nowrap text-[10px] tracking-wide text-slate-400">Business Management System</p>
        </div>
        {!mobile && <Tooltip><TooltipTrigger asChild><button type="button" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onClick={() => setSidebarCollapsed((current) => !current)} className="grid size-9 shrink-0 place-items-center rounded-md text-slate-500 transition hover:bg-rose-50 hover:text-[#9D174D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30">{collapsed ? <PanelLeftOpen size={18}/> : <PanelLeftClose size={18}/>}</button></TooltipTrigger><TooltipContent side="right" sideOffset={9} className="z-[80] bg-slate-900 text-white">{collapsed ? "Expand sidebar" : "Collapse sidebar"}</TooltipContent></Tooltip>}
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto no-scrollbar overscroll-contain transition-[padding] duration-300 ease-in-out motion-reduce:transition-none ${collapsed ? "pt-4" : "pt-5"}`}>
        <Navigation role={user.role} onNavigate={mobile ? () => setMobileOpen(false) : undefined} collapsed={collapsed}/>
      </div>
      <div className={`shrink-0 border-t border-[#D9A3BA] transition-[padding] duration-300 ease-in-out motion-reduce:transition-none ${collapsed ? "px-2 py-3" : "p-4"}`}>
        <div className={`mb-3 flex items-center overflow-hidden transition-[gap,padding] duration-300 ease-in-out motion-reduce:transition-none ${collapsed ? "justify-center" : "gap-3 px-2"}`}>
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <div tabIndex={0} aria-label={`${user.firstName} ${user.lastName}, ${user.email}`} className="grid h-9 w-9 shrink-0 cursor-default place-items-center rounded-full bg-[#9D174D] text-sm font-semibold text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/40">
                  {user.firstName.slice(0, 1).toUpperCase()}
                </div>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={9} className="z-[80] bg-slate-900 text-white">
                <span className="font-semibold">{user.firstName} {user.lastName}</span>
                <span className="mt-0.5 block text-slate-300">{user.email}</span>
              </TooltipContent>
            </Tooltip>
          ) : (
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#9D174D] text-sm font-semibold text-gray-100">
              {user.firstName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div aria-hidden={collapsed} className={`min-w-0 overflow-hidden transition-[max-width,opacity] duration-[250ms] ease-in-out motion-reduce:transition-none ${collapsed ? "max-w-0 opacity-0" : "max-w-[190px] opacity-100"}`}>
            <p className="truncate text-xs font-medium text-slate-600">{user.firstName} {user.lastName}</p>
            <p className="truncate text-[10px] text-slate-600">{user.email}</p>
          </div>
        </div>
        {collapsed ? <Tooltip><TooltipTrigger asChild><button type="button" aria-label={loggingOut ? "Signing out" : "Log out"} onClick={logout} disabled={loggingOut} className="mx-auto grid size-9 place-items-center rounded-md text-slate-600 transition hover:bg-[#9D174D] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9D174D]/30 disabled:opacity-50"><LogOut size={16}/></button></TooltipTrigger><TooltipContent side="right" sideOffset={9} className="z-[80] bg-slate-900 text-white">{loggingOut ? "Signing out…" : "Log out"}</TooltipContent></Tooltip> : <button type="button" onClick={logout} disabled={loggingOut} className="flex w-full items-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-[#9D174D] hover:text-gray-100 disabled:opacity-50"><LogOut size={16}/>{loggingOut ? "Signing out…" : "Log out"}</button>}
      </div>
    </TooltipProvider>
  );

  return (
    <div className="min-h-screen bg-[#f2f1f4] text-slate-900">
      <aside className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-[#D9A3BA] bg-[#fff] transition-[width] duration-300 ease-in-out motion-reduce:transition-none lg:flex ${sidebarCollapsed ? "w-[72px]" : "w-[268px]"}`}>
        {renderSidebar(sidebarCollapsed)}
      </aside>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/35 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Mobile administration menu"
        inert={!mobileOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(88vw,320px)] flex-col border-r border-[#3e3f47] bg-[#2c2e35] shadow-xl transition-transform lg:hidden ${mobileOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setMobileOpen(false)}
          className="absolute right-4 top-5 z-10 rounded p-1 text-slate-500"
        >
          <X size={20} />
        </button>
        {renderSidebar(false, true)}
      </aside>
      <div className={`min-h-screen min-w-0 transition-[margin] duration-300 ease-in-out motion-reduce:transition-none ${sidebarCollapsed ? "lg:ml-[72px]" : "lg:ml-[268px]"}`}>
        <header className="sticky top-0 z-20 flex h-[79px] items-center justify-between border-b border-[#D9A3BA] bg-[#fff] px-4 backdrop-blur sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-2 text-slate-400 hover:bg-[#1F1F23] lg:hidden"
            >
              <Menu size={19} />
            </button>
            <div>
              <p className="text-[10px] text-slate-500">
                MAKEXTRA Wholesale <span className="px-1">/</span> Administration
              </p>
              <h1 className="truncate text-[15px] font-semibold text-slate-600">
                {pageTitle}
              </h1>
            </div>
          </div>
          <div className="ml-3 flex shrink-0 items-center gap-3">
            <span className="hidden rounded-full border border-[#9D174D] bg-[#9D174D] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#fff] sm:inline-flex">
              {user.role === "SUPER_ADMIN" ? "Super Admin" : "Sales Executive"}
            </span>
            <div className="hidden text-right md:block">
              <p className="text-xs font-medium text-slate-600">
                {user.firstName} {user.lastName}
              </p>
              <p className="text-[10px] text-slate-500">{user.email}</p>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-full bg-[#1F1F23] text-sm font-semibold text-pink-700 sm:hidden">
              {user.firstName.slice(0, 1).toUpperCase()}
            </div>
            <button
              type="button"
              onClick={logout}
              disabled={loggingOut}
              className="hidden items-center gap-1.5 rounded-full border border-[#F0DCE5] px-3 py-2 text-[11px] font-medium text-slate-600 transition hover:border-[#D9A3BA] sm:flex disabled:opacity-50"
            >
              <LogOut size={14} />
              {loggingOut ? "Signing out…" : "Log out"}
            </button>
          </div>
        </header>
        <main className="min-h-[calc(100vh-68px)] p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
