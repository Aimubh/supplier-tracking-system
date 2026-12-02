"use client";

// Fast Fill: one form with everything a product's bill needs, top to bottom -
// product, product cost, payments (debit advice upload), shipping and freight,
// customs and clearance - each section with the documents it comes from, then a
// review and the bill. It writes the same fields and file slots as the other
// tabs and saves as you type.

import clsx from "clsx";
import { Check, FileDown, Zap } from "lucide-react";
import { useStore, type CurrencyCode, type ExpenseMoneyField, type Incoterm, type Logistics, type MediaItem, type Working } from "@/lib/store";
import { computeOrderSummary, convertPayment, goodsPayments, paymentCurrency, quickEntryCurrency, valuationDates, withQuickEntry } from "@/lib/order-summary";
import { useFxRates, useRatesForDates, convert, CURRENCY_SYMBOL } from "@/lib/fx";
import { ProductSwitcher } from "./product-switcher";
import { downloadBill } from "./order-summary-view";
import { PaymentsEditor } from "./payments-editor";
import { DocRow } from "./doc-row";
import { MediaUpload } from "./media-upload";
import { Field, Text, Num, Select, Toggle } from "./fields";

const RATE_TERMS: { value: Incoterm; label: string }[] = [
  { value: "FOB", label: "FOB - free on board" },
  { value: "EXW", label: "EXW - ex works" },
  { value: "CIF", label: "CIF - cost, insurance, freight" },
  { value: "FCA", label: "FCA - free carrier" },
];
const CURRENCIES: { value: CurrencyCode; label: string }[] = [
  { value: "USD", label: "USD ($)" },
  { value: "INR", label: "INR (₹)" },
  { value: "CNY", label: "CNY (¥)" },
];
// Freight lines from the forwarder's invoice. GST on them is input credit, so it isn't asked for.
const FREIGHT: { key: ExpenseMoneyField; label: string }[] = [
  { key: "oceanFreight", label: "Ocean freight" },
  { key: "exworksCharge", label: "Ex-works / China pickup" },
  { key: "doCharge", label: "DO charge" },
  { key: "thcCharge", label: "THC (terminal handling)" },
  { key: "cfsCharge", label: "CFS (freight station)" },
  { key: "wgmtCharge", label: "Weighment" },
];
const DATE_CLS = "h-11 w-full rounded-sm border border-line bg-white px-3.5 text-[14px] text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15";

function Section({ n, title, desc, children }: { n: number; title: string; desc: string; children: React.ReactNode }) {
  return (
    <section className="rounded-md border border-line bg-white p-5">
      <div className="mb-5 flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-semibold text-white">{n}</span>
        <div>
          <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
          <p className="text-[12.5px] text-muted">{desc}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>;
}

function SubHead({ children }: { children: React.ReactNode }) {
  return <p className="eyebrow mb-3 mt-6 border-t border-line pt-5">{children}</p>;
}

function DateField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <input type="date" value={value || ""} onChange={(e) => onChange(e.target.value)} className={DATE_CLS} />
    </Field>
  );
}

