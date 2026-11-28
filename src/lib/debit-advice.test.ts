// Self-check for the debit advice reader, on made-up advice text laid out like
// the bank's PDF (no real account, customer or beneficiary details):
//
//   node src/lib/debit-advice.test.ts

import assert from "node:assert/strict";
import { parseDebitAdvice } from "./debit-advice.ts";

const advice = (chargesTotal: string) => `Foreign Advance Import Payment Advice 05 Mar, 2026 To: From: SAMPLE BANK
Dear Customer, Your Customer ID : 000000000 Customer Reference Number : PI TEST-001 We advise having debited your
account as per the following details towards Advance Import Payment. Beneficiary : EXAMPLE TRADING CO LTD
TOL Ref No : OR0000000000 Our Bill No. 0000TEST0000001 Event Type Realised Bill Amount USD 1,000.00
Event Date 05-03-2026 Break-up of Charges Description Remitting CCY Amount Deal ID Conversion Rate CCY Amount
Principal Amount USD 1,000.00 12345678 @90.5000 INR 90,500.00 Dr Description CCY Amount
Commission INR 750.00 Dr CGST INR 67.50 Dr SGST INR 67.50 Dr Foreign Bank Charges INR 2,000.00 Dr
CGST INR 180.00 Dr SGST INR 180.00 Dr Swift INR 500.00 Dr CGST INR 45.00 Dr SGST INR 45.00 Dr
Value of supply FC Conversion Tax CGST INR 100.00 Dr Value of supply FC Conversion Tax SGST INR 100.00 Dr
Debit Advice A/C Number: 000000000000 Total: INR ${chargesTotal} Rupee ... A/C Number: 000000000000
Total: INR 90,500.00 Rupee ...`;

const a = parseDebitAdvice(advice("4,035.00"));
assert.ok(a, "a debit advice must be read");
assert.equal(a.date, "2026-03-05");
assert.equal(a.currency, "USD");
assert.equal(a.amount, 1000);
assert.equal(a.rate, 90.5);
assert.equal(a.inr, 90500);
// Bank charges are commission + foreign bank + SWIFT, GST kept out (input credit).
assert.deepEqual(a.charges.map((c) => c.label), ["Commission", "Foreign Bank Charges", "Swift"]);
assert.equal(a.bankCharges, 3250);
assert.equal(a.gst, 785);
assert.equal(a.chargesTotal, 4035);
assert.equal(a.reference, "PI TEST-001");
assert.equal(a.beneficiary, "EXAMPLE TRADING CO LTD");
assert.equal(a.billNo, "0000TEST0000001");
assert.deepEqual(a.warnings, []);

// A printed total that doesn't match the lines read is flagged, never hidden.
const off = parseDebitAdvice(advice("4,500.00"));
assert.ok(off && off.warnings.some((w) => /don't add up/.test(w)), "a charges mismatch must warn");

// Anything that isn't a debit advice is refused.
assert.equal(parseDebitAdvice("Commercial Invoice No. 123 Total USD 500"), null);

console.log("debit advice: date, amount, rate and charges read, GST kept out — all checks passed");
