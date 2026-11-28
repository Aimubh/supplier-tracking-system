// Read a bank debit advice PDF for a payment.
//   POST /api/payments/advice   { data: "<base64 or data: URL of the PDF>", password?: "..." }
//   -> 200 { advice }                          what was read (see lib/debit-advice)
//   -> 422 { needsPassword, wrongPassword }    the PDF is locked (ICICI uses the customer ID)
//   -> 422 { error }                           not a debit advice we can read
// Nothing is stored here; the caller decides what to save.

import { NextResponse } from "next/server";
import { getDocumentProxy, extractText } from "unpdf";
import { requireTabAccess, PRODUCT_TABS } from "@/lib/api-guard";
import { parseDebitAdvice } from "@/lib/debit-advice";

export const dynamic = "force-dynamic";
const MAX_BYTES = 3 * 1024 * 1024; // advices are ~40 KB; Vercel caps requests at 4.5 MB

export async function POST(req: Request) {
  const denied = await requireTabAccess(PRODUCT_TABS);
  if (denied) return denied;

  let data = "", password = "";
  try {
    const body = await req.json();
    data = String(body.data ?? "").replace(/^data:[^,]*,/, "");
    password = String(body.password ?? "").trim();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const bytes = Buffer.from(data, "base64");
  if (!bytes.length) return NextResponse.json({ error: "No file received." }, { status: 400 });
  if (bytes.length > MAX_BYTES) return NextResponse.json({ error: "The file is over 3 MB." }, { status: 413 });
  if (bytes.subarray(0, 5).toString() !== "%PDF-") return NextResponse.json({ error: "That file isn't a PDF." }, { status: 422 });

  let text = "";
  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes), password ? { password } : {});
    text = (await extractText(pdf, { mergePages: true })).text as string;
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException") {
      return NextResponse.json({ needsPassword: true, wrongPassword: !!password }, { status: 422 });
    }
    return NextResponse.json({ error: "Couldn't read that PDF." }, { status: 422 });
  }

  const advice = parseDebitAdvice(text);
  if (!advice) {
    return NextResponse.json(
      { error: "This doesn't look like a bank debit advice - no remitted amount found. Is it a scanned image?" },
      { status: 422 }
    );
  }
  return NextResponse.json({ advice });
}
