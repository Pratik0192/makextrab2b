import { Prisma } from "../generated/prisma/index.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isWarehouseOrdersUserUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export function salesExecutiveOrderAccessScope(userId: string) {
  if (!isWarehouseOrdersUserUuid(userId)) throw new Error("Authenticated account identifier is invalid.");
  return Prisma.sql`AND (so."assignedSalesExecutiveId"=${userId}::uuid OR so."createdById"=${userId}::uuid OR c."assignedSalesExecutiveId"=${userId}::uuid)`;
}
