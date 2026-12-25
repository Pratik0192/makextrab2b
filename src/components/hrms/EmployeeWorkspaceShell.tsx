"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  LogOut,
  Users,
  ListChecks,
  Archive,
  ShoppingBag,
  Warehouse,
} from "lucide-react";
import { useState } from "react";
import api from "@/lib/axios";
import type { AuthenticatedUser } from "@/types/auth";
import { toast } from "sonner";

export default function EmployeeWorkspaceShell({
  user,
  children,
  payrollPaymentAccess = false,
}: {
  user: AuthenticatedUser;
  children: React.ReactNode;
  payrollPaymentAccess?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const links = [
    // { href: "/employee/dashboard", label: "Employee dashboard", icon: LayoutDashboard },
    { href: "/employee/hrms", label: "My HRMS & attendance", icon: Users },
    ...(user.role === "SUPER_ADMIN"
      ? [{ href: "/admin/hrms", label: "HRMS administration", icon: Users }]
      : []),
    ...(payrollPaymentAccess
      ? [{ href: "/employee/hrms/payroll-payments", label: "Payroll payments", icon: ListChecks }]
      : []),
    ...(user.role !== "CUSTOMER"
      ? [{ href: "/employee/hrms/payslips", label: "My payslips", icon: ListChecks }]
      : []),
    ...(user.role === "SALES_EXECUTIVE"
      ? [
          { href: "/sales", label: "Sales dashboard", icon: LayoutDashboard },
          { href: "/sales/leads", label: "My Leads", icon: ListChecks },
          { href: "/sales/leads/lost", label: "My Lost Leads", icon: Archive },
          { href: "/sales/customers", label: "My Customers", icon: Archive },
          { href: "/sales/orders", label: "My Orders", icon: ShoppingBag },
          {
            href: "/sales/warehouse/orders",
            label: "Warehouse & Dispatch",
            icon: Warehouse,
          },
        ]
      : []),
  ];
  async function logout() {
    setBusy(true);
    try {
      await api.post("/api/auth/logout");
      router.replace("/");
      router.refresh();
    } catch {
      setBusy(false);
      toast.error("Logout failed. Please try again.");
    }
  }
  return (
    <div className="min-h-screen bg-[#f6f5f3] text-slate-900">
      <aside className="fixed inset-y-0 left-0 hidden w-[260px] flex-col border-r bg-white lg:flex">
        <div className="border-b px-6 py-5">
          <Link
            href="/employee/dashboard"
            className="text-[13px] font-bold tracking-[.15em] text-[#572b30]"
          >
            MAKEXTRA WHOLESALE
          </Link>
          <p className="mt-1 text-[10px] text-slate-400">Employee Workspace</p>
        </div>
        <nav
          aria-label="Employee navigation"
          className="flex-1 space-y-1 overflow-y-auto p-3"
        >
          {links.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded px-3 py-2.5 text-sm ${pathname === href || (href !== "/employee/dashboard" && pathname.startsWith(`${href}/`)) ? "bg-[#f5eaea] text-[#9D174D]" : "text-slate-600 hover:bg-slate-50"}`}
            >
              <Icon size={17} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="border-t p-4">
          <p className="truncate text-xs font-medium">
            {user.firstName} {user.lastName}
          </p>
          <p className="truncate text-[10px] text-slate-500">{user.email}</p>
          <button
            onClick={() => void logout()}
            disabled={busy}
            className="mt-3 flex w-full items-center gap-2 rounded px-3 py-2 text-xs text-slate-600 hover:bg-rose-50"
          >
            <LogOut size={15} />
            {busy ? "Signing out…" : "Log out"}
          </button>
        </div>
      </aside>
      <div className="lg:pl-[260px]">
        <header className="sticky top-0 z-10 flex h-[68px] items-center justify-between border-b bg-white px-5">
          <div>
            <p className="text-[10px] text-slate-400">
              Makextra Wholesale / Employee workspace
            </p>
            <h1 className="text-sm font-semibold">
              {pathname.startsWith("/sales")
                ? "Sales workspace"
                : pathname === "/employee/dashboard"
                  ? "Employee dashboard"
                  : pathname.startsWith("/employee/hrms/payslips")
                    ? "My payslips"
                  : "My HRMS & attendance"}
            </h1>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium">
              {user.firstName} {user.lastName}
            </p>
            <span className="text-[10px] uppercase tracking-wider text-[#9D174D]">
              {user.role.replaceAll("_", " ")}
            </span>
          </div>
        </header>
        <main className="min-h-[calc(100vh-68px)] p-4 sm:p-7">{children}</main>
      </div>
    </div>
  );
}
