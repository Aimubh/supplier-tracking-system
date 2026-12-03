// Self-check: lists of products must never read the files (photos, PDFs) out of the
// database. Run with no framework or dependency:
//
//   node src/lib/light-list.test.ts

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// A plain findMany on products reads every file: 36 MB for 34 products, which used
// up the database's monthly limit and took the site down (Dec 2026).
const src = new URL("../", import.meta.url);
for (const f of readdirSync(src, { recursive: true }) as string[]) {
  if (!/\.tsx?$/.test(f) || f.endsWith(".test.ts")) continue;
  const code = readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8");
  assert.ok(!/product\.findMany\(/.test(code), `${f}: use findLightProducts() instead of product.findMany()`);
}

// Every field that holds files is stripped, and the documents slot by slot.
const light = readFileSync(new URL("./light-products.ts", import.meta.url), "utf8");
for (const k of ["productMedia", "sampleMedia", "packagingMedia", "productImage", "sampleImage", "docImages"]) {
  assert.ok(light.includes(`'${k}'`), `${k} must be stripped`);
}
assert.ok(light.includes("jsonb_each(v) AS d(slot, files)"), "documents must be stripped slot by slot");

// Saving must not read the product (and its files) back.
const one = readFileSync(new URL("../app/api/products/[id]/route.ts", import.meta.url), "utf8");
const all = readFileSync(new URL("../app/api/products/route.ts", import.meta.url), "utf8");
for (const call of (one + all).split(/prisma\.product\.(?=create|update|delete)/).slice(1)) {
  assert.ok(/select: \{ id: true \}/.test(call.slice(0, 220)), "a save must only read back the id");
}
console.log("light-list: no file bytes in lists or saves — all checks passed");

// On the screens that show files, whatever product is active must load its full
// record, not only one picked in the switcher — or its file icons open nothing.
const store = readFileSync(new URL("./store.tsx", import.meta.url), "utf8");
assert.ok(/if \(showsFiles && activeId && activeIsLight\) void ensureFull\(activeId\)/.test(store), "the active product must load its files");
for (const s of ["pre-order", "on-working", "post-order", "fast-fill"]) {
  assert.ok(new RegExp(`FILE_SCREENS = .*${s}`).test(store), `${s} shows files`);
}
console.log("light-list: the active product loads its files where they are shown — all checks passed");
