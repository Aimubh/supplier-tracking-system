// Self-check: third-party commission must appear on the bill but must never
// affect any total. Run with no framework or dependency:
//
//   node src/lib/bill.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bill = readFileSync(new URL("./bill.ts", import.meta.url), "utf8");
const summary = readFileSync(new URL("./order-summary.ts", import.meta.url), "utf8");
const costing = readFileSync(new URL("./costing.ts", import.meta.url), "utf8");

// Every view that shows a goods / advance amount must value it at the rate the
// payment was actually made (convertPayment), never at today's rate — or the
// bill and the Order Summary drift apart on a paid order.
for (const view of ["../components/order-summary-view.tsx", "../components/dashboard-view.tsx"]) {
  const src = readFileSync(new URL(view, import.meta.url), "utf8");
  assert.ok(src.includes("convertPayment("), `${view} must value payments via convertPayment`);
  assert.ok(!/convert\(\s*p\.working\.(rateValue|advancePaid)/.test(src), `${view} converts a payment at today's rate`);
}
assert.ok(bill.includes("convertPayment("), "bill must value payments via convertPayment");
// The bill lists each remittance with its date, amount and bank rate, so the
// goods figure can be re-added by hand. It sits before the charges table.
assert.ok(bill.includes("<h2>Product payments"), "bill needs a Product payments section");
// It says whether the goods are fully paid, lists the unpaid balance as its own
// line at today's rate, and shows each payment's rate and bank charges.
assert.ok(bill.includes('"FULLY PAID"') && bill.includes("PARTLY PAID") && bill.includes('"NOT PAID YET"'), "bill must state the payment status");
assert.ok(/label: "Balance", date: "to be paid"/.test(bill), "the unpaid balance must appear as a line");
assert.ok(/rate \(₹\)<\/td>/.test(bill) && /Bank charges<\/td>/.test(bill), "payment lines show the USD rate and bank charges");
// Goods with no paid, rated payment are valued at today's rate, never an automatic historical one.
assert.ok(/\/\/ No paid payment to value[\s\S]{0,400}return convert\(n, from, to, rates\);/.test(summary), "no-list goods must use today's rate");
assert.ok(bill.includes("${paymentsHtml}"), "Payments section must be rendered");
assert.ok(bill.indexOf("${paymentsHtml}") < bill.indexOf("<h2>Charges"), "Payments come before charges");

// The bill discloses the company and the commission percentage.
assert.ok(bill.includes("thirdPartyCompany"), "bill must print the third-party company");
assert.ok(bill.includes("thirdPartyCommissionPct"), "bill must print the commission %");
assert.ok(/Third party/.test(bill), "bill needs a Third party heading");

// It must render OUTSIDE the totals table, or it would read as a costed line.
// The section is built into a variable, so what decides output order is where
// that variable is interpolated — not where the string is declared.
const totalsStart = bill.indexOf('<table class="totals">');
const totalsEnd = bill.indexOf("</table>", totalsStart);
const injectedAt = bill.indexOf("${thirdPartyHtml}");
assert.ok(totalsStart > 0, "expected a totals table in the bill");
assert.ok(injectedAt > 0, "expected thirdPartyHtml to be interpolated into the markup");
assert.ok(
  injectedAt > totalsEnd,
  "the Third party section must render after the totals table, not inside it"
);

// And the money paths must never reference it — this is the actual requirement:
// recorded and disclosed, never costed.
for (const [name, src] of [["order-summary.ts", summary], ["costing.ts", costing]] as const) {
  assert.ok(
    !/thirdParty/i.test(src),
    `${name} must not reference third-party commission — it must stay out of every calculation`
  );
}

// The disclosure line has to say it isn't counted, so nobody reconciles against it.
assert.ok(
  /not included in the totals/i.test(bill),
  "the bill must state the commission is not included in the totals"
);

console.log("bill: third-party disclosed, not costed — all checks passed");

// Per-piece: a set-of-N listing (packUnits > 1) must show its own line, derived
// from per-unit divided by packUnits — never a separate hand-typed figure that
// could drift from the unit price.
assert.ok(bill.includes("dPerPiece"), "bill must compute a per-piece figure");
assert.ok(bill.includes("packUnits > 1 ? dPerUnit / packUnits"), "per-piece must derive from per-unit, not stand alone");
assert.ok(/Per piece/.test(bill), "bill needs a Per piece line for multi-piece units");

console.log("bill: per-piece line derives from per-unit — all checks passed");

// Goods are valued instalment by instalment, each at its own day's rate. A
// single order-date rate for the whole amount mis-prices any balance paid on a
// different day, and the bill's own Payments table would then disagree with it.
assert.ok(summary.includes("function instalmentValue("), "goods must be blended per instalment");
// Rates are typed in by hand, never looked up: each instalment uses the rate
// entered for it, else today's rate as an estimate - no historical lookup.
const iv = summary.slice(summary.indexOf("function instalmentValue("), summary.indexOf("// Every date this product needs"));
assert.ok(/enteredRate\(x, from\)/.test(iv) && /: live;/.test(iv), "each instalment must use its entered rate, else today's");
assert.ok(!/ratesByDate/.test(iv), "payment values must not use an automatic historical market rate");
assert.ok(summary.includes("x.fxRate ?"), "a recorded bank rate must win over the market rate");

// The Order Summary table carries a Per unit column.
const view = readFileSync(new URL("../components/order-summary-view.tsx", import.meta.url), "utf8");
assert.ok(/>Landed \/ unit<\/th>/.test(view), "Order Summary needs a landed per-unit column");

console.log("order summary: per-unit column + per-instalment rates — all checks passed");

// Payments list: "paid so far" comes from the list once it has goods rows, and
// every screen reads it through goodsPaid() — never the typed advance directly.
assert.ok(summary.includes("export function goodsPaid("), "goodsPaid() must exist");
assert.ok(/goodsPayments\(p\)\.length \? goodsPaidAmount\(p\) : p\.working\.advancePaid/.test(summary), "the list wins over the typed advance");
assert.ok(/paidPart \* blended \+ convert\(n - paidPart, from, to, rates\)/.test(summary), "the unpaid balance is valued at today's rate");
for (const f of ["../components/dashboard-view.tsx", "../components/order-summary-view.tsx", "../components/product-view-modal.tsx"]) {
  const src = readFileSync(new URL(f, import.meta.url), "utf8");
  assert.ok(src.includes("goodsPaid("), `${f} must read paid-so-far via goodsPaid()`);
  assert.ok(!/working\.advancePaid \?\? 0|w\.advancePaid \|\| 0, w\.rateValue|payRows\("Product", w\.rateValue, w\.advancePaid/.test(src), `${f} still reads the typed advance directly`);
}
console.log("payments: list drives paid-so-far everywhere, balance at today's rate — all checks passed");

// Bank charges live on each payment and are counted in every expense total:
// the summary, the sheet's expense sum, and the bill's charge lines.
assert.ok(summary.includes("export function bankChargesInr("), "bankChargesInr() must exist");
assert.ok(/expensesTotal = freight \+ duty \+ cha \+ lastMile \+ other \+ bank/.test(summary), "landed cost must include bank charges");
assert.ok(/return fields \+ india \+ convert\(bankChargesInr\(p\)/.test(summary), "the sheet's expense sum must include bank charges");
assert.ok(bill.includes('["Bank charges on payments", convert(bankChargesInr(p)'), "the bill must show bank charges");
console.log("bank charges: counted in every expense total and on the bill — all checks passed");

// Product cost (goods only) is shown on its own, total and per unit, separate
// from the landed cost - in the Order Summary table, its sheet, and the bill.
{
  const view = readFileSync(new URL("../components/order-summary-view.tsx", import.meta.url), "utf8");
  assert.ok(/>Product cost<\/th>/.test(view) && />Product cost \/ unit<\/th>/.test(view), "table needs Product cost and Product cost / unit");
  assert.ok(/productUnit: s\.totalQty > 0 \? order \/ s\.totalQty : 0/.test(view), "product cost per unit = goods only / quantity");
  assert.ok(view.includes("function FieldUnitPrice(") && view.includes("Product cost per unit ("), "the sheet needs a product-cost-per-unit entry");
  assert.ok(view.includes("colSpan={10}"), "the expanded sheet must span every column");
  assert.ok(bill.includes("Product cost per unit") && bill.includes("Landed cost per unit"), "the bill shows product and landed per-unit cost");
  console.log("product cost: goods-only total and per unit shown everywhere — all checks passed");
}

// The forwarder is entered in each product's sheet and found by the search.
{
  const view = readFileSync(new URL("../components/order-summary-view.tsx", import.meta.url), "utf8");
  assert.ok(view.includes("p.logistics?.shippingAgentName"), "search must match the freight forwarder");
  assert.ok(view.includes("setLogistics(\"shippingAgentName\""), "the sheet needs a freight forwarder entry");
  console.log("freight forwarder: search + entry — all checks passed");
}

// The user chose these Order Summary columns and their order. Paid, bank charges, duty,
// forwarder and clearance were removed; they are in the product's sheet and Fast Fill.
{
  const view = readFileSync(new URL("../components/order-summary-view.tsx", import.meta.url), "utf8");
  const heads = [...view.matchAll(/>([^<>{}]+)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(heads, ["SKU", "Quantity", "Product cost / unit", "Product cost", "Expenses", "Landed cost", "Landed / unit", "ETA arrival date", "Profit / loss"]);
  // The cells must follow the same order as the headers.
  const row = view.slice(view.indexOf("function SummaryRow("), view.indexOf("function PnlSheet("));
  const at = ["{p.name}", "cells.qty.toLocaleString", "fmtUnit(dispSym, cells.productUnit)", "fmtMoney(dispSym, cells.order)", "fmtMoney(dispSym, cells.expenses)", "fmtMoney(dispSym, cells.final)", "fmtUnit(dispSym, cells.perUnit)", "fmtDate(p.logistics?.eta)", "cells.profitable === null"].map((x) => row.indexOf(x));
  assert.ok(at.every((n, i) => n > 0 && (i === 0 || n > at[i - 1])), `cells out of order: ${at}`);
  console.log("order summary table: the user's columns in the user's order — all checks passed");
}

// Fast Fill: one form with every input the bill needs, writing the same fields as the other tabs.
{
  const ff = readFileSync(new URL("../components/fast-fill-view.tsx", import.meta.url), "utf8");
  for (const slot of ["docInvoice", "docPackingList", "blNumber", "docBoE", "docDO", "lcPayment"]) {
    assert.ok(ff.includes(`doc("${slot}"`), `Fast Fill needs an upload for ${slot}`);
  }
  for (const f of ['setExp("dutyActual"', 'setExp("chaCharges"', 'setLog("shippingAgentName"', 'setLog("chaName"', 'setWork("rateValue"', 'setWork("moq"']) {
    assert.ok(ff.includes(f), `Fast Fill needs the field ${f}`);
  }
  assert.ok(ff.includes("<PaymentsEditor") && ff.includes("<MediaUpload") && ff.includes("downloadBill("), "Fast Fill needs payments, the photo upload and the bill");
  // It's a form of its own, not the Order Summary edit sheet.
  assert.ok(!ff.includes("PnlSheet"), "Fast Fill must not embed the Order Summary sheet");
  const guard = readFileSync(new URL("./api-guard.ts", import.meta.url), "utf8");
  assert.ok(/PRODUCT_TABS[\s\S]{0,200}"fast-fill"/.test(guard), "Fast Fill users must be allowed to save products");
  console.log("fast fill: documents, photo, costs and bill on one page — all checks passed");
}

// Ex-works / China pickup (EXW buys) is its own freight line: counted in the
// freight total, every expense total, the bill and both entry forms.
{
  assert.ok(summary.includes('ex("exworksCharge")'), "freight total must include the ex-works charge");
  assert.ok(/EXPENSE_MONEY_FIELDS[\s\S]{0,300}"exworksCharge"/.test(summary), "expense totals must include the ex-works charge");
  assert.ok(bill.includes('cField("exworksCharge"'), "the bill must print the ex-works charge");
  const bot = readFileSync(new URL("./bot-db-tools.ts", import.meta.url), "utf8");
  assert.ok(bot.includes('"exworksCharge"'), "the assistant's expense total must include the ex-works charge");
  for (const f of ["../components/order-summary-view.tsx", "../components/fast-fill-view.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(src.includes('"exworksCharge"'), `${f} needs an ex-works entry`);
  }
  console.log("ex-works / China pickup: own field, counted everywhere — all checks passed");
}

// GST is reclaimed as input credit: no GST entry anywhere, and never in a total.
{
  assert.ok(!summary.includes('ex("gstCharge")'), "GST must not be added to the freight total");
  assert.ok(!/EXPENSE_MONEY_FIELDS[\s\S]{0,200}"gstCharge"/.test(summary), "GST must not be in the expense totals");
  assert.ok(!bill.includes('cField("gstCharge"'), "the bill must not print a GST cost line");
  const bot = readFileSync(new URL("./bot-db-tools.ts", import.meta.url), "utf8");
  assert.ok(!bot.includes('"gstCharge"'), "the assistant's expense total must not include GST");
  const os = readFileSync(new URL("../components/order-summary-view.tsx", import.meta.url), "utf8");
  assert.ok(!os.includes('"gstCharge"') && !/gstCharge:/.test(os), "the Order Summary sheet must not ask for GST");
  console.log("GST: never entered, never counted — all checks passed");
}

// Reminders live in the notification bar on every page, not on the dashboard and
// not as a menu tab; whoever has the dashboard sees them.
{
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  assert.ok(!/eminder/.test(read("../components/dashboard-view.tsx")), "the dashboard must not show reminders");
  const nb = read("../components/notification-bar.tsx");
  assert.ok(nb.includes("activeReminders(products)") && nb.includes('canAccess(user, "dashboard")'), "the bar lists the reminders for dashboard users");
  assert.ok(read("../app/(app)/layout.tsx").includes("<NotificationBar />"), "the bar must be on every page");
  assert.ok(!read("./access.ts").includes("notifications"), "notifications must not be a menu tab");
  console.log("notifications: bar on every page, no tab, off the dashboard — all checks passed");
}
