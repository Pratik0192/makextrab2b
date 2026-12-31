import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { Prisma, ReservationStatus } from "@/generated/prisma";
import { isWarehouseOrdersUserUuid, salesExecutiveOrderAccessScope } from "@/lib/warehouse-orders-authorization";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user || !["SUPER_ADMIN", "SALES_EXECUTIVE"].includes(user.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role === "SALES_EXECUTIVE" && !isWarehouseOrdersUserUuid(user.id)) return NextResponse.json({ error: "Authenticated account identifier is invalid." }, { status: 401 });
  try {
  const params = request.nextUrl.searchParams;
  const q = params.get("q")?.trim();
  const warehouseId = params.get("warehouseId")?.trim() || undefined;
  const dispatchStatus = params.get("dispatchStatus") || "ALL";
  if (!["ALL", "AWAITING", "PARTIAL", "DISPATCHED"].includes(dispatchStatus)) return NextResponse.json({ error: "Choose a valid dispatch status." }, { status: 400 });
  const sort = params.get("sort") || "NEWEST";
  if (!["NEWEST", "OLDEST", "ORDER_ASC"].includes(sort)) return NextResponse.json({ error: "Choose a valid sort order." }, { status: 400 });
  const pageValue = Number(params.get("page") || 1);
  const pageSizeValue = Number(params.get("pageSize") || 20);
  if (!Number.isSafeInteger(pageValue) || pageValue < 1 || !Number.isSafeInteger(pageSizeValue) || pageSizeValue < 1) return NextResponse.json({ error: "Page and page size must be positive whole numbers." }, { status: 400 });
  const page = pageValue;
  const pageSize = Math.min(100, pageSizeValue);
  const from = params.get("from") ? new Date(`${params.get("from")}T00:00:00.000Z`) : null;
  const to = params.get("to") ? new Date(`${params.get("to")}T23:59:59.999Z`) : null;
  if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime())) || (from && to && from > to)) return NextResponse.json({ error: "Enter a valid date range." }, { status: 400 });
  if (warehouseId && !await prisma.warehouse.findUnique({ where: { id: warehouseId }, select: { id: true } })) return NextResponse.json({ error: "Choose a valid warehouse." }, { status: 400 });
  const where: Prisma.SalesOrderWhereInput = {
    status: "CONFIRMED" as const,
    ...(from || to ? { orderDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    reservations: { some: { status: { in: [ReservationStatus.RESERVED, ReservationStatus.CONSUMED] }, ...(warehouseId ? { warehouseId } : {}) } },
    AND: [
      ...(user.role === "SALES_EXECUTIVE" ? [{ OR: [{ assignedSalesExecutiveId: user.id }, { createdById: user.id }, { customer: { assignedSalesExecutiveId: user.id } }] }] : []),
      ...(q ? [{ OR: [
        { orderNumber: { contains: q, mode: "insensitive" as const } },
        { customer: { businessName: { contains: q, mode: "insensitive" as const } } },
        { items: { some: { OR: [{ skuSnapshot: { contains: q, mode: "insensitive" as const } }, { productNameSnapshot: { contains: q, mode: "insensitive" as const } }] } } },
        { dispatches: { some: { reference: { contains: q, mode: "insensitive" as const } } } },
      ] }] : []),
    ],
  };
  const [items, total, warehouses] = await Promise.all([
    prisma.salesOrder.findMany({
      where,
      include: {
        customer: { select: { businessName: true } },
        reservations: { where: { status: { in: [ReservationStatus.RESERVED, ReservationStatus.CONSUMED] } }, include: { warehouse: { select: { id: true, name: true, code: true } } } },
        items: { select: { id: true, quantity: true, productNameSnapshot: true, skuSnapshot: true } },
        dispatches: { where: { status: "CONFIRMED" }, include: { warehouse: { select: { id: true, name: true, code: true } }, createdBy: { select: { firstName: true, lastName: true } }, items: { include: { packageItem: { include: { salesOrderItem: { select: { id: true } } } } } } }, orderBy: { createdAt: "asc" } },
      },
      orderBy: sort === "OLDEST" ? [{ orderDate: "asc" }, { id: "asc" }] : sort === "ORDER_ASC" ? [{ orderNumber: "asc" }] : [{ orderDate: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
    }),
    prisma.salesOrder.count({ where }),
    prisma.warehouse.findMany({ where: { isActive: true, reservations: { some: { status: { in: [ReservationStatus.RESERVED, ReservationStatus.CONSUMED] }, salesOrder: { status: "CONFIRMED", ...(user.role === "SALES_EXECUTIVE" ? { OR: [{ assignedSalesExecutiveId: user.id }, { createdById: user.id }, { customer: { assignedSalesExecutiveId: user.id } }] } : {}) } } } }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
  ]);
  const searchTerm = q ? `%${q}%` : null;
  const searchFilter = searchTerm ? Prisma.sql`AND (so."orderNumber" ILIKE ${searchTerm} OR c."businessName" ILIKE ${searchTerm} OR EXISTS (SELECT 1 FROM "SalesOrderItem" si WHERE si."salesOrderId"=so.id AND (si."skuSnapshot" ILIKE ${searchTerm} OR si."productNameSnapshot" ILIKE ${searchTerm})) OR EXISTS (SELECT 1 FROM "Dispatch" sd WHERE sd."salesOrderId"=so.id AND sd.reference ILIKE ${searchTerm}))` : Prisma.empty;
  const statusCondition = dispatchStatus === "AWAITING"
    ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM "Dispatch" d WHERE d."salesOrderId"=so.id AND d.status='CONFIRMED')`
    : dispatchStatus === "PARTIAL"
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM "Dispatch" d WHERE d."salesOrderId"=so.id AND d.status='CONFIRMED') AND (SELECT COALESCE(SUM(di.quantity),0) FROM "DispatchItem" di JOIN "Dispatch" d ON d.id=di."dispatchId" WHERE d."salesOrderId"=so.id AND d.status='CONFIRMED') < (SELECT COALESCE(SUM(oi.quantity),0) FROM "SalesOrderItem" oi WHERE oi."salesOrderId"=so.id)`
      : dispatchStatus === "DISPATCHED"
        ? Prisma.sql`AND (SELECT COALESCE(SUM(di.quantity),0) FROM "DispatchItem" di JOIN "Dispatch" d ON d.id=di."dispatchId" WHERE d."salesOrderId"=so.id AND d.status='CONFIRMED') >= (SELECT COALESCE(SUM(oi.quantity),0) FROM "SalesOrderItem" oi WHERE oi."salesOrderId"=so.id)`
        : Prisma.empty;
  const accessScope = Prisma.sql`so.status = 'CONFIRMED' AND EXISTS (SELECT 1 FROM "SalesOrderReservation" r WHERE r."salesOrderId"=so.id AND r.status IN ('RESERVED'::"ReservationStatus",'CONSUMED'::"ReservationStatus") ${warehouseId ? Prisma.sql`AND r."warehouseId"=${warehouseId}` : Prisma.empty}) ${user.role === "SALES_EXECUTIVE" ? salesExecutiveOrderAccessScope(user.id) : Prisma.empty} ${searchFilter} ${statusCondition}`;
  const scope = Prisma.sql`${accessScope} ${from ? Prisma.sql`AND so."orderDate">=${from}` : Prisma.empty} ${to ? Prisma.sql`AND so."orderDate"<=${to}` : Prisma.empty}`;
  if (dispatchStatus !== "ALL") {
    const matching = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`SELECT so.id FROM "SalesOrder" so JOIN "Customer" c ON c.id=so."customerId" WHERE ${scope}`);
    const existingAnd = where.AND;
    where.AND = [...(Array.isArray(existingAnd) ? existingAnd : existingAnd ? [existingAnd] : []), { id: { in: matching.map((row) => row.id) } }];
  }
  const summaryRows = await prisma.$queryRaw<Array<{ awaiting: bigint; partial: bigint; fully: bigint; pending: bigint; dispatched: bigint }>>(Prisma.sql`
    WITH order_units AS (SELECT so.id, SUM(oi.quantity)::bigint AS ordered FROM "SalesOrder" so JOIN "Customer" c ON c.id=so."customerId" JOIN "SalesOrderItem" oi ON oi."salesOrderId"=so.id WHERE ${scope} GROUP BY so.id),
    dispatched_units AS (SELECT di."dispatchId", so.id AS order_id, SUM(di.quantity)::bigint AS quantity FROM "DispatchItem" di JOIN "Dispatch" d ON d.id=di."dispatchId" JOIN "PackageItem" pi ON pi.id=di."packageItemId" JOIN "SalesOrderItem" oi ON oi.id=pi."salesOrderItemId" JOIN "SalesOrder" so ON so.id=oi."salesOrderId" JOIN "Customer" c ON c.id=so."customerId" WHERE d.status='CONFIRMED' AND ${scope} GROUP BY di."dispatchId",so.id),
    order_sent AS (SELECT order_id,SUM(quantity)::bigint AS sent FROM dispatched_units GROUP BY order_id),
    period_dispatched AS (SELECT SUM(di.quantity)::bigint AS qty FROM "DispatchItem" di JOIN "Dispatch" d ON d.id=di."dispatchId" JOIN "PackageItem" pi ON pi.id=di."packageItemId" JOIN "SalesOrderItem" oi ON oi.id=pi."salesOrderItemId" JOIN "SalesOrder" so ON so.id=oi."salesOrderId" JOIN "Customer" c ON c.id=so."customerId" WHERE d.status='CONFIRMED' AND ${accessScope} ${from ? Prisma.sql`AND d."dispatchedAt">=${from}` : Prisma.empty} ${to ? Prisma.sql`AND d."dispatchedAt"<=${to}` : Prisma.empty})
    SELECT COUNT(*) FILTER (WHERE COALESCE(s.sent,0)=0) AS awaiting,
      COUNT(*) FILTER (WHERE COALESCE(s.sent,0)>0 AND s.sent<o.ordered) AS partial,
      COUNT(*) FILTER (WHERE COALESCE(s.sent,0)>=o.ordered) AS fully,
      COALESCE(SUM(GREATEST(o.ordered-COALESCE(s.sent,0),0)),0)::bigint AS pending,
      COALESCE((SELECT qty FROM period_dispatched),0)::bigint AS dispatched
    FROM order_units o LEFT JOIN order_sent s ON s.order_id=o.id`);
  const summary = summaryRows[0] ? Object.fromEntries(Object.entries(summaryRows[0]).map(([key, value]) => [key, Number(value)])) : { awaiting: 0, partial: 0, fully: 0, pending: 0, dispatched: 0 };
  const productSummary = await prisma.$queryRaw<Array<{ productKey: string; productName: string; sku: string; warehouseId: string; warehouseName: string; dispatched: bigint; pending: bigint; orderCount: bigint; latestDispatch: Date | null }>>(Prisma.sql`
    WITH authorized AS (SELECT so.id FROM "SalesOrder" so JOIN "Customer" c ON c.id=so."customerId" WHERE ${accessScope}),
    pending AS (
      SELECT COALESCE(oi."productId",oi."skuSnapshot") AS product_key, oi."productNameSnapshot" AS product_name, oi."skuSnapshot" AS sku, w.id AS warehouse_id, w.name AS warehouse_name, SUM(r.quantity-r."consumedQuantity")::bigint AS qty
      FROM "SalesOrderReservation" r JOIN "SalesOrderItem" oi ON oi.id=r."salesOrderItemId" JOIN "SalesOrder" so ON so.id=r."salesOrderId" JOIN "Customer" c ON c.id=so."customerId" JOIN "Warehouse" w ON w.id=r."warehouseId"
      WHERE so.id IN (SELECT id FROM authorized) AND r.status='RESERVED'::"ReservationStatus" ${warehouseId ? Prisma.sql`AND w.id=${warehouseId}` : Prisma.empty}
      GROUP BY product_key,product_name,sku,w.id,w.name
    ),
    sent AS (
      SELECT COALESCE(oi."productId",oi."skuSnapshot") AS product_key, oi."productNameSnapshot" AS product_name, oi."skuSnapshot" AS sku, w.id AS warehouse_id, w.name AS warehouse_name, SUM(di.quantity)::bigint AS qty, MAX(d."dispatchedAt") AS latest_dispatch
      FROM "DispatchItem" di JOIN "Dispatch" d ON d.id=di."dispatchId" JOIN "PackageItem" pi ON pi.id=di."packageItemId" JOIN "SalesOrderItem" oi ON oi.id=pi."salesOrderItemId" JOIN "SalesOrder" so ON so.id=oi."salesOrderId" JOIN "Customer" c ON c.id=so."customerId" JOIN "Warehouse" w ON w.id=d."warehouseId"
      WHERE so.id IN (SELECT id FROM authorized) AND d.status='CONFIRMED' ${warehouseId ? Prisma.sql`AND w.id=${warehouseId}` : Prisma.empty} ${from ? Prisma.sql`AND d."dispatchedAt">=${from}` : Prisma.empty} ${to ? Prisma.sql`AND d."dispatchedAt"<=${to}` : Prisma.empty}
      GROUP BY product_key,product_name,sku,w.id,w.name
    ),
    involved AS (
      SELECT DISTINCT COALESCE(oi."productId",oi."skuSnapshot") AS product_key,w.id AS warehouse_id,so.id AS order_id FROM "SalesOrderReservation" r JOIN "SalesOrderItem" oi ON oi.id=r."salesOrderItemId" JOIN "SalesOrder" so ON so.id=r."salesOrderId" JOIN "Customer" c ON c.id=so."customerId" JOIN "Warehouse" w ON w.id=r."warehouseId" WHERE so.id IN (SELECT id FROM authorized) AND r.status IN ('RESERVED'::"ReservationStatus",'CONSUMED'::"ReservationStatus")
      UNION SELECT DISTINCT COALESCE(oi."productId",oi."skuSnapshot"),w.id,so.id FROM "DispatchItem" di JOIN "Dispatch" d ON d.id=di."dispatchId" JOIN "PackageItem" pi ON pi.id=di."packageItemId" JOIN "SalesOrderItem" oi ON oi.id=pi."salesOrderItemId" JOIN "SalesOrder" so ON so.id=oi."salesOrderId" JOIN "Customer" c ON c.id=so."customerId" JOIN "Warehouse" w ON w.id=d."warehouseId" WHERE so.id IN (SELECT id FROM authorized) AND d.status='CONFIRMED'
    ), counts AS (SELECT product_key,warehouse_id,COUNT(DISTINCT order_id)::bigint AS order_count FROM involved GROUP BY product_key,warehouse_id)
    SELECT COALESCE(p.product_key,s.product_key) AS "productKey",COALESCE(p.product_name,s.product_name) AS "productName",COALESCE(p.sku,s.sku) AS sku,COALESCE(p.warehouse_id,s.warehouse_id) AS "warehouseId",COALESCE(p.warehouse_name,s.warehouse_name) AS "warehouseName",COALESCE(s.qty,0)::bigint AS dispatched,COALESCE(p.qty,0)::bigint AS pending,COALESCE(c.order_count,0)::bigint AS "orderCount",s.latest_dispatch AS "latestDispatch"
    FROM pending p FULL OUTER JOIN sent s ON p.product_key=s.product_key AND p.warehouse_id=s.warehouse_id LEFT JOIN counts c ON c.product_key=COALESCE(p.product_key,s.product_key) AND c.warehouse_id=COALESCE(p.warehouse_id,s.warehouse_id)
    ORDER BY "productName" ASC,"warehouseName" ASC LIMIT 500`);
  return NextResponse.json({ items, total, page, pageSize, totalPages: Math.ceil(total / pageSize), warehouses, summary, productSummary: productSummary.map((row) => ({ ...row, dispatched: Number(row.dispatched), pending: Number(row.pending), orderCount: Number(row.orderCount) })) });
  } catch (error) {
    const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "UNEXPECTED";
    console.error("Warehouse orders API query failed", code);
    return NextResponse.json({ error: "Warehouse dashboard data could not be loaded." }, { status: 500 });
  }
}
