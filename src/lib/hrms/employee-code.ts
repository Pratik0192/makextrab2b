export function formatEmployeeCode(sequence: bigint | number | string): string {
  const value = BigInt(sequence);
  if (value < BigInt(1)) throw new Error("Employee ID sequence must be positive.");
  return `MXT-EMP-${value.toString().padStart(3, "0")}`;
}
