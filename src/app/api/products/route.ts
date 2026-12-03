// Products collection API.
//   GET  /api/products → LIGHT list: no file bytes (see lib/light-products). Each
//                        product carries `_light: true`; its files load lazily via
//                        GET /api/products/:id.
//   POST /api/products → create a product from a full product object

import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { productToRow } from "@/lib/api-map";
import { findLightProducts } from "@/lib/light-products";
import { requireTabAccess, PRODUCT_TABS } from "@/lib/api-guard";

// Always hit the DB fresh; this data changes constantly.
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await requireTabAccess(PRODUCT_TABS);
  if (denied) return denied;
  try {
    return NextResponse.json(await findLightProducts());
  } catch {
    return NextResponse.json({ error: "Failed to load products" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await requireTabAccess(PRODUCT_TABS);
  if (denied) return denied;
  try {
    const body = await req.json();
    const data = productToRow(body);
    // Honour a client-provided id if present so optimistic UI ids stick.
    const created = await prisma.product.create({
      data: body.id ? { id: String(body.id), ...data } : data,
      select: { id: true }, // don't read the files back
    });
    return NextResponse.json(created, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to create product" }, { status: 500 });
  }
}
