import { validatePasswordStrength } from "../password-policy.ts";

export const EMPLOYEE_LOGIN_ROLES = ["SALES_MANAGER", "SALES_EXECUTIVE", "ACCOUNTS", "INVENTORY", "PURCHASE", "HR_MANAGER", "POS_CASHIER", "EMPLOYEE"] as const;
export type EmployeeLoginRole = (typeof EMPLOYEE_LOGIN_ROLES)[number];
export type EmployeeAccountMode = "create" | "link" | "none";

export function validateEmployeeAccountInput(input: {
  mode: unknown;
  email?: unknown;
  role?: unknown;
  password?: unknown;
  confirmPassword?: unknown;
  userId?: unknown;
}, allowNoLogin = false): string | null {
  if (input.mode === "none" && allowNoLogin) return null;
  if (input.mode === "link") return typeof input.userId === "string" && input.userId.trim() ? null : "Choose an existing user account to link.";
  if (input.mode !== "create") return "Choose whether to create or link an employee login.";
  const email = typeof input.email === "string" ? input.email.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return "A valid email address is required to create an employee login.";
  if (typeof input.role !== "string" || !(EMPLOYEE_LOGIN_ROLES as readonly string[]).includes(input.role)) return "Choose a valid internal employee role.";
  const password = typeof input.password === "string" ? input.password : "";
  const confirmPassword = typeof input.confirmPassword === "string" ? input.confirmPassword : "";
  if (!password || !confirmPassword) return "Password and confirmation are required to create an employee login.";
  if (password !== confirmPassword) return "Passwords do not match.";
  return validatePasswordStrength(password);
}
