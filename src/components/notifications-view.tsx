"use client";

// Notifications: production-ready and ship-arrival (ETA) reminders on their own
// page. Each row opens its product on the step that clears the reminder.

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Bell, CheckCircle2, Ship } from "lucide-react";
import { useStore } from "@/lib/store";
import { activeReminders } from "@/lib/production-reminder";
import { PageHeader } from "./page-header";

// Dispatch stops a production reminder; "Vessel arrived" (Custom Clearance) stops an ETA one.
const OPENS = { production: "/on-working?step=3", eta: "/post-order?step=2" } as const;

export function NotificationsView() {
  const { products, setActiveId } = useStore();
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const reminders = activeReminders(products);

  async function sendTelegram() {
    setSending(true);
    setMsg(null);
    try {
      const res = await fetch("/api/reminders/send", { method: "POST" });
      const data = await res.json();
      if (!res.ok) setMsg(data.error ?? "Failed to send.");
      else setMsg(data.sent > 0 ? `Sent ${data.sent} reminder(s) to Telegram.` : "No reminders due today.");
    } catch {
      setMsg("Could not reach the server.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className="px-7 py-6">
      <PageHeader eyebrow="Workspace" title="Notifications" subtitle="Production-ready dates and ship arrivals that need attention." />
      <div className="mb-3 mt-5 flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">Reminders · {reminders.length}</p>
        <div className="flex items-center gap-2">
          {msg && <span role="status" className="text-[12px] text-muted">{msg}</span>}
          <button
            onClick={sendTelegram}
            disabled={sending}
            className="flex items-center gap-1.5 rounded-sm border border-line bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink hover:bg-surface-strong disabled:opacity-60"
          >
            <Bell className="h-3.5 w-3.5" />
            {sending ? "Sending…" : "Send to Telegram"}
          </button>
        </div>
      </div>

      {reminders.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-line bg-white px-6 py-16 text-center">
          <CheckCircle2 className="h-7 w-7 text-go" />
          <p className="text-[14px] text-muted">No reminders right now.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {reminders.map((r) => {
            const Icon = r.kind === "eta" ? Ship : Bell;
            return (
              <button
                key={`${r.kind}:${r.productId}`}
                onClick={() => {
                  setActiveId(r.productId);
                  router.push(OPENS[r.kind]);
                }}
                className={clsx(
                  "flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-4 py-2.5 text-left transition",
                  r.tone === "block"
                    ? "border-block/30 bg-block/5 hover:bg-block/10"
                    : "border-pending/30 bg-pending/5 hover:bg-pending/10"
                )}
              >
                <Icon className={clsx("h-4 w-4 shrink-0", r.tone === "block" ? "text-block" : "text-pending")} />
                <span className="text-[13px] font-semibold text-ink">{r.productName}</span>
                <span className={clsx("text-[12.5px]", r.tone === "block" ? "text-block" : "text-muted")}>{r.message}</span>
                <span className="figure ml-auto text-[11px] text-muted">
                  {r.kind === "eta" ? "ETA" : "ready"} {r.readyDate}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </main>
  );
}
