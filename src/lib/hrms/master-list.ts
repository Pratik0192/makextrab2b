export type MasterRow = Record<string, unknown> & { id: string };

export function insertCreatedMaster(current: MasterRow[], item: MasterRow, query: string): MasterRow[] {
  const created: MasterRow = { ...item, _count: { employees: 0 } };
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchesQuery = !normalizedQuery || [created.name, created.code].some(
    (value) => typeof value === "string" && value.toLocaleLowerCase().includes(normalizedQuery),
  );
  if (!matchesQuery) return current;
  return [...current.filter((row) => row.id !== created.id), created]
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}
