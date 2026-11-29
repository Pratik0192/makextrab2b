import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { BusinessType } from "@/generated/prisma";
import { nextCustomerCode } from "@/lib/customer";
import { isValidEmail, isValidGSTIN, normalizePhone } from "@/lib/lead-validation";

export async function GET(request: NextRequest) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user || !["SUPER_ADMIN", "SALES_EXECUTIVE"].includes(user.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = request.nextUrl.searchParams; const page = Math.max(1, Number(p.get("page") || 1)); const pageSize = [10,20,50,100].includes(Number(p.get("pageSize"))) ? Number(p.get("pageSize")) : 20;
  const q = p.get("q")?.trim(); const status = p.get("status");
  const source = p.get("source");
  const where = { ...(user.role === "SALES_EXECUTIVE" ? { assignedSalesExecutiveId: user.id } : {}), ...(source && ["LEAD", "MANUAL"].includes(source) ? { source: source as "LEAD" | "MANUAL" } : {}), ...(status && ["ACTIVE","INACTIVE","BLOCKED"].includes(status) ? { status: status as "ACTIVE"|"INACTIVE"|"BLOCKED" } : {}), ...(p.get("businessType") ? { businessType: p.get("businessType") as never } : {}), ...(p.get("city") ? { city: { contains: p.get("city")!, mode: "insensitive" as const } } : {}), ...(p.get("state") ? { state: { contains: p.get("state")!, mode: "insensitive" as const } } : {}), ...(p.get("assignedTo") && user.role === "SUPER_ADMIN" ? { assignedSalesExecutiveId: p.get("assignedTo")! } : {}), ...(p.get("from") || p.get("to") ? { convertedAt: { ...(p.get("from") ? { gte: new Date(p.get("from")!) } : {}), ...(p.get("to") ? { lte: new Date(`${p.get("to")}T23:59:59.999Z`) } : {}) } } : {}), ...(q ? { OR: ["customerCode","businessName","buyerName","mobile","email","gstin"].map(field => ({ [field]: { contains: q, mode: "insensitive" as const } })) } : {}) };
  const [items,total] = await Promise.all([prisma.customer.findMany({ where, include: { assignedSalesExecutive: { select: { firstName:true,lastName:true } }, convertedFromLead: { select: { referenceNumber:true } } }, orderBy: p.get("sort") === "oldest" ? { convertedAt:"asc" } : p.get("sort") === "business" ? { businessName:"asc" } : p.get("sort") === "code" ? { customerCode:"asc" } : { convertedAt:"desc" }, skip:(page-1)*pageSize,take:pageSize }), prisma.customer.count({where})]);
  return NextResponse.json({ items, total, page, pageSize });
}

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUserFromRequest(request);
  if (!user || !["SUPER_ADMIN", "SALES_EXECUTIVE"].includes(user.role)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "Submit valid customer details." }, { status: 400 });
  const input = body as Record<string, unknown>;
  const buyerName = typeof input.buyerName === "string" ? input.buyerName.trim().replace(/\s+/g, " ") : "";
  const businessName = typeof input.businessName === "string" ? input.businessName.trim().replace(/\s+/g, " ") : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const gstin = typeof input.gstin === "string" ? input.gstin.trim().toUpperCase() : "";
  const businessType = typeof input.businessType === "string" ? input.businessType : "";
  const errors: Record<string, string> = {};
  const mobile = normalizePhone(input.mobile, "mobile", "Mobile number", errors, true);
  if (!buyerName || buyerName.length > 160) errors.buyerName = "Enter a customer name (up to 160 characters).";
  if (!businessName || businessName.length > 180) errors.businessName = "Enter a business name (up to 180 characters).";
  if (email && (email.length > 254 || !isValidEmail(email))) errors.email = "Enter a valid email address.";
  if (gstin && (gstin.length !== 15 || !isValidGSTIN(gstin))) errors.gstin = "Enter a valid 15-character GSTIN, or leave it blank.";
  if (!Object.values(BusinessType).includes(businessType as BusinessType)) errors.businessType = "Choose a valid business type.";
  if (Object.keys(errors).length) return NextResponse.json({ error: "Review the customer details.", fields: errors }, { status: 400 });
  try {
    const customerCode = await nextCustomerCode();
    const customer = await prisma.$transaction(async (tx) => {
      const duplicate = await tx.customer.findFirst({
        where: { OR: [
          { mobile: mobile! },
          ...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : []),
          ...(gstin ? [{ gstin: { equals: gstin, mode: "insensitive" as const } }] : []),
        ] },
        select: { id: true, customerCode: true, businessName: true },
      });
      if (duplicate) throw new Error(`A customer with matching contact details already exists (${duplicate.customerCode} · ${duplicate.businessName}).`);
      const created = await tx.customer.create({ data: {
        customerCode,
        businessName,
        businessType: businessType as BusinessType,
        source: "MANUAL",
        buyerName,
        mobile: mobile!,
        email,
        gstin: gstin || null,
        city: "",
        state: "",
        pincode: "",
        preferredContactMethod: "PHONE",
        assignedSalesExecutiveId: user.role === "SALES_EXECUTIVE" ? user.id : null,
        convertedById: user.id,
      } });
      await tx.customerAuditEvent.create({ data: { customerId: created.id, actorId: user.id, action: "CUSTOMER_CREATED_MANUALLY", details: { source: "MANUAL", createdFrom: "SALES_ORDER" } } });
      return created;
    }, { isolationLevel: "Serializable" });
    return NextResponse.json({ success: true, customer }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not create customer." }, { status: 409 });
  }
}
