import type { AuthenticatedUser } from "@/types/auth";
import EmployeeWorkspaceShell from "@/components/hrms/EmployeeWorkspaceShell";

export default function SalesShell({ user, children }: { user: AuthenticatedUser; children: React.ReactNode }) {
  return <EmployeeWorkspaceShell user={user}>{children}</EmployeeWorkspaceShell>;
}
