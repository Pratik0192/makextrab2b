export function parseFixedMonthlySalary(value: string | undefined): number {
  if (value === undefined || value.trim() === "") throw new Error("HRMS_FIXED_MONTHLY_SALARY is required.");
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value.trim())) throw new Error("HRMS_FIXED_MONTHLY_SALARY must be a positive amount with up to two decimal places.");
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("HRMS_FIXED_MONTHLY_SALARY must be greater than zero.");
  return amount;
}

export function getFixedMonthlySalary(): number {
  return parseFixedMonthlySalary(process.env.HRMS_FIXED_MONTHLY_SALARY);
}
