export function monthDateKeys(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return [];
  const [year, monthNumber] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return Array.from({ length: count }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
}

/** Monday-first calendar grid containing only the weeks needed by this month. */
export function monthGridDateKeys(month: string) {
  const dates = monthDateKeys(month);
  if (!dates.length) return [];
  const [year, monthNumber] = month.split("-").map(Number);
  const mondayOffset = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  const slots = Math.ceil((mondayOffset + dates.length) / 7) * 7;
  const first = new Date(Date.UTC(year, monthNumber - 1, 1 - mondayOffset));
  return Array.from({ length: slots }, (_, index) => new Date(first.getTime() + index * 86_400_000).toISOString().slice(0, 10));
}

export function addMonths(month: string, offset: number) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7);
}
