import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import EmployeeWorkspaceShell from "@/components/hrms/EmployeeWorkspaceShell";
import SelfService from "@/app/employee/hrms/SelfService";

const EMPLOYEE_ROLES = ["SALES_MANAGER", "SALES_EXECUTIVE", "ACCOUNTS", "INVENTORY", "PURCHASE", "HR_MANAGER", "POS_CASHIER", "EMPLOYEE"];

export default async function EmployeeDashboardPage() {
  const user = await getCurrentUser();
  if (!user || (user.role !== "SUPER_ADMIN" && !EMPLOYEE_ROLES.includes(user.role))) redirect("/");
  return <EmployeeWorkspaceShell user={user}><SelfService /></EmployeeWorkspaceShell>;
}
