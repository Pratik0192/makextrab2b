import { redirect } from "next/navigation";
import type { Metadata, Viewport } from "next";
import { getCurrentUser } from "@/lib/auth";
import SelfService from "@/app/employee/hrms/SelfService";
import EmployeeWorkspaceShell from "@/components/hrms/EmployeeWorkspaceShell";
import { canRecordPayrollPayments } from "@/lib/hrms/payroll-settlement";
export const metadata: Metadata = {
  title: "Employee workspace · Makextra",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Makextra", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#572b30" };
export default async function EmployeeHrmsPage() {
  const user = await getCurrentUser();
  if (!user || user.role === "CUSTOMER") redirect("/");
  if (
    user.role !== "SUPER_ADMIN" &&
    ![
      "SALES_MANAGER",
      "SALES_EXECUTIVE",
      "ACCOUNTS",
      "INVENTORY",
      "PURCHASE",
      "HR_MANAGER",
      "POS_CASHIER",
      "EMPLOYEE",
    ].includes(user.role)
  )
    redirect("/");
  const payrollPaymentAccess = await canRecordPayrollPayments(user.id, user.role);
  return (
    <EmployeeWorkspaceShell user={user} payrollPaymentAccess={payrollPaymentAccess}>
      <SelfService />
    </EmployeeWorkspaceShell>
  );
}
