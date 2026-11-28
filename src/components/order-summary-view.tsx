"use client";

// Order Summary — a per-product P&L sheet. Rolls up amounts, payments, dates and
// approval status from the pipeline, lets the team edit any figure inline (before
// downloading the bill), and offers a "Show in" currency filter that converts
// every displayed/summary figure into one currency using live FX rates.

import { useState } from "react";
import clsx from "clsx";
import {
  Receipt,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  PackageOpen,
  Check,
  Minus,
  X,
  FileDown,
  RefreshCw,
  Search,
} from "lucide-react";
import { useStore, itemLabel, type Product, type Expenses, type Working, type Logistics, type CurrencyCode, type ExpenseMoneyField } from "@/lib/store";
import { bankChargesInr, computeOrderSummary, convertPayment, goodsPaid, goodsPayments, expenseCurrency, paymentCurrency, expensesIn, valuationDates } from "@/lib/order-summary";
import { openOrderBill } from "@/lib/bill";
import { PaymentsEditor } from "./payments-editor";
import { useFxRates, useRatesForDates, convert, CURRENCY_SYMBOL } from "@/lib/fx";
import { SpotlightCard } from "./spotlight-card";
import { Reveal, Stagger, Item } from "./motion";

const CURRENCIES: CurrencyCode[] = ["INR", "USD", "CNY"];

export function downloadBill(
  p: Product,
  show: CurrencyCode,
  rates: Record<string, number> | null,
  ratesByDate: Record<string, Record<string, number> | null>
) {
  const date = new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  openOrderBill(p, date, show, rates, ratesByDate);
}

