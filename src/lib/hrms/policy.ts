export const HRMS_SELF_SERVICE_ROLES = ["SALES_MANAGER", "SALES_EXECUTIVE", "ACCOUNTS", "INVENTORY", "PURCHASE", "HR_MANAGER", "POS_CASHIER", "EMPLOYEE"] as const;

export function isHrmsEmployeeRole(role: string): boolean {
  return (HRMS_SELF_SERVICE_ROLES as readonly string[]).includes(role);
}

export function canManageEmployeePasswords(role: string): boolean {
  return role === "SUPER_ADMIN";
}

export function canAccessEmployee(user: { id: string; role: string }, employee: { userId: string | null }): boolean {
  return user.role === "SUPER_ADMIN" || employee.userId === user.id;
}

export function canLinkUserToEmployee(role: string): boolean {
  return role !== "CUSTOMER" && ["SUPER_ADMIN", ...HRMS_SELF_SERVICE_ROLES].includes(role as never);
}

export function hasActiveEmployeeMapping(statuses: readonly string[]): boolean {
  return statuses.some((status) => status === "ONBOARDING" || status === "ACTIVE");
}

export function canSelfAccessEmployee(status: string, archivedAt: Date | string | null, hasExit: boolean): boolean {
  return status === "ACTIVE" && archivedAt === null && !hasExit;
}

export function canArchiveEmployee(exitStatus: string | null, clearanceStatuses: boolean[], settlementStatus: string | null): boolean {
  return exitStatus === "COMPLETED" && clearanceStatuses.length > 0 && clearanceStatuses.every(Boolean) && (settlementStatus === "APPROVED" || settlementStatus === "PAID");
}
