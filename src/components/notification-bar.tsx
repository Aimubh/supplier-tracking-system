"use client";

// Notification bar: a slim strip on top of every page with the number of
// production-ready and ship-arrival (ETA) reminders. Clicking it lists them, and
// each one opens its product on the step that clears the reminder.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Bell, CheckCircle2, ChevronDown, Ship } from "lucide-react";
import { useStore } from "@/lib/store";
import { activeReminders } from "@/lib/production-reminder";
import { canAccess } from "@/lib/access";
import { useCurrentUser } from "@/lib/use-current-user";

// Dispatch stops a production reminder; "Vessel arrived" (Custom Clearance) stops an ETA one.
const OPENS = { production: "/on-working?step=3", eta: "/post-order?step=2" } as const;

export function NotificationBar() {
  const { products, setActiveId } = useStore();
  const user = useCurrentUser();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // On the window: focus can leave the bar (the Telegram button disables itself).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // The reminders came off the dashboard, so whoever has the dashboard sees them.
  if (!user || !canAccess(user, "dashboard")) return null;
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
    // No backdrop-blur here: it would trap the fixed click-away layer inside the bar.
    <div className="z-30 flex h-12 shrink-0 items-center justify-end border-b border-line bg-white px-7 lg:sticky lg:top-0">
      {open && <div className="fixed inset-0" aria-hidden onClick={() => setOpen(false)} />}
      <div className="relative">
        <button
          onClick={() => { setOpen((o) => !o); setMsg(null); }}
          aria-expanded={open}
          className="flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-[13px] font-medium text-ink transition hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-link/40"
        >
          <Bell className="h-4 w-4" />
          Notifications
          {reminders.length > 0 && (
            <span className="figure rounded-full bg-block px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">{reminders.length}</span>
          )}
          <ChevronDown className={clsx("h-3.5 w-3.5 text-muted transition-transform", open && "rotate-180")} />
        </button>

        {open && (
          <div className="absolute right-0 top-full mt-2 w-[460px] max-w-[calc(100vw-3.5rem)] rounded-lg border border-line bg-white shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
              <p className="eyebrow">Reminders · {reminders.length}</p>
              <div className="flex items-center gap-2">
                {msg && <span role="status" className="text-[12px] text-muted">{msg}</span>}
                <button
                  onClick={sendTelegram}
                  disabled={sending}
                  className="rounded-sm border border-line bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink hover:bg-surface-strong disabled:opacity-60"
                >
                  {sending ? "Sending…" : "Send to Telegram"}
                </button>
              </div>
            </div>
            {reminders.length === 0 ? (
              <p className="flex items-center justify-center gap-2 px-4 py-8 text-[13px] text-muted">
                <CheckCircle2 className="h-4 w-4 text-go" /> No notifications right now.
              </p>
            ) : (
              <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
                {reminders.map((r) => {
                  const Icon = r.kind === "eta" ? Ship : Bell;
                  return (
                    <li key={`${r.kind}:${r.productId}`}>
                      <button
                        onClick={() => {
                          setActiveId(r.productId);
                          setOpen(false);
                          router.push(OPENS[r.kind]);
                        }}
                        className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition hover:bg-surface focus:outline-none focus-visible:bg-surface"
                      >
                        <Icon className={clsx("mt-0.5 h-4 w-4 shrink-0", r.tone === "block" ? "text-block" : "text-pending")} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-semibold text-ink">{r.productName}</span>
                          <span className={clsx("block text-[12px]", r.tone === "block" ? "text-block" : "text-muted")}>{r.message}</span>
                        </span>
                        <span className="figure shrink-0 text-[11px] text-muted">{r.readyDate}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
