"use client";

// Fast Fill: everything one product's bill needs, on one page - the product and
// its photo, every document, the shipment details, and the full costing sheet
// (order, payments with debit advices, freight, customs, clearance) with the bill
// download. It writes the same fields as the other tabs and saves as you type.

import clsx from "clsx";
import { Check, FileDown, Zap } from "lucide-react";
import { useStore, type Logistics, type MediaItem } from "@/lib/store";
import { computeOrderSummary, goodsPayments, valuationDates } from "@/lib/order-summary";
import { useFxRates, useRatesForDates, convert } from "@/lib/fx";
import { ProductSwitcher } from "./product-switcher";
import { PnlSheet, downloadBill } from "./order-summary-view";
import { DocRow } from "./doc-row";
import { MediaUpload } from "./media-upload";
import { Field, Text, Num, Toggle } from "./fields";

// Every document behind the bill. The file slots are the ones Post-Order uses,
// so a file uploaded here shows there too, and ticks the same checklist boxes.
const DOCS: { slot: string; ticks: (keyof Logistics)[]; label: string }[] = [
  { slot: "docInvoice", ticks: ["docInvoice", "ciCollected"], label: "Commercial Invoice" },
  { slot: "docPackingList", ticks: ["docPackingList", "packingListCollected"], label: "Packing List" },
  { slot: "blNumber", ticks: [], label: "Bill of Lading (B/L)" },
  { slot: "docBoE", ticks: ["docBoE"], label: "Bill of Entry (BoE) / checklist" },
  { slot: "docDO", ticks: ["docDO"], label: "Delivery Order / freight invoice" },
  { slot: "lcPayment", ticks: ["lcPayment"], label: "Payment proof / bank debit advices" },
];

