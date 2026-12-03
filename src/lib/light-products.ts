// Products WITHOUT their files. Photos and PDFs sit inside the product rows as
// base64 and are 99% of the data, so they are dropped inside the database — reading
// them here only to throw them away used up the database's monthly transfer limit.
// Each file stays as a placeholder ({ data: "", hasData: true }); the real bytes
// load per product via GET /api/products/:id.

import { Prisma, type Product } from "@prisma/client";
import { prisma } from "./db";

export type LightProduct = Product & { _hasPhoto: boolean; _light: true };

// One media list with the bytes taken out of every file. Anything else is kept.
const strip = (list: Prisma.Sql) => Prisma.sql`
  CASE WHEN jsonb_typeof(${list}) = 'array' THEN (
    SELECT coalesce(jsonb_agg(
      CASE WHEN jsonb_typeof(m) = 'object'
        THEN m || jsonb_build_object('data', '', 'hasData', coalesce(m->>'data', '') <> '')
        ELSE m END ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(${list}) WITH ORDINALITY AS t(m, ord)
  ) ELSE ${list} END`;

const v = Prisma.sql`v`;

// Oldest first. `activeOnly` leaves out products filed to the dashboard.
export function findLightProducts({ activeOnly = false } = {}): Promise<LightProduct[]> {
  return prisma.$queryRaw<LightProduct[]>`
    SELECT id, name, category, filed, "filedAt", market, supplier, compliance, costing, po,
      payments, production, qc, expenses, sourcing, "qrGen", "createdAt", "updatedAt",
      (SELECT coalesce(jsonb_object_agg(k, CASE
          WHEN k IN ('productMedia', 'sampleMedia', 'packagingMedia') THEN ${strip(v)}
          WHEN k IN ('productImage', 'sampleImage') THEN '""'::jsonb
          ELSE v END), '{}'::jsonb)
        FROM jsonb_each(working) AS e(k, v)) AS working,
      (SELECT coalesce(jsonb_object_agg(k, CASE
          WHEN k = 'docImages' AND jsonb_typeof(v) = 'object' THEN (
            SELECT coalesce(jsonb_object_agg(slot, ${strip(Prisma.sql`files`)}), '{}'::jsonb)
            FROM jsonb_each(v) AS d(slot, files))
          WHEN k = 'docImages' THEN ${strip(v)}
          ELSE v END), '{}'::jsonb)
        FROM jsonb_each(logistics) AS e(k, v)) AS logistics,
      (coalesce(working->>'productImage', '') <> ''
        OR coalesce(jsonb_path_exists(working, '$.productMedia[*] ? (@.data != "")'), false)) AS "_hasPhoto",
      true AS "_light"
    FROM "Product"
    ${activeOnly ? Prisma.sql`WHERE NOT filed` : Prisma.empty}
    ORDER BY "createdAt" ASC`;
}
