import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canRecordPayrollPayments } from "@/lib/hrms/payroll-settlement";
import EmployeeWorkspaceShell from "@/components/hrms/EmployeeWorkspaceShell";
import PayrollPayments from "@/components/hrms/PayrollPayments";

export const dynamic = "force-dynamic";

export default async function PayrollPaymentsPage() {
  const user = await getCurrentUser();
  if (!user || !(await canRecordPayrollPayments(user.id, user.role))) redirect("/employee/hrms");
  return <EmployeeWorkspaceShell user={user} payrollPaymentAccess><PayrollPayments userRole={user.role} /></EmployeeWorkspaceShell>;
}
