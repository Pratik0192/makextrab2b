import AdminWorkspace from "@/components/hrms/AdminWorkspace";
export default async function HrmsEmployeePage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <AdminWorkspace mode="employee" employeeId={id} />; }
