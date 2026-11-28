// Reads a bank's import-payment debit advice (ICICI "Foreign Advance Import
// Payment Advice" layout) from its extracted text: the payment date, the foreign
// amount, the conversion rate, the rupees debited, and the bank's charges.
//
// Charges are split into the charges themselves (commission, foreign bank
// charges, SWIFT...) and the GST on them, because GST is input credit and is
// kept out of landed cost. Totals are cross-checked against the advice's own
// printed totals; anything that doesn't add up comes back as a warning.

export interface DebitAdvice {
  date: string; // ISO yyyy-mm-dd - the day the payment went out
  currency: string; // currency remitted, e.g. "USD"
  amount: number; // amount remitted in that currency
  rate: number; // rupees per 1 unit of that currency
  inr: number; // rupees debited for the payment itself
  charges: { label: string; amount: number }[]; // bank charges without GST
  bankCharges: number; // sum of `charges`
  gst: number; // GST on the charges + FX conversion tax (input credit)
  chargesTotal: number | null; // the advice's printed total of charges incl. GST
  reference: string; // customer reference, usually the PI / invoice number
  beneficiary: string;
  billNo: string;
  warnings: string[];
}

const num = (s: string) => Number(s.replace(/,/g, ""));
const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};
const AMT = "([\\d,]+(?:\\.\\d+)?)";

export function parseDebitAdvice(text: string): DebitAdvice | null {
  const t = text.replace(/\s+/g, " ");
  const warnings: string[] = [];

  // "Principal Amount USD 3,724.00 67588917 @96.4075 INR 3,59,021.53"
  const principal = t.match(new RegExp(`Principal Amount\\s+([A-Z]{3})\\s+${AMT}\\s+(?:\\S+\\s+)?@\\s*([\\d.]+)\\s+INR\\s+${AMT}`));
  const bill = t.match(new RegExp(`Bill Amount\\s+([A-Z]{3})\\s+${AMT}`));
  if (!principal && !bill) return null; // not a debit advice we can read

  const currency = (principal?.[1] ?? bill?.[1] ?? "").toUpperCase();
  const amount = num(principal?.[2] ?? bill?.[2] ?? "0");
  const rate = principal ? Number(principal[3]) : 0;
  const inr = principal ? num(principal[4]) : 0;
  if (!principal) warnings.push("No conversion rate found on the advice - enter the rate by hand.");

  // "Event Date 12-08-2026", else the header date "12 Aug, 2026".
  let date = "";
  const ev = t.match(/Event Date\s+(\d{2})-(\d{2})-(\d{4})/);
  if (ev) date = `${ev[3]}-${ev[2]}-${ev[1]}`;
  else {
    const hd = t.match(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,? (\d{4})/i);
    if (hd) date = `${hd[3]}-${MONTHS[hd[2].slice(0, 3).toLowerCase()]}-${hd[1].padStart(2, "0")}`;
  }
  if (!date) warnings.push("No payment date found on the advice.");

  // Charge lines sit between the principal and the totals:
  // "Commission INR 750.00 Dr CGST INR 67.50 Dr ... Swift INR 500.00 Dr ..."
  const start = principal ? (principal.index ?? 0) + principal[0].length : 0;
  const endAt = t.slice(start).search(/Debit Advice|A\/C Number|Total:/);
  const section = t.slice(start, endAt >= 0 ? start + endAt : undefined);
  const charges: { label: string; amount: number }[] = [];
  let gst = 0;
  for (const m of section.matchAll(new RegExp(`([A-Za-z][A-Za-z .&/()-]*?)\\s+INR\\s+${AMT}\\s+Dr`, "g"))) {
    const label = m[1].replace(/^(Dr\s+)?Description\s+CCY\s+Amount\s+/i, "").replace(/^Dr\s+/, "").trim();
    const value = num(m[2]);
    if (/GST|\bTax\b/i.test(label)) gst += value;
    else charges.push({ label, amount: value });
  }
  const bankCharges = Math.round(charges.reduce((a, c) => a + c.amount, 0) * 100) / 100;
  gst = Math.round(gst * 100) / 100;

  // Printed totals: one for the charges (incl. GST), one for the payment.
  const totals = [...t.matchAll(new RegExp(`Total:\\s*INR\\s+${AMT}`, "g"))].map((m) => num(m[1]));
  const chargesTotal = totals.find((x) => Math.abs(x - inr) > 0.005) ?? null;

  if (principal && Math.abs(amount * rate - inr) > 1) {
    warnings.push(`Amount × rate (${(amount * rate).toFixed(2)}) doesn't match the rupees debited (${inr.toFixed(2)}).`);
  }
  if (chargesTotal !== null && Math.abs(bankCharges + gst - chargesTotal) > 0.05) {
    warnings.push(`Charges + GST (${(bankCharges + gst).toFixed(2)}) don't add up to the advice's total of ${chargesTotal.toFixed(2)} - check the charges.`);
  }
  if (!charges.length) warnings.push("No bank charges found on the advice.");

  const pick = (re: RegExp) => (t.match(re)?.[1] ?? "").trim();
  return {
    date, currency, amount, rate, inr, charges, bankCharges, gst, chargesTotal,
    reference: pick(/Customer Reference Number\s*:\s*(.+?)\s+We advise/),
    beneficiary: pick(/Beneficiary\s*:\s*(.+?)\s+(?:TOL Ref|Our Bill)/),
    billNo: pick(/Our Bill No\.?\s*([A-Z0-9]+)/),
    warnings,
  };
}