export function FastFillView() {
  const { active: p, patchProduct, uid } = useStore();
  const fx = useFxRates();
  const ratesByDate = useRatesForDates(p ? valuationDates(p) : []);

  const header = (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink text-white"><Zap className="h-4.5 w-4.5" /></span>
        <div>
          <h1 className="font-display text-[22px] font-medium tracking-tight text-ink">Fast Fill</h1>
          <p className="text-[13px] text-muted">One form with everything the bill needs. Fill it top to bottom - it saves as you type.</p>
        </div>
      </div>
    </div>
  );

  if (!p) {
    return (
      <main className="mx-auto max-w-[1100px] px-7 py-6">
        {header}
        <ProductSwitcher />
        <p className="mt-6 text-[14px] text-muted">Pick a product above, or click New to start one.</p>
      </main>
    );
  }

  const w = p.working;
  const l = p.logistics;
  const e = p.expenses;
  const prodCur = w.rateCurrency ?? "INR";
  const costCur = paymentCurrency(p, "rateValue");
  const qty = w.moq || 0;

  const setWork = <K extends keyof Working>(k: K, v: Working[K]) => patchProduct(p.id, "working", { ...w, [k]: v });
  const setLog = <K extends keyof Logistics>(k: K, v: Logistics[K]) => patchProduct(p.id, "logistics", { ...l, [k]: v });
  const setExp = (k: ExpenseMoneyField, n: number) => patchProduct(p.id, "expenses", withQuickEntry(p, k, n));
  const sym = (k: ExpenseMoneyField) => CURRENCY_SYMBOL[quickEntryCurrency(p, k)];

  // Documents: the same file slots (and checklist ticks) as Post-Order.
  const files = (slot: string) => l.docImages?.[slot] ?? [];
  const loading = !!p._light; // files load with the full record; uploading before that would be lost
  const doc = (slot: string, ticks: (keyof Logistics)[], label: string) => (
    <DocRow key={slot} label={label} items={files(slot)} uid={uid} toggleLocked
      collected={files(slot).length > 0 || ticks.some((t) => !!l[t])}
      onChange={(items: MediaItem[]) => {
        const docImages = { ...(l.docImages ?? {}) };
        if (items.length) docImages[slot] = items;
        else delete docImages[slot];
        patchProduct(p.id, "logistics", { ...l, ...Object.fromEntries(ticks.map((t) => [t, items.length > 0])), docImages });
      }} />
  );
  const docs = (...rows: React.ReactNode[]) => (
    <>
      <SubHead>Documents</SubHead>
      {loading ? <p className="text-[12px] text-muted">Loading documents…</p> : <div className="grid grid-cols-1 gap-2 md:grid-cols-2">{rows}</div>}
    </>
  );

  // Review: the bill's figures in rupees, and what's still missing.
  const s = computeOrderSummary(p, fx.rates, ratesByDate);
  const inr = (n: number) => convert(n, prodCur, "INR", fx.rates);
  const goods = convertPayment(p, s.goodsTotal, "rateValue", prodCur, "INR", fx.rates, ratesByDate);
  const landed = goods + inr(s.expensesTotal);
  const money = (n: number) => (n > 0 ? `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "—");
  const LINES: [string, number][] = [
    ["Product cost (goods only)", goods],
    ["Bank charges", inr(s.bank)],
    ["Freight", inr(s.freight)],
    ["Customs duty", inr(s.duty)],
    ["Customs clearance (CHA)", inr(s.cha)],
    ["Transport + other", inr(s.lastMile + s.other)],
  ];
  const pays = goodsPayments(p);
  const NEEDS: [string, boolean][] = [
    ["Product photo", !!(w.productMedia?.some((m) => m.kind === "image") || w.productImage)],
    ["Quantity", qty > 0],
    ["Product cost", (w.rateValue || 0) > 0],
    ["Payments with their rate", pays.length > 0 && pays.every((x) => x.status !== "PAID" || prodCur === "INR" || !!x.fxRate)],
    ["Bank charges", s.bank > 0],
    ["Freight", s.freight > 0],
    ["Freight forwarder", !!l.shippingAgentName?.trim()],
    ["Customs duty", s.duty > 0],
    ["Clearance agent", !!l.chaName?.trim()],
    ["Commercial Invoice", files("docInvoice").length > 0],
    ["Bill of Entry", files("docBoE").length > 0],
    ["Debit advices", files("lcPayment").length > 0],
  ];
  const done = NEEDS.filter(([, ok]) => ok).length;

  return (
    <main className="mx-auto max-w-[1100px] px-7 py-6">
      {header}
      <ProductSwitcher />

      <div className="mt-4 space-y-4">
        <Section n={1} title="Product" desc="What was bought, from whom, and how many.">
          <Grid>
            <Field label="Product name / SKU"><Text value={p.name} onChange={(v) => patchProduct(p.id, "name", v)} placeholder="e.g. sewingkit" /></Field>
            <Field label="Item description" hint="printed under the name on the bill">
              <Text value={p.sourcing?.inputs?.itemName ?? ""} onChange={(v) => patchProduct(p.id, "sourcing", { ...p.sourcing, inputs: { ...p.sourcing.inputs, itemName: v } })} placeholder="e.g. Sewing Kit - Peach Pink Box" />
            </Field>
            <Field label="Supplier"><Text value={p.supplier?.name ?? ""} onChange={(v) => patchProduct(p.id, "supplier", { ...p.supplier, name: v })} placeholder="supplier company" /></Field>
            <Field label="Invoice / PI number"><Text value={p.po?.poNumber ?? ""} onChange={(v) => patchProduct(p.id, "po", { ...p.po, poNumber: v })} placeholder="e.g. DDF260603" /></Field>
            <Field label="Rate term"><Select value={w.rate} onChange={(v) => setWork("rate", v)} options={RATE_TERMS} /></Field>
            <DateField label="Production start date" value={w.productionStart} onChange={(v) => setWork("productionStart", v)} />
            <Field label="Quantity (units)"><Num value={qty} onChange={(v) => setWork("moq", v)} blankZero placeholder="0" /></Field>
            <Field label="Pieces per unit" hint="for sets / packs, e.g. 5 bags a set">
              <Num value={p.sourcing?.inputs?.packUnits || 1} onChange={(v) => patchProduct(p.id, "sourcing", { ...p.sourcing, inputs: { ...p.sourcing.inputs, packUnits: v || 1 } })} placeholder="1" />
            </Field>
          </Grid>
          <div className="mt-5">
            {loading ? <p className="text-[12px] text-muted">Loading photos…</p> : (
              <MediaUpload label="Product photo (shown on the bill)" items={w.productMedia ?? []} uid={uid} onChange={(next) => setWork("productMedia", next)} />
            )}
          </div>
          {docs(
            doc("docInvoice", ["docInvoice", "ciCollected"], "Commercial Invoice"),
            doc("docPackingList", ["docPackingList", "packingListCollected"], "Packing List"),
          )}
        </Section>

        <Section n={2} title="Product cost" desc="The goods only - what the supplier charged, nothing else added.">
          <Grid>
            <Field label="Currency">
              <Select value={costCur} onChange={(c) => patchProduct(p.id, "working", { ...w, rateCurrency: c, paymentCurrency: { ...(w.paymentCurrency ?? {}), rateValue: c } })} options={CURRENCIES} />
            </Field>
            <Field label={`Total product cost (${costCur})`} hint="as on the commercial invoice">
              <Num value={w.rateValue || 0} prefix={CURRENCY_SYMBOL[costCur]} blankZero placeholder="0" onChange={(n) => setWork("rateValue", n)} />
            </Field>
            {/* Worked out, never typed: total product cost ÷ quantity. */}
            <Field label={`Cost per unit (${costCur})`}
              hint={qty > 0 && w.rateValue > 0
                ? `${CURRENCY_SYMBOL[costCur]}${w.rateValue.toLocaleString()} ÷ ${qty.toLocaleString()} units${costCur !== "INR" && goods > 0 ? ` · ≈ ₹${(goods / qty).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per unit` : ""}`
                : "worked out from the total and the quantity"}>
              <div className="figure flex h-11 items-center rounded-sm border border-line bg-surface px-3.5 text-[14px] text-ink">
                {qty > 0 && w.rateValue > 0 ? `${CURRENCY_SYMBOL[costCur]}${Math.round((w.rateValue / qty) * 1e4) / 1e4}` : "—"}
                <span className="ml-auto text-[11px] text-muted">calculated</span>
              </div>
            </Field>
          </Grid>
        </Section>

        <Section n={3} title="Payments" desc="Advance and balance, each with the date paid, the bank's USD rate and its bank charges. Upload the bank's debit advice to fill a payment in one step.">
          <PaymentsEditor p={p} onChange={(next) => patchProduct(p.id, "payments", next)}
            onAttach={(f) => patchProduct(p.id, "logistics", { ...l, lcPayment: true, docImages: { ...l.docImages, lcPayment: [...(l.docImages?.lcPayment ?? []), f] } })} />
          {docs(doc("lcPayment", ["lcPayment"], "Payment proof / bank debit advices"))}
        </Section>

        <Section n={4} title="Shipping & freight" desc="Who moved it, the shipment, and the forwarder's charges in rupees (without GST).">
          <Grid>
            <Field label="Freight forwarder"><Text value={l.shippingAgentName ?? ""} onChange={(v) => setLog("shippingAgentName", v)} placeholder="forwarder company" /></Field>
            <Field label="Port of loading"><Text value={l.pol ?? ""} onChange={(v) => setLog("pol", v)} placeholder="e.g. Ningbo" /></Field>
            <Field label="Port of discharge"><Text value={l.pod ?? ""} onChange={(v) => setLog("pod", v)} placeholder="e.g. Nhava Sheva" /></Field>
            <Field label="Bill of Lading no."><Text value={l.blNumber ?? ""} onChange={(v) => setLog("blNumber", v)} placeholder="B/L number" /></Field>
            <DateField label="Dispatch date (ETD)" value={l.etd} onChange={(v) => setLog("etd", v)} />
            <DateField label="Arrival date (ETA)" value={l.eta} onChange={(v) => setLog("eta", v)} />
            <Field label="Packages"><Num value={l.packages || 0} onChange={(v) => setLog("packages", v)} blankZero placeholder="cartons" /></Field>
            <Field label="Gross weight (kg)"><Num value={l.grossWeightKg || 0} onChange={(v) => setLog("grossWeightKg", v)} blankZero placeholder="0" /></Field>
            <Field label="Volume (CBM)"><Num value={l.volumeCbm || 0} onChange={(v) => setLog("volumeCbm", v)} blankZero placeholder="0" /></Field>
          </Grid>
          <SubHead>Freight charges</SubHead>
          <Grid>
            {FREIGHT.map((f) => (
              <Field key={f.key} label={f.label}>
                <Num value={(e[f.key] as number) || 0} onChange={(n) => setExp(f.key, n)} prefix={sym(f.key)} blankZero placeholder="0" />
              </Field>
            ))}
          </Grid>
          {docs(
            doc("blNumber", [], "Bill of Lading (B/L)"),
            doc("docDO", ["docDO"], "Delivery Order / freight invoice"),
          )}
        </Section>

        <Section n={5} title="Customs & clearance" desc="Duty from the Bill of Entry (BCD + SWS - IGST is input credit, leave it out) and the clearing agent's charges.">
          <Grid>
            <Field label="Bill of Entry no."><Text value={l.boeNumber ?? ""} onChange={(v) => setLog("boeNumber", v)} placeholder="BoE number" /></Field>
            <Field label="Customs duty (BCD + SWS)" hint="without IGST">
              <Num value={e.dutyActual || 0} onChange={(n) => setExp("dutyActual", n)} prefix={sym("dutyActual")} blankZero placeholder="0" />
            </Field>
            <DateField label="Out-of-charge date" value={l.outOfChargeDate} onChange={(v) => setLog("outOfChargeDate", v)} hint="the day customs released it" />
            <Field label="Customs clearance agent (CHA)"><Text value={l.chaName ?? ""} onChange={(v) => setLog("chaName", v)} placeholder="clearing agent company" /></Field>
            <Field label="CHA charges" hint="without GST">
              <Num value={e.chaCharges || 0} onChange={(n) => setExp("chaCharges", n)} prefix={sym("chaCharges")} blankZero placeholder="0" />
            </Field>
            <Field label="Port-to-warehouse transport">
              <Num value={e.lastMileCost || 0} onChange={(n) => setExp("lastMileCost", n)} prefix={sym("lastMileCost")} blankZero placeholder="0" />
            </Field>
            <Field label="Other charges" hint="inspection, insurance, fines…">
              <Num value={e.otherExpense || 0} onChange={(n) => setExp("otherExpense", n)} prefix={sym("otherExpense")} blankZero placeholder="0" />
            </Field>
          </Grid>
          {docs(doc("docBoE", ["docBoE"], "Bill of Entry (BoE) / checklist"))}
        </Section>

        <Section n={6} title="Selling price & third party (optional)" desc="For profit / loss on the bill, and any third party the payment went through.">
          <Grid>
            <Field label="Expected revenue (total)">
              <Num value={e.sellingPriceTotal || 0} onChange={(n) => setExp("sellingPriceTotal", n)} prefix={sym("sellingPriceTotal")} blankZero placeholder="0" />
            </Field>
          </Grid>
          <div className="mt-5">
            <Toggle on={!!w.thirdPartyPayment} onChange={(v) => setWork("thirdPartyPayment", v)} label="Paid through a third party (shown on the bill, never added to the cost)" />
          </div>
          {w.thirdPartyPayment && (
            <div className="mt-4"><Grid>
              <Field label="Third-party company"><Text value={w.thirdPartyCompany ?? ""} onChange={(v) => setWork("thirdPartyCompany", v)} placeholder="company" /></Field>
              <Field label="Commission %"><Num value={w.thirdPartyCommissionPct || 0} onChange={(v) => setWork("thirdPartyCommissionPct", v)} blankZero placeholder="0" /></Field>
            </Grid></div>
          )}
        </Section>

        <Section n={7} title="Review & generate the bill" desc={`${done} of ${NEEDS.length} items filled in. Missing ones are grey.`}>
          <div className="flex flex-wrap gap-1.5">
            {NEEDS.map(([label, ok]) => (
              <span key={label} className={clsx("flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] ring-1 ring-inset",
                ok ? "bg-go/10 text-go ring-go/30" : "bg-surface text-muted ring-line")}>
                {ok ? <Check className="h-3 w-3" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-line-strong" />} {label}
              </span>
            ))}
          </div>
          <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-2 text-[14px] sm:grid-cols-2">
            {LINES.map(([label, n]) => (
              <div key={label} className="flex justify-between border-b border-line pb-1.5"><span className="text-body">{label}</span><span className="figure text-ink">{money(n)}</span></div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4 rounded-md bg-surface px-4 py-3">
            <div>
              <p className="eyebrow">Total landed cost</p>
              <p className="figure text-[22px] font-semibold text-ink">{money(landed)}</p>
              <p className="figure text-[12.5px] text-body">{qty > 0 && landed > 0 ? `₹${(landed / qty).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per unit · product only ₹${(goods / qty).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per unit` : "enter the quantity and costs"}</p>
            </div>
            <button type="button" onClick={() => downloadBill(p, "INR", fx.rates, ratesByDate)}
              className="flex items-center gap-2 rounded-md bg-ink px-5 py-3 text-[14px] font-semibold text-white hover:bg-ink/90">
              <FileDown className="h-4 w-4" /> Generate bill (PDF)
            </button>
          </div>
        </Section>
      </div>
    </main>
  );
}