function fmtMoney(sym: string, n: number) {
  return `${sym}${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

// Per-unit price entry. Kept as text while typing so "0." and "0.29" can be
// typed (a number input drops a leading "0"); the total is set from it.
function FieldUnitPrice({ label, sym, value, onChange, disabled, hint }: {
  label: string; sym: string; value: number; onChange: (v: number) => void; disabled?: boolean; hint?: string;
}) {
  const [text, setText] = useState<string | null>(null); // null = not being edited
  const shown = text ?? (value > 0 ? String(Math.round(value * 1e4) / 1e4) : "");
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-body">{label}</span>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">{sym}</span>
        <input type="text" inputMode="decimal" disabled={disabled} value={shown} placeholder="0.00"
          onFocus={() => setText(shown)} onBlur={() => setText(null)}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
            setText(raw);
            const n = parseFloat(raw);
            onChange(Number.isFinite(n) ? n : 0);
          }}
          className="figure h-10 w-full rounded-sm border border-line bg-white pl-7 pr-3 text-[14px] text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15 disabled:bg-surface disabled:text-muted" />
      </div>
      {hint && <span className="mt-1 block text-[10.5px] text-muted">{hint}</span>}
    </label>
  );
}

// Unit prices always carry two decimals — "₹88.90", not "₹88.9".
function fmtUnit(sym: string, n: number) {
  return `${sym}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function OrderSummaryView() {
  const { products, ensureFull } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [show, setShow] = useState<CurrencyCode>("INR"); // display currency
  const fx = useFxRates();

  const dispSym = CURRENCY_SYMBOL[show];
  // Convert an amount (in its source currency) into the chosen display currency.
  const toDisp = (amount: number, from: CurrencyCode) => convert(amount, from, show, fx.rates);

  // computeOrderSummary normalises every per-field currency into each product's
  // own product currency using live rates; toDisp then converts that base into
  // the chosen display currency.
  // Each product's payments are valued at the rate on their own date.
  const [query, setQuery] = useState("");
  const ratesByDate = useRatesForDates(products.flatMap(valuationDates));
  const allRows = products.map((p) => ({ p, s: computeOrderSummary(p, fx.rates, ratesByDate) }));
  // Search across the fields you'd actually look a product up by. Totals below
  // are computed from the filtered rows, so they answer "what does this
  // supplier owe me" rather than always showing the whole book.
  const q = query.trim().toLowerCase();
  const rows = q
    ? allRows.filter(({ p }) =>
        `${p.name} ${p.category} ${p.supplier?.name ?? ""} ${p.po?.poNumber ?? ""} ${p.sourcing?.inputs?.itemName ?? ""} ${p.logistics?.shippingAgentName ?? ""}`
          .toLowerCase()
          .includes(q)
      )
    : allRows;

  // Portfolio totals — converted to the display currency per product source.
  const tot = rows.reduce(
    (a, { p, s }) => {
      const prodCur = p.working.rateCurrency ?? "INR";
      // Goods at the rate actually paid; expenses at today's (they're INR anyway).
      const goods = convertPayment(p, s.goodsTotal, "rateValue", prodCur, show, fx.rates, ratesByDate);
      const expenses = toDisp(s.expensesTotal, prodCur); // expenses entered in product currency
      a.goods += goods;
      a.expenses += expenses;
      a.final += goods + expenses;
      a.selling += toDisp(s.sellingTotal, prodCur);
      a.profit += toDisp(s.profit, prodCur);
      return a;
    },
    { goods: 0, expenses: 0, final: 0, selling: 0, profit: 0 }
  );

  const STATS: { label: string; value: string; note: string; tone?: "go" | "block" }[] = [
    { label: "Total order value", value: fmtMoney(dispSym, tot.goods), note: "goods, all products" },
    { label: "Total expenses", value: fmtMoney(dispSym, tot.expenses), note: "freight, duty, CHA, last-mile" },
    { label: "Final landed cost", value: fmtMoney(dispSym, tot.final), note: "goods + expenses" },
    {
      label: tot.profit >= 0 ? "Projected profit" : "Projected loss",
      value: fmtMoney(dispSym, Math.abs(tot.profit)),
      note: "vs expected revenue",
      tone: tot.selling > 0 ? (tot.profit >= 0 ? "go" : "block") : undefined,
    },
  ];

  return (
    <main className="px-7 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ink text-white">
            <Receipt className="h-4.5 w-4.5" />
          </span>
          <div>
            <h1 className="font-display text-[22px] font-medium tracking-tight text-ink">Order Summary</h1>
            <p className="text-[13px] text-muted">Per-product P&amp;L — edit any figure inline, then download the bill.</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Search across product, supplier, category and invoice number */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search product, supplier, invoice…"
              className="h-9 w-[280px] rounded-sm border border-line bg-white pl-9 pr-8 text-[13px] text-ink placeholder:text-muted focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                title="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted transition hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {query && (
            <span className="text-[12px] text-muted">
              {rows.length} of {allRows.length}
            </span>
          )}

        {/* Currency conversion filter */}
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-medium text-muted">Show in</span>
          <select
            value={show}
            onChange={(e) => setShow(e.target.value as CurrencyCode)}
            className="h-9 appearance-none rounded-sm border border-line bg-white px-3 text-[13px] font-medium text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15"
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button
            onClick={fx.refresh}
            disabled={fx.loading}
            title={fx.updatedAt ? `Live rate, updated ${new Date(fx.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Fetch live rates"}
            className="flex h-9 w-9 items-center justify-center rounded-sm border border-line bg-white text-muted transition hover:text-ink disabled:opacity-50"
          >
            <RefreshCw className={clsx("h-4 w-4", fx.loading && "animate-spin")} />
          </button>
        </div>
        </div>
      </div>

      {!fx.rates && (
        <p className="mb-3 text-[12px] text-muted">Fetching live exchange rates… amounts show in their entered currency until rates load.</p>
      )}

      <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STATS.map((s) => (
          <Item key={s.label}>
            <SpotlightCard className="p-5">
              <p className="figure text-3xl font-semibold leading-none text-ink">
                <span className={clsx(s.tone === "go" && "text-go", s.tone === "block" && "text-block")}>{s.value}</span>
              </p>
              <p className="mt-2 text-[14px] font-medium text-body">{s.label}</p>
              <p className="mt-0.5 text-[12px] text-muted">{s.note}</p>
            </SpotlightCard>
          </Item>
        ))}
      </Stagger>

      <Reveal className="mt-5" delay={0.1}>
        <SpotlightCard className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3">
            <span className="eyebrow">Per-product P&amp;L</span>
            <span className="text-[11px] text-muted">All figures in {show}</span>
          </div>

          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-lg bg-ink text-white">
                <PackageOpen className="h-6 w-6" />
              </div>
              <p className="max-w-sm text-[14px] text-muted">
                {q
                  ? `No product matches "${query.trim()}". Try a supplier name or invoice number.`
                  : "No products yet. Once a product is in the pipeline, its financial summary appears here."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1780px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line bg-surface">
                    <th className="w-8 px-3 py-2.5" />
                    <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Product</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted">Qty</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted" title="Goods only - what the supplier was paid, no freight, duty or charges">Product cost</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted" title="Product cost divided by quantity">Product cost / unit</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted" title="Bank charges on the payments (debit advice), without GST">Bank charges</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted" title="BCD + SWS (+ AIDC) - IGST excluded, it is input credit">Customs duty</th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted" title="Forwarder name, and freight + destination charges">Freight forwarder</th>
                    <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted" title="Clearing agent (CHA) name, and their charges">Customs clearance</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted">Paid</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted">Expenses</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted">Landed cost</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted">Landed / unit</th>
                    <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-muted">Profit / loss</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ p, s }) => {
                    const prodCur = p.working.rateCurrency ?? "INR";
                    const c = (n: number) => toDisp(n, prodCur);
                    const cPay = (n: number, field: "rateValue" | "advancePaid") =>
                      convertPayment(p, n, field, prodCur, show, fx.rates, ratesByDate);
                    const order = cPay(s.goodsTotal, "rateValue");
                    const profit = c(s.profit);
                    return (
                      <SummaryRow
                        key={p.id}
                        p={p}
                        ratesByDate={ratesByDate}
                        open={openId === p.id}
                        onToggle={() => { setOpenId((cur) => (cur === p.id ? null : p.id)); ensureFull(p.id); }}
                        dispSym={dispSym}
                        show={show}
                        rates={fx.rates}
                        toDisp={toDisp}
                        cells={{
                          qty: s.totalQty,
                          order,
                          paid: cPay(s.advancePaid, "advancePaid"),
                          freight: c(s.freight),
                          expenses: c(s.expensesTotal),
                          final: order + c(s.expensesTotal),
                          // Same maths as the bill: landed cost / order quantity.
                          perUnit: s.totalQty > 0 ? (order + c(s.expensesTotal)) / s.totalQty : 0,
                          // Goods only, per unit: what one unit cost from the supplier.
                          productUnit: s.totalQty > 0 ? order / s.totalQty : 0,
                          profit,
                          profitable: s.profitable,
                        }}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SpotlightCard>
      </Reveal>
    </main>
  );
}

function SummaryRow({
  p,
  open,
  onToggle,
  dispSym,
  show,
  rates,
  ratesByDate,
  toDisp,
  cells,
}: {
  p: Product;
  open: boolean;
  onToggle: () => void;
  dispSym: string;
  show: CurrencyCode;
  rates: Record<string, number> | null;
  ratesByDate: Record<string, Record<string, number> | null>;
  toDisp: (n: number, from: CurrencyCode) => number;
  cells: { qty: number; order: number; productUnit: number; freight: number; paid: number; expenses: number; final: number; perUnit: number; profit: number; profitable: boolean | null };
}) {
  const { patchProduct } = useStore();
  const e = p.expenses;
  const l = p.logistics;
  const pays = goodsPayments(p);
  // Typing in a table cell must not open/close the row.
  const stop = (ev: React.MouseEvent) => ev.stopPropagation();
  // Table entries are typed in rupees: a still-empty field on another currency switches to INR.
  const symOf = (k: ExpenseMoneyField) => CURRENCY_SYMBOL[(e[k] as number) > 0 ? expenseCurrency(p, k) : "INR"];
  const setExp = (k: ExpenseMoneyField, n: number) => {
    const toInr = !((e[k] as number) > 0) && expenseCurrency(p, k) !== "INR";
    patchProduct(p.id, "expenses", { ...e, [k]: n, ...(toInr ? { fieldCurrency: { ...(e.fieldCurrency ?? {}), [k]: "INR" as CurrencyCode } } : {}) });
  };
  const setLog = (k: "shippingAgentName" | "chaName", v: string) => patchProduct(p.id, "logistics", { ...l, [k]: v });
  const setPayCharge = (id: string, n: number) =>
    patchProduct(p.id, "payments", (p.payments ?? []).map((x) => (x.id === id ? { ...x, bankCharges: n > 0 ? n : undefined } : x)));
  // Itemised freight (DO / THC / CFS...) is edited in the product's sheet; a single figure here.
  const itemised = (["doCharge", "thcCharge", "cfsCharge", "wgmtCharge", "gstCharge"] as const).some((k) => (e[k] || 0) > 0)
    || ((e.freightActual || 0) > 0 && !(e.oceanFreight > 0));
  return (
    <>
      <tr
        onClick={onToggle}
        className={clsx("cursor-pointer border-b border-line align-middle transition-colors hover:bg-surface", open && "bg-surface")}
      >
        <td className="px-3 py-3">
          <ChevronDown className={clsx("h-4 w-4 text-muted transition-transform", open && "rotate-180 text-ink")} />
        </td>
        <td className="px-3 py-3">
          <span className="text-[14px] font-medium text-ink">{p.name}</span>
          <p className="text-[11.5px] text-muted">{itemLabel(p) || p.category || "—"} · {p.working.rate}</p>
        </td>
        <td className="px-3 py-3 text-right figure text-[13px] text-ink">{cells.qty > 0 ? cells.qty.toLocaleString() : "—"}</td>
        <td className="px-3 py-3 text-right figure text-[13px] text-ink">{cells.order > 0 ? fmtMoney(dispSym, cells.order) : "—"}</td>
        <td className="px-3 py-3 text-right">
          {cells.productUnit > 0 ? (
            <>
              <span className="figure block text-[13px] text-ink">{fmtUnit(dispSym, cells.productUnit)}</span>
              {(p.sourcing?.inputs?.packUnits || 1) > 1 && (
                <span className="figure block text-[11px] text-muted">
                  {fmtUnit(dispSym, cells.productUnit / (p.sourcing.inputs.packUnits || 1))} / pc
                </span>
              )}
            </>
          ) : (
            <span className="text-[13px] text-muted">—</span>
          )}
        </td>
        <td className="w-[150px] cursor-default px-2 py-2" onClick={stop}>
          {pays.length ? pays.map((x) => (
            <CellNum key={x.id} label={x.type === "DEPOSIT" ? "Adv" : x.type === "BALANCE" ? "Bal" : "Oth"} prefix="₹"
              value={x.bankCharges ?? 0} onChange={(n) => setPayCharge(x.id, n)} placeholder="charges" />
          )) : (
            <button type="button" onClick={onToggle} className="text-[11.5px] font-medium text-link hover:underline">+ add a payment</button>
          )}
        </td>
        <td className="w-[140px] cursor-default px-2 py-2" onClick={stop}>
          <CellNum prefix={symOf("dutyActual")} value={e.dutyActual || 0} onChange={(n) => setExp("dutyActual", n)} placeholder="duty" />
        </td>
        <td className="w-[220px] cursor-default px-2 py-2" onClick={stop}>
          <CellText value={l.shippingAgentName || ""} onChange={(v) => setLog("shippingAgentName", v)} placeholder="forwarder name" />
          {itemised ? (
            <span className="figure mt-1 block px-1.5 text-[11.5px] text-muted" title="Itemised freight - open the product to edit">{fmtMoney(dispSym, cells.freight)} freight</span>
          ) : (
            <CellNum prefix={symOf("oceanFreight")} value={e.oceanFreight || 0} onChange={(n) => setExp("oceanFreight", n)} placeholder="freight" />
          )}
        </td>
        <td className="w-[200px] cursor-default px-2 py-2" onClick={stop}>
          <CellText value={l.chaName || ""} onChange={(v) => setLog("chaName", v)} placeholder="clearing agent name" />
          <CellNum prefix={symOf("chaCharges")} value={e.chaCharges || 0} onChange={(n) => setExp("chaCharges", n)} placeholder="charges" />
        </td>
        <td className="px-3 py-3 text-right figure text-[13px] text-go">{cells.paid > 0 ? fmtMoney(dispSym, cells.paid) : "—"}</td>
        <td className="px-3 py-3 text-right figure text-[13px] text-body">{cells.expenses > 0 ? fmtMoney(dispSym, cells.expenses) : "—"}</td>
        <td className="px-3 py-3 text-right figure text-[13px] font-semibold text-ink">{cells.final > 0 ? fmtMoney(dispSym, cells.final) : "—"}</td>
        <td className="px-3 py-3 text-right">
          {cells.perUnit > 0 ? (
            <>
              <span className="figure block text-[13px] font-semibold text-ink">{fmtUnit(dispSym, cells.perUnit)}</span>
              {/* Sets / packs: also show the price of one piece inside the unit. */}
              {(p.sourcing?.inputs?.packUnits || 1) > 1 && (
                <span className="figure block text-[11px] text-muted">
                  {fmtUnit(dispSym, cells.perUnit / (p.sourcing.inputs.packUnits || 1))} / pc
                </span>
              )}
            </>
          ) : (
            <span className="text-[13px] text-muted">—</span>
          )}
        </td>
        <td className="px-3 py-3 text-right">
          <div className="flex items-center justify-end gap-3">
            {cells.profitable === null ? (
              <span className="text-[12px] text-muted">set price</span>
            ) : (
              <span className={clsx("figure inline-flex items-center gap-1 text-[13px] font-semibold", cells.profitable ? "text-go" : "text-block")}>
                {cells.profitable ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                {fmtMoney(dispSym, Math.abs(cells.profit))}
              </span>
            )}
            <button
              onClick={(ev) => { ev.stopPropagation(); downloadBill(p, show, rates, ratesByDate); }}
              title="Download order bill (PDF)"
              className="flex items-center gap-1 rounded-md border border-line bg-white px-2 py-1 text-[12px] font-medium text-ink transition hover:bg-surface"
            >
              <FileDown className="h-3.5 w-3.5" /> Bill
            </button>
          </div>
        </td>
      </tr>

      {open && (
        <tr className="bg-surface">
          <td colSpan={14} className="p-0">
            <PnlSheet p={p} show={show} dispSym={dispSym} rates={rates}
              ratesByDate={ratesByDate} toDisp={toDisp} />
          </td>
        </tr>
      )}
    </>
  );
}

// The detailed P&L sheet — everything editable. Inputs stay in each value's own
// source currency (so you edit the real saved number); summary/P&L figures are
// converted into the chosen display currency.
export function PnlSheet({
  p,
  show,
  dispSym,
  rates,
  ratesByDate,
  toDisp,
}: {
  p: Product;
  show: CurrencyCode;
  dispSym: string;
  rates: Record<string, number> | null;
  ratesByDate: Record<string, Record<string, number> | null>;
  toDisp: (n: number, from: CurrencyCode) => number;
}) {
  const { patchProduct } = useStore();
  const e = p.expenses;
  const w = p.working;
  const l = p.logistics;
  const prodCur = w.rateCurrency ?? "INR";
  const shipCur = w.shipmentCurrency ?? "INR";

  const setExpense = <K extends keyof Expenses>(key: K, value: Expenses[K]) =>
    patchProduct(p.id, "expenses", { ...e, [key]: value });
  const setWorking = <K extends keyof Working>(key: K, value: Working[K]) =>
    patchProduct(p.id, "working", { ...w, [key]: value });
  const setLogistics = <K extends keyof Logistics>(key: K, value: Logistics[K]) =>
    patchProduct(p.id, "logistics", { ...l, [key]: value });

  // Pieces per unit (set/pack) — a set-of-5 pouch listing has packUnits=5, so a
  // ₹53 "per unit" price is really ₹10.60 per piece. Lives on sourcing.inputs
  // (packUnits already existed there, unused by any view until now).
  const packUnits = p.sourcing?.inputs?.packUnits || 1;
  const setPackUnits = (v: number) =>
    patchProduct(p.id, "sourcing", { ...p.sourcing, inputs: { ...p.sourcing.inputs, packUnits: v || 1 } });

  // Per-field currency: resolve and update. Overrides live in expenses.fieldCurrency
  // / working.paymentCurrency; clearing one back to the section currency just drops
  // the key. Each setter writes a fresh map so the store auto-save fires.
  const expCur = (k: ExpenseMoneyField) => expenseCurrency(p, k);
  const setExpCur = (k: ExpenseMoneyField, c: CurrencyCode) =>
    patchProduct(p.id, "expenses", { ...e, fieldCurrency: { ...(e.fieldCurrency ?? {}), [k]: c } });
  const payCur = (k: "rateValue" | "advancePaid" | "shipmentValue" | "shipmentAdvance") => paymentCurrency(p, k);
  const setPayCur = (k: "rateValue" | "advancePaid" | "shipmentValue" | "shipmentAdvance", c: CurrencyCode) =>
    patchProduct(p.id, "working", { ...w, paymentCurrency: { ...(w.paymentCurrency ?? {}), [k]: c } });

  // Derived figures in the display currency — each amount converted from its own
  // resolved currency.
  // Payments are valued at the rate they were actually settled at, same as the bill.
  const cPay = (n: number, field: "rateValue" | "advancePaid" | "shipmentAdvance") =>
    convertPayment(p, n, field, payCur(field), show, rates, ratesByDate);
  const goodsTotal = cPay(w.rateValue || 0, "rateValue");
  const prodAdv = cPay(Math.min(goodsPaid(p), w.rateValue || 0), "advancePaid");
  const shipAdv = cPay(Math.min(w.shipmentAdvance || 0, w.shipmentValue || 0), "shipmentAdvance");
  const freightFields: ExpenseMoneyField[] = ["oceanFreight", "doCharge", "thcCharge", "cfsCharge", "wgmtCharge", "gstCharge"];
  const otherFields: ExpenseMoneyField[] = ["dutyActual", "chaCharges", "lastMileCost", "otherExpense"];
  // Total expenses in the display currency — convert each field from its own currency.
  const expensesDisp = expensesIn(p, show, rates);
  const finalDisp = goodsTotal + expensesDisp;
  const perUnit = (w.moq || 0) > 0 ? finalDisp / (w.moq as number) : 0;
  // Per piece = per unit split across the pieces in each unit (set/pack). Only
  // meaningfully different from "per unit" when packUnits > 1 (a set of 5, say).
  const perPiece = packUnits > 1 ? perUnit / packUnits : perUnit;
  const arrived = !!l.handedToInventory;
  const outstanding = Math.max(finalDisp - (prodAdv + shipAdv), 0);

  // Every individual cost line, in the display currency (for the itemised
  // breakdown). Product/expense amounts are entered in the product currency.
  const COST_LABELS: Record<string, string> = {
    oceanFreight: "Ocean freight", doCharge: "DO charge", thcCharge: "THC (terminal handling)",
    cfsCharge: "CFS (freight station)", wgmtCharge: "WGMT (weighment)", gstCharge: "GST on charges",
    dutyActual: "Customs duty (BCD + SWS)", chaCharges: "CHA charges", lastMileCost: "Last-mile (extra)",
    otherExpense: "Other", indiaTransport: "Port-to-warehouse transport",
  };
  const costLines: { label: string; amount: number }[] = [
    ...[...freightFields, ...otherFields].map((k) => ({ label: COST_LABELS[k as string], amount: toDisp((e[k] as number) || 0, expCur(k)) })),
    { label: COST_LABELS.indiaTransport, amount: toDisp(l.indiaTransportCost || 0, prodCur) },
    { label: "Bank charges on payments", amount: toDisp(bankChargesInr(p), "INR") },
  ].filter((x) => x.amount > 0);

  const FREIGHT_META: Record<string, { label: string; hint: string }> = {
    oceanFreight: { label: "Ocean freight", hint: "POL → POD" },
    doCharge: { label: "DO charge", hint: "delivery order" },
    thcCharge: { label: "THC", hint: "terminal handling" },
    cfsCharge: { label: "CFS", hint: "freight station" },
    wgmtCharge: { label: "WGMT", hint: "weighment" },
    gstCharge: { label: "GST", hint: "on destination charges" },
  };
  const OTHER_META: Record<string, { label: string; hint: string }> = {
    dutyActual: { label: "Customs duty", hint: "BCD + SWS — IGST excluded (input credit)" },
    chaCharges: { label: "CHA charges", hint: "clearing agent fees" },
    lastMileCost: { label: "Last-mile (extra)", hint: "adds to India transport" },
    otherExpense: { label: "Other", hint: "inspection, insurance…" },
  };

  return (
    <div className="border-t border-line px-5 py-5">
      <p className="mb-3 text-[11px] text-muted">
        Inputs are in each value&apos;s own currency. Summary figures shown in <strong className="text-ink">{show}</strong>.
      </p>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1fr]">
        {/* Left: editable order + payments + approvals */}
        <div className="space-y-4">
          {/* Order — editable */}
          <div className="rounded-md border border-line bg-white p-4">
            <p className="eyebrow mb-3">Order</p>
            <div className="grid grid-cols-2 gap-3">
              <FieldNum label="Quantity (MOQ)" value={w.moq} onChange={(v) => setWorking("moq", v)} />
              <FieldNum label="Pieces / unit" value={packUnits} onChange={setPackUnits} />
              <FieldSelect label="Rate term" value={w.rate} options={["FOB", "CIF", "EXW", "FCA"]} onChange={(v) => setWorking("rate", v as Working["rate"])} />
              <FieldDate label="Start date" value={w.productionStart} onChange={(v) => setWorking("productionStart", v)} />
              <FieldDate label="End date (out-of-charge)" value={l.outOfChargeDate} onChange={(v) => setLogistics("outOfChargeDate", v)} />
            </div>
          </div>

          {/* Payments — editable, each field in its own currency */}
          <div className="rounded-md border border-line bg-white p-4">
            <p className="eyebrow mb-3">Product payment</p>
            <div className="grid grid-cols-2 gap-3">
              <FieldUnitPrice
                label={`Product cost per unit (${payCur("rateValue")})`}
                sym={CURRENCY_SYMBOL[payCur("rateValue")]}
                value={(w.moq || 0) > 0 ? (w.rateValue || 0) / (w.moq as number) : 0}
                disabled={!(w.moq > 0)}
                hint={(w.moq || 0) > 0 && goodsTotal > 0 ? `= ${fmtUnit(dispSym, goodsTotal / (w.moq as number))} per unit in ${show}` : "enter the quantity first"}
                onChange={(n) => setWorking("rateValue", Math.round(n * (w.moq || 0) * 1e4) / 1e4)}
              />
              <FieldMoney label="Product cost (total)" cur={payCur("rateValue")} onCur={(c) => setPayCur("rateValue", c)} value={w.rateValue} onChange={(v) => setWorking("rateValue", v)} />
              {goodsPayments(p).length > 0 ? (
                <div>
                  <span className="mb-1 block text-[12px] font-medium text-body">Paid so far</span>
                  <div className="figure flex h-10 items-center rounded-sm border border-line bg-surface px-3 text-[14px] text-ink">
                    {CURRENCY_SYMBOL[prodCur]}{goodsPaid(p).toLocaleString()}
                    <span className="ml-auto text-[11px] text-muted">from payments below</span>
                  </div>
                </div>
              ) : (
                <FieldMoney label="Advance paid" cur={payCur("advancePaid")} onCur={(c) => setPayCur("advancePaid", c)} value={w.advancePaid} onChange={(v) => setWorking("advancePaid", v)} />
              )}
            </div>
            <div className="mt-3">
              <PaymentsEditor p={p} onChange={(next) => patchProduct(p.id, "payments", next)}
                onAttach={(f) => patchProduct(p.id, "logistics", { ...l, lcPayment: true, docImages: { ...l.docImages, lcPayment: [...(l.docImages?.lcPayment ?? []), f] } })} />
            </div>

            <p className="eyebrow mb-3 mt-4">Shipment payment</p>
            <div className="grid grid-cols-2 gap-3">
              <FieldMoney label="Total" cur={payCur("shipmentValue")} onCur={(c) => setPayCur("shipmentValue", c)} value={w.shipmentValue} onChange={(v) => setWorking("shipmentValue", v)} />
              <FieldMoney label="Advance paid" cur={payCur("shipmentAdvance")} onCur={(c) => setPayCur("shipmentAdvance", c)} value={w.shipmentAdvance} onChange={(v) => setWorking("shipmentAdvance", v)} />
            </div>
            <p className="mt-2 text-[10.5px] text-muted">Each amount can be entered in its own currency; totals convert live.</p>
          </div>

          {/* Approvals (read-only status) */}
          <div className="rounded-md border border-line bg-white p-4">
            <p className="eyebrow mb-3">Approvals &amp; status</p>
            <ul className="grid grid-cols-2 gap-2">
              {computeOrderSummary(p).approvals.map((a) => (
                <li key={a.label} className="flex items-center gap-2">
                  <span className={clsx("flex h-5 w-5 shrink-0 items-center justify-center rounded-full",
                    a.ok === true ? "bg-go/12 text-go" : a.ok === false ? "bg-block/12 text-block" : "bg-surface text-line-strong")}>
                    {a.ok === true ? <Check className="h-3 w-3" strokeWidth={3} /> : a.ok === false ? <X className="h-3 w-3" strokeWidth={3} /> : <Minus className="h-3 w-3" />}
                  </span>
                  <span className={clsx("text-[12.5px]", a.ok === true ? "text-ink" : "text-muted")}>{a.label}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Right: editable expenses + converted P&L */}
        <div className="space-y-4">
          <div className="rounded-md border border-line bg-white p-4">
            <p className="eyebrow mb-3">Freight &amp; destination</p>
            <label className="mb-2.5 block">
              <span className="mb-1 block text-[12px] font-medium text-body">Freight forwarder</span>
              <input type="text" value={l.shippingAgentName || ""} onChange={(ev) => setLogistics("shippingAgentName", ev.target.value)} placeholder="forwarder name"
                className="h-10 w-full rounded-sm border border-line bg-white px-3 text-[14px] text-ink focus:border-link focus:outline-none" />
            </label>
            <div className="space-y-2.5">
              {freightFields.map((k) => (
                <ExpenseInput key={k} cur={expCur(k)} onCur={(c) => setExpCur(k, c)} label={FREIGHT_META[k].label} hint={FREIGHT_META[k].hint}
                  value={(e[k] as number) || 0} onChange={(v) => setExpense(k, v as never)} />
              ))}
            </div>
          </div>

          <div className="rounded-md border border-line bg-white p-4">
            <p className="eyebrow mb-3">Other expenses</p>
            <label className="mb-2.5 block">
              <span className="mb-1 block text-[12px] font-medium text-body">Customs clearance agent (CHA)</span>
              <input type="text" value={l.chaName || ""} onChange={(ev) => setLogistics("chaName", ev.target.value)} placeholder="clearing agent name"
                className="h-10 w-full rounded-sm border border-line bg-white px-3 text-[14px] text-ink focus:border-link focus:outline-none" />
            </label>
            <div className="space-y-2.5">
              {otherFields.map((k) => (
                <ExpenseInput key={k} cur={expCur(k)} onCur={(c) => setExpCur(k, c)} label={OTHER_META[k].label} hint={OTHER_META[k].hint}
                  value={(e[k] as number) || 0} onChange={(v) => setExpense(k, v as never)} />
              ))}
              <div className="border-t border-line pt-2.5">
                <ExpenseInput cur={expCur("sellingPriceTotal")} onCur={(c) => setExpCur("sellingPriceTotal", c)} label="Expected revenue" hint="total selling value"
                  value={e.sellingPriceTotal || 0} onChange={(v) => setExpense("sellingPriceTotal", v as never)} />
              </div>
            </div>
          </div>

          {/* Cost summary — itemised cost lines, then totals, in display currency */}
          <div className="rounded-md border border-line bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="eyebrow">Cost summary</p>
              <span className="text-[11px] text-muted">in {show}</span>
            </div>
            <dl className="space-y-2 text-[13px]">
              {/* Itemised expense lines first */}
              {costLines.length > 0 ? (
                costLines.map((c) => <Line key={c.label} label={c.label} value={fmtMoney(dispSym, c.amount)} muted />)
              ) : (
                <p className="text-[12px] text-muted">No expenses recorded yet.</p>
              )}
              <div className="border-t border-line pt-2">
                <Line label="Total expenses" value={fmtMoney(dispSym, expensesDisp)} bold />
              </div>

              {/* Goods + all-in landed cost */}
              <div className="border-t border-line pt-2">
                <Line label="Product cost (goods only)" value={fmtMoney(dispSym, goodsTotal)} />
                {(w.moq || 0) > 0 && <Line label="Product cost per unit" value={fmtUnit(dispSym, goodsTotal / (w.moq as number))} muted />}
              </div>
              <div className="border-t border-line pt-2">
                <Line label="= Total landed cost" value={fmtMoney(dispSym, finalDisp)} bold />
                <p className="mt-0.5 text-right text-[11px] text-muted">
                  {(w.moq || 0) > 0 ? `landed ${fmtMoney(dispSym, perUnit)} / unit` : ""}
                  {(w.moq || 0) > 0 && packUnits > 1 ? ` (${fmtMoney(dispSym, perPiece)} / piece)` : ""}
                  {(w.moq || 0) > 0 ? " · " : ""}factory → our warehouse, all-in
                </p>
              </div>

              {!arrived && (
                <div className="flex items-center justify-between rounded-md bg-block/10 px-2.5 py-1.5 ring-1 ring-inset ring-block/20">
                  <span className="text-[13px] font-medium text-block">Pending / amount due</span>
                  <span className="figure text-[14px] font-semibold text-block">{fmtMoney(dispSym, outstanding)}</span>
                </div>
              )}
            </dl>
            <button
              onClick={() => downloadBill(p, show, rates, ratesByDate)}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-[14px] font-medium text-white transition hover:bg-brand-600"
            >
              <FileDown className="h-4 w-4" /> Download order bill (PDF)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---- small editable field helpers --------------------------------------------

function FieldNum({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-body">{label}</span>
      <input type="number" value={value || ""} onChange={(e) => onChange(parseFloat(e.target.value) || 0)} placeholder="0"
        className="figure h-10 w-full rounded-sm border border-line bg-white px-3 text-[14px] text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15" />
    </label>
  );
}

function FieldMoney({ label, cur, onCur, value, onChange }: { label: string; cur: CurrencyCode; onCur: (c: CurrencyCode) => void; value: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-body">{label}</span>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">{CURRENCY_SYMBOL[cur]}</span>
        <input type="number" value={value || ""} onChange={(e) => onChange(parseFloat(e.target.value) || 0)} placeholder="0"
          className="figure h-10 w-full rounded-sm border border-line bg-white pl-7 pr-[68px] text-[14px] text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15" />
        <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
          <CurrencyMini value={cur} onChange={onCur} />
        </span>
      </div>
    </label>
  );
}

function FieldDate({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-body">{label}</span>
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-sm border border-line bg-white px-3 text-[13px] text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15" />
    </label>
  );
}

function FieldSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-medium text-body">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full appearance-none rounded-sm border border-line bg-white px-3 text-[14px] text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15">
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

// Inputs that live inside the Order Summary table: dashed until focused, so an
// empty one still reads as "type here".
const CELL = "h-8 w-full min-w-0 rounded-sm border border-dashed border-line bg-white px-1.5 text-[12.5px] text-ink placeholder:text-muted/70 hover:border-body focus:border-solid focus:border-link focus:outline-none";

function CellText({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <input type="text" value={value} onChange={(ev) => onChange(ev.target.value)} placeholder={placeholder} title={value || placeholder} className={CELL} />;
}

// A money cell: shows 47,440.89 at rest, the plain number while typing.
function CellNum({ value, onChange, prefix, label, placeholder }: {
  value: number; onChange: (n: number) => void; prefix?: string; label?: string; placeholder: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value > 0 ? value.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : "");
  return (
    <label className="mt-1 flex items-center gap-1 first:mt-0">
      {label && <span className="w-6 shrink-0 text-[10.5px] font-medium text-muted">{label}</span>}
      <span className="relative block w-full">
        {prefix && <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[12px] text-muted">{prefix}</span>}
        <input type="text" inputMode="decimal" value={shown} placeholder={placeholder} title={placeholder}
          onFocus={() => setText(value > 0 ? String(value) : "")}
          onBlur={() => setText(null)}
          onChange={(ev) => {
            const t = ev.target.value.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1");
            setText(t);
            onChange(parseFloat(t) || 0);
          }}
          className={clsx(CELL, "figure text-right", prefix && "pl-4")} />
      </span>
    </label>
  );
}

function ExpenseInput({ cur, onCur, label, hint, value, onChange }: { cur: CurrencyCode; onCur: (c: CurrencyCode) => void; label: string; hint: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex items-center gap-3">
      <span className="w-28 shrink-0">
        <span className="block text-[13px] font-medium text-body">{label}</span>
        <span className="block text-[10.5px] text-muted">{hint}</span>
      </span>
      <div className="relative flex-1">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">{CURRENCY_SYMBOL[cur]}</span>
        <input type="number" value={value || ""} onChange={(ev) => onChange(parseFloat(ev.target.value) || 0)} placeholder="0"
          className="figure h-10 w-full rounded-sm border border-line bg-white pl-7 pr-[68px] text-[14px] text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15" />
        <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
          <CurrencyMini value={cur} onChange={onCur} />
        </span>
      </div>
    </label>
  );
}

// Compact in-field currency selector (INR/USD/CNY) sitting inside a money input.
function CurrencyMini({ value, onChange }: { value: CurrencyCode; onChange: (c: CurrencyCode) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as CurrencyCode)}
      onClick={(e) => e.stopPropagation()}
      title="Currency for this amount"
      className="h-7 cursor-pointer appearance-none rounded-sm border border-line bg-surface px-1.5 text-[10.5px] font-semibold text-ink focus:border-link focus:outline-none focus:ring-2 focus:ring-link/15"
    >
      {CURRENCIES.map((c) => (
        <option key={c} value={c}>{c}</option>
      ))}
    </select>
  );
}

function Line({ label, value, bold, muted }: { label: string; value: string; bold?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <span className={clsx(muted ? "text-[12.5px] text-muted" : "text-muted", bold && "font-medium text-ink")}>{label}</span>
      <span className={clsx("figure", bold ? "text-[14px] font-semibold text-ink" : muted ? "text-[12.5px] text-body" : "text-ink")}>{value}</span>
    </div>
  );
}