function Card({ title, hint, children, className }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx("rounded-md border border-line bg-white p-4", className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow">{title}</p>
        {hint && <span className="text-[11px] text-muted">{hint}</span>}
      </div>
      {children}
    </section>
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
          <p className="text-[13px] text-muted">Everything one product&apos;s bill needs, on one page: documents, photo, costs. Saves as you type.</p>
        </div>
      </div>
      {p && (
        <button type="button" onClick={() => downloadBill(p, "INR", fx.rates, ratesByDate)}
          className="flex items-center gap-1.5 rounded-md bg-ink px-3.5 py-2 text-[13px] font-medium text-white hover:bg-ink/90">
          <FileDown className="h-4 w-4" /> Download bill (PDF)
        </button>
      )}
    </div>
  );

  if (!p) {
    return (
      <main className="px-7 py-6">
        {header}
        <ProductSwitcher />
        <p className="mt-6 text-[14px] text-muted">Pick a product above, or add a new one, to fill in its bill.</p>
      </main>
    );
  }

  const w = p.working;
  const l = p.logistics;
  const s = computeOrderSummary(p, fx.rates, ratesByDate);
  const files = (slot: string) => l.docImages?.[slot] ?? [];
  const setLog = <K extends keyof Logistics>(k: K, v: Logistics[K]) => patchProduct(p.id, "logistics", { ...l, [k]: v });
  const setDocs = (slot: string, ticks: (keyof Logistics)[], items: MediaItem[]) => {
    const docImages = { ...(l.docImages ?? {}) };
    if (items.length) docImages[slot] = items;
    else delete docImages[slot];
    patchProduct(p.id, "logistics", { ...l, ...Object.fromEntries(ticks.map((t) => [t, items.length > 0])), docImages });
  };
  const setWork = <K extends keyof typeof w>(k: K, v: (typeof w)[K]) => patchProduct(p.id, "working", { ...w, [k]: v });

  // What the bill still needs - each item is something on this page.
  const foreign = (w.rateCurrency ?? "INR") !== "INR";
  const pays = goodsPayments(p);
  const NEEDS: [string, boolean][] = [
    ["Product photo", !!(w.productMedia?.some((m) => m.kind === "image") || w.productImage)],
    ["Quantity", (w.moq || 0) > 0],
    ["Product cost", (w.rateValue || 0) > 0],
    ["Payments with their USD rate", pays.length > 0 && pays.every((x) => x.status !== "PAID" || !foreign || !!x.fxRate)],
    ["Bank charges", s.bank > 0],
    ["Freight", s.freight > 0],
    ["Freight forwarder", !!l.shippingAgentName?.trim()],
    ["Customs duty", s.duty > 0],
    ["Customs clearance agent", !!l.chaName?.trim()],
    ["Commercial Invoice", files("docInvoice").length > 0],
    ["Bill of Entry", files("docBoE").length > 0],
    ["Debit advices", files("lcPayment").length > 0],
  ];
  const done = NEEDS.filter(([, ok]) => ok).length;
  // Files only load once the product's full record is in; uploading before that would be overwritten.
  const loading = !!p._light;

  return (
    <main className="px-7 py-6">
      {header}
      <ProductSwitcher />

      {/* What's filled and what's still missing */}
      <Card title={`Ready for the bill · ${done} of ${NEEDS.length}`} hint="green = filled in" className="mt-4">
        <div className="flex flex-wrap gap-1.5">
          {NEEDS.map(([label, ok]) => (
            <span key={label} className={clsx("flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] ring-1 ring-inset",
              ok ? "bg-go/10 text-go ring-go/30" : "bg-surface text-muted ring-line")}>
              {ok ? <Check className="h-3 w-3" strokeWidth={3} /> : <span className="h-1.5 w-1.5 rounded-full bg-line-strong" />} {label}
            </span>
          ))}
        </div>
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="1 · Product">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Product name / SKU"><Text value={p.name} onChange={(v) => patchProduct(p.id, "name", v)} placeholder="e.g. sewingkit" /></Field>
            <Field label="Supplier"><Text value={p.supplier?.name ?? ""} onChange={(v) => patchProduct(p.id, "supplier", { ...p.supplier, name: v })} placeholder="supplier company" /></Field>
            <Field label="Invoice / PI number"><Text value={p.po?.poNumber ?? ""} onChange={(v) => patchProduct(p.id, "po", { ...p.po, poNumber: v })} placeholder="e.g. DDF260603" /></Field>
          </div>
          <div className="mt-4">
            {loading ? <p className="text-[12px] text-muted">Loading photos…</p> : (
              <MediaUpload label="Product photo (shown on the bill)" items={w.productMedia ?? []} uid={uid}
                onChange={(next) => setWork("productMedia", next)} />
            )}
          </div>
        </Card>

        <Card title="2 · Documents" hint="PDF or photo · the same files as Post-Order">
          {loading ? <p className="text-[12px] text-muted">Loading documents…</p> : (
            <div className="space-y-1.5">
              {DOCS.map((d) => (
                <DocRow key={d.slot} label={d.label} items={files(d.slot)} uid={uid} toggleLocked
                  collected={files(d.slot).length > 0 || d.ticks.some((t) => !!l[t])}
                  onChange={(items) => setDocs(d.slot, d.ticks, items)} />
              ))}
            </div>
          )}
          <p className="mt-2 text-[11px] text-muted">Debit advices uploaded in the Payments box below are saved here automatically, under payment proof.</p>
        </Card>
      </div>

      <Card title="3 · Shipment" className="mt-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Port of loading"><Text value={l.pol ?? ""} onChange={(v) => setLog("pol", v)} placeholder="e.g. Ningbo" /></Field>
          <Field label="Port of discharge"><Text value={l.pod ?? ""} onChange={(v) => setLog("pod", v)} placeholder="e.g. Nhava Sheva" /></Field>
          <Field label="Bill of Lading no."><Text value={l.blNumber ?? ""} onChange={(v) => setLog("blNumber", v)} placeholder="B/L number" /></Field>
          <Field label="Packages"><Num value={l.packages || 0} onChange={(v) => setLog("packages", v)} blankZero placeholder="cartons" /></Field>
          <Field label="Dispatch date (ETD)"><input type="date" value={l.etd || ""} onChange={(e) => setLog("etd", e.target.value)} className="h-10 w-full rounded-sm border border-line bg-white px-3 text-[14px] text-ink focus:border-link focus:outline-none" /></Field>
          <Field label="Arrival date (ETA)"><input type="date" value={l.eta || ""} onChange={(e) => setLog("eta", e.target.value)} className="h-10 w-full rounded-sm border border-line bg-white px-3 text-[14px] text-ink focus:border-link focus:outline-none" /></Field>
          <Field label="Gross weight (kg)"><Num value={l.grossWeightKg || 0} onChange={(v) => setLog("grossWeightKg", v)} blankZero placeholder="0" /></Field>
          <Field label="Volume (CBM)"><Num value={l.volumeCbm || 0} onChange={(v) => setLog("volumeCbm", v)} blankZero placeholder="0" /></Field>
        </div>
      </Card>

      <section className="mt-4 overflow-hidden rounded-md border border-line bg-white">
        <div className="border-b border-line px-4 py-3">
          <p className="eyebrow">4 · Costs &amp; payments</p>
          <p className="mt-0.5 text-[12px] text-muted">Order and product cost · advance and balance payments (upload the debit advice to fill them) · freight and forwarder · customs duty · customs clearance. Figures in INR.</p>
        </div>
        <PnlSheet p={p} show="INR" dispSym="₹" rates={fx.rates} ratesByDate={ratesByDate}
          toDisp={(n, from) => convert(n, from, "INR", fx.rates)} />
      </section>

      <Card title="5 · Third-party payment (if any)" hint="shown on the bill, never added to the cost" className="mt-4">
        <Toggle on={!!w.thirdPartyPayment} onChange={(v) => setWork("thirdPartyPayment", v)} label="Paid through a third party" />
        {w.thirdPartyPayment && (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Company"><Text value={w.thirdPartyCompany ?? ""} onChange={(v) => setWork("thirdPartyCompany", v)} placeholder="third-party company" /></Field>
            <Field label="Commission %"><Num value={w.thirdPartyCommissionPct || 0} onChange={(v) => setWork("thirdPartyCommissionPct", v)} blankZero placeholder="0" /></Field>
          </div>
        )}
      </Card>
    </main>
  );
}
