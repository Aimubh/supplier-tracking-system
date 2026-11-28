"use client";

// The goods payments for one product: each remittance on its own row with the
// day it went out, the amount, and the USD rate it was paid at — typed in by
// hand from the bank's debit advice, never looked up. Paid and pending are
// worked out from the rows, so a balance paid weeks after the advance is valued
// at ITS rate, not the advance's. Freight / duty / CHA entries on the same list
// are left untouched. A bank debit advice PDF fills a row in one step: the app
// reads its date, amount, rate and charges (GST kept out) and keeps the PDF with
// the product's payment-proof documents.

import { useRef, useState } from "react";
import clsx from "clsx";
import { FileUp, Loader2, Plus, X } from "lucide-react";
import { useStore, type MediaItem, type Payment, type Product, type PaymentType } from "@/lib/store";
import type { DebitAdvice } from "@/lib/debit-advice";
import { goodsPayments } from "@/lib/order-summary";
import { useFxRates, CURRENCY_SYMBOL } from "@/lib/fx";
import { Num } from "./fields";

const SECTIONS: { type: PaymentType; title: string }[] = [
  { type: "DEPOSIT", title: "Advance payment" },
  { type: "BALANCE", title: "Balance payment (rest of the amount)" },
];

const TYPES: { value: PaymentType; label: string }[] = [
  { value: "DEPOSIT", label: "Advance" },
  { value: "BALANCE", label: "Balance" },
  { value: "OTHER", label: "Other" },
];

