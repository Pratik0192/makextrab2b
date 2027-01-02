export function leaveBalanceNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !/^-?\d+(\.\d{1,2})?$/.test(value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatLeaveBalanceDays(value: unknown): string {
  const parsed = leaveBalanceNumber(value);
  return parsed === null ? "—" : parsed.toFixed(2);
}
