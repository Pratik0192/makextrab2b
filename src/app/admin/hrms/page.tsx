import AdminWorkspace from "@/components/hrms/AdminWorkspace";
import { getCurrentUser } from "@/lib/auth";
export default async function HrmsDashboardPage() { const user = await getCurrentUser(); return <AdminWorkspace mode="dashboard" isSuperAdmin={user?.role === "SUPER_ADMIN"} />; }
