import EmployeePayrollHistory from "@/components/hrms/EmployeePayrollHistory";

export default async function EmployeePayrollHistoryPage({ params }: { params: Promise<{ employeeId: string }> }) {
  const { employeeId } = await params;
  return <EmployeePayrollHistory employeeId={employeeId} />;
}
