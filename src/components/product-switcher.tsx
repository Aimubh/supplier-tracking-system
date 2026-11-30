"use client";

import { useState } from "react";
import { Plus, ChevronDown, Package, Trash2, CheckCircle2, Search } from "lucide-react";
import { useStore, itemLabel } from "@/lib/store";

// Pick or create the product you're working on. Everything in the working tabs
// attaches to this active product, so one product flows through the whole pipeline.
// Filed products live on the dashboard and are hidden from this in-process list.
export function ProductSwitcher() {
  const { products, active, setActiveId, addProduct, removeProduct, fileProduct, loadFailed } =
    useStore();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");

  const inProcess = products.filter((p) => !p.filed);
  // Search by SKU, item name, category, supplier or invoice number.
  const q = query.trim().toLowerCase();
  const shown = q
    ? inProcess.filter((p) => `${p.name} ${itemLabel(p)} ${p.category} ${p.supplier?.name ?? ""} ${p.po?.poNumber ?? ""}`.toLowerCase().includes(q))
    : inProcess;
  function pick(id: string) {
    setActiveId(id);
    setOpen(false);
    setQuery("");
  }

  // A name is optional — Add always creates the product so you can start filling
  // the pipeline immediately. Unnamed ones take their name from the Pre-Order
  // "Item name" when that's saved.
  function commit() {
    addProduct(name.trim());
    setName("");
    setAdding(false);
    setOpen(false);
  }

  function finishAndFile() {
    if (!active) return;
    if (
      confirm(
        `File "${active.name}" to the dashboard and clear it from the process?\n\nIt stays on the dashboard and can be reopened anytime.`
      )
    ) {
      fileProduct(active.id);
    }
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2">
        <button
          onClick={() => { setOpen((o) => !o); setAdding(false); setQuery(""); }}
          className="glass glass-hover flex min-w-[240px] items-center gap-2.5 rounded-xl px-3 py-2 text-left"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ink text-white">
            <Package className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="eyebrow block">Active product</span>
            <span className="block truncate text-[13px] font-semibold text-ink">
              {active ? active.name || "Untitled product" : "None selected"}
            </span>
          </span>
          <ChevronDown className="h-4 w-4 text-muted" />
        </button>
        <button
          onClick={() => {
            setAdding(true);
            setOpen(true);
          }}
          className="flex h-[42px] items-center gap-1.5 rounded-xl bg-surface px-3 text-[13px] font-semibold text-ink ring-1 ring-inset ring-line transition hover:bg-surface"
        >
          <Plus className="h-4 w-4" /> New
        </button>
        {active && (
          <button
            onClick={finishAndFile}
            className="flex h-[42px] items-center gap-1.5 rounded-xl bg-ink px-3 text-[13px] font-semibold text-white transition hover:bg-brand-600"
            title="File this product to the dashboard and clear the process"
          >
            <CheckCircle2 className="h-4 w-4" /> Finish &amp; file
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 top-full z-30 mt-2 w-[320px] rounded-xl border border-line bg-surface/95 p-2 shadow-card backdrop-blur-xl">
          {adding && (
            <div className="mb-2 flex gap-2 border-b border-line pb-2">
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && commit()}
                placeholder="Product name…"
                className="h-9 flex-1 rounded-lg border border-line bg-surface px-3 text-[13px] text-ink placeholder:text-muted focus:border-link focus:outline-none"
              />
              <button
                onClick={commit}
                title="Add product (a name is optional)"
                className="rounded-lg bg-ink px-3 text-[12px] font-semibold text-white"
              >
                Add
              </button>
            </div>
          )}

          {!adding && inProcess.length > 0 && (
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && shown[0]) pick(shown[0].id);
                  if (e.key === "Escape") { setOpen(false); setQuery(""); }
                }}
                placeholder="Search product, supplier, invoice…"
                className="h-9 w-full rounded-lg border border-line bg-white pl-8 pr-3 text-[13px] text-ink placeholder:text-muted focus:border-link focus:outline-none"
              />
            </div>
          )}
          {q && shown.length === 0 && (
            <p className="px-3 py-3 text-center text-[12px] text-muted">No product matches &quot;{query.trim()}&quot;.</p>
          )}

          {inProcess.length === 0 && !adding && loadFailed && (
            <p className="px-3 py-4 text-center text-[12px] text-block">
              Couldn&apos;t load your products — the server or database was unreachable.
              Your data is still there. Check your connection and refresh, and
              <span className="text-ink"> don&apos;t re-create them</span> in the meantime.
            </p>
          )}

          {inProcess.length === 0 && !adding && !loadFailed && (
            <p className="px-3 py-4 text-center text-[12px] text-muted">
              No products in process. Click <span className="text-ink">New</span> to start one
              {products.length > 0 ? " — filed products are on the dashboard." : "."}
            </p>
          )}

          <ul className="max-h-64 overflow-y-auto">
            {shown.map((p) => (
              <li key={p.id}>
                <div
                  className={`group flex items-center gap-2 rounded-lg px-3 py-2 ${
                    p.id === active?.id ? "bg-brand-soft" : "hover:bg-surface"
                  }`}
                >
                  <button
                    onClick={() => pick(p.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-[13px] font-medium text-ink">
                      {p.name || "Untitled product"}
                    </span>
                    <span className="eyebrow">{itemLabel(p) || p.category || "uncategorised"}</span>
                  </button>
                  <button
                    onClick={() => confirm(`Delete "${p.name || "Untitled product"}" and all its data and documents? This can't be undone.`) && removeProduct(p.id)}
                    className="text-line-strong opacity-0 transition hover:text-block group-hover:opacity-100"
                    title="Remove"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
