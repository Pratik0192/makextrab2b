import { redirect } from "next/navigation";
import type { Metadata, Viewport } from "next";
import { getCurrentUser } from "@/lib/auth";
import SelfService from "@/app/employee/hrms/SelfService";
export const metadata: Metadata = {
  title: "Employee workspace · Makextra",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Makextra", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#572b30" };
export default async function EmployeeHrmsPage() { const user = await getCurrentUser(); if (!user || user.role === "CUSTOMER") redirect("/"); if (user.role !== "SUPER_ADMIN" && !["SALES_MANAGER", "SALES_EXECUTIVE", "ACCOUNTS", "INVENTORY", "PURCHASE", "HR_MANAGER", "POS_CASHIER", "EMPLOYEE"].includes(user.role)) redirect("/"); return <main className="min-h-screen bg-[#f6f5f3] p-5 text-slate-900 sm:p-8"><div className="mx-auto mb-5 max-w-4xl"><p className="text-xs uppercase tracking-[.15em] text-[#9a7547]">Makextra Wholesale</p><p className="mt-1 text-xs text-slate-500">Employee workspace · {user.firstName} {user.lastName}</p></div><SelfService /></main>; }