// A small labelled field, with an optional note under the input.
function Lbl({ text, note, warn, children }: { text: string; note?: string; warn?: boolean; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block truncate text-[11px] font-medium text-body" title={text}>{text}</span>
      {children}
      {note && <span className={clsx("mt-1 block text-[10.5px] leading-tight", warn ? "font-medium text-pending" : "text-muted")}>{note}</span>}
    </label>
  );
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function PaymentsEditor({ p, onChange, onAttach }: {
  p: Product;
  onChange: (next: Payment[]) => void;
  // Keeps an uploaded debit advice with the product's payment-proof documents.
  onAttach?: (file: MediaItem) => void;
}) {
  const { uid } = useStore();
  // Debit advice upload: the row it fills ("new" = add a row), a locked PDF
  // waiting for its password (kept in memory only), and what was read per row.
  const fileRef = useRef<HTMLInputElement>(null);
  const targetRef = useRef("new");
  const [busy, setBusy] = useState<string | null>(null);
  const [locked, setLocked] = useState<{ data: string; name: string; target: string } | null>(null);
  const [password, setPassword] = useState("");
  const [adviceError, setAdviceError] = useState<string | null>(null);
  const [readNotes, setReadNotes] = useState<Record<string, { ok: string; warnings: string[] }>>({});
  const fx = useFxRates();
  const cur = p.working.rateCurrency ?? "INR";
  const sym = CURRENCY_SYMBOL[cur];
  const foreign = cur !== "INR";
  const rows = goodsPayments(p);
  const others = (p.payments ?? []).filter((x) => !rows.includes(x));
  // ₹ per unit of the product currency today — only ever used as an estimate.
  const today = fx.rates && fx.rates.INR && fx.rates[cur] ? fx.rates.INR / fx.rates[cur] : null;

  const save = (next: Payment[]) => onChange([...others, ...next]);
  const update = (id: string, patch: Partial<Payment>) => save(rows.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const total = p.working.rateValue || 0;
  const listed = rows.reduce((a, x) => a + (x.amount || 0), 0);
  const paidRows = rows.filter((x) => x.status === "PAID");
  const paidAmt = paidRows.reduce((a, x) => a + (x.amount || 0), 0);
  const pendingAmt = Math.max(total - paidAmt, 0);

  // Rupees per row: the rate typed for it. A row with no rate yet (paid or not)
  // is only an estimate at today's rate, and says so.
  const valueOf = (x: Payment): { inr: number | null; rate: number | null; exact: boolean } => {
    if (!foreign) return { inr: x.amount || 0, rate: null, exact: true };
    if (x.fxRate) return { inr: (x.amount || 0) * x.fxRate, rate: x.fxRate, exact: true };
    return today ? { inr: (x.amount || 0) * today, rate: today, exact: false } : { inr: null, rate: null, exact: false };
  };
  // Advance and balance (the rest of the order) are kept apart: their own rows,
  // their own debit advices, their own totals.
  const isAdvance = (x: Payment) => x.type === "DEPOSIT";
  const advanceListed = rows.filter(isAdvance).reduce((a, x) => a + (x.amount || 0), 0);
  const rest = r2(Math.max(total - advanceListed, 0));
  const paidOf = (list: Payment[]) => ({
    amt: list.reduce((a, x) => a + (x.amount || 0), 0),
    inr: list.reduce((a, x) => a + (valueOf(x).inr ?? 0), 0),
    exact: list.every((x) => valueOf(x).exact),
  });
  const advancePaid = paidOf(paidRows.filter(isAdvance));
  const balancePaid = paidOf(paidRows.filter((x) => !isAdvance(x)));
  const bankTotal = rows.reduce((a, x) => a + (x.bankCharges || 0), 0);

  function add(type: PaymentType) {
    save([...rows, {
      id: uid("pay"), type, amount: type === "DEPOSIT" ? 0 : r2(Math.max(total - listed, 0)), currency: cur,
      dueDate: "", paidDate: "", status: "PENDING", proof: "",
    }]);
  }
  function pickAdvice(target: string) {
    targetRef.current = target;
    setAdviceError(null);
    fileRef.current?.click();
  }
  function onAdviceFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { setAdviceError("That PDF is over 3 MB."); return; }
    const target = targetRef.current;
    const reader = new FileReader();
    reader.onload = () => void readAdvice(String(reader.result), file.name, target, password);
    reader.readAsDataURL(file);
  }
  async function readAdvice(data: string, name: string, target: string, pw: string) {
    setBusy(target); setAdviceError(null);
    try {
      const res = await fetch("/api/payments/advice", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data, password: pw || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (j.needsPassword) {
        setLocked({ data, name, target });
        setAdviceError(j.wrongPassword ? "That password didn't open it. ICICI uses your customer ID." : null);
        return;
      }
      if (!res.ok || !j.advice) { setAdviceError(j.error || "Couldn't read that PDF."); return; }
      setLocked(null);
      applyAdvice(j.advice as DebitAdvice, target, data, name);
    } catch {
      setAdviceError("Couldn't reach the server to read the PDF.");
    } finally {
      setBusy(null);
    }
  }
  // One advice can cover several products on a shared invoice, so the amount it
  // writes is the whole remittance - the note says so and the field stays editable.
  function applyAdvice(a: DebitAdvice, target: string, data: string, name: string) {
    const fill: Partial<Payment> = {
      status: "PAID",
      ...(a.amount > 0 ? { amount: a.amount } : {}),
      ...(a.rate > 0 ? { fxRate: a.rate } : {}),
      ...(a.date ? { paidDate: a.date } : {}),
      bankCharges: a.bankCharges > 0 ? a.bankCharges : undefined,
      proof: ["Debit advice", a.billNo, a.reference].filter(Boolean).join(" · "),
    };
    const row = rows.find((x) => x.id === target);
    const id = row ? row.id : uid("pay");
    const type = row ? row.type : (target.split(":")[1] as PaymentType); // "new:DEPOSIT" / "new:BALANCE"
    if (row) update(id, { ...fill, dueDate: row.dueDate || a.date });
    else save([...rows, { id, type, amount: 0, currency: cur, dueDate: a.date, paidDate: "", status: "PAID", proof: "", ...fill }]);
    const warnings = [...a.warnings];
    if (a.currency && a.currency !== cur) warnings.push(`The advice is in ${a.currency} but this product is priced in ${cur}.`);
    const open = total - rows.filter((x) => x.id !== target && x.status === "PAID").reduce((s, x) => s + (x.amount || 0), 0);
    if (total > 0 && a.amount > open + 0.01) warnings.push(`The advice is for ${a.currency} ${a.amount.toLocaleString()} but only ${sym}${r2(Math.max(open, 0)).toLocaleString()} is left to pay on this product. If it covers other products on the same invoice, change the amount and bank charges to this product's share.`);
    setReadNotes((n) => ({ ...n, [id]: {
      ok: `Read from ${name}: ${a.currency} ${a.amount.toLocaleString()} at ${a.rate} on ${a.date || "?"} · bank charges ${inr(a.bankCharges)}`
        + (a.gst ? ` (GST ${inr(a.gst)} left out)` : ""),
      warnings,
    } }));
    if (!p.logistics?.docImages?.lcPayment?.some((d) => d.data === data)) {
      onAttach?.({ id: uid("doc"), kind: "pdf", fileName: `${type === "DEPOSIT" ? "Advance" : "Balance"} payment - ${name}`, fileType: "application/pdf", data });
    }
  }

  // A product with only the old single "advance paid" figure: turn it into a row.
  const typedAdvance = rows.length === 0 ? p.working.advancePaid || 0 : 0;
  function fromTypedAdvance() {
    save([{ id: uid("pay"), type: "DEPOSIT", amount: typedAdvance, currency: cur, dueDate: "", paidDate: "", status: "PAID", proof: "" }]);
  }

  return (
    <div className="rounded-md border border-line bg-white p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <p className="eyebrow">Payments</p>
        <span className="text-right text-[11px] text-muted">each valued at the rate you enter · bank charges = commission + foreign bank + SWIFT, without GST · saves as you type</span>
      </div>

      <input ref={fileRef} type="file" accept="application/pdf" className="hidden" onChange={onAdviceFile} />
      {locked && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-pending/30 bg-pending/10 px-2.5 py-2 text-[12px]">
          <span className="text-ink">{locked.name} is password-protected (ICICI: your customer ID).</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="PDF password" autoFocus
            onKeyDown={(e) => { if (e.key === "Enter") void readAdvice(locked.data, locked.name, locked.target, password); }}
            className="h-8 w-40 rounded-sm border border-line bg-white px-2 text-[13px] focus:border-link focus:outline-none" />
          <button type="button" disabled={busy !== null} onClick={() => void readAdvice(locked.data, locked.name, locked.target, password)}
            className="rounded-md bg-ink px-2.5 py-1 font-medium text-white disabled:opacity-50">Open</button>
          <button type="button" onClick={() => { setLocked(null); setAdviceError(null); }} className="text-muted hover:text-ink">Cancel</button>
        </div>
      )}
      {adviceError && <p className="mb-2 text-[12px] font-medium text-block">{adviceError}</p>}

      {SECTIONS.map((sec) => {
        const list = rows.filter((x) => (sec.type === "DEPOSIT") === isAdvance(x));
        const note = sec.type === "DEPOSIT"
          ? (total > 0 && advanceListed > 0 ? `${Math.round((advanceListed / total) * 100)}% of the order` : "paid before dispatch")
          : `rest of the order: ${sym}${rest.toLocaleString()}`;
        return (
          <div key={sec.type} className="mt-2 rounded-md border border-line p-2.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12.5px] font-semibold text-ink">{sec.title} <span className="font-normal text-muted">· {note}</span></p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => add(sec.type)}
                  className="flex items-center gap-1 rounded-md bg-surface px-2 py-1 text-[11.5px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-white">
                  <Plus className="h-3 w-3" /> Add
                </button>
                <button type="button" onClick={() => pickAdvice(`new:${sec.type}`)} disabled={busy !== null || !!p._light}
                  className="flex items-center gap-1 rounded-md bg-surface px-2 py-1 text-[11.5px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-white disabled:opacity-50">
                  {busy === `new:${sec.type}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileUp className="h-3 w-3" />} Upload debit advice (PDF)
                </button>
              </div>
            </div>
            {list.length === 0 ? (
              <div className="space-y-2">
                <p className="text-[12px] text-muted">No {sec.type === "DEPOSIT" ? "advance" : "balance"} payment yet. Upload its debit advice, or add it by hand.</p>
                {sec.type === "DEPOSIT" && typedAdvance > 0 && (
                  <button type="button" onClick={fromTypedAdvance}
                    className="rounded-md bg-surface px-2.5 py-1.5 text-[12px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-white">
                    Turn the typed advance ({sym}{typedAdvance.toLocaleString(undefined, { maximumFractionDigits: 2 })}) into a payment row
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {list.map((x) => {
                  const v = valueOf(x);
                  const date = x.status === "PAID" ? x.paidDate : x.dueDate;
                  const needsRate = foreign && x.status === "PAID" && !x.fxRate;
                  return (
                    <div key={x.id} className="rounded-md border border-line bg-surface p-2.5">
                      <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-3">
                        <Lbl text="Payment">
                          <select value={x.type} onChange={(e) => update(x.id, { type: e.target.value as PaymentType })}
                            className="h-10 w-full rounded-sm border border-line bg-white px-2 text-[13px] text-ink focus:border-link focus:outline-none">
                            {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                          </select>
                        </Lbl>
                        <Lbl text={x.status === "PAID" ? "Date paid" : "Due date"}>
                          <input type="date" value={date || ""}
                            onChange={(e) => update(x.id, x.status === "PAID" ? { paidDate: e.target.value, dueDate: x.dueDate || e.target.value } : { dueDate: e.target.value })}
                            className="h-10 w-full rounded-sm border border-line bg-white px-2 text-[13px] text-ink focus:border-link focus:outline-none" />
                        </Lbl>
                        <Lbl text={`Amount (${cur})`}>
                          <Num value={x.amount} onChange={(n) => update(x.id, { amount: n })} prefix={sym} placeholder="0" blankZero />
                        </Lbl>
                        {foreign && (
                          <Lbl text={`${cur} rate on ${x.status === "PAID" ? "day paid" : "payment day"} (₹ per ${sym}1)`}
                            note={needsRate ? "Enter the rate from the bank's debit advice" : undefined} warn={needsRate}>
                            <Num value={x.fxRate ?? 0} onChange={(n) => update(x.id, { fxRate: n > 0 ? n : undefined })} prefix="₹"
                              placeholder="from the bank's debit advice" blankZero />
                          </Lbl>
                        )}
                        <Lbl text="Bank charges (₹)">
                          <Num value={x.bankCharges ?? 0} onChange={(n) => update(x.id, { bankCharges: n > 0 ? n : undefined })} prefix="₹" placeholder="without GST" blankZero />
                        </Lbl>
                        <div className="flex h-10 items-center gap-3 self-end">
                          <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-ink">
                            <input type="checkbox" checked={x.status === "PAID"}
                              onChange={(e) => update(x.id, e.target.checked
                                ? { status: "PAID", paidDate: x.paidDate || x.dueDate }
                                : { status: "PENDING", dueDate: x.dueDate || x.paidDate, paidDate: "" })} />
                            Paid
                          </label>
                          <button type="button" onClick={() => save(rows.filter((y) => y.id !== x.id))} title="Remove this payment"
                            className="text-muted hover:text-block"><X className="h-3.5 w-3.5" /></button>
                        </div>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                        {foreign ? (
                          <p className={clsx("text-[11px]", v.exact ? "text-body" : "text-pending")}>
                            {v.inr !== null ? `${v.exact ? "" : "≈ "}${inr(v.inr)}` : "—"}
                            {v.rate ? ` at ${v.rate.toFixed(v.exact ? 4 : 2)}` : ""}
                            {v.exact ? " · rate entered" : v.rate ? " · estimate at today's rate until a rate is entered" : ""}
                          </p>
                        ) : <span />}
                        <button type="button" onClick={() => pickAdvice(x.id)} disabled={busy !== null || !!p._light}
                          className="flex items-center gap-1 text-[11px] font-medium text-link hover:underline disabled:opacity-50">
                          {busy === x.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileUp className="h-3 w-3" />}
                          Fill from debit advice (PDF)
                        </button>
                      </div>
                      {readNotes[x.id] && (
                        <div className="mt-1 text-[11px]">
                          <p className="text-go">✓ {readNotes[x.id].ok}</p>
                          {readNotes[x.id].warnings.map((w) => <p key={w} className="font-medium text-pending">⚠ {w}</p>)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {rows.length > 0 && total > 0 && Math.abs(listed - total) > 0.01 && (
        <p className="mt-2 text-[11px] text-pending">Advance + balance add up to {sym}{r2(listed).toLocaleString()} of the {sym}{total.toLocaleString()} order</p>
      )}

      {rows.length > 0 && bankTotal > 0 && (
        <p className="mt-2 text-[12px] text-body">
          Bank charges on these payments: <span className="figure font-semibold text-ink">{inr(bankTotal)}</span>
          <span className="text-muted"> · added to landed cost</span>
        </p>
      )}
      {rows.length > 0 && (
        <div className="mt-2 grid grid-cols-3 gap-2 text-[12px]">
          {([["Advance paid", advancePaid], ["Balance paid", balancePaid]] as const).map(([label, v]) => (
            <div key={label} className="rounded-md bg-go/10 px-2.5 py-2">
              <p className="eyebrow">{label}</p>
              <p className="figure font-semibold text-go">{v.amt > 0 ? `${sym}${r2(v.amt).toLocaleString()}` : "—"}</p>
              {foreign && v.amt > 0 && <p className={clsx("figure text-[11px]", v.exact ? "text-body" : "text-pending")}>{v.exact ? inr(v.inr) : `≈ ${inr(v.inr)} · no rate yet`}</p>}
            </div>
          ))}
          <div className="rounded-md bg-pending/10 px-2.5 py-2">
            <p className="eyebrow">Still to pay</p>
            <p className="figure font-semibold text-pending">{sym}{r2(pendingAmt).toLocaleString()}</p>
            {foreign && pendingAmt > 0 && today && <p className="figure text-[11px] text-body">≈ {inr(pendingAmt * today)} at today&apos;s {today.toFixed(2)}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
