import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import EmployeeWorkspaceShell from "@/components/hrms/EmployeeWorkspaceShell";
import EmployeePayslips from "@/components/hrms/EmployeePayslips";
export const dynamic = "force-dynamic";
export default async function MyPayslipsPage() {
  const user = await getCurrentUser();
  if (!user || user.role === "CUSTOMER") redirect("/");
  return <EmployeeWorkspaceShell user={user}><EmployeePayslips /></EmployeeWorkspaceShell>;
}
